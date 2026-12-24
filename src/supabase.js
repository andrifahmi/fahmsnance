
import { createClient } from '@supabase/supabase-js';

const SUPABASE_URL = 'https://ccjzbdlxtddcztwdighh.supabase.co';

// Ganti teks ini dengan Publishable key dari Supabase.
// Jangan gunakan Secret key.
const SUPABASE_PUBLISHABLE_KEY = 'sb_publishable_mZO-Le7UK48m7L7VjINq5g_Dnia4V6Q';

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
