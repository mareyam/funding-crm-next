/* eslint-disable @typescript-eslint/no-explicit-any */
import 'server-only';
import { NextRequest, NextResponse } from 'next/server';
import { createClient } from '@/lib/supabase/server';
import { canWrite } from '@/lib/crm/access';
import { HttpError } from '@/lib/google/server';

const VAPI_BASE = 'https://api.vapi.ai';
const VAPI_KEY = process.env.VAPI_PRIVATE_KEY || '';
const VAPI_ASSISTANT_ID = process.env.VAPI_ASSISTANT_ID || '';
const VAPI_PHONE_ID = process.env.VAPI_PHONE_ID || '';

function json(d: unknown, s = 200) { return NextResponse.json(d, { status: s }); }

async function memberContext() {
  const sb = await createClient();
  const { data: { user } } = await sb.auth.getUser();
  if (!user) throw new HttpError(401, 'Please log in again.');
  const { data: m } = await sb.from('members').select('id, workspace_id, role, name, access' as 'id, workspace_id, role, name').eq('user_id', user.id).eq('active', true).maybeSingle();
  if (!m) throw new HttpError(403, 'Not part of a workspace.');
  if (!canWrite(m as { access?: string })) throw new HttpError(403, 'Your role is read only.');
  return { sb: sb as any, memberId: m.id as string, ws: m.workspace_id as string };
}

async function vapiRequest(path: string, method = 'GET', body?: any) {
  const opts: RequestInit = {
    method,
    headers: { Authorization: `Bearer ${VAPI_KEY}`, 'Content-Type': 'application/json' },
  };
  if (body) opts.body = JSON.stringify(body);
  const r = await fetch(`${VAPI_BASE}${path}`, opts);
  const data = await r.json().catch(() => ({}));
  if (!r.ok) throw new Error(data?.message || data?.error || `VAPI error ${r.status}`);
  return data;
}

export async function POST(req: NextRequest) {
  try {
    await memberContext();
    const body = await req.json();
    const { action } = body;

    if (action === 'check_calling_hours') {
      const now = new Date(new Date().toLocaleString('en-US', { timeZone: 'America/New_York' }));
      const day = now.getDay();
      const hhmm = `${String(now.getHours()).padStart(2, '0')}:${String(now.getMinutes()).padStart(2, '0')}`;
      let start = '09:00', end = '17:00';
      if (VAPI_KEY && VAPI_ASSISTANT_ID) {
        try {
          const asst = await vapiRequest(`/assistant/${VAPI_ASSISTANT_ID}`);
          if (asst.metadata?.callingStartTime) start = asst.metadata.callingStartTime;
          if (asst.metadata?.callingEndTime) end = asst.metadata.callingEndTime;
        } catch { /* use defaults */ }
      }
      const isWeekday = day >= 1 && day <= 5;
      const inWindow = hhmm >= start && hhmm < end;
      const allowed = isWeekday && inWindow;
      return json({ allowed, currentTime: hhmm, day, start, end, isWeekday, inWindow });
    }

    if (action === 'make_call') {
      if (!VAPI_KEY) return json({ error: 'VAPI not configured — missing VAPI_PRIVATE_KEY' }, 500);

      // Enforce calling hours: Mon-Fri, within configured EST window
      const now = new Date(new Date().toLocaleString('en-US', { timeZone: 'America/New_York' }));
      const day = now.getDay();
      const hhmm = `${String(now.getHours()).padStart(2, '0')}:${String(now.getMinutes()).padStart(2, '0')}`;
      let start = '09:00', end = '17:00';
      try {
        const asst = await vapiRequest(`/assistant/${VAPI_ASSISTANT_ID}`);
        if (asst.metadata?.callingStartTime) start = asst.metadata.callingStartTime;
        if (asst.metadata?.callingEndTime) end = asst.metadata.callingEndTime;
      } catch { /* use defaults */ }
      if (day === 0 || day === 6) return json({ error: 'Calling is only allowed Monday–Friday (EST)' }, 403);
      if (hhmm < start || hhmm >= end) return json({ error: `Calling is only allowed ${start}–${end} EST` }, 403);

      const phone = String(body.phone || '').replace(/\D/g, '');
      if (phone.length < 10) return json({ error: 'Invalid phone number' }, 400);
      const e164 = phone.length === 10 ? `+1${phone}` : phone.startsWith('1') && phone.length === 11 ? `+${phone}` : `+${phone}`;

      const payload: any = {
        assistantId: VAPI_ASSISTANT_ID,
        phoneNumberId: VAPI_PHONE_ID,
        customer: { number: e164 },
      };
      if (body.name) {
        payload.assistantOverrides = {
          variableValues: { customerName: body.name, businessName: body.business || '' },
        };
      }

      const result = await vapiRequest('/call/phone', 'POST', payload);
      return json({ ok: true, callId: result.id, status: result.status });
    }

    if (action === 'get_call') {
      if (!VAPI_KEY) return json({ error: 'VAPI not configured' }, 500);
      const result = await vapiRequest(`/call/${body.callId}`);
      return json({
        id: result.id,
        status: result.status,
        duration: result.duration,
        endedReason: result.endedReason,
        startedAt: result.startedAt,
        endedAt: result.endedAt,
        transcript: result.transcript,
        summary: result.summary,
        cost: result.cost,
      });
    }

    if (action === 'end_call') {
      if (!VAPI_KEY) return json({ error: 'VAPI not configured' }, 500);
      try {
        await vapiRequest(`/call/${body.callId}`, 'PATCH', { status: 'ended' });
      } catch { /* call may already be ended */ }
      return json({ ok: true });
    }

    if (action === 'list_calls') {
      if (!VAPI_KEY) return json({ error: 'VAPI not configured' }, 500);
      const result = await vapiRequest('/call?limit=50');
      return json({ calls: result });
    }

    if (action === 'list_assistants') {
      if (!VAPI_KEY) return json({ error: 'VAPI not configured' }, 500);
      const result = await vapiRequest('/assistant?limit=20');
      return json({ assistants: result });
    }

    if (action === 'get_assistant') {
      if (!VAPI_KEY) return json({ error: 'VAPI not configured' }, 500);
      const result = await vapiRequest(`/assistant/${body.assistantId}`);
      return json(result);
    }

    if (action === 'list_numbers') {
      if (!VAPI_KEY) return json({ error: 'VAPI not configured' }, 500);
      const result = await vapiRequest('/phone-number?limit=20');
      return json({ numbers: result });
    }

    if (action === 'update_assistant') {
      if (!VAPI_KEY) return json({ error: 'VAPI not configured' }, 500);
      const id = body.assistantId || VAPI_ASSISTANT_ID;
      if (!id) return json({ error: 'No assistant ID' }, 400);
      const patch: any = {};
      if (body.firstMessage !== undefined) patch.firstMessage = body.firstMessage;
      if (body.systemPrompt !== undefined) {
        patch.model = { ...(body.currentModel || {}), messages: [{ role: 'system', content: body.systemPrompt }] };
      }
      if (body.metadata !== undefined) patch.metadata = body.metadata;
      const result = await vapiRequest(`/assistant/${id}`, 'PATCH', patch);
      return json({ ok: true, name: result.name, updatedAt: result.updatedAt, metadata: result.metadata });
    }

    return json({ error: `Unknown action: ${action}` }, 400);
  } catch (e: any) { return json({ error: e.message }, e.status || 500); }
}
