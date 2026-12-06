import { NextRequest, NextResponse } from 'next/server';
import { executeAllowedTrade } from '@/lib/bloxchain/operations';
import { isWhitelistedVaultSymbol } from '@/lib/config/tokens';

export const dynamic = 'force-dynamic';
export const maxDuration = 60;

export async function POST(req: NextRequest) {
  try {
    const body = (await req.json().catch(() => ({}))) as {
      token?: unknown;
      recipient?: string;
      amount?: string;
    };
    if (body.token !== undefined && !isWhitelistedVaultSymbol(body.token)) {
      return NextResponse.json({ error: 'token must be MockUSDC, MockWETH or MockWBTC' }, { status: 400 });
    }

    const result = await executeAllowedTrade({
      token: body.token,
      recipient: body.recipient,
      amount: body.amount,
    });
    return NextResponse.json(result);
  } catch (err) {
    const message =
      err instanceof Error ? err.message : 'Failed to execute governed Bloxchain trade';
    return NextResponse.json({ error: message }, { status: 500 });
  }
}
