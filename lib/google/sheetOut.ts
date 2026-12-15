/* eslint-disable @typescript-eslint/no-explicit-any */
import 'server-only';
// Writes rows into one Google Sheets tab (replaces what is there). Needs the Sheets write scope.
export const canWriteSheets = (scopes: string[] | null | undefined) => (scopes || []).includes('https://www.googleapis.com/auth/spreadsheets');

async function call(token: string, url: string, method: string, body?: unknown) {
  for (let i = 1; ; i++) { // network hiccups: try again a few times
    let r: Response;
    try { r = await fetch(url, { method, headers: { authorization: `Bearer ${token}`, 'content-type': 'application/json' }, body: body ? JSON.stringify(body) : undefined, cache: 'no-store', signal: AbortSignal.timeout(60_000) }); }
    catch (e) { if (i >= 3) throw e; await new Promise((z) => setTimeout(z, 1000 * i)); continue; }
    const j = await r.json().catch(() => ({}));
    if (!r.ok) throw new Error(`Google Sheets said: ${j?.error?.message || r.statusText}`);
    return j;
  }
}

export async function writeTab(token: string, spreadsheetId: string, tab: string, rows: (string | number)[][]) {
  const base = `https://sheets.googleapis.com/v4/spreadsheets/${spreadsheetId}/values/${encodeURIComponent(`'${tab.replace(/'/g, "''")}'`)}`;
  await call(token, `${base}:clear`, 'POST', {});
  await call(token, `${base}?valueInputOption=RAW`, 'PUT', { values: rows });
  return rows.length - 1;
}
