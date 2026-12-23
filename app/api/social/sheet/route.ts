import { memberAccess } from '@/lib/crm/serverAccess';
import { canAssign } from '@/lib/crm/access';
import { adminClient } from '@/lib/google/background';
import { google, workspaceToken, HttpError, fail } from '@/lib/google/server';

const SHEET_ID = '1vHguH5qp8odrOoasjDMn1WStfMvgN6mXR60JUMw8jYQ';

export async function GET() {
  try {
    const me = await memberAccess(), db = adminClient();
    if (!db) throw new HttpError(503, 'Server not configured.');
    const { token } = await workspaceToken(db, me.ws);
    const url = `https://sheets.googleapis.com/v4/spreadsheets/${SHEET_ID}/values/${encodeURIComponent("'Posts'!A1:H200")}?valueRenderOption=FORMATTED_VALUE`;
    const data = await google<{ values?: string[][] }>(token, url);
    const rows = data.values || [];
    if (rows.length < 2) return Response.json({ posts: [] });
    const headers = rows[0];
    const posts = rows.slice(1).map((r, i) => ({
      row: i + 2,
      date: r[0] || '',
      title: r[1] || '',
      content: r[2] || '',
      image: r[3] || '',
      status: r[4] || '',
      image2: r[5] || '',
      image3: r[6] || '',
      image4: r[7] || '',
    }));
    return Response.json({ posts });
  } catch (e) { return fail(e); }
}

export async function POST(req: Request) {
  try {
    const me = await memberAccess(), db = adminClient();
    if (!db) throw new HttpError(503, 'Server not configured.');
    if (!canAssign(me)) throw new HttpError(403, 'Your role cannot approve posts.');
    const { token } = await workspaceToken(db, me.ws);
    const body = await req.json().catch(() => ({}));
    const { row } = body;
    if (!row || typeof row !== 'number') throw new HttpError(400, 'Missing row.');
    const url = `https://sheets.googleapis.com/v4/spreadsheets/${SHEET_ID}/values/${encodeURIComponent(`'Posts'!E${row}`)}?valueInputOption=USER_ENTERED`;
    await fetch(url, {
      method: 'PUT',
      headers: { authorization: `Bearer ${token}`, 'content-type': 'application/json' },
      body: JSON.stringify({ values: [['Approved']] }),
    });
    return Response.json({ ok: true });
  } catch (e) { return fail(e); }
}
