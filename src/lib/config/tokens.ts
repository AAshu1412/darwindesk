/**
 * Single source of truth for Hedera market assets and Sepolia Bloxchain vault tokens.
 */
import { Address, formatUnits, isAddress } from 'viem';
import { SEPOLIA_ENSV2_ADDRESSES } from '../ens/addresses';
import { createHederaPublicClient } from '../hedera/accounts';
import { SAUCERSWAP_TESTNET } from '../hedera/config';
import { SAUCERSWAP_V1_ROUTER_ABI } from '../hedera/defi';

export type HederaAssetSymbol = 'HBAR' | 'SAUCE' | 'USDC' | 'ETH' | 'BTC';

export interface HederaAsset {
  symbol: HederaAssetSymbol;
  decimals: number;
  tokenId?: string;
  evm?: Address;
  tradableOnTestnet: boolean;
  analysisOnly?: boolean;
  notice?: string;
}

const ANALYSIS_ONLY_NOTICE =
  'Analysis only: no liquid SaucerSwap testnet pool. The desk reads its price and news; execution stays on HBAR/SAUCE.';

export const HEDERA_ASSETS: Record<HederaAssetSymbol, HederaAsset> = {
  // HBAR routes through WHBAR on SaucerSwap.
  HBAR: {
    symbol: 'HBAR',
    decimals: SAUCERSWAP_TESTNET.whbarDecimals,
    tokenId: SAUCERSWAP_TESTNET.whbarTokenId,
    evm: SAUCERSWAP_TESTNET.whbarTokenEvm,
    tradableOnTestnet: true,
  },
  SAUCE: {
    symbol: 'SAUCE',
    decimals: SAUCERSWAP_TESTNET.sauceDecimals,
    tokenId: SAUCERSWAP_TESTNET.sauceTokenId,
    evm: SAUCERSWAP_TESTNET.sauceTokenEvm,
    tradableOnTestnet: true,
  },
  // shortcut: stays false until `pnpm migrate:v2` prints a verified live V1 pool; flip it then.
  USDC: {
    symbol: 'USDC',
    decimals: 6,
    tokenId: '0.0.429274',
    evm: '0x0000000000000000000000000000000000068cda',
    tradableOnTestnet: false,
  },
  ETH: { symbol: 'ETH', decimals: 18, tradableOnTestnet: false, analysisOnly: true, notice: ANALYSIS_ONLY_NOTICE },
  BTC: { symbol: 'BTC', decimals: 8, tradableOnTestnet: false, analysisOnly: true, notice: ANALYSIS_ONLY_NOTICE },
};

/** xSAUCE: probed only when USDC has no V1 pool. */
export const XSAUCE_TOKEN = {
  tokenId: '0.0.1418651',
  evm: '0x000000000000000000000000000000000015a59b' as Address,
  decimals: 6,
};

export type VaultTokenSymbol = 'MockUSDC' | 'MockWETH' | 'MockWBTC' | 'MockDAI';

export interface VaultToken {
  symbol: VaultTokenSymbol;
  address: Address | undefined;
  decimals: number;
  whitelisted: boolean;
}

function envAddress(name: string): Address | undefined {
  const raw = process.env[name]?.trim();
  return raw && isAddress(raw) ? raw : undefined;
}

/** Read lazily so scripts that write new addresses to process.env see them. */
export function getSepoliaVaultTokens(): Record<VaultTokenSymbol, VaultToken> {
  return {
    MockUSDC: { symbol: 'MockUSDC', address: SEPOLIA_ENSV2_ADDRESSES.MockUSDC, decimals: 6, whitelisted: true },
    MockWETH: {
      symbol: 'MockWETH',
      address: envAddress('BLOXCHAIN_MOCK_WETH_ADDRESS'),
      decimals: 18,
      whitelisted: true,
    },
    MockWBTC: {
      symbol: 'MockWBTC',
      address: envAddress('BLOXCHAIN_MOCK_WBTC_ADDRESS'),
      decimals: 8,
      whitelisted: true,
    },
    // Never whitelisted: kept only for TargetNotWhitelisted revert proofs.
    MockDAI: { symbol: 'MockDAI', address: SEPOLIA_ENSV2_ADDRESSES.MockDAI, decimals: 18, whitelisted: false },
  };
}

export function getTokenDecimals(symbol: HederaAssetSymbol | VaultTokenSymbol): number {
  if (symbol in HEDERA_ASSETS) return HEDERA_ASSETS[symbol as HederaAssetSymbol].decimals;
  return getSepoliaVaultTokens()[symbol as VaultTokenSymbol].decimals;
}

export function formatTokenAmount(raw: bigint, decimals: number): string {
  return formatUnits(raw, decimals);
}

export function getTradableHederaTokens(): HederaAsset[] {
  return Object.values(HEDERA_ASSETS).filter((a) => a.tradableOnTestnet);
}

/** Whitelisted vault tokens that have a configured address. */
export function getWhitelistedVaultTokens(): Array<VaultToken & { address: Address }> {
  return Object.values(getSepoliaVaultTokens()).filter(
    (t): t is VaultToken & { address: Address } => t.whitelisted && Boolean(t.address),
  );
}

export interface SaucerSwapPathQuote {
  path: Address[];
  amountOutRaw: bigint;
}

/**
 * Quotes direct [A, B] and 2-hop [A, WHBAR, B] / [A, SAUCE, B] on SaucerSwap V1 (0.0.19264)
 * and returns the best path, or null when no pool exists.
 */
export async function discoverBestSaucerSwapPath(
  tokenIn: Address,
  tokenOut: Address,
  amountIn: bigint,
): Promise<SaucerSwapPathQuote | null> {
  const client = createHederaPublicClient();
  const same = (a: Address, b: Address) => a.toLowerCase() === b.toLowerCase();
  const hops = [SAUCERSWAP_TESTNET.whbarTokenEvm, SAUCERSWAP_TESTNET.sauceTokenEvm].filter(
    (h) => !same(h, tokenIn) && !same(h, tokenOut),
  );
  const candidates: Address[][] = [[tokenIn, tokenOut], ...hops.map((h) => [tokenIn, h, tokenOut])];

  let best: SaucerSwapPathQuote | null = null;
  for (const path of candidates) {
    try {
      const amounts = await client.readContract({
        address: SAUCERSWAP_TESTNET.v1RouterEvm,
        abi: SAUCERSWAP_V1_ROUTER_ABI,
        functionName: 'getAmountsOut',
        args: [amountIn, path],
      });
      const out = amounts[amounts.length - 1] ?? 0n;
      if (out > 0n && (!best || out > best.amountOutRaw)) best = { path, amountOutRaw: out };
    } catch {
      // No pair for this path on V1.
    }
  }
  return best;
}
