import { NextRequest, NextResponse } from 'next/server';
import { executeApprovedDeskTrade } from '@/lib/agents/debate';
import {
  FIXED_INSTANT_TRADE_CAP_HBAR,
  isTradableHederaSymbol,
  MIN_INSTANT_TRADE_HBAR,
} from '@/lib/config/tokens';

export const dynamic = 'force-dynamic';
export const maxDuration = 60;

export async function POST(req: NextRequest) {
  try {
    const body = (await req.json().catch(() => ({}))) as {
      roundId?: unknown;
      tokenIn?: unknown;
      tokenOut?: unknown;
      amountIn?: unknown;
      amountHbar?: unknown;
    };

    if (!isTradableHederaSymbol(body.tokenIn) || !isTradableHederaSymbol(body.tokenOut)) {
      return NextResponse.json(
        { error: 'tokenIn and tokenOut must be tradable Hedera assets (HBAR, SAUCE, USDC).' },
        { status: 400 },
      );
    }
    if (body.tokenIn === body.tokenOut) {
      return NextResponse.json({ error: 'tokenIn and tokenOut must be distinct.' }, { status: 400 });
    }

    const amountInRaw = body.amountIn === undefined ? '' : String(body.amountIn).trim();
    const numericAmountIn = Number(amountInRaw);
    if (!amountInRaw || !Number.isFinite(numericAmountIn) || numericAmountIn <= 0) {
      return NextResponse.json({ error: 'amountIn must be a positive finite number.' }, { status: 400 });
    }

    let amountHbar: number | undefined;
    if (body.amountHbar !== undefined) {
      const n = Number(body.amountHbar);
      if (!Number.isFinite(n) || n < MIN_INSTANT_TRADE_HBAR) {
        return NextResponse.json(
          { error: `Trade amount must be at least ${MIN_INSTANT_TRADE_HBAR.toFixed(2)} HBAR.` },
          { status: 400 },
        );
      }
      if (n > FIXED_INSTANT_TRADE_CAP_HBAR + 1e-9) {
        return NextResponse.json(
          {
            error: `Trade size ${n.toFixed(3)} HBAR exceeds instant trade cap (${FIXED_INSTANT_TRADE_CAP_HBAR.toFixed(2)} HBAR).`,
          },
          { status: 400 },
        );
      }
      amountHbar = n;
    }

    const outcome = await executeApprovedDeskTrade({
      roundId: typeof body.roundId === 'string' ? body.roundId : undefined,
      tokenIn: body.tokenIn,
      tokenOut: body.tokenOut,
      amountIn: amountInRaw,
      amountHbar,
    });

    if (!outcome.executed) {
      return NextResponse.json(
        { ...outcome, error: outcome.error ?? 'SaucerSwap execution failed.' },
        { status: 500 },
      );
    }

    return NextResponse.json(outcome);
  } catch (err) {
    const message = err instanceof Error ? err.message : 'SaucerSwap trade execution failed';
    return NextResponse.json({ error: message }, { status: 500 });
  }
}
