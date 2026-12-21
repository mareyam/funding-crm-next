/* eslint-disable @typescript-eslint/no-explicit-any */
import { NextRequest, NextResponse } from 'next/server';

export async function POST(req: NextRequest) {
  try {
    const body = await req.json();
    const { message } = body;
    if (!message) return NextResponse.json({ ok: true });

    const type = message.type;
    const callId = message.call?.id;

    if (type === 'status-update') {
      console.log(`[VAPI webhook] call=${callId} status=${message.status}`);
    }

    if (type === 'end-of-call-report') {
      console.log(`[VAPI webhook] call ended: ${callId}, duration=${message.call?.duration}s, reason=${message.endedReason}`);
    }

    return NextResponse.json({ ok: true });
  } catch (e: any) {
    console.error('[VAPI webhook error]', e.message);
    return NextResponse.json({ ok: true });
  }
}
