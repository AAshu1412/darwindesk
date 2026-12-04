import { NextRequest, NextResponse } from 'next/server';
import { executeAllowedTrade } from '@/lib/bloxchain/operations';

export const dynamic = 'force-dynamic';
export const maxDuration = 60;

export async function POST(req: NextRequest) {
  try {
    const body = (await req.json().catch(() => ({}))) as {
      recipient?: string;
      amountUsdc?: string;
    };

    const result = await executeAllowedTrade({
      recipient: body.recipient,
      amountUsdc: body.amountUsdc,
    });
    return NextResponse.json(result);
  } catch (err) {
    const message =
      err instanceof Error ? err.message : 'Failed to execute governed Bloxchain trade';
    return NextResponse.json({ error: message }, { status: 500 });
  }
}
