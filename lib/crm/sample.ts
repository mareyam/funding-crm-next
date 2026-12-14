'use client';
// Browser side of "Read documents with Claude". Replaces the Claude artifact's `claude.use('sample')`
// with the same small interface the original code calls: limits() and json(prompt, {images}).
const b64 = (blob: Blob) => new Promise<string>((res, rej) => {
  const r = new FileReader();
  r.onload = () => res(String(r.result).split(',')[1] || '');
  r.onerror = () => rej(r.error);
  r.readAsDataURL(blob);
});

export function createSample() {
  return {
    async limits() { return { images: true }; },
    async json(prompt: string, opts?: { images?: Blob[] }) {
      const images = await Promise.all((opts?.images || []).map(async (b) => ({ media_type: b.type || 'image/jpeg', data: await b64(b) })));
      const r = await fetch('/api/claude/json', { method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify({ prompt, images }) });
      const j = await r.json().catch(() => ({}));
      if (!r.ok) { const e = new Error(j?.error?.message || 'Claude could not read these files.') as Error & { code?: string }; e.code = j?.error?.code; throw e; }
      return j.result;
    },
  };
}
