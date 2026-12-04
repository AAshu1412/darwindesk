import { NextRequest, NextResponse } from 'next/server';
import { runAutonomousDeskRound } from '@/lib/agents/debate';
import type { RoundScenarioMode } from '@/lib/agents/llm';
import type { SupportedMarketAsset } from '@/lib/hedera/market-data';

export const dynamic = 'force-dynamic';
export const maxDuration = 60;

type AgentKey = 'macro' | 'momentum' | 'contrarian' | 'risk';

function parseAsset(value: unknown): SupportedMarketAsset {
  if (value === 'ETH' || value === 'BTC' || value === 'HBAR') {
    return value;
  }
  return 'HBAR';
}

function parseMode(value: unknown): RoundScenarioMode {
  if (value === 'oversized-hold' || value === 'rogue-block' || value === 'normal') {
    return value;
  }
  return 'normal';
}

function parseBackedAgent(value: unknown): AgentKey | undefined {
  if (
    value === 'macro' ||
    value === 'momentum' ||
    value === 'contrarian' ||
    value === 'risk'
  ) {
    return value;
  }
  return undefined;
}

export async function POST(req: NextRequest) {
  try {
    const body = (await req.json().catch(() => ({}))) as {
      asset?: unknown;
      mode?: unknown;
      backedAgent?: unknown;
    };

    const result = await runAutonomousDeskRound({
      asset: parseAsset(body.asset),
      mode: parseMode(body.mode),
      backedAgent: parseBackedAgent(body.backedAgent),
    });

    return NextResponse.json(result);
  } catch (err) {
    const message =
      err instanceof Error ? err.message : 'Autonomous multi-agent round failed';
    return NextResponse.json({ error: message }, { status: 500 });
  }
}
