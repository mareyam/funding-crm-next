'use client';
import { useEffect, type ReactNode } from 'react';

/** The CRM's pop-up box. Esc or a click outside closes it. */
export function WfModal({ title, onClose, children, wide }: { title: string; onClose: () => void; children: ReactNode; wide?: boolean }) {
  useEffect(() => { const k = (e: KeyboardEvent) => { if (e.key === 'Escape') onClose(); }; addEventListener('keydown', k); return () => removeEventListener('keydown', k); }, [onClose]);
  return (
    <div className="modal" role="dialog" aria-modal="true" aria-label={title} onMouseDown={(e) => { if (e.target === e.currentTarget) onClose(); }}>
      <div className="mbox" style={wide ? { width: 'min(820px,100%)' } : undefined}><h2>{title}</h2>{children}</div>
    </div>
  );
}
