// Page area for pages not yet converted to React. The original engine draws the page into #view
// from the URL (RouterBridge asks it to redraw on every navigation). React never touches its contents.
export function EngineView() {
  return <main className="view" id="view" suppressHydrationWarning />;
}
