// Social media: limits, LinkedIn's text format, and that a post is never made twice. No network is contacted.
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { NetError, linkedinText, publish, type File, type Job } from '../lib/social/api.ts';
import { problems, textLength } from '../lib/social/networks.ts';

const file = (type: 'image' | 'video', size = 10): File => ({ path: 'p', type, mime: type === 'video' ? 'video/mp4' : 'image/jpeg', size, url: 'https://files.test/a', bytes: async () => Buffer.alloc(size) });
const job = (network: Job['network'], files: File[] = [], state = {}): Job & { saved: any[] } => { const saved: any[] = []; return { network, account: '9', token: 't', text: 'Hello', files, state, saved, save: async (s) => { saved.push(structuredClone(s)); } }; }; // eslint-disable-line @typescript-eslint/no-explicit-any
/** Answers each request with the next reply, and keeps what was asked. */
async function wire(replies: [string, unknown, number?, Record<string, string>?][], run: (asked: { url: string; body: any; saved: number }[]) => Promise<void>, j?: ReturnType<typeof job>) { // eslint-disable-line @typescript-eslint/no-explicit-any
  const real = globalThis.fetch, asked: { url: string; body: any; saved: number }[] = []; // eslint-disable-line @typescript-eslint/no-explicit-any
  globalThis.fetch = (async (url: string, init: RequestInit = {}) => {
    const [want, body, status = 200, headers = {}] = replies.shift() || ['nothing more', {}];
    assert.ok(String(url).includes(want), `expected ${want}, got ${url}`);
    asked.push({ url: String(url), body: init.body instanceof URLSearchParams ? Object.fromEntries(init.body) : typeof init.body === 'string' ? JSON.parse(init.body) : init.body, saved: j?.saved.length ?? 0 });
    return new Response(JSON.stringify(body), { status, headers });
  }) as typeof fetch;
  try { await run(asked); assert.equal(replies.length, 0, 'every expected request was made'); } finally { globalThis.fetch = real; }
}

test('lengths are counted the way each network counts them', () => {
  assert.equal(textLength('x', 'hi https://example.com/a/very/long/link'), 26);
  assert.equal(textLength('x', '👨‍👩‍👧'), 2);
  assert.equal(textLength('x', '日本'), 4);
  assert.equal(textLength('threads', 'a🎃'), 5);
  assert.equal(problems('x', 'a'.repeat(281), []).length, 1);
  assert.equal(problems('x', 'a'.repeat(280), []).length, 0);
});

test('what a network cannot take is said before posting', () => {
  assert.match(problems('instagram', 'text', [])[0], /needs a picture/);
  assert.match(problems('facebook', 'text', [{ type: 'image' }, { type: 'video' }])[0], /cannot mix/);
  assert.match(problems('tiktok', 'text', [{ type: 'image' }], { privacy: 'SELF_ONLY' })[0], /exactly one video/);
  assert.match(problems('tiktok', 'text', [{ type: 'video' }], {})[0], /who can see/);
  assert.match(problems('tiktok', 'text', [{ type: 'video' }], { privacy: 'SELF_ONLY', commercial: true, branded: true })[0], /cannot be private/);
  assert.equal(problems('threads', 'text', [{ type: 'image' }, { type: 'video' }]).length, 0);
});

test('LinkedIn text: special characters are kept, hashtags work', () => {
  assert.equal(linkedinText('Funded (fast)! #cash_flow a_b'), 'Funded \\(fast\\)! {hashtag|\\#|cash\\_flow} a\\_b');
  assert.equal(linkedinText('see https://a.co/#top'), 'see https://a.co/\\#top');
});

test('Facebook: "sending" is saved before the post is made, and a lost answer is not a "no"', async () => {
  const j = job('facebook');
  await wire([['/9/feed', { id: '9_1' }]], async (asked) => {
    assert.deepEqual(await publish(j), { done: true, id: '9_1', link: 'https://www.facebook.com/9_1' });
    assert.equal(asked[0].saved, 1); assert.equal(j.saved[0].sending, true);
  }, j);
  await wire([['/9/feed', {}, 500]], async () => { await assert.rejects(publish(job('facebook')), (e: NetError) => e.sure === false); });
  await wire([['/9/feed', { error: { message: 'No', code: 190 } }, 400]], async () => { await assert.rejects(publish(job('facebook')), (e: NetError) => e.sure && e.auth); });
});

test('Instagram: waits for the file, then goes on with the same container', async () => {
  const j = job('instagram', [file('video')]);
  await wire([['/9/media', { id: 'c1' }], ['/c1', { status_code: 'IN_PROGRESS' }]], async (asked) => { assert.deepEqual(await publish(j), { done: false }); assert.equal(asked[0].body.media_type, 'REELS'); }, j);
  await wire([['/c1', { status_code: 'FINISHED' }], ['/9/media_publish', { id: 'm1' }], ['/m1', { permalink: 'https://ig/m1' }]], async () => { assert.deepEqual(await publish(job('instagram', [file('video')], j.saved.at(-1))), { done: true, id: 'm1', link: 'https://ig/m1' }); });
  await wire([['/c1', { status_code: 'ERROR' }]], async () => { await assert.rejects(publish(job('instagram', [file('video')], { container: 'c1' })), /refused/); });
});

test('LinkedIn: a video goes up in parts and is posted when it is ready', async () => {
  const j = job('linkedin', [file('video', 10)]);
  await wire([['videos?action=initializeUpload', { value: { video: 'urn:li:video:1', uploadToken: '', uploadInstructions: [{ uploadUrl: 'https://up/1', firstByte: 0, lastByte: 5 }, { uploadUrl: 'https://up/2', firstByte: 6, lastByte: 9 }] } }],
    ['https://up/1', {}, 200, { etag: 'e1' }], ['https://up/2', {}, 200, { etag: 'e2' }], ['videos?action=finalizeUpload', {}], ['/videos/urn', { status: 'PROCESSING' }]], async (asked) => {
    assert.deepEqual(await publish(j), { done: false });
    assert.equal(asked[1].body.length, 6); assert.equal(asked[2].body.length, 4); assert.deepEqual(asked[3].body.finalizeUploadRequest.uploadedPartIds, ['e1', 'e2']);
  }, j);
  await wire([['/videos/urn', { status: 'AVAILABLE' }], ['/rest/posts', {}, 201, { 'x-restli-id': 'urn:li:share:5' }]], async () => { assert.equal((await publish(job('linkedin', [file('video')], j.saved.at(-1))) as { id: string }).id, 'urn:li:share:5'); });
});

test('TikTok: after a lost upload answer its own status decides', async () => {
  const j = job('tiktok', [file('video')]); j.tiktok = { privacy: 'SELF_ONLY' };
  await wire([['video/init', { data: { publish_id: 'p1', upload_url: 'https://up/t' }, error: { code: 'ok' } }], ['https://up/t', {}, 502]], async (asked) => { assert.deepEqual(await publish(j), { done: false }); assert.equal(asked[0].body.post_info.disable_comment, true); }, j);
  await wire([['status/fetch', { data: { status: 'FAILED', fail_reason: 'file_format_check_failed' }, error: { code: 'ok' } }]], async () => { await assert.rejects(publish(job('tiktok', [file('video')], j.saved.at(-1))), /file format check failed/); });
});
