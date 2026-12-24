import { useCallback, useEffect, useMemo, useState } from 'react';
import Tesseract from 'tesseract.js';
import { supabase } from './supabase';

const money = (value) =>
  new Intl.NumberFormat('id-ID', {
    style: 'currency',
    currency: 'IDR',
    maximumFractionDigits: 0,
  }).format(Number(value || 0));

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

  // Periksa sesi login yang tersimpan di perangkat.
  useEffect(() => {
    let active = true;

    supabase.auth.getSession().then(({ data }) => {
      if (active) {
        setSession(data.session);
        setCheckingSession(false);
      }
    });

    const { data: listener } = supabase.auth.onAuthStateChange(
      (_event, nextSession) => {
        setSession(nextSession);
      }
    );

    return () => {
      active = false;
      listener.subscription.unsubscribe();
    };
  }, []);

  const loadData = useCallback(async () => {
    if (!session) return;

    setBusy(true);
    setNotice('');

    try {
      // Cari keluarga yang terhubung ke akun login.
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
        supabase
          .from('categories')
          .select('*')
          .eq('family_id', currentFamilyId)
          .order('name'),
        supabase
          .from('transactions')
          .select('*')
          .eq('family_id', currentFamilyId)
          .order('transaction_date', { ascending: false }),
        supabase
          .from('budgets')
          .select('*')
          .eq('family_id', currentFamilyId)
          .order('month', { ascending: false }),
        supabase
          .from('savings_goals')
          .select('*')
          .eq('family_id', currentFamilyId)
          .order('created_at', { ascending: false }),
        supabase
          .from('debts')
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
          categoryResult.data?.find((c) => c.type === 'expense')?.id ||
          '',
        member_id: old.member_id || memberRows[0]?.id || '',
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

  // Segarkan data berkala agar perubahan dari perangkat lain ikut terlihat.
  useEffect(() => {
    if (!session) return;
    const timer = setInterval(() => loadData(), 15000);
    return () => clearInterval(timer);
  }, [session, loadData]);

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
    setTransactions([]);
    setBudgets([]);
    setGoals([]);
    setDebts([]);
  };

  const monthTransactions = useMemo(
    () =>
      transactions.filter(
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

  const categoryName = (id) =>
    categories.find((item) => item.id === id)?.name || 'Lainnya';

  const memberName = (id) =>
    members.find((item) => item.id === id)?.name || 'Keluarga';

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
        member_id: members[0]?.id || '',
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

    const { error } = await supabase
      .from('transactions')
      .delete()
      .eq('id', id);

    if (error) setNotice(error.message);
    else {
      setNotice('Transaksi dihapus.');
      loadData();
    }
  };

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
        .filter((line) => /total|jumlah|grand total|tunai|cash/i.test(line))
        .map((line) => {
          const numbers = line.match(/\d[\d.,]*/g) || [];
          return numbers.length ? numbers[numbers.length - 1] : '';
        })
        .map((value) => Number(value.replace(/[.,]/g, '')))
        .filter((value) => Number.isFinite(value) && value > 0);

      if (candidates.length) {
        setForm((old) => ({ ...old, amount: String(candidates[0]) }));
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

    if (error) setNotice(error.message);
    else {
      setBudgetForm({ category_id: '', amount: '' });
      setNotice('Anggaran berhasil disimpan.');
      loadData();
    }
  };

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

    if (error) setNotice(error.message);
    else {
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

    if (error) setNotice(error.message);
    else {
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

  const removeRecord = async (table, id) => {
    if (!confirm('Yakin ingin menghapus data ini?')) return;
    const { error } = await supabase.from(table).delete().eq('id', id);
    if (error) setNotice(error.message);
    else {
      setNotice('Data berhasil dihapus.');
      loadData();
    }
  };

  if (checkingSession) {
    return <main className="app-shell"><p>Memeriksa sesi keluarga…</p></main>;
  }

  if (!session) {
    return (
      <main className="app-shell">
        <section className="panel login-panel">
          <h1>Family Finance</h1>
          <p>Catatan keuangan keluarga</p>
          <form onSubmit={login}>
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
              placeholder="Masukkan PIN"
            />
            {loginError && <p className="error">{loginError}</p>}
            <button disabled={busy} type="submit">
              {busy ? 'Memeriksa…' : 'Masuk'}
            </button>
          </form>
        </section>
      </main>
    );
  }

  return (
    <main className="app-shell">
      <header className="app-header">
        <div>
          <h1>Family Finance</h1>
          <p>Keuangan keluarga dalam satu tempat</p>
        </div>
        <button className="secondary" onClick={logout}>Keluar</button>
      </header>

      {notice && (
        <div className="notice">
          {notice}
          <button
            className="text-button"
            onClick={() => setNotice('')}
            aria-label="Tutup pemberitahuan"
          >
            ×
          </button>
        </div>
      )}

      <nav className="tabs">
        {[
          ['home', 'Ringkasan'],
          ['transactions', 'Transaksi'],
          ['reports', 'Laporan'],
          ['budgets', 'Anggaran'],
          ['goals', 'Tabungan'],
          ['debts', 'Utang/piutang'],
        ].map(([key, label]) => (
          <button
            key={key}
            className={tab === key ? 'active' : 'secondary'}
            onClick={() => setTab(key)}
          >
            {label}
          </button>
        ))}
      </nav>

      <section className="month-picker">
        <label htmlFor="month">Bulan laporan</label>
        <input
          id="month"
          type="month"
          value={month}
          onChange={(event) => setMonth(event.target.value)}
        />
        <button className="secondary" onClick={loadData}>
          Muat ulang
        </button>
      </section>

      {busy && <p className="muted">Memproses…</p>}

      {tab === 'home' && (
        <>
          <section className="summary-grid">
            <article className="panel">
              <span>Pemasukan</span>
              <strong className="income">{money(income)}</strong>
            </article>
            <article className="panel">
              <span>Pengeluaran</span>
              <strong className="expense">{money(expense)}</strong>
            </article>
            <article className="panel">
              <span>Selisih</span>
              <strong>{money(income - expense)}</strong>
            </article>
          </section>

          <section className="panel">
            <h2>Anggota keluarga</h2>
            <div className="member-list">
              {members
                .filter((member) => member.name !== 'Keluarga')
                .map((member) => (
                  <span className="member-chip" key={member.id}>
                    {member.name}
                  </span>
                ))}
            </div>
          </section>

          <section className="panel">
            <h2>Transaksi terbaru</h2>
            {transactions.slice(0, 5).map((item) => (
              <div className="record-row" key={item.id}>
                <div>
                  <strong>{item.description || categoryName(item.category_id)}</strong>
                  <small>
                    {item.transaction_date} · {memberName(item.member_id)}
                  </small>
                </div>
                <strong className={item.type === 'income' ? 'income' : 'expense'}>
                  {item.type === 'income' ? '+' : '−'}{money(item.amount)}
                </strong>
              </div>
            ))}
            {!transactions.length && <p className="muted">Belum ada transaksi.</p>}
          </section>
        </>
      )}

      {tab === 'transactions' && (
        <>
          <section className="panel">
            <h2>Tambah transaksi</h2>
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
                  type="number"
                  min="1"
                  required
                  value={form.amount}
                  onChange={(event) =>
                    setForm({ ...form, amount: event.target.value })
                  }
                  placeholder="Contoh: 50000"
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
                      <option value={item.id} key={item.id}>{item.name}</option>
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
                  {members.map((item) => (
                    <option value={item.id} key={item.id}>{item.name}</option>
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
              {ocrMessage && <p className="muted full-width">{ocrMessage}</p>}

              <button disabled={busy} type="submit" className="full-width">
                Simpan transaksi
              </button>
            </form>
          </section>

          <section className="panel">
            <h2>Riwayat transaksi</h2>
            {transactions.map((item) => (
              <div className="record-row" key={item.id}>
                <div>
                  <strong>{item.description || categoryName(item.category_id)}</strong>
                  <small>
                    {item.transaction_date} · {categoryName(item.category_id)} ·{' '}
                    {memberName(item.member_id)}
                  </small>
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
            {!transactions.length && <p className="muted">Belum ada transaksi.</p>}
          </section>
        </>
      )}

      {tab === 'reports' && (
        <section className="panel">
          <h2>Laporan {month}</h2>
          <div className="report-line">
            <span>Total pemasukan</span><strong className="income">{money(income)}</strong>
          </div>
          <div className="report-line">
            <span>Total pengeluaran</span><strong className="expense">{money(expense)}</strong>
          </div>
          <div className="report-line">
            <span>Saldo bersih</span><strong>{money(income - expense)}</strong>
          </div>
          <h3>Pengeluaran per kategori</h3>
          {categories
            .filter((category) => category.type === 'expense')
            .map((category) => {
              const total = monthTransactions
                .filter(
                  (item) =>
                    item.type === 'expense' &&
                    item.category_id === category.id
                )
                .reduce((sum, item) => sum + Number(item.amount), 0);

              return total > 0 ? (
                <div className="report-line" key={category.id}>
                  <span>{category.name}</span><strong>{money(total)}</strong>
                </div>
              ) : null;
            })}
        </section>
      )}

      {tab === 'budgets' && (
        <>
          <section className="panel">
            <h2>Tambah anggaran bulanan</h2>
            <form onSubmit={saveBudget} className="form-grid">
              <label>
                Kategori
                <select
                  value={budgetForm.category_id}
                  onChange={(event) =>
                    setBudgetForm({ ...budgetForm, category_id: event.target.value })
                  }
                >
                  <option value="">Semua kategori</option>
                  {categories
                    .filter((item) => item.type === 'expense')
                    .map((item) => (
                      <option value={item.id} key={item.id}>{item.name}</option>
                    ))}
                </select>
              </label>
              <label>
                Batas anggaran (Rp)
                <input
                  type="number"
                  min="0"
                  required
                  value={budgetForm.amount}
                  onChange={(event) =>
                    setBudgetForm({ ...budgetForm, amount: event.target.value })
                  }
                />
              </label>
              <button type="submit" disabled={busy}>Simpan anggaran</button>
            </form>
          </section>
          <section className="panel">
            <h2>Daftar anggaran</h2>
            {budgets
              .filter((item) => item.month?.slice(0, 7) === month)
              .map((item) => {
                const used = monthTransactions
                  .filter(
                    (transaction) =>
                      transaction.type === 'expense' &&
                      (!item.category_id ||
                        transaction.category_id === item.category_id)
                  )
                  .reduce((sum, transaction) => sum + Number(transaction.amount), 0);

                return (
                  <div className="record-row" key={item.id}>
                    <div>
                      <strong>
                        {item.category_id
                          ? categoryName(item.category_id)
                          : 'Semua kategori'}
                      </strong>
                      <small>Terpakai: {money(used)} dari {money(item.amount)}</small>
                    </div>
                    <div className="record-actions">
                      <strong>{money(item.amount)}</strong>
                      <button
                        className="danger small-button"
                        onClick={() => removeRecord('budgets', item.id)}
                      >
                        Hapus
                      </button>
                    </div>
                  </div>
                );
              })}
            {!budgets.length && <p className="muted">Belum ada anggaran.</p>}
          </section>
        </>
      )}

      {tab === 'goals' && (
        <>
          <section className="panel">
            <h2>Buat target tabungan</h2>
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
                  type="number"
                  min="1"
                  required
                  value={goalForm.target_amount}
                  onChange={(event) =>
                    setGoalForm({ ...goalForm, target_amount: event.target.value })
                  }
                />
              </label>
              <label>
                Sudah terkumpul (Rp)
                <input
                  type="number"
                  min="0"
                  value={goalForm.saved_amount}
                  onChange={(event) =>
                    setGoalForm({ ...goalForm, saved_amount: event.target.value })
                  }
                />
              </label>
              <label>
                Target tanggal (opsional)
                <input
                  type="date"
                  value={goalForm.target_date}
                  onChange={(event) =>
                    setGoalForm({ ...goalForm, target_date: event.target.value })
                  }
                />
              </label>
              <button type="submit" disabled={busy}>Simpan target</button>
            </form>
          </section>
          <section className="panel">
            <h2>Target tabungan keluarga</h2>
            {goals.map((goal) => {
              const percent = goal.target_amount
                ? Math.min(100, (goal.saved_amount / goal.target_amount) * 100)
                : 0;
              return (
                <div className="goal-item" key={goal.id}>
                  <div className="record-row">
                    <strong>{goal.name}</strong>
                    <button
                      className="danger small-button"
                      onClick={() => removeRecord('savings_goals', goal.id)}
                    >
                      Hapus
                    </button>
                  </div>
                  <p>{money(goal.saved_amount)} dari {money(goal.target_amount)}</p>
                  <progress value={percent} max="100" />
                  <small>{Math.round(percent)}% tercapai</small>
                </div>
              );
            })}
            {!goals.length && <p className="muted">Belum ada target tabungan.</p>}
          </section>
        </>
      )}

      {tab === 'debts' && (
        <>
          <section className="panel">
            <h2>Catat utang/piutang</h2>
            <form onSubmit={saveDebt} className="form-grid">
              <label>
                Nama orang
                <input
                  required
                  value={debtForm.person_name}
                  onChange={(event) =>
                    setDebtForm({ ...debtForm, person_name: event.target.value })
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
                  type="number"
                  min="1"
                  required
                  value={debtForm.amount}
                  onChange={(event) =>
                    setDebtForm({
                      ...debtForm,
                      amount: event.target.value,
                      remaining_amount: event.target.value,
                    })
                  }
                />
              </label>
              <label>
                Sisa (Rp)
                <input
                  type="number"
                  min="0"
                  value={debtForm.remaining_amount}
                  onChange={(event) =>
                    setDebtForm({ ...debtForm, remaining_amount: event.target.value })
                  }
                />
              </label>
              <label>
                Jatuh tempo (opsional)
                <input
                  type="date"
                  value={debtForm.due_date}
                  onChange={(event) =>
                    setDebtForm({ ...debtForm, due_date: event.target.value })
                  }
                />
              </label>
              <label>
                Keterangan
                <input
                  value={debtForm.description}
                  onChange={(event) =>
                    setDebtForm({ ...debtForm, description: event.target.value })
                  }
                />
              </label>
              <button type="submit" disabled={busy}>Simpan</button>
            </form>
          </section>
          <section className="panel">
            <h2>Daftar utang/piutang</h2>
            {debts.map((item) => (
              <div className="record-row" key={item.id}>
                <div>
                  <strong>{item.person_name}</strong>
                  <small>
                    {item.type === 'debt' ? 'Utang' : 'Piutang'} · Sisa{' '}
                    {money(item.remaining_amount)}
                  </small>
                </div>
                <div className="record-actions">
                  <strong>{money(item.amount)}</strong>
                  <button
                    className="danger small-button"
                    onClick={() => removeRecord('debts', item.id)}
                  >
                    Hapus
                  </button>
                </div>
              </div>
            ))}
            {!debts.length && <p className="muted">Belum ada catatan.</p>}
          </section>
        </>
      )}

      <footer className="app-footer">
        <span>Family Finance · Data tersimpan di Supabase</span>
      </footer>
    </main>
  );
}