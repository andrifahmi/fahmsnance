
import { createClient } from '@supabase/supabase-js';

const SUPABASE_URL = 'https://ccjzbdlxtddcztwdighh.supabase.co';

// Ganti teks ini dengan Publishable key dari Supabase.
// Jangan gunakan Secret key.
const SUPABASE_PUBLISHABLE_KEY = 'TEMPEL_PUBLISHABLE_KEY_DI_SINI';

export const supabase = createClient(
  SUPABASE_URL,
  SUPABASE_PUBLISHABLE_KEY,
  {
    auth: {
      persistSession: true,
      autoRefreshToken: true,
      detectSessionInUrl: true
    }
  }
);
