
import { useCallback, useEffect, useMemo, useState } from 'react';
import Tesseract from 'tesseract.js';
import { supabase } from './supabase';

const money = (value) =>
  new Intl.NumberFormat('id-ID', {
    style: 'currency',
    currency: 'IDR',
    maximumFractionDigits: 0,
  }).format(Number(value || 0));

const formatThousands = (value) => {
  const digits = String(value ?? '').replace(/\D/g, '');
  return digits.replace(/\B(?=(\d{3})+(?!\d))/g, '.');
};

const parseThousands = (value) =>
  String(value ?? '').replace(/\D/g, '');

const today = () => new Date().toISOString().slice(0, 10);
const currentMonth = () => today().slice(0, 7);

const initialTransaction = {
  type: 'expense',
  amount: '',
  date: today(),
  category_id: '',
  member_id: '',
  description: '',
};

const navItems = [
  ['home', '⌂', 'Ringkasan'],
  ['transactions', '↕', 'Transaksi'],
  ['reports', '▤', 'Laporan'],
  ['budgets', '◎', 'Anggaran'],
  ['goals', '✧', 'Tabungan'],
  ['debts', '⇄', 'Utang'],
];

const initials = (name = '') =>
  name.split(' ').map((part) => part[0]).join('').slice(0, 2).toUpperCase();

export default function App() {
  const [session, setSession] = useState(null);
  const [checkingSession, setCheckingSession] = useState(true);
  const [pin, setPin] = useState('');
  const [loginError, setLoginError] = useState('');
  const [busy, setBusy] = useState(false);

  const [familyId, setFamilyId] = useState(null);
  const [members, setMembers] = useState([]);
  const [categories, setCategories] = useState([]);
  const [transactions, setTransactions] = useState([]);
  const [budgets, setBudgets] = useState([]);
  const [goals, setGoals] = useState([]);
  const [debts, setDebts] = useState([]);

  const [tab, setTab] = useState('home');
  const [month, setMonth] = useState(currentMonth());
  const [form, setForm] = useState(initialTransaction);
  const [receipt, setReceipt] = useState(null);
  const [ocrMessage, setOcrMessage] = useState('');
  const [notice, setNotice] = useState('');
const [amountModal, setAmountModal] = useState(null);
const [modalAmount, setModalAmount] = useState('');

  const [budgetForm, setBudgetForm] = useState({
    category_id: '',
    amount: '',
  });

  const [goalForm, setGoalForm] = useState({
    name: '',
    target_amount: '',
    saved_amount: '',
    target_date: '',
  });

  const [debtForm, setDebtForm] = useState({
    person_name: '',
    type: 'debt',
    amount: '',
    remaining_amount: '',
    description: '',
    due_date: '',
  });

  // Periksa sesi login tersimpan.
  useEffect(() => {
    let active = true;

    supabase.auth.getSession().then(({ data }) => {
      if (active) {
        setSession(data.session);
        setCheckingSession(false);
      }
    });

    const { data: listener } = supabase.auth.onAuthStateChange(
      (_event, nextSession) => setSession(nextSession)
    );

    return () => {
      active = false;
      listener.subscription.unsubscribe();
    };
  }, []);

  // Ambil data keluarga dari Supabase.
  const loadData = useCallback(async () => {
    if (!session) return;

    setBusy(true);
    setNotice('');

    try {
      const { data: memberRows, error: memberError } = await supabase
        .from('family_members')
        .select('id, family_id, name, role')
        .order('name');

      if (memberError) throw memberError;

      if (!memberRows?.length) {
        throw new Error('Anggota keluarga belum terdaftar di database.');
      }

      const currentFamilyId = memberRows[0].family_id;

      setFamilyId(currentFamilyId);
      setMembers(memberRows);

      const [
        categoryResult,
        transactionResult,
        budgetResult,
        goalResult,
        debtResult,
      ] = await Promise.all([
        supabase.from('categories')
          .select('*')
          .eq('family_id', currentFamilyId)
          .order('name'),

        supabase.from('transactions')
          .select('*')
          .eq('family_id', currentFamilyId)
          .order('transaction_date', { ascending: false }),

        supabase.from('budgets')
          .select('*')
          .eq('family_id', currentFamilyId)
          .order('month', { ascending: false }),

        supabase.from('savings_goals')
          .select('*')
          .eq('family_id', currentFamilyId)
          .order('created_at', { ascending: false }),

        supabase.from('debts')
          .select('*')
          .eq('family_id', currentFamilyId)
          .order('created_at', { ascending: false }),
      ]);

      if (categoryResult.error) throw categoryResult.error;
      if (transactionResult.error) throw transactionResult.error;
      if (budgetResult.error) throw budgetResult.error;
      if (goalResult.error) throw goalResult.error;
      if (debtResult.error) throw debtResult.error;

      setCategories(categoryResult.data || []);
      setTransactions(transactionResult.data || []);
      setBudgets(budgetResult.data || []);
      setGoals(goalResult.data || []);
      setDebts(debtResult.data || []);

      setForm((old) => ({
        ...old,
        category_id:
          old.category_id ||
          categoryResult.data?.find((c) => c.type === 'expense')?.id || '',
        member_id:
          old.member_id ||
          memberRows.find((m) => m.name !== 'Keluarga')?.id || '',
      }));
    } catch (error) {
      setNotice(error.message || 'Gagal mengambil data dari server.');
    } finally {
      setBusy(false);
    }
  }, [session]);

  useEffect(() => {
    if (session) loadData();
  }, [session, loadData]);

  // Segarkan data berkala.
  useEffect(() => {
    if (!session) return;
    const timer = setInterval(loadData, 15000);
    return () => clearInterval(timer);
  }, [session, loadData]);

  // Login menggunakan PIN keluarga.
  const login = async (event) => {
    event.preventDefault();
    setLoginError('');

    if (!/^\d{6,12}$/.test(pin)) {
      setLoginError('PIN harus terdiri dari 6–12 angka.');
      return;
    }

    setBusy(true);

    try {
      const { data, error } = await supabase.functions.invoke(
        'family-login',
        { body: { pin } }
      );

      if (error) throw error;

      if (!data?.access_token || !data?.refresh_token) {
        throw new Error(data?.error || 'Login gagal. Periksa PIN.');
      }

      const { error: sessionError } = await supabase.auth.setSession({
        access_token: data.access_token,
        refresh_token: data.refresh_token,
      });

      if (sessionError) throw sessionError;

      setPin('');
    } catch (error) {
      setLoginError(
        error.message || 'Tidak bisa login. Periksa koneksi dan PIN.'
      );
    } finally {
      setBusy(false);
    }
  };

  const logout = async () => {
    await supabase.auth.signOut();
    setFamilyId(null);
    setMembers([]);
    setCategories([]);
    setTransactions([]);
    setBudgets([]);
    setGoals([]);
    setDebts([]);
  };

  // Perhitungan dashboard.
  const monthTransactions = useMemo(
    () => transactions.filter(
      (item) => item.transaction_date?.slice(0, 7) === month
    ),
    [transactions, month]
  );

  const income = monthTransactions
    .filter((item) => item.type === 'income')
    .reduce((sum, item) => sum + Number(item.amount), 0);

  const expense = monthTransactions
    .filter((item) => item.type === 'expense')
    .reduce((sum, item) => sum + Number(item.amount), 0);

  const netBalance = income - expense;

  const expenseByCategory = categories
    .filter((category) => category.type === 'expense')
    .map((category) => ({
      ...category,
      total: monthTransactions
        .filter((item) =>
          item.type === 'expense' && item.category_id === category.id
        )
        .reduce((sum, item) => sum + Number(item.amount), 0),
    }))
    .filter((item) => item.total > 0)
    .sort((a, b) => b.total - a.total);

  const expenseByMember = members
    .filter((member) => member.name !== 'Keluarga')
    .map((member) => ({
      ...member,
      total: monthTransactions
        .filter((item) =>
          item.type === 'expense' && item.member_id === member.id
        )
        .reduce((sum, item) => sum + Number(item.amount), 0),
    }))
    .sort((a, b) => b.total - a.total);

  const monthBudget = budgets.filter(
    (item) => item.month?.slice(0, 7) === month
  );

  const totalBudget = monthBudget.reduce(
    (sum, item) => sum + Number(item.amount), 0
  );

  const totalSaved = goals.reduce(
    (sum, item) => sum + Number(item.saved_amount || 0), 0
  );

  const totalTargets = goals.reduce(
    (sum, item) => sum + Number(item.target_amount || 0), 0
  );

  const maxCategoryExpense = Math.max(
    ...expenseByCategory.map((item) => item.total), 1
  );

  const cashFlow = Array.from({ length: 6 }, (_, index) => {
    const date = new Date(`${month}-01T12:00:00`);
    date.setMonth(date.getMonth() - (5 - index));

    const key = `${date.getFullYear()}-${String(
      date.getMonth() + 1
    ).padStart(2, '0')}`;

    const rows = transactions.filter(
      (item) => item.transaction_date?.slice(0, 7) === key
    );

    return {
      key,
      label: date.toLocaleDateString('id-ID', { month: 'short' }),
      income: rows.filter((item) => item.type === 'income')
        .reduce((sum, item) => sum + Number(item.amount), 0),
      expense: rows.filter((item) => item.type === 'expense')
        .reduce((sum, item) => sum + Number(item.amount), 0),
    };
  });

  const maxCashFlow = Math.max(
    ...cashFlow.flatMap((item) => [item.income, item.expense]),
    1
  );

  const categoryName = (id) =>
    categories.find((item) => item.id === id)?.name || 'Lainnya';

  const memberName = (id) =>
    members.find((item) => item.id === id)?.name || 'Keluarga';

  // Simpan transaksi.
  const saveTransaction = async (event) => {
    event.preventDefault();
    setNotice('');

    if (!familyId || !form.amount || Number(form.amount) <= 0) {
      setNotice('Isi nominal transaksi dengan benar.');
      return;
    }

    setBusy(true);

    try {
      let receiptPath = null;

      if (receipt) {
        const safeName = receipt.name.replace(/[^a-zA-Z0-9._-]/g, '_');
        const path = `${familyId}/${crypto.randomUUID()}-${safeName}`;

        const { error: uploadError } = await supabase.storage
          .from('receipts')
          .upload(path, receipt, {
            contentType: receipt.type || 'application/octet-stream',
            upsert: false,
          });

        if (uploadError) throw uploadError;
        receiptPath = path;
      }

      const { error } = await supabase.from('transactions').insert({
        family_id: familyId,
        type: form.type,
        amount: Number(form.amount),
        transaction_date: form.date,
        category_id: form.category_id || null,
        member_id: form.member_id || null,
        description: form.description.trim() || null,
        receipt_path: receiptPath,
      });

      if (error) throw error;

      setForm({
        ...initialTransaction,
        member_id:
          members.find((m) => m.name !== 'Keluarga')?.id || '',
        category_id:
          categories.find((c) => c.type === 'expense')?.id || '',
      });

      setReceipt(null);
      setOcrMessage('');
      setNotice('Transaksi berhasil disimpan.');

      await loadData();
      setTab('transactions');
    } catch (error) {
      setNotice(error.message || 'Gagal menyimpan transaksi.');
    } finally {
      setBusy(false);
    }
  };

  const deleteTransaction = async (id) => {
    if (!confirm('Hapus transaksi ini?')) return;

    const { error } = await supabase.from('transactions')
      .delete().eq('id', id);

    if (error) {
      setNotice(error.message);
    } else {
      setNotice('Transaksi dihapus.');
      loadData();
    }
  };

  // Baca nominal dari foto struk.
  const readReceipt = async (file) => {
    setReceipt(file);
    setOcrMessage('Sedang membaca nominal struk…');

    try {
      const result = await Tesseract.recognize(file, 'ind+eng');

      const lines = result.data.text
        .split(/\r?\n/)
        .map((line) => line.trim())
        .filter(Boolean);

      const candidates = lines
        .filter((line) =>
          /total|jumlah|grand total|tunai|cash/i.test(line)
        )
        .map((line) => {
          const numbers = line.match(/\d[\d.,]*/g) || [];
          return numbers.length ? numbers[numbers.length - 1] : '';
        })
        .map((value) => Number(value.replace(/[.,]/g, '')))
        .filter((value) => Number.isFinite(value) && value > 0);

      if (candidates.length) {
        setForm((old) => ({
          ...old,
          amount: String(candidates[0]),
        }));

        setOcrMessage(
          `Nominal terbaca: ${money(candidates[0])}. Periksa kembali sebelum menyimpan.`
        );
      } else {
        setOcrMessage(
          'Nominal belum terdeteksi. Silakan isi nominal secara manual.'
        );
      }
    } catch {
      setOcrMessage('OCR gagal membaca struk. Isi nominal secara manual.');
    }
  };

  // Simpan anggaran.
  const saveBudget = async (event) => {
    event.preventDefault();
    if (!familyId || !budgetForm.amount) return;

    setBusy(true);

    const { error } = await supabase.from('budgets').insert({
      family_id: familyId,
      category_id: budgetForm.category_id || null,
      month: `${month}-01`,
      amount: Number(budgetForm.amount),
    });

    setBusy(false);

    if (error) {
      setNotice(error.message);
    } else {
      setBudgetForm({ category_id: '', amount: '' });
      setNotice('Anggaran berhasil disimpan.');
      loadData();
    }
  };

  // Simpan target tabungan.
  const saveGoal = async (event) => {
    event.preventDefault();

    if (!familyId || !goalForm.name || !goalForm.target_amount) return;

    setBusy(true);

    const { error } = await supabase.from('savings_goals').insert({
      family_id: familyId,
      name: goalForm.name,
      target_amount: Number(goalForm.target_amount),
      saved_amount: Number(goalForm.saved_amount || 0),
      target_date: goalForm.target_date || null,
    });

    setBusy(false);

    if (error) {
      setNotice(error.message);
    } else {
      setGoalForm({
        name: '',
        target_amount: '',
        saved_amount: '',
        target_date: '',
      });

      setNotice('Target tabungan berhasil disimpan.');
      loadData();
    }
  };

  // Simpan utang/piutang.
  const saveDebt = async (event) => {
    event.preventDefault();

    if (!familyId || !debtForm.person_name || !debtForm.amount) return;

    setBusy(true);

    const amount = Number(debtForm.amount);

    const { error } = await supabase.from('debts').insert({
      family_id: familyId,
      person_name: debtForm.person_name,
      type: debtForm.type,
      amount,
      remaining_amount: Number(debtForm.remaining_amount || amount),
      description: debtForm.description || null,
      due_date: debtForm.due_date || null,
      status: 'open',
    });

    setBusy(false);

    if (error) {
      setNotice(error.message);
    } else {
      setDebtForm({
        person_name: '',
        type: 'debt',
        amount: '',
        remaining_amount: '',
        description: '',
        due_date: '',
      });

      setNotice('Utang/piutang berhasil disimpan.');
      loadData();
    }
  };

  // Mengubah nominal berformat titik menjadi angka.
  const parseAmount = (value) =>
    Number(String(value ?? '').replace(/\D/g, ''));

  // Menambah setoran ke tabungan yang sudah ada.
  
  // Mengedit target tabungan.
  const editGoal = async (goal) => {
    const name = window.prompt('Nama target:', goal.name);
    if (name === null) return;

    const target = window.prompt(
      'Nominal target (Rp):',
      String(goal.target_amount)
    );
    if (target === null) return;

    const saved = window.prompt(
      'Jumlah terkumpul (Rp):',
      String(goal.saved_amount || 0)
    );
    if (saved === null) return;

    const targetDate = window.prompt(
      'Tanggal target (YYYY-MM-DD), kosongkan jika tidak ada:',
      goal.target_date || ''
    );
    if (targetDate === null) return;

    const targetAmount = parseAmount(target);
    const savedAmount = parseAmount(saved);

    if (
      !name.trim() ||
      targetAmount <= 0 ||
      savedAmount < 0
    ) {
      setNotice('Data target tabungan tidak valid.');
      return;
    }

    setBusy(true);

    try {
      const { error } = await supabase
        .from('savings_goals')
        .update({
          name: name.trim(),
          target_amount: targetAmount,
          saved_amount: savedAmount,
          target_date: targetDate.trim() || null,
        })
        .eq('id', goal.id)
        .eq('family_id', familyId);

      if (error) throw error;

      setNotice('Target tabungan berhasil diperbarui.');
      await loadData();
    } catch (error) {
      setNotice(error.message || 'Gagal mengedit target tabungan.');
    } finally {
      setBusy(false);
    }
  };

  // Mencatat pembayaran utang atau penerimaan piutang.
    
// Membuka modal setoran tabungan atau pembayaran.
const openAmountModal = (mode, record) => {
  setModalAmount('');
  setAmountModal({ mode, record });
};

// Menyimpan setoran atau pembayaran.
const submitAmountModal = async (event) => {
  event.preventDefault();

  if (!amountModal) return;

  const amount = Number(parseThousands(modalAmount));

  if (!amount || amount <= 0) {
    setNotice('Masukkan nominal yang valid.');
    return;
  }

  const { mode, record } = amountModal;

  if (mode === 'deposit') {
    setBusy(true);

    try {
      const { error } = await supabase
        .from('savings_goals')
        .update({
          saved_amount: Number(record.saved_amount || 0) + amount,
        })
        .eq('id', record.id)
        .eq('family_id', familyId);

      if (error) throw error;

      setAmountModal(null);
      setModalAmount('');
      setNotice(`Setoran ${money(amount)} berhasil ditambahkan.`);
      await loadData();
    } catch (error) {
      setNotice(error.message || 'Gagal menambahkan setoran.');
    } finally {
      setBusy(false);
    }

    return;
  }

  if (mode === 'payment') {
    const remaining = Number(record.remaining_amount || 0);

    if (amount > remaining) {
      setNotice('Nominal melebihi sisa utang/piutang.');
      return;
    }

    const newRemaining = remaining - amount;

    setBusy(true);

    try {
      const { error } = await supabase
        .from('debts')
        .update({
          remaining_amount: newRemaining,
          status: newRemaining === 0 ? 'paid' : 'open',
        })
        .eq('id', record.id)
        .eq('family_id', familyId);

      if (error) throw error;

      setAmountModal(null);
      setModalAmount('');
      setNotice(
        newRemaining === 0
          ? 'Utang/piutang sudah lunas!'
          : `Pembayaran ${money(amount)} berhasil dicatat.`
      );

      await loadData();
    } catch (error) {
      setNotice(error.message || 'Gagal mencatat pembayaran.');
    } finally {
      setBusy(false);
    }
  }
};
// Mengedit data utang/piutang.
  const editDebt = async (debt) => {
    const person = window.prompt('Nama orang:', debt.person_name);
    if (person === null) return;

    const amount = window.prompt(
      'Nominal awal (Rp):',
      String(debt.amount)
    );
    if (amount === null) return;

    const remaining = window.prompt(
      'Sisa utang/piutang (Rp):',
      String(debt.remaining_amount)
    );
    if (remaining === null) return;

    const description = window.prompt(
      'Keterangan:',
      debt.description || ''
    );
    if (description === null) return;

    const dueDate = window.prompt(
      'Jatuh tempo (YYYY-MM-DD), kosongkan jika tidak ada:',
      debt.due_date || ''
    );
    if (dueDate === null) return;

    const amountValue = parseAmount(amount);
    const remainingValue = parseAmount(remaining);

    if (
      !person.trim() ||
      amountValue <= 0 ||
      remainingValue < 0 ||
      remainingValue > amountValue
    ) {
      setNotice('Data utang/piutang tidak valid.');
      return;
    }

    setBusy(true);

    try {
      const { error } = await supabase
        .from('debts')
        .update({
          person_name: person.trim(),
          amount: amountValue,
          remaining_amount: remainingValue,
          description: description.trim() || null,
          due_date: dueDate.trim() || null,
          status: remainingValue === 0 ? 'paid' : 'open',
        })
        .eq('id', debt.id)
        .eq('family_id', familyId);

      if (error) throw error;

      setNotice('Data utang/piutang berhasil diperbarui.');
      await loadData();
    } catch (error) {
      setNotice(error.message || 'Gagal mengedit utang/piutang.');
    } finally {
      setBusy(false);
    }
  };

  const removeRecord = async (table, id) => {
    if (!confirm('Yakin ingin menghapus data ini?')) return;

    const { error } = await supabase.from(table)
      .delete().eq('id', id);

    if (error) {
      setNotice(error.message);
    } else {
      setNotice('Data berhasil dihapus.');
      loadData();
    }
  };

  const pageTitle =
    navItems.find(([key]) => key === tab)?.[2] || 'Ringkasan';

  // Tampilan saat memeriksa sesi.
  if (checkingSession) {
    return (
      <main className="app-shell loading-screen">
        <div className="loading-mark">F</div>
        <h2>Family Finance</h2>
        <p>Menyiapkan ruang keuangan keluarga…</p>
      </main>
    );
  }

  // Tampilan login tanpa logo F dan FAMILY FINANCE.
  if (!session) {
    return (
      <main className="app-shell login-screen">
        <div className="login-decoration decoration-one" />
        <div className="login-decoration decoration-two" />

        <section className="login-panel">
          <div className="login-illustration">✦</div>

          <p className="eyebrow">WELCOME HOME</p>

          <h1>
            Keuangan keluarga,
            <br />
            lebih teratur.
          </h1>

          <p className="login-subtitle">
            Satu tempat untuk mengelola pemasukan, pengeluaran,
            dan impian keluarga.
          </p>

          <form onSubmit={login} className="login-form">
            <label htmlFor="family-pin">PIN keluarga</label>

            <input
              id="family-pin"
              type="password"
              inputMode="numeric"
              autoComplete="current-password"
              maxLength={12}
              value={pin}
              onChange={(event) =>
                setPin(event.target.value.replace(/\D/g, ''))
              }
              placeholder="Masukkan PIN keluarga"
            />

            {loginError && <p className="error">{loginError}</p>}

            <button disabled={busy} type="submit">
              {busy ? 'Memeriksa…' : 'Masuk ke aplikasi →'}
            </button>
          </form>

          <p className="login-footnote">
            Privat untuk keluarga · Data tersimpan aman
          </p>
        </section>
      </main>
    );
  }

  return (
    <main className="app-shell">
      {/* Header sederhana tanpa logo dan status sinkron */}
      <header className="app-header">
        <h1>Family Finance</h1>
        <button className="logout-button" onClick={logout}>
          Keluar
        </button>
      </header>

      {notice && (
        <div className="notice">
          <span>{notice}</span>
          <button
            className="text-button"
            onClick={() => setNotice('')}
            aria-label="Tutup"
          >
            ×
          </button>
        </div>
      )}

      <div className="welcome-row">
        <div>
          <p className="eyebrow">DASHBOARD KELUARGA</p>
          <h2>
            {tab === 'home' ? 'Halo, Keluarga! 👋' : pageTitle}
          </h2>
          <p className="welcome-caption">
            {tab === 'home'
              ? 'Yuk, lihat kondisi keuangan keluarga bulan ini.'
              : 'Kelola dan pantau catatan keuangan keluarga.'}
          </p>
        </div>

        <div className="month-control">
          <label htmlFor="month">PERIODE</label>
          <input
            id="month"
            type="month"
            value={month}
            onChange={(event) => setMonth(event.target.value)}
          />
        </div>
      </div>

      <nav className="tabs">
        {navItems.map(([key, icon, label]) => (
          <button
            key={key}
            className={tab === key ? 'active' : ''}
            onClick={() => setTab(key)}
          >
            <span className="nav-icon">{icon}</span>
            {label}
          </button>
        ))}
      </nav>

      {busy && <div className="loading-line"><span /> Memperbarui data…</div>}

      {/* DASHBOARD */}
      {tab === 'home' && (
        <div className="dashboard">
          <section className="balance-hero">
            <div className="hero-top">
              <div>
                <span className="hero-eyebrow">
                  SALDO BERSIH BULAN INI
                </span>

                <div className="balance-amount">
                  {money(netBalance)}
                </div>

                <span className="hero-caption">
                  {netBalance >= 0
                    ? 'Keuangan berada di posisi positif'
                    : 'Pengeluaran melebihi pemasukan'}
                </span>
              </div>

              <div className="hero-avatar">✦</div>
            </div>

            <div className="balance-divider" />

            <div className="balance-details">
              <div>
                <span><i className="hero-dot dot-income" /> Pemasukan</span>
                <strong>{money(income)}</strong>
              </div>

              <div>
                <span><i className="hero-dot dot-expense" /> Pengeluaran</span>
                <strong>{money(expense)}</strong>
              </div>
            </div>
          </section>

          {/* Kartu pemasukan dan pengeluaran yang sudah dirapikan */}
          <section className="dashboard-quick-stats">
            <article className="quick-stat income-stat">
              <div className="stat-icon">↙</div>
              <div className="quick-stat-content">
                <span>Total pemasukan</span>
                <strong>{money(income)}</strong>
              </div>
            </article>

            <article className="quick-stat expense-stat">
              <div className="stat-icon">↗</div>
              <div className="quick-stat-content">
                <span>Total pengeluaran</span>
                <strong>{money(expense)}</strong>
              </div>
            </article>
          </section>

          {/* Grafik arus kas */}
          <section className="panel dashboard-panel">
            <div className="section-heading">
              <div>
                <span className="section-icon">▥</span>
                <div>
                  <h3>Arus kas</h3>
                  <p>Perbandingan enam bulan terakhir</p>
                </div>
              </div>

              <div className="chart-legend">
                <span><i className="legend-dot legend-income" /> Masuk</span>
                <span><i className="legend-dot legend-expense" /> Keluar</span>
              </div>
            </div>

            <div className="cash-chart">
              {cashFlow.map((item) => (
                <div className="chart-column" key={item.key}>
                  <div className="chart-bars">
                    <div
                      className="chart-bar bar-income"
                      style={{
                        height: `${Math.max(
                          3,
                          item.income / maxCashFlow * 100
                        )}%`,
                      }}
                      title={`Masuk ${money(item.income)}`}
                    />

                    <div
                      className="chart-bar bar-expense"
                      style={{
                        height: `${Math.max(
                          3,
                          item.expense / maxCashFlow * 100
                        )}%`,
                      }}
                      title={`Keluar ${money(item.expense)}`}
                    />
                  </div>

                  <span>{item.label}</span>
                </div>
              ))}
            </div>
          </section>

          <div className="dashboard-two-column">
            {/* Pengeluaran per kategori */}
            <section className="panel dashboard-panel">
              <div className="section-heading">
                <div>
                  <span className="section-icon">◈</span>
                  <div>
                    <h3>Pengeluaran</h3>
                    <p>Berdasarkan kategori</p>
                  </div>
                </div>
              </div>

              {expenseByCategory.length ? (
                <div className="category-breakdown">
                  {expenseByCategory.slice(0, 6).map((item, index) => (
                    <div className="category-item" key={item.id}>
                      <div className="category-info">
                        <span>{item.name}</span>
                        <strong>{money(item.total)}</strong>
                      </div>

                      <div className="category-track">
                        <div
                          className={`category-fill category-color-${index % 5}`}
                          style={{
                            width: `${item.total / maxCategoryExpense * 100}%`,
                          }}
                        />
                      </div>
                    </div>
                  ))}
                </div>
              ) : (
                <p className="empty-state">
                  Belum ada pengeluaran bulan ini.
                </p>
              )}
            </section>

            {/* Aktivitas anggota keluarga */}
            <section className="panel dashboard-panel">
              <div className="section-heading">
                <div>
                  <span className="section-icon">♧</span>
                  <div>
                    <h3>Aktivitas keluarga</h3>
                    <p>Pengeluaran per anggota</p>
                  </div>
                </div>
              </div>

              <div className="family-activity">
                {expenseByMember.map((member, index) => (
                  <div className="family-member-row" key={member.id}>
                    <div className={`member-avatar member-color-${index % 4}`}>
                      {initials(member.name)}
                    </div>

                    <div className="family-member-info">
                      <strong>{member.name}</strong>
                      <span>{money(member.total)}</span>
                    </div>
                  </div>
                ))}
              </div>
            </section>
          </div>

          {/* Anggaran dan tabungan */}
          <div className="dashboard-two-column">
            <section className="panel dashboard-panel">
              <div className="section-heading">
                <div>
                  <span className="section-icon">◎</span>
                  <div>
                    <h3>Anggaran bulan ini</h3>
                    <p>Kontrol pengeluaran keluarga</p>
                  </div>
                </div>

                <button
                  className="dashboard-link"
                  onClick={() => setTab('budgets')}
                >
                  Detail →
                </button>
              </div>

              <div className="budget-highlight">
                <strong>{money(expense)}</strong>
                <span>dari {money(totalBudget)} anggaran</span>
              </div>

              <div className="budget-progress-track">
                <div
                  className="budget-progress-fill"
                  style={{
                    width: `${totalBudget
                      ? Math.min(100, expense / totalBudget * 100)
                      : 0}%`,
                  }}
                />
              </div>

              <div className="budget-foot">
                <span>
                  {totalBudget
                    ? `${Math.round(expense / totalBudget * 100)}% terpakai`
                    : 'Belum ada anggaran'}
                </span>
                <span>{money(Math.max(0, totalBudget - expense))} tersisa</span>
              </div>
            </section>

            <section className="panel dashboard-panel">
              <div className="section-heading">
                <div>
                  <span className="section-icon">✧</span>
                  <div>
                    <h3>Tabungan keluarga</h3>
                    <p>Progress semua target</p>
                  </div>
                </div>

                <button
                  className="dashboard-link"
                  onClick={() => setTab('goals')}
                >
                  Detail →
                </button>
              </div>

              <div className="budget-highlight">
                <strong>{money(totalSaved)}</strong>
                <span>dari {money(totalTargets)} target</span>
              </div>

              <div className="savings-track">
                <div
                  style={{
                    width: `${totalTargets
                      ? Math.min(100, totalSaved / totalTargets * 100)
                      : 0}%`,
                  }}
                />
              </div>

              <div className="budget-foot">
                <span>{goals.length} target aktif</span>
                <span>
                  {totalTargets
                    ? `${Math.round(totalSaved / totalTargets * 100)}% tercapai`
                    : 'Mulai menabung'}
                </span>
              </div>
            </section>
          </div>

          {/* Transaksi terbaru */}
          <section className="panel dashboard-panel">
            <div className="section-heading">
              <div>
                <span className="section-icon">↕</span>
                <div>
                  <h3>Transaksi terbaru</h3>
                  <p>Aktivitas keuangan terakhir</p>
                </div>
              </div>

              <button
                className="dashboard-link"
                onClick={() => setTab('transactions')}
              >
                Semua transaksi →
              </button>
            </div>

            {transactions.slice(0, 5).map((item) => (
              <div className="modern-transaction" key={item.id}>
                <div
                  className={`transaction-symbol ${
                    item.type === 'income'
                      ? 'symbol-income'
                      : 'symbol-expense'
                  }`}
                >
                  {item.type === 'income' ? '↙' : '↗'}
                </div>

                <div className="transaction-description">
                  <strong>
                    {item.description || categoryName(item.category_id)}
                  </strong>

                  <span>
                    {categoryName(item.category_id)} · {item.transaction_date}
                    {' · '}{memberName(item.member_id)}
                  </span>
                </div>

                <strong className={item.type === 'income' ? 'income' : 'expense'}>
                  {item.type === 'income' ? '+' : '−'}{money(item.amount)}
                </strong>
              </div>
            ))}

            {!transactions.length && (
              <p className="empty-state">
                Belum ada transaksi. Yuk, catat transaksi pertama!
              </p>
            )}
          </section>

          <button
            className="floating-add"
            onClick={() => setTab('transactions')}
          >
            <span>＋</span> Tambah transaksi
          </button>
        </div>
      )}

      {/* TRANSAKSI */}
      {tab === 'transactions' && (
        <>
          <section className="panel">
            <div className="section-heading">
              <div>
                <span className="section-icon">＋</span>
                <div>
                  <h3>Tambah transaksi</h3>
                  <p>Catat pemasukan atau pengeluaran</p>
                </div>
              </div>
            </div>

            <form onSubmit={saveTransaction} className="form-grid">
              <label>
                Jenis
                <select
                  value={form.type}
                  onChange={(event) => {
                    const type = event.target.value;
                    setForm({
                      ...form,
                      type,
                      category_id:
                        categories.find((item) => item.type === type)?.id || '',
                    });
                  }}
                >
                  <option value="expense">Pengeluaran</option>
                  <option value="income">Pemasukan</option>
                </select>
              </label>

              <label>
                Nominal (Rp)
                <input
                  type="text"
                  inputMode="numeric"
                  required
                  value={formatThousands(form.amount)}
                  onChange={(event) =>
                    setForm({
                      ...form,
                      amount: parseThousands(event.target.value),
                    })
                  }
                  placeholder="Contoh: 50.000"
                />
              </label>

              <label>
                Tanggal
                <input
                  type="date"
                  required
                  value={form.date}
                  onChange={(event) =>
                    setForm({ ...form, date: event.target.value })
                  }
                />
              </label>

              <label>
                Kategori
                <select
                  value={form.category_id}
                  onChange={(event) =>
                    setForm({ ...form, category_id: event.target.value })
                  }
                >
                  <option value="">Pilih kategori</option>
                  {categories
                    .filter((item) => item.type === form.type)
                    .map((item) => (
                      <option value={item.id} key={item.id}>
                        {item.name}
                      </option>
                    ))}
                </select>
              </label>

              <label>
                Dicatat untuk
                <select
                  value={form.member_id}
                  onChange={(event) =>
                    setForm({ ...form, member_id: event.target.value })
                  }
                >
                  {members
                    .filter((item) => item.name !== 'Keluarga')
                    .map((item) => (
                      <option value={item.id} key={item.id}>
                        {item.name}
                      </option>
                    ))}
                </select>
              </label>

              <label>
                Keterangan
                <input
                  value={form.description}
                  onChange={(event) =>
                    setForm({ ...form, description: event.target.value })
                  }
                  placeholder="Contoh: Belanja mingguan"
                />
              </label>

              <label className="full-width">
                Foto struk (opsional)
                <input
                  type="file"
                  accept="image/*"
                  onChange={(event) => {
                    const file = event.target.files?.[0];
                    if (file) readReceipt(file);
                  }}
                />
              </label>

              {receipt && (
                <p className="muted full-width">File: {receipt.name}</p>
              )}

              {ocrMessage && (
                <p className="muted full-width">{ocrMessage}</p>
              )}

              <button disabled={busy} type="submit" className="full-width">
                {busy ? 'Menyimpan…' : 'Simpan transaksi'}
              </button>
            </form>
          </section>

          <section className="panel">
            <div className="section-heading">
              <div>
                <span className="section-icon">▤</span>
                <div>
                  <h3>Riwayat transaksi</h3>
                  <p>Semua catatan keluarga</p>
                </div>
              </div>
            </div>

            {transactions.map((item) => (
              <div className="modern-transaction" key={item.id}>
                <div
                  className={`transaction-symbol ${
                    item.type === 'income'
                      ? 'symbol-income'
                      : 'symbol-expense'
                  }`}
                >
                  {item.type === 'income' ? '↙' : '↗'}
                </div>

                <div className="transaction-description">
                  <strong>
                    {item.description || categoryName(item.category_id)}
                  </strong>
                  <span>
                    {item.transaction_date} · {categoryName(item.category_id)}
                    {' · '}{memberName(item.member_id)}
                  </span>
                </div>

                <div className="record-actions">
                  <strong className={item.type === 'income' ? 'income' : 'expense'}>
                    {money(item.amount)}
                  </strong>
                  <button
                    className="danger small-button"
                    onClick={() => deleteTransaction(item.id)}
                  >
                    Hapus
                  </button>
                </div>
              </div>
            ))}

            {!transactions.length && (
              <p className="empty-state">Belum ada transaksi.</p>
            )}
          </section>
        </>
      )}

      {/* LAPORAN */}
      {tab === 'reports' && (
        <section className="panel">
          <div className="section-heading">
            <div>
              <span className="section-icon">▤</span>
              <div>
                <h3>Laporan keuangan</h3>
                <p>Ringkasan periode {month}</p>
              </div>
            </div>
          </div>

          <div className="report-line">
            <span>Total pemasukan</span>
            <strong className="income">{money(income)}</strong>
          </div>

          <div className="report-line">
            <span>Total pengeluaran</span>
            <strong className="expense">{money(expense)}</strong>
          </div>

          <div className="report-line">
            <span>Saldo bersih</span>
            <strong>{money(netBalance)}</strong>
          </div>

          <h3>Pengeluaran per kategori</h3>

          {expenseByCategory.map((item) => (
            <div className="report-line" key={item.id}>
              <span>{item.name}</span>
              <strong>{money(item.total)}</strong>
            </div>
          ))}

          {!expenseByCategory.length && (
            <p className="empty-state">
              Belum ada pengeluaran pada periode ini.
            </p>
          )}
        </section>
      )}

      {/* ANGGARAN */}
      {tab === 'budgets' && (
        <>
          <section className="panel">
            <div className="section-heading">
              <div>
                <span className="section-icon">◎</span>
                <div>
                  <h3>Tambah anggaran bulanan</h3>
                  <p>Tentukan batas pengeluaran</p>
                </div>
              </div>
            </div>

            <form onSubmit={saveBudget} className="form-grid">
              <label>
                Kategori
                <select
                  value={budgetForm.category_id}
                  onChange={(event) =>
                    setBudgetForm({
                      ...budgetForm,
                      category_id: event.target.value,
                    })
                  }
                >
                  <option value="">Semua kategori</option>
                  {categories
                    .filter((item) => item.type === 'expense')
                    .map((item) => (
                      <option value={item.id} key={item.id}>
                        {item.name}
                      </option>
                    ))}
                </select>
              </label>

              <label>
                Batas anggaran (Rp)
                <input
                  type="text"
                  inputMode="numeric"
                  required
                  value={formatThousands(budgetForm.amount)}
                  onChange={(event) =>
                    setBudgetForm({
                      ...budgetForm,
                      amount: parseThousands(event.target.value),
                    })
                  }
                  placeholder="Contoh: 1.000.000"
                />
              </label>

              <button type="submit" disabled={busy}>
                Simpan anggaran
              </button>
            </form>
          </section>

          <section className="panel">
            <h3>Daftar anggaran</h3>

            {monthBudget.map((item) => {
              const used = monthTransactions
                .filter((transaction) =>
                  transaction.type === 'expense' &&
                  (!item.category_id ||
                    transaction.category_id === item.category_id)
                )
                .reduce((sum, transaction) =>
                  sum + Number(transaction.amount), 0);

              const percent = Number(item.amount)
                ? Math.min(100, used / Number(item.amount) * 100)
                : 0;

              return (
                <div className="goal-item" key={item.id}>
                  <div className="record-row">
                    <strong>
                      {item.category_id
                        ? categoryName(item.category_id)
                        : 'Semua kategori'}
                    </strong>

                    <button
                      className="danger small-button"
                      onClick={() => removeRecord('budgets', item.id)}
                    >
                      Hapus
                    </button>
                  </div>

                  <p>{money(used)} dari {money(item.amount)}</p>
                  <progress value={percent} max="100" />
                  <small>{Math.round(percent)}% terpakai</small>
                </div>
              );
            })}

            {!monthBudget.length && (
              <p className="empty-state">
                Belum ada anggaran untuk bulan ini.
              </p>
            )}
          </section>
        </>
      )}

      {/* TABUNGAN */}
      {tab === 'goals' && (
        <>
          <section className="panel">
            <div className="section-heading">
              <div>
                <span className="section-icon">✧</span>
                <div>
                  <h3>Buat target tabungan</h3>
                  <p>Rencanakan impian keluarga</p>
                </div>
              </div>
            </div>

            <form onSubmit={saveGoal} className="form-grid">
              <label>
                Nama target
                <input
                  required
                  value={goalForm.name}
                  onChange={(event) =>
                    setGoalForm({ ...goalForm, name: event.target.value })
                  }
                  placeholder="Contoh: Dana liburan"
                />
              </label>

              <label>
                Target (Rp)
                <input
                  type="text"
                  inputMode="numeric"
                  required
                  value={formatThousands(goalForm.target_amount)}
                  onChange={(event) =>
                    setGoalForm({
                      ...goalForm,
                      target_amount: parseThousands(event.target.value),
                    })
                  }
                  placeholder="Contoh: 5.000.000"
                />
              </label>

              <label>
                Sudah terkumpul (Rp)
                <input
                  type="text"
                  inputMode="numeric"
                  value={formatThousands(goalForm.saved_amount)}
                  onChange={(event) =>
                    setGoalForm({
                      ...goalForm,
                      saved_amount: parseThousands(event.target.value),
                    })
                  }
                  placeholder="Contoh: 500.000"
                />
              </label>

              <label>
                Target tanggal (opsional)
                <input
                  type="date"
                  value={goalForm.target_date}
                  onChange={(event) =>
                    setGoalForm({
                      ...goalForm,
                      target_date: event.target.value,
                    })
                  }
                />
              </label>

              <button type="submit" disabled={busy}>
                Simpan target
              </button>
            </form>
          </section>

          <section className="panel">
            <h3>Target tabungan keluarga</h3>

           
{goals.map((goal) => {
  const target = Number(goal.target_amount || 0);
  const saved = Number(goal.saved_amount || 0);
  const percent = target
    ? Math.min(100, saved / target * 100)
    : 0;

  return (
    <div className="goal-item" key={goal.id}>
      <div className="record-row">
        <strong>{goal.name}</strong>
        <strong>{Math.round(percent)}%</strong>
      </div>

      <p>
        {money(saved)} dari {money(target)}
      </p>

      <progress value={percent} max="100" />
      <small>{Math.round(percent)}% tercapai</small>

      {goal.target_date && (
        <small>Target tanggal: {goal.target_date}</small>
      )}

      <div className="record-actions">
        <button
          type="button"
          disabled={busy}
          onClick={() => openAmountModal('deposit', goal)}
        >
          + Tambah Setoran
        </button>

        <button
          type="button"
          className="secondary"
          disabled={busy}
          onClick={() => editGoal(goal)}
        >
          Edit
        </button>

        <button
          type="button"
          className="danger small-button"
          disabled={busy}
          onClick={() => removeRecord('savings_goals', goal.id)}
        >
          Hapus
        </button>
      </div>
    </div>
  );
})}

            {!goals.length && (
              <p className="empty-state">Belum ada target tabungan.</p>
            )}
          </section>
        </>
      )}

      {/* UTANG DAN PIUTANG */}
      {tab === 'debts' && (
        <>
          <section className="panel">
            <div className="section-heading">
              <div>
                <span className="section-icon">⇄</span>
                <div>
                  <h3>Catat utang/piutang</h3>
                  <p>Pantau kewajiban dan tagihan</p>
                </div>
              </div>
            </div>

            <form onSubmit={saveDebt} className="form-grid">
              <label>
                Nama orang
                <input
                  required
                  value={debtForm.person_name}
                  onChange={(event) =>
                    setDebtForm({
                      ...debtForm,
                      person_name: event.target.value,
                    })
                  }
                />
              </label>

              <label>
                Jenis
                <select
                  value={debtForm.type}
                  onChange={(event) =>
                    setDebtForm({ ...debtForm, type: event.target.value })
                  }
                >
                  <option value="debt">Utang keluarga</option>
                  <option value="receivable">Piutang keluarga</option>
                </select>
              </label>

              <label>
                Nominal awal (Rp)
                <input
                  type="text"
                  inputMode="numeric"
                  required
                  value={formatThousands(debtForm.amount)}
                  onChange={(event) => {
                    const amount = parseThousands(event.target.value);
                    setDebtForm({
                      ...debtForm,
                      amount,
                      remaining_amount: amount,
                    });
                  }}
                  placeholder="Contoh: 1.000.000"
                />
              </label>

              <label>
                Sisa (Rp)
                <input
                  type="text"
                  inputMode="numeric"
                  value={formatThousands(debtForm.remaining_amount)}
                  onChange={(event) =>
                    setDebtForm({
                      ...debtForm,
                      remaining_amount: parseThousands(event.target.value),
                    })
                  }
                  placeholder="Contoh: 500.000"
                />
              </label>

              <label>
                Jatuh tempo (opsional)
                <input
                  type="date"
                  value={debtForm.due_date}
                  onChange={(event) =>
                    setDebtForm({
                      ...debtForm,
                      due_date: event.target.value,
                    })
                  }
                />
              </label>

              <label>
                Keterangan
                <input
                  value={debtForm.description}
                  onChange={(event) =>
                    setDebtForm({
                      ...debtForm,
                      description: event.target.value,
                    })
                  }
                />
              </label>

              <button type="submit" disabled={busy}>
                Simpan
              </button>
            </form>
          </section>

          <section className="panel">
            <h3>Daftar utang/piutang</h3>



{debts.map((item) => (
  <div className="goal-item" key={item.id}>
    <div className="record-row">
      <div>
        <strong>{item.person_name}</strong>
        <small>
          {item.type === 'debt'
            ? 'Utang keluarga'
            : 'Piutang keluarga'}
        </small>
      </div>

      <strong>
        {Number(item.remaining_amount) === 0
          ? 'Lunas'
          : 'Belum lunas'}
      </strong>
    </div>

    <p>Nominal awal: {money(item.amount)}</p>
    <p>Sisa: {money(item.remaining_amount)}</p>

    {item.description && (
      <small>Keterangan: {item.description}</small>
    )}

    {item.due_date && (
      <small>Jatuh tempo: {item.due_date}</small>
    )}

    <div className="record-actions">
      <button
        type="button"
        disabled={busy || Number(item.remaining_amount) <= 0}
        onClick={() => openAmountModal('payment', item)}
      >
        {item.type === 'debt'
          ? 'Bayar Cicilan'
          : 'Catat Penerimaan'}
      </button>

      <button
        type="button"
        className="secondary"
        disabled={busy}
        onClick={() => editDebt(item)}
      >
        Edit
      </button>

      <button
        type="button"
        className="danger small-button"
        disabled={busy}
        onClick={() => removeRecord('debts', item.id)}
      >
        Hapus
      </button>
    </div>
  </div>
))}

           
            {!debts.length && (
              <p className="empty-state">
                Belum ada catatan utang/piutang.
              </p>
            )}
          </section>
        </>
      )}

{amountModal && (
  <div
    className="amount-modal-overlay"
    onClick={() => {
      if (!busy) setAmountModal(null);
    }}
  >
    <section
      className="amount-modal"
      onClick={(event) => event.stopPropagation()}
    >
      <div className="amount-modal-header">
        <div>
          <span className="eyebrow">CATAT KEUANGAN</span>
          <h3>
            {amountModal.mode === 'deposit'
              ? 'Tambah Setoran'
              : amountModal.record.type === 'debt'
                ? 'Bayar Cicilan'
                : 'Catat Penerimaan'}
          </h3>
        </div>

        <button
          type="button"
          className="amount-modal-close"
          disabled={busy}
          onClick={() => setAmountModal(null)}
        >
          ×
        </button>
      </div>

      <p className="amount-modal-description">
        {amountModal.record.name ||
          amountModal.record.person_name}
      </p>

      <form onSubmit={submitAmountModal}>
        <label htmlFor="modal-amount">
          Nominal (Rp)
        </label>

        <div className="amount-input-wrap">
          <span></span>
          <input
            id="modal-amount"
            type="text"
            inputMode="numeric"
            autoFocus
            required
            placeholder="0"
            value={formatThousands(modalAmount)}
            onChange={(event) =>
              setModalAmount(parseThousands(event.target.value))
            }
          />
        </div>

        {amountModal.mode === 'deposit' ? (
          <p className="amount-modal-hint">
            Saldo terkumpul saat ini:{' '}
            <strong>
              {money(amountModal.record.saved_amount)}
            </strong>
          </p>
        ) : (
          <p className="amount-modal-hint">
            Sisa tagihan saat ini:{' '}
            <strong>
              {money(amountModal.record.remaining_amount)}
            </strong>
          </p>
        )}

        <div className="amount-modal-actions">
          <button
            type="button"
            className="secondary"
            disabled={busy}
            onClick={() => setAmountModal(null)}
          >
            Batal
          </button>

          <button type="submit" disabled={busy}>
            {busy ? 'Menyimpan…' : 'Simpan'}
          </button>
        </div>
      </form>
    </section>
  </div>
)}

      <footer className="app-footer">
        <span>Ruang keuangan keluarga · Family Finance</span>
      </footer>
    </main>
  );
}






