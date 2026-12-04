import { NextResponse } from 'next/server';
import { executeAllowedSignalUpdate } from '@/lib/ens/fleet';

export const dynamic = 'force-dynamic';
export const maxDuration = 60;

export async function POST(req: Request) {
  try {
    const body = (await req.json()) as { label?: string; signalText?: string };
    const label = body.label?.trim().toLowerCase();
    if (!label) {
      return NextResponse.json({ error: 'Missing agent label' }, { status: 400 });
    }
    const result = await executeAllowedSignalUpdate({
      label,
      signalText: body.signalText,
    });
    return NextResponse.json(result);
  } catch (err) {
    const message = err instanceof Error ? err.message : 'Signal update failed';
    return NextResponse.json({ error: message }, { status: 500 });
  }
}
