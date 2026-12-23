import { createClient } from '@supabase/supabase-js';

const supabaseUrl =
  import.meta.env.VITE_SUPABASE_URL || 'https://txnohiomhcgjqufhaywb.supabase.co';
const supabaseAnonKey =
  import.meta.env.VITE_SUPABASE_ANON_KEY || 'sb_publishable_KutCvlFeBrwWhKpL2oAdZA_7tHtlLfW';

export const supabase = createClient(supabaseUrl, supabaseAnonKey);
