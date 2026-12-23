/* eslint-disable @typescript-eslint/no-explicit-any */
import 'server-only';
import Anthropic from '@anthropic-ai/sdk';
import { queueClient } from '@/lib/jobs/queue';

// One place that calls Claude for the CRM. The key stays on the server.
export type Doc = { name: string; data: string }; // base64 PDF
export type Img = { media_type: 'image/jpeg' | 'image/png' | 'image/webp' | 'image/gif'; data: string };
export class ClaudeError extends Error { constructor(public code: string, message: string, public status = 502) { super(message); } }

const anthropicConfigured = () => !!(process.env.ANTHROPIC_API_KEY || process.env.ANTHROPIC_AUTH_TOKEN || process.env.ANTHROPIC_PROFILE);
// Backup: OPENAI_API_KEY answers when there is no Claude key, or when a Claude call fails. Model: OPENAI_MODEL (default gpt-5.4-nano).
// eslint-disable-next-line @typescript-eslint/no-unused-vars
const openaiConfigured = () => !!process.env.OPENAI_API_KEY;
// Claude only (owner's decision 12/19): no OpenAI backup, even if an OpenAI key is set
export const claudeConfigured = () => anthropicConfigured();

// eslint-disable-next-line @typescript-eslint/no-unused-vars
async function askOpenAI(prompt: string, images: Img[], docs: Doc[] = []): Promise<unknown> {
  let r: Response;
  try {
    r = await fetch('https://api.openai.com/v1/chat/completions', {
      method: 'POST',
      headers: { Authorization: `Bearer ${process.env.OPENAI_API_KEY}`, 'Content-Type': 'application/json' },
      body: JSON.stringify({
        model: process.env.OPENAI_MODEL || 'gpt-5.4-nano',
        response_format: { type: 'json_object' },
        messages: [
          { role: 'system', content: 'Reply with one JSON object only.' },
          { role: 'user', content: [
            ...docs.map((d) => ({ type: 'file', file: { filename: d.name.endsWith('.pdf') ? d.name : d.name + '.pdf', file_data: `data:application/pdf;base64,${d.data}` } })),
            ...images.map((i) => ({ type: 'image_url', image_url: { url: `data:${i.media_type};base64,${i.data}` } })),
            { type: 'text', text: prompt },
          ] },
        ],
      }),
      signal: AbortSignal.timeout(240_000),
    });
  } catch { throw new ClaudeError('api_error', 'Could not reach OpenAI.'); }
  if (r.status === 401) throw new ClaudeError('not_configured', 'The OpenAI key was refused.', 503);
  if (r.status === 429) throw new ClaudeError('rate_limited', 'OpenAI is busy or out of credit.', 429);
  if (!r.ok) throw new ClaudeError('api_error', `OpenAI error ${r.status}.`);
  const j = await r.json();
  const text = String(j?.choices?.[0]?.message?.content || '').trim();
  try { return JSON.parse(text.slice(text.indexOf('{'), text.lastIndexOf('}') + 1)); }
  catch { throw new ClaudeError('bad_reply', 'The AI did not return the expected answer.'); }
}

// Which Claude model does the job: 'docs' (reading bank statements) = Sonnet 5.5; 'light' (emails, nurture, summaries) = Haiku 5.5.
export type Tier = 'docs' | 'light';
const MODEL: Record<Tier, string> = {
  docs: process.env.CLAUDE_MODEL_DOCS || 'claude-sonnet-5-5',
  light: process.env.CLAUDE_MODEL_LIGHT || 'claude-haiku-5-5',
};

// Most output tokens one AI call may use. Both models allow 128,000. CLAUDE_MAX_TOKENS_DOCS changes the documents limit.
const MODEL_MAX = 128_000;
const docsMax = Math.floor(Number(process.env.CLAUDE_MAX_TOKENS_DOCS));
export const MAX_TOKENS: Record<Tier, number> = { docs: docsMax >= 1000 ? Math.min(docsMax, MODEL_MAX) : 32_000, light: 16_000 };

/** check: says what is wrong with a reply (null = complete). timeoutMs: the call is stopped after this long. part: name in the usage log. */
export type AskOpts = { check?: (r: any) => string | null; timeoutMs?: number; part?: string };

/** Sends a prompt (and optional images/PDFs), expects a JSON object back. A cut-off or incomplete reply is always an error, never a result. */
export async function askJson(prompt: string, images: Img[] = [], docs: Doc[] = [], tier: Tier = 'light', opts: AskOpts = {}): Promise<unknown> {
  if (!claudeConfigured()) throw new ClaudeError('not_configured', 'Claude is not set up yet. Add ANTHROPIC_API_KEY to the server settings.', 503);
  const stopAt = opts.timeoutMs ? Date.now() + opts.timeoutMs : Infinity;
  try { return await askClaude(prompt, images, docs, tier, opts, stopAt, 1); }
  catch (e) {
    // a broken document reply is asked for once more; a cut-off one would only be cut off again, so the caller splits it
    if (tier !== 'docs' || !(e instanceof ClaudeError) || e.code !== 'bad_reply' || stopAt - Date.now() < 30_000) throw e;
    return askClaude(prompt, images, docs, tier, opts, stopAt, 2);
  }
}

async function logUsage(row: Record<string, unknown>) {
  console.log('[ai]', JSON.stringify(row));
  try { const { error } = (await queueClient()?.from('ai_usage').insert(row)) || {}; if (error) console.error('[ai usage]', error.message); }
  catch (e) { console.error('[ai usage]', (e as Error).message); } // the log never stops the work
}

function toClaudeError(e: unknown): ClaudeError {
  if (e instanceof ClaudeError) return e;
  if (e instanceof Anthropic.RateLimitError) return new ClaudeError('rate_limited', 'Claude is busy.', 429);
  if (e instanceof Anthropic.AuthenticationError) return new ClaudeError('not_configured', 'The Claude API key was refused.', 503);
  if (e instanceof Anthropic.APIUserAbortError) return new ClaudeError('timeout', 'Too long: Claude did not finish in time.', 504);
  // one file Claude cannot open (password, damaged, picture too big): the caller finds which one and goes on without it
  if (e instanceof Anthropic.APIError && e.status === 400 && !/PDF pages|prompt is too long/i.test(e.message) && /image|password|encrypt|could not process|(pdf|document).*(valid|corrupt|damaged|empty)/i.test(e.message)) return new ClaudeError('bad_file', 'Claude could not open one of the files.', 422);
  if (e instanceof Anthropic.APIError && (e.status === 413 || (e.status === 400 && /too long|too large|exceed|maximum of \d+ PDF pages/i.test(e.message)))) return new ClaudeError('too_long', 'Too long: the files are too big for one AI request.', 413);
  if (e instanceof Anthropic.APIError) return new ClaudeError('api_error', `Claude error ${e.status}.`);
  return new ClaudeError('api_error', 'Could not reach Claude.');
}

/** Why Claude cannot open this file, or null when it can (or that is not known). Uses the free token counter, so nothing is read or billed. */
export async function fileFault(f: { doc?: Doc; img?: Img }): Promise<string | null> {
  try {
    await new Anthropic().messages.countTokens({ model: MODEL.docs, messages: [{ role: 'user', content: [
      f.doc ? { type: 'document', source: { type: 'base64', media_type: 'application/pdf', data: f.doc.data } } : { type: 'image', source: { type: 'base64', media_type: f.img!.media_type, data: f.img!.data } },
      { type: 'text', text: '.' }] }] });
    return null;
  } catch (e) {
    if (!(e instanceof Anthropic.APIError) || e.status !== 400) return null;
    return /password|encrypt/i.test(e.message) ? 'password-protected' : /exceed|too large|dimension|maximum/i.test(e.message) ? 'too big for the AI to read' : 'damaged, it could not be opened';
  }
}

async function askClaude(prompt: string, images: Img[], docs: Doc[], tier: Tier, opts: AskOpts, stopAt: number, attempt: number): Promise<unknown> {
  const client = new Anthropic();
  const model = MODEL[tier], max = MAX_TOKENS[tier], haiku = model.startsWith('claude-haiku'), t0 = Date.now();
  const abort = new AbortController();
  const timer = Number.isFinite(stopAt) ? setTimeout(() => abort.abort(), Math.max(1000, stopAt - t0)) : undefined;
  let usage: { input_tokens?: number | null; output_tokens?: number | null } | undefined, stop: string | null = null, err: ClaudeError | undefined;
  try {
    const stream = client.beta.messages.stream({
      model,
      max_tokens: max,
      // Haiku has no server-side fallback; the others fall back if a safety check declines
      ...(haiku ? {} : { betas: ['server-side-fallback-2026-07-01'], fallbacks: 'default' as const }),
      output_config: { effort: haiku ? 'medium' : 'high' },
      messages: [{
        role: 'user',
        content: [
          ...docs.map((d) => ({ type: 'document' as const, title: d.name, source: { type: 'base64' as const, media_type: 'application/pdf' as const, data: d.data } })),
          ...images.map((i) => ({ type: 'image' as const, source: { type: 'base64' as const, media_type: i.media_type, data: i.data } })),
          { type: 'text' as const, text: prompt },
        ],
      }],
    }, { signal: abort.signal });
    const msg = await stream.finalMessage();
    usage = msg.usage; stop = msg.stop_reason;
    if (stop === 'refusal') throw new ClaudeError('refused', 'Claude declined this request.', 422);
    // checked before the JSON: a reply that was cut off is never used, even if it happens to parse
    if (stop === 'max_tokens' || stop === 'model_context_window_exceeded') throw new ClaudeError('too_long', `Too long: Claude's answer was cut off at ${max.toLocaleString('en-US')} tokens.`);
    const text = msg.content.map((b) => (b.type === 'text' ? b.text : '')).join('').trim();
    let out: unknown;
    try { out = JSON.parse(text.slice(text.indexOf('{'), text.lastIndexOf('}') + 1)); }
    catch { throw new ClaudeError('bad_reply', 'Claude did not return the expected answer.'); }
    const wrong = opts.check?.(out);
    if (wrong) throw new ClaudeError('bad_reply', `Claude's answer was incomplete: ${wrong}.`);
    return out;
  } catch (e) {
    throw (err = toClaudeError(e));
  } finally {
    clearTimeout(timer);
    await logUsage({ tier, model, part: opts.part || 'whole', attempt, files: docs.length + images.length, max_tokens: max, input_tokens: usage?.input_tokens ?? null, output_tokens: usage?.output_tokens ?? null,
      stop_reason: stop, outcome: err ? err.code : 'ok', error: err?.message ?? null, ms: Date.now() - t0 });
  }
}
