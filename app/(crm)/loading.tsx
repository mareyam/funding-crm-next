// Shown while any CRM page opens: a spinner and placeholder blocks, so it is clear the page is loading.
export default function Loading() {
  return (
    <main className="view" aria-busy="true" aria-live="polite">
      <div className="skel" style={{ width: 160, height: 12, marginBottom: 12 }} />
      <div className="skel" style={{ width: 280, height: 26, marginBottom: 8 }} />
      <div className="skel" style={{ width: 360, height: 12, marginBottom: 20 }} />
      <div className="loadbox"><span className="spinner lg" /><b>Loading…</b></div>
      <div style={{ display: 'grid', gap: 10, maxWidth: 900 }}>
        {[0, 1, 2, 3].map((i) => <div key={i} className="skel" style={{ height: 56 }} />)}
      </div>
    </main>
  );
}
