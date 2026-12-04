import { NextRequest, NextResponse } from 'next/server';
import { cancelHoldRequest } from '@/lib/bloxchain/operations';

export const dynamic = 'force-dynamic';
export const maxDuration = 60;

export async function POST(req: NextRequest) {
  try {
    const body = (await req.json().catch(() => ({}))) as {
      txId?: string | number;
    };

    if (body.txId === undefined || body.txId === null || String(body.txId).trim() === '') {
      return NextResponse.json({ error: 'Missing required field: txId' }, { status: 400 });
    }

    const result = await cancelHoldRequest({
      txId: String(body.txId).trim(),
    });
    return NextResponse.json(result);
  } catch (err) {
    const message =
      err instanceof Error ? err.message : 'Failed to cancel timelocked Bloxchain transaction';
    return NextResponse.json({ error: message }, { status: 500 });
  }
}
