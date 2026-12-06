import { NextRequest, NextResponse } from 'next/server';
import { runAutonomousRiskWatcher } from '@/lib/bloxchain/risk-watch';

export const dynamic = 'force-dynamic';
export const maxDuration = 60;

function isAuthorizedCron(req: NextRequest): boolean {
  const secret = process.env.CRON_SECRET?.trim();
  if (!secret) return false;
  const auth = req.headers.get('authorization')?.trim();
  return auth === `Bearer ${secret}`;
}

export async function GET(req: NextRequest) {
  if (!isAuthorizedCron(req)) {
    return NextResponse.json(
      { error: 'Unauthorized: missing or invalid Bearer CRON_SECRET' },
      { status: 401 },
    );
  }
  try {
    const result = await runAutonomousRiskWatcher();
    return NextResponse.json(result);
  } catch (err) {
    const message = err instanceof Error ? err.message : 'Risk watch execution failed';
    return NextResponse.json({ error: message }, { status: 500 });
  }
}

export async function POST() {
  try {
    const result = await runAutonomousRiskWatcher();
    return NextResponse.json(result);
  } catch (err) {
    const message = err instanceof Error ? err.message : 'Risk watch execution failed';
    return NextResponse.json({ error: message }, { status: 500 });
  }
}
