import { NextRequest, NextResponse } from 'next/server';
import { submitHoldRequest } from '@/lib/bloxchain/operations';

export const dynamic = 'force-dynamic';
export const maxDuration = 60;

export async function POST(req: NextRequest) {
  try {
    const body = (await req.json().catch(() => ({}))) as {
      recipient?: string;
      amountUsdc?: string;
    };

    const result = await submitHoldRequest({
      recipient: body.recipient,
      amountUsdc: body.amountUsdc,
    });
    return NextResponse.json(result);
  } catch (err) {
    const message =
      err instanceof Error ? err.message : 'Failed to submit timelocked Bloxchain hold request';
    return NextResponse.json({ error: message }, { status: 500 });
  }
}
