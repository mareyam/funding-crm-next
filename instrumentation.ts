// Runs once when the server starts. Starts the Nurture Sequence background runner (Node.js only).
export async function register() {
  if (process.env.NEXT_RUNTIME === 'nodejs') {
    const { startNurtureWorker } = await import('./lib/nurture/worker');
    startNurtureWorker();
  }
}
