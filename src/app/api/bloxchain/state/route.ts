import { NextResponse } from 'next/server';
import { getTreasuryState } from '@/lib/bloxchain/operations';

export const dynamic = 'force-dynamic';

export async function GET() {
  try {
    const state = await getTreasuryState();
    return NextResponse.json(state);
  } catch (err) {
    const message =
      err instanceof Error ? err.message : 'Failed to load Sepolia Bloxchain treasury state';
    return NextResponse.json({ error: message }, { status: 500 });
  }
}
