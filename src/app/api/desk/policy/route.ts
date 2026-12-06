import { NextRequest, NextResponse } from 'next/server';
import { readDeskPolicy, writeDeskPolicy } from '@/lib/desk/policy';

export const dynamic = 'force-dynamic';
export const maxDuration = 60;

export async function GET() {
  try {
    return NextResponse.json({ policy: await readDeskPolicy() });
  } catch (err) {
    return NextResponse.json({ error: err instanceof Error ? err.message : 'Policy read failed' }, { status: 500 });
  }
}

/** DESK_OWNER writes `darwindesk.policy` on darwindesk.eth (one Sepolia tx). */
export async function POST(req: NextRequest) {
  try {
    const body = (await req.json().catch(() => ({}))) as { paused?: unknown; maxInstantTradeHbar?: unknown };
    const paused = typeof body.paused === 'boolean' ? body.paused : undefined;
    const cap = body.maxInstantTradeHbar === undefined ? undefined : Number(body.maxInstantTradeHbar);
    if (cap !== undefined && !Number.isFinite(cap)) {
      return NextResponse.json({ error: 'maxInstantTradeHbar must be a number' }, { status: 400 });
    }
    if (paused === undefined && cap === undefined) {
      return NextResponse.json({ error: 'Nothing to update' }, { status: 400 });
    }
    return NextResponse.json(await writeDeskPolicy({ paused, maxInstantTradeHbar: cap }));
  } catch (err) {
    return NextResponse.json({ error: err instanceof Error ? err.message : 'Policy write failed' }, { status: 500 });
  }
}
