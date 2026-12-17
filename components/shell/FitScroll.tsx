'use client';
import { useEffect } from 'react';

// Tables (.tw) and the Deals board (.board) get a height that fits the screen from where they start, so their
// horizontal scrollbar is visible without scrolling the page first (mouse users, 12/18). Re-measured on resize and
// whenever the page content changes. Phones keep the normal page scroll.
export function FitScroll() {
  useEffect(() => {
    let raf = 0;
    const fit = () => {
      cancelAnimationFrame(raf);
      raf = requestAnimationFrame(() => {
        const phone = window.innerWidth <= 600;
        document.querySelectorAll<HTMLElement>('main .tw, main .board').forEach((el) => {
          if (phone || el.closest('.card .card, .mbox')) { el.style.maxHeight = ''; return; }
          const top = el.getBoundingClientRect().top + window.scrollY;
          const h = Math.max(320, Math.floor(window.innerHeight - top - 16));
          const v = h + 'px';
          if (el.style.maxHeight !== v) el.style.maxHeight = v;
        });
      });
    };
    fit();
    window.addEventListener('resize', fit);
    const main = document.querySelector('.app') || document.body; // stays mounted across pages
    const mo = new MutationObserver(fit);
    mo.observe(main, { childList: true, subtree: true });
    return () => { window.removeEventListener('resize', fit); mo.disconnect(); cancelAnimationFrame(raf); };
  }, []);
  return null;
}
