import { NextRequest, NextResponse } from 'next/server';
import { type RogueTarget, runAutonomousDeskRound } from '@/lib/agents/debate';
import type { RoundScenarioMode } from '@/lib/agents/llm';
import { DEFAULT_OWNER_POLICY, ROGUE_CALLERS } from '@/lib/config/fleet';
import { isHederaAssetSymbol, isWhitelistedVaultSymbol, MIN_INSTANT_TRADE_HBAR } from '@/lib/config/tokens';

export const dynamic = 'force-dynamic';
export const maxDuration = 60;

function parseMode(value: unknown): RoundScenarioMode | null {
  return value === 'normal' || value === 'oversized-hold' || value === 'rogue-block' ? value : null;
}

export async function POST(req: NextRequest) {
  try {
    const body = (await req.json().catch(() => ({}))) as {
      asset?: unknown;
      mode?: unknown;
      amountHbar?: unknown;
      executeSwap?: unknown;
      vaultToken?: unknown;
      vaultAmount?: unknown;
      rogueTarget?: unknown;
    };

    const mode = parseMode(body.mode ?? 'normal');
    if (!mode) return NextResponse.json({ error: 'Invalid mode' }, { status: 400 });

    const asset = body.asset ?? 'HBAR';
    if (!isHederaAssetSymbol(asset)) {
      return NextResponse.json({ error: `Unsupported asset: ${String(asset)}` }, { status: 400 });
    }

    let amountHbar: number | undefined;
    if (mode === 'normal' && body.amountHbar !== undefined) {
      const n = Number(body.amountHbar);
      if (!Number.isFinite(n) || n < MIN_INSTANT_TRADE_HBAR) {
        return NextResponse.json(
          { error: `amountHbar must be at least ${MIN_INSTANT_TRADE_HBAR.toFixed(2)} HBAR` },
          { status: 400 },
        );
      }
      amountHbar = n;
    }

    const executeSwap = body.executeSwap === undefined ? true : body.executeSwap !== false;

    let vaultToken;
    let vaultAmount: string | undefined;
    if (mode === 'oversized-hold') {
      vaultToken = body.vaultToken ?? 'MockUSDC';
      if (!isWhitelistedVaultSymbol(vaultToken)) {
        return NextResponse.json({ error: 'vaultToken must be MockUSDC, MockWETH or MockWBTC' }, { status: 400 });
      }
      if (body.vaultAmount !== undefined) {
        const n = Number(body.vaultAmount);
        if (!Number.isFinite(n) || n <= 0) {
          return NextResponse.json({ error: 'vaultAmount must be a positive number' }, { status: 400 });
        }
        if (n < DEFAULT_OWNER_POLICY.vaultAutoHoldThreshold) {
          return NextResponse.json(
            {
              error: `vaultAmount ${n} is below the auto-hold threshold (${DEFAULT_OWNER_POLICY.vaultAutoHoldThreshold}); use the Tab 3 allowed meta-tx instead.`,
            },
            { status: 400 },
          );
        }
        vaultAmount = String(body.vaultAmount);
      }
    }

    let rogueTarget: RogueTarget | undefined;
    if (mode === 'rogue-block') {
      const t = body.rogueTarget ?? 'mockdai';
      if (t !== 'mockdai' && !(ROGUE_CALLERS as unknown[]).includes(t)) {
        return NextResponse.json(
          { error: `rogueTarget must be mockdai or a zero-role agent (${ROGUE_CALLERS.join(', ')})` },
          { status: 400 },
        );
      }
      rogueTarget = t as RogueTarget;
    }

    const result = await runAutonomousDeskRound({
      asset,
      mode,
      amountHbar,
      executeSwap,
      vaultToken,
      vaultAmount,
      rogueTarget,
    });
    return NextResponse.json(result);
  } catch (err) {
    const message = err instanceof Error ? err.message : 'Autonomous multi-agent round failed';
    return NextResponse.json({ error: message }, { status: 500 });
  }
}
