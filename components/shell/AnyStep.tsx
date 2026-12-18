'use client';
import { useEffect } from 'react';

// Every number box in the CRM accepts decimals (19675.9, 5.25, 1.499). Browsers block decimals unless step="any",
// and fields are built in many places (React pages and the legacy engine), so this sets it on each one as it appears.
export function AnyStep() {
  useEffect(() => {
    const fix = (root: ParentNode) => root.querySelectorAll<HTMLInputElement>('input[type=number]').forEach((i) => { if (i.step !== 'any') i.step = 'any'; });
    fix(document);
    const mo = new MutationObserver((list) => { for (const m of list) m.addedNodes.forEach((n) => { if (n instanceof HTMLElement) { if (n.matches('input[type=number]')) (n as HTMLInputElement).step = 'any'; fix(n); } }); });
    mo.observe(document.body, { childList: true, subtree: true });
    return () => mo.disconnect();
  }, []);
  return null;
}
