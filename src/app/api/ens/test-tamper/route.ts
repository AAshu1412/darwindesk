import { NextResponse } from 'next/server';
import { simulateTamperAttack } from '@/lib/ens/fleet';

export const dynamic = 'force-dynamic';
export const maxDuration = 60;

export async function POST(req: Request) {
  try {
    const body = (await req.json()) as {
      attackerLabel?: string;
      targetLabel?: string;
      key?: string;
      value?: string;
    };
    const attackerLabel = body.attackerLabel?.trim().toLowerCase() || 'regime';
    const targetLabel = body.targetLabel?.trim().toLowerCase() || 'contrarian';

    const result = await simulateTamperAttack({
      attackerLabel,
      targetLabel,
      key: body.key,
      value: body.value,
    });
    return NextResponse.json(result);
  } catch (err) {
    const message = err instanceof Error ? err.message : 'Tamper simulation failed';
    return NextResponse.json({ error: message }, { status: 500 });
  }
}
