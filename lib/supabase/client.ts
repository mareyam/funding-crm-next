'use client';
import { createBrowserClient } from '@supabase/ssr';
import type { Database } from './database.types';

// Browser client. Uses the publishable key; Row Level Security decides what each user can see.
export function createClient() {
  return createBrowserClient<Database>(
    process.env.NEXT_PUBLIC_SUPABASE_URL!,
    process.env.NEXT_PUBLIC_SUPABASE_PUBLISHABLE_KEY!,
  );
}
