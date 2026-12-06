/**
 * Pure round planning + honest trade decisions (no I/O). Unit-tested.
 * Scenario 1 never touches the Sepolia vault; Scenario 2 never swaps; Scenario 3 only proves a revert.
 */
import type { DeskPolicy } from '../config/fleet';
import {
  HEDERA_ASSETS,
  type HederaAssetSymbol,
  type TradableHederaSymbol,
} from '../config/tokens';
import type { RoundScenarioMode } from './llm';

export interface RoundPlan {
  mode: RoundScenarioMode;
  analysisOnly: boolean;
  swap: boolean;
  vaultHold: boolean;
  rejectProof: boolean;
}

export function planRound(mode: RoundScenarioMode, asset: HederaAssetSymbol): RoundPlan {
  const analysisOnly = Boolean(HEDERA_ASSETS[asset]?.analysisOnly);
  return {
    mode,
    analysisOnly: mode === 'normal' && analysisOnly,
    swap: mode === 'normal' && HEDERA_ASSETS[asset].tradableOnTestnet,
    vaultHold: mode === 'oversized-hold',
    rejectProof: mode === 'rogue-block',
  };
}

export type TradeDecisionCode =
  | 'EXECUTE'
  | 'HOLD_CONSENSUS'
  | 'HOLD_NO_INVENTORY'
  | 'ESCALATED_OVER_CAP'
  | 'ANALYSIS_ONLY'
  | 'SKIPPED_BY_USER';

export interface TradeDecision {
  code: TradeDecisionCode;
  reason: string;
  tokenIn?: TradableHederaSymbol;
  tokenOut?: TradableHederaSymbol;
  /** Human amount of tokenIn (fixed decimals, never NaN). */
  amountIn?: string;
}

/**
 * BUY <asset> spends the asset's quote token; SELL <asset> spends the asset itself.
 * Never converts SELL into BUY: without inventory the round halts with HOLD_NO_INVENTORY.
 */
export function decideTrade(params: {
  asset: HederaAssetSymbol;
  direction: 'BUY' | 'SELL' | 'HOLD';
  notionalHbar: number;
  policy: Pick<DeskPolicy, 'maxInstantTradeHbar'>;
  /** Spendable balances of USER_WALLET (HBAR already net of gas reserve). */
  inventory: Partial<Record<TradableHederaSymbol, number>>;
  pricesUsd: Partial<Record<TradableHederaSymbol, number>>;
}): TradeDecision {
  const { asset, direction, notionalHbar, policy, inventory, pricesUsd } = params;
  const meta = HEDERA_ASSETS[asset];

  if (meta.analysisOnly || !meta.tradableOnTestnet || !meta.quoteSymbol) {
    return {
      code: 'ANALYSIS_ONLY',
      reason: `${asset} is analysis-only on Hedera Testnet: no liquid pool, zero DEX swap executed.`,
    };
  }
  if (notionalHbar > policy.maxInstantTradeHbar + 1e-9) {
    return {
      code: 'ESCALATED_OVER_CAP',
      reason: `Trade size ${notionalHbar.toFixed(3)} HBAR exceeds instant trade cap ${policy.maxInstantTradeHbar.toFixed(2)} HBAR: escalate to a Bloxchain vault hold.`,
    };
  }
  if (direction === 'HOLD') {
    return { code: 'HOLD_CONSENSUS', reason: `Consensus is HOLD on ${asset}: no swap executed.` };
  }
  if (!(notionalHbar > 0)) {
    return { code: 'HOLD_CONSENSUS', reason: `Consensus size is 0 HBAR: no swap executed.` };
  }

  const tokenIn: TradableHederaSymbol = direction === 'BUY' ? meta.quoteSymbol : (asset as TradableHederaSymbol);
  const tokenOut: TradableHederaSymbol = direction === 'BUY' ? (asset as TradableHederaSymbol) : meta.quoteSymbol;
  const hbarUsd = pricesUsd.HBAR ?? 0;
  const inUsd = tokenIn === 'HBAR' ? hbarUsd : (pricesUsd[tokenIn] ?? 0);
  if (!(hbarUsd > 0) || !(inUsd > 0)) {
    return { code: 'HOLD_CONSENSUS', reason: `Missing live ${tokenIn} price: no swap executed.` };
  }

  const decimals = Math.min(HEDERA_ASSETS[tokenIn].decimals, 6);
  const amountNum = tokenIn === 'HBAR' ? notionalHbar : (notionalHbar * hbarUsd) / inUsd;
  const amountIn = amountNum.toFixed(decimals);
  const held = inventory[tokenIn] ?? 0;

  if (!(Number(amountIn) > 0) || held < Number(amountIn)) {
    const heldText = held > 0 ? held.toFixed(decimals).replace(/\.?0+$/, '') : '0';
    return {
      code: 'HOLD_NO_INVENTORY',
      reason:
        direction === 'SELL'
          ? `SELL consensus halted: USER_WALLET holds ${heldText} ${tokenIn}`
          : `BUY consensus halted: USER_WALLET holds ${heldText} ${tokenIn}, needs ${amountIn} ${tokenIn}`,
      tokenIn,
      tokenOut,
      amountIn,
    };
  }

  return {
    code: 'EXECUTE',
    reason: `${direction} ${asset}: swap ${amountIn} ${tokenIn} -> ${tokenOut} on SaucerSwap V1.`,
    tokenIn,
    tokenOut,
    amountIn,
  };
}
