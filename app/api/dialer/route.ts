/* eslint-disable @typescript-eslint/no-explicit-any */
import 'server-only';
import { NextRequest, NextResponse } from 'next/server';
import { createClient } from '@/lib/supabase/server';
import { HttpError, fail } from '@/lib/google/server';

function json(d: unknown, s = 200) { return NextResponse.json(d, { status: s }); }

async function memberContext() {
  const sb = await createClient();
  const { data: { user } } = await sb.auth.getUser();
  if (!user) throw new HttpError(401, 'Please log in again.');
  const { data: m } = await sb.from('members').select('id, workspace_id, role, name').eq('user_id', user.id).eq('active', true).maybeSingle();
  if (!m) throw new HttpError(403, 'Not part of a workspace.');
  return { sb: sb as any, memberId: m.id as string, ws: m.workspace_id as string };
}

export async function GET() {
  try {
    const { sb, ws } = await memberContext();

    const [sessions, lists, calls, dnc, deals, leads, members] = await Promise.all([
      sb.from('dialer_sessions').select('*').eq('workspace_id', ws).order('created_at', { ascending: false }).limit(50),
      sb.from('dialer_lists').select('*').eq('workspace_id', ws).eq('status', 'active').order('created_at', { ascending: false }),
      sb.from('calls').select('*').eq('workspace_id', ws).order('called_at', { ascending: false }).limit(200),
      sb.from('do_not_call').select('phone').eq('workspace_id', ws),
      sb.from('deals').select('id, code, business, contact_name, contact_phone, contact_email, stage, state, industry, source, amount, owner_id, agent_name, created_at').eq('workspace_id', ws).limit(5000),
      sb.from('leads').select('id, code, name, business, phone, email, city, state, source, amount, status, owner_id, created_at, industry').eq('workspace_id', ws).limit(5000),
      sb.from('members').select('id, name, role, color').eq('workspace_id', ws).eq('active', true),
    ]);

    const dncSet = new Set((dnc.data || []).map((x: any) => digits(x.phone)));

    const callableDeals = (deals.data || []).filter((d: any) => d.contact_phone && !dncSet.has(digits(d.contact_phone)));
    const callableLeads = (leads.data || []).filter((l: any) => l.phone && !dncSet.has(digits(l.phone)));

    const callHistory = (calls.data || []).map((c: any) => ({
      id: c.id, code: c.code, phone: c.phone, name: c.name, outcome: c.outcome,
      duration: c.duration_sec, notes: c.notes, calledAt: c.called_at,
      dealId: c.deal_id, sessionId: c.session_id, qualification: c.qualification,
    }));

    const totalCalls = callHistory.length;
    const connected = callHistory.filter((c: any) => !['no_answer', 'voicemail', 'busy', 'wrong_number'].includes(c.outcome)).length;

    return json({
      sessions: sessions.data || [],
      lists: lists.data || [],
      calls: callHistory,
      deals: callableDeals,
      leads: callableLeads,
      dnc: (dnc.data || []).map((x: any) => x.phone),
      members: members.data || [],
      stats: { totalCalls, connected, connectionRate: totalCalls ? Math.round(connected / totalCalls * 100) : 0, dncCount: dncSet.size },
    });
  } catch (e: any) { return json({ error: e.message }, 500); }
}

export async function POST(req: NextRequest) {
  try {
    const { sb, ws, memberId } = await memberContext();
    const body = await req.json();
    const { action } = body;

    if (action === 'start_session') {
      const code = `ses_${Date.now().toString(36)}`;
      const { data, error } = await sb.from('dialer_sessions').insert({
        workspace_id: ws, code, name: body.name || 'Calling Session', mode: body.mode || 'power',
        lines: Math.min(body.lines || 1, 5), list_id: body.listId || null, started_by: memberId, status: 'active',
      }).select().single();
      if (error) return json({ error: error.message }, 400);
      return json({ ok: true, session: data });
    }

    if (action === 'update_session') {
      const { error } = await sb.from('dialer_sessions').update({
        status: body.status, ended_at: body.status === 'stopped' || body.status === 'completed' ? new Date().toISOString() : null,
        calls_made: body.callsMade, calls_connected: body.callsConnected, callbacks: body.callbacks,
      }).eq('id', body.sessionId);
      if (error) return json({ error: error.message }, 400);
      return json({ ok: true });
    }

    if (action === 'log_call') {
      const code = `call_${Date.now().toString(36)}`;
      const { data, error } = await sb.from('calls').insert({
        workspace_id: ws, code, deal_id: body.dealId || null, phone: body.phone, name: body.name || '',
        outcome: body.outcome, duration_sec: body.duration || 0, notes: body.notes || '',
        called_at: new Date().toISOString(), by_member: memberId, session_id: body.sessionId || null,
        list_item_id: body.listItemId || null, qualification: body.qualification || null,
        extra: { by: memberId },
      }).select().single();
      if (error) return json({ error: error.message }, 400);

      if (body.listItemId) {
        await sb.from('dialer_list_items').update({
          status: body.outcome === 'callback' ? 'callback' : 'completed',
          last_outcome: body.outcome, last_called_at: new Date().toISOString(),
          attempts: sb.rpc ? undefined : 1, notes: body.notes || '',
          callback_at: body.callbackAt || null,
        }).eq('id', body.listItemId);
      }

      return json({ ok: true, call: data });
    }

    if (action === 'create_list') {
      const code = `lst_${Date.now().toString(36)}`;
      const { data, error } = await sb.from('dialer_lists').insert({
        workspace_id: ws, code, name: body.name, description: body.description || '',
        filters: body.filters || {}, assigned_to: body.assignedTo || null, created_by: memberId,
      }).select().single();
      if (error) return json({ error: error.message }, 400);

      if (body.items?.length) {
        const items = body.items.map((it: any, i: number) => ({
          list_id: data.id, workspace_id: ws, deal_id: it.dealId || null, lead_id: it.leadId || null,
          phone: it.phone, name: it.name || '', business: it.business || '', position: i,
        }));
        await sb.from('dialer_list_items').insert(items);
      }
      return json({ ok: true, list: data });
    }

    if (action === 'get_list_items') {
      const { data } = await sb.from('dialer_list_items').select('*').eq('list_id', body.listId).order('position');
      return json({ items: data || [] });
    }

    if (action === 'add_dnc') {
      const phone = digits(body.phone);
      if (!phone) return json({ error: 'Invalid phone' }, 400);
      await sb.from('do_not_call').upsert({ workspace_id: ws, phone }, { onConflict: 'workspace_id,phone', ignoreDuplicates: true });
      return json({ ok: true });
    }

    if (action === 'import_csv') {
      const rows: any[] = body.rows || [];
      const dnc = new Set((await sb.from('do_not_call').select('phone').eq('workspace_id', ws)).data?.map((x: any) => digits(x.phone)) || []);
      const existingPhones = new Set([
        ...(await sb.from('deals').select('contact_phone').eq('workspace_id', ws)).data?.map((d: any) => digits(d.contact_phone)) || [],
        ...(await sb.from('leads').select('phone').eq('workspace_id', ws)).data?.map((l: any) => digits(l.phone)) || [],
      ]);

      const results = rows.map((r: any) => {
        const phone = digits(r.phone || r.Phone || r.PHONE || '');
        const name = r.name || r.Name || r.NAME || r.contact_name || '';
        const business = r.business || r.Business || r.BUSINESS || r.company || '';
        if (!phone || phone.length < 10) return { ...r, status: 'invalid', reason: 'Invalid phone number' };
        if (dnc.has(phone)) return { ...r, phone, name, business, status: 'dnc', reason: 'On Do Not Call list' };
        if (existingPhones.has(phone)) return { ...r, phone, name, business, status: 'existing', reason: 'Already in CRM' };
        return { ...r, phone, name, business, status: 'new', reason: '' };
      });

      return json({
        total: results.length,
        valid: results.filter((r: any) => r.status === 'new').length,
        existing: results.filter((r: any) => r.status === 'existing').length,
        invalid: results.filter((r: any) => r.status === 'invalid').length,
        dnc: results.filter((r: any) => r.status === 'dnc').length,
        rows: results,
      });
    }

    return json({ error: `Unknown action: ${action}` }, 400);
  } catch (e: any) { return json({ error: e.message }, 500); }
}

function digits(s: string) { return String(s || '').replace(/\D/g, '').replace(/^1(?=\d{10}$)/, ''); }
