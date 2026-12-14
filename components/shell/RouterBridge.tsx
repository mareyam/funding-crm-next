'use client';
import { useEffect } from 'react';
import { usePathname, useRouter, useSearchParams } from 'next/navigation';

// Connects the original engine to the Next.js router:
// - engine navigation (old #hash links, row clicks, actions) calls router.push via window.__crmNav
// - every URL change (links, back/forward) tells the engine to redraw the bell, title and engine pages
export function RouterBridge() {
  const router = useRouter();
  const pathname = usePathname();
  const search = useSearchParams();

  useEffect(() => {
    window.__crmNav = (path: string) => router.push(path);
    return () => {
      delete window.__crmNav;
    };
  }, [router]);

  useEffect(() => {
    if (window.__CRM) window.dispatchEvent(new HashChangeEvent('hashchange'));
  }, [pathname, search]);

  return null;
}
