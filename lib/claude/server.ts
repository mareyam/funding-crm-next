import 'server-only';
import Anthropic from '@anthropic-ai/sdk';

// One place that calls Claude for the CRM. The key stays on the server.
export type Doc = { name: string; data: string }; // base64 PDF
export type Img = { media_type: 'image/jpeg' | 'image/png' | 'image/webp' | 'image/gif'; data: string };
export class ClaudeError extends Error { constructor(public code: string, message: string, public status = 502) { super(message); } }

const anthropicConfigured = () => !!(process.env.ANTHROPIC_API_KEY || process.env.ANTHROPIC_AUTH_TOKEN || process.env.ANTHROPIC_PROFILE);
// Backup: OPENAI_API_KEY answers when there is no Claude key, or when a Claude call fails. Model: OPENAI_MODEL (default gpt-5.4-nano).
const openaiConfigured = () => !!process.env.OPENAI_API_KEY;
export const claudeConfigured = () => anthropicConfigured() || openaiConfigured();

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

/** Sends a prompt (and optional images/PDFs), expects a JSON object back. */
export async function askJson(prompt: string, images: Img[] = [], docs: Doc[] = [], tier: Tier = 'light'): Promise<unknown> {
  if (!claudeConfigured()) throw new ClaudeError('not_configured', 'Claude is not set up yet. Add ANTHROPIC_API_KEY to the server settings.', 503);
  if (!anthropicConfigured()) return askOpenAI(prompt, images, docs);
  try { return await askClaude(prompt, images, docs, MODEL[tier]); }
  catch (e) {
    // Claude first; if it fails (out of credit, busy, down, refused, bad answer) and an OpenAI key is set, OpenAI answers instead
    if (!openaiConfigured()) throw e;
    console.warn('Claude failed, using OpenAI:', (e as Error).message);
    return askOpenAI(prompt, images, docs);
  }
}

async function askClaude(prompt: string, images: Img[], docs: Doc[], model: string): Promise<unknown> {
  const client = new Anthropic();
  const haiku = model.startsWith('claude-haiku');
  try {
    const stream = client.beta.messages.stream({
      model,
      max_tokens: 16000,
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
    });
    const msg = await stream.finalMessage();
    if (msg.stop_reason === 'refusal') throw new ClaudeError('refused', 'Claude declined this request.', 422);
    const text = msg.content.map((b) => (b.type === 'text' ? b.text : '')).join('').trim();
    try { return JSON.parse(text.slice(text.indexOf('{'), text.lastIndexOf('}') + 1)); }
    catch { throw new ClaudeError('bad_reply', 'Claude did not return the expected answer.'); }
  } catch (e) {
    if (e instanceof ClaudeError) throw e;
    if (e instanceof Anthropic.RateLimitError) throw new ClaudeError('rate_limited', 'Claude is busy.', 429);
    if (e instanceof Anthropic.AuthenticationError) throw new ClaudeError('not_configured', 'The Claude API key was refused.', 503);
    if (e instanceof Anthropic.APIError) throw new ClaudeError('api_error', `Claude error ${e.status}.`);
    throw new ClaudeError('api_error', 'Could not reach Claude.');
  }
}
