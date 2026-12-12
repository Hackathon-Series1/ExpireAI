import { createClient } from '@supabase/supabase-js';

const supabaseUrl = import.meta.env.VITE_SUPABASE_URL as string | undefined;
const supabaseAnonKey = import.meta.env.VITE_SUPABASE_ANON_KEY as string | undefined;

const missingVars: string[] = [];
if (!supabaseUrl?.trim()) missingVars.push('VITE_SUPABASE_URL');
if (!supabaseAnonKey?.trim()) missingVars.push('VITE_SUPABASE_ANON_KEY');

if (missingVars.length > 0) {
  throw new Error(
    `Missing Supabase environment variable(s): ${missingVars.join(', ')}. ` +
      'Copy .env.example to .env and fill in your Supabase project URL and anon/publishable key.',
  );
}

export const supabase = createClient(supabaseUrl!, supabaseAnonKey!);
