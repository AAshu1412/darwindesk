import { NextRequest, NextResponse } from 'next/server';
import {
  type RejectionDemoMode,
  simulateAndProveRejectedAction,
} from '@/lib/bloxchain/operations';
import { ROGUE_CALLERS, type FleetAgentId } from '@/lib/config/fleet';

export const dynamic = 'force-dynamic';
export const maxDuration = 60;

export async function POST(req: NextRequest) {
  try {
    const body = (await req.json().catch(() => ({}))) as {
      mode?: RejectionDemoMode;
      caller?: string;
      amount?: string;
      broadcast?: boolean;
    };
    const caller = (ROGUE_CALLERS as string[]).includes(body.caller ?? '')
      ? (body.caller as FleetAgentId)
      : 'contrarian';

    const mode: RejectionDemoMode =
      body.mode === 'unauthorized-caller' ? 'unauthorized-caller' : 'rogue-target';

    const result = await simulateAndProveRejectedAction({
      mode,
      caller,
      amount: body.amount,
      broadcast: body.broadcast ?? true,
    });
    return NextResponse.json(result);
  } catch (err) {
    const message =
      err instanceof Error ? err.message : 'Failed to run Bloxchain guardrail rejection check';
    return NextResponse.json({ error: message }, { status: 500 });
  }
}
