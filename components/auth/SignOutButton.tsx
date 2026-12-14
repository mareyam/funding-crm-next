'use client';
import { useRouter } from 'next/navigation';
import type { CSSProperties } from 'react';
import { createClient } from '@/lib/supabase/client';

export function SignOutButton({ className = 'btn', style }: { className?: string; style?: CSSProperties }) {
  const router = useRouter();
  return (
    <button type="button" className={className} style={style}
      onClick={async () => { await createClient().auth.signOut(); window.location.replace('/login'); }}>
      Log out
    </button>
  );
}
