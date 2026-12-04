import { NextResponse } from 'next/server';
import { loadLiveFleetSnapshot } from '@/lib/ens/fleet';

export const dynamic = 'force-dynamic';

export async function GET() {
  try {
    const snapshot = await loadLiveFleetSnapshot();
    return NextResponse.json(snapshot);
  } catch (err) {
    const message = err instanceof Error ? err.message : 'Failed to load Sepolia ENSv2 fleet';
    return NextResponse.json({ error: message }, { status: 500 });
  }
}
