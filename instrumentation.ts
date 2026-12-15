// Runs once when the server starts. Starts the Nurture Sequence background runner (Node.js only).
export async function register() {
  // Not on Vercel: there the 15-minute server check already runs Nurture, and every warm copy of the app
  // would otherwise start its own extra runner.
  if (process.env.NEXT_RUNTIME === 'nodejs' && !process.env.VERCEL) {
    const { startNurtureWorker } = await import('./lib/nurture/worker');
    startNurtureWorker();
  }
}
