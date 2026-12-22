import { fundingBookJob } from '@/lib/google/fundingBook';
import { fail, globalContext } from '@/lib/google/server';

// Funding Book sync, owners only. GET = dry run (report only, nothing saved). POST = run it.
export async function GET() {
  try { const c = await globalContext(); return Response.json(await fundingBookJob(c.sb, c.ws, { dryRun: true })); } catch (e) { return fail(e); }
}
export async function POST() {
  try { const c = await globalContext(); return Response.json(await fundingBookJob(c.sb, c.ws)); } catch (e) { return fail(e); }
}
