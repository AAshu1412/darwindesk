import { NextRequest, NextResponse } from 'next/server';
import {
  type RejectionDemoMode,
  simulateAndProveRejectedAction,
} from '@/lib/bloxchain/operations';

export const dynamic = 'force-dynamic';
export const maxDuration = 60;

export async function POST(req: NextRequest) {
  try {
    const body = (await req.json().catch(() => ({}))) as {
      mode?: RejectionDemoMode;
      amountUsdc?: string;
      broadcast?: boolean;
    };

    const mode: RejectionDemoMode =
      body.mode === 'unauthorized-caller' ? 'unauthorized-caller' : 'rogue-target';

    const result = await simulateAndProveRejectedAction({
      mode,
      amountUsdc: body.amountUsdc,
      broadcast: body.broadcast ?? true,
    });
    return NextResponse.json(result);
  } catch (err) {
    const message =
      err instanceof Error ? err.message : 'Failed to run Bloxchain guardrail rejection check';
    return NextResponse.json({ error: message }, { status: 500 });
  }
}
