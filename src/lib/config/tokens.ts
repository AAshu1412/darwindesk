/**
 * Single source of truth for Hedera market assets and Sepolia Bloxchain vault tokens.
 * Pure data + helpers only (no SDK imports) so client components can import it.
 */
import { type Address, formatUnits, isAddress } from 'viem';
import { SEPOLIA_ENSV2_ADDRESSES } from '../ens/addresses';
import { SAUCERSWAP_TESTNET } from '../hedera/config';

export const MIN_INSTANT_TRADE_HBAR = 0.01;
export const FIXED_INSTANT_TRADE_CAP_HBAR = 0.15;

export const HEDERA_ASSET_SYMBOLS = ['HBAR', 'SAUCE', 'USDC', 'ETH', 'BTC'] as const;
export type HederaAssetSymbol = (typeof HEDERA_ASSET_SYMBOLS)[number];
export type TradableHederaSymbol = 'HBAR' | 'SAUCE' | 'USDC';

export interface HederaAsset {
  symbol: HederaAssetSymbol;
  decimals: number;
  tokenId?: string;
  evm?: Address;
  tradableOnTestnet: boolean;
  /** Token spent on BUY (and received on SELL) for tradable assets. */
  quoteSymbol?: TradableHederaSymbol;
  analysisOnly?: boolean;
  notice?: string;
  coingeckoId: string;
  binanceSymbol?: string;
}

export const ANALYSIS_ONLY_NOTICE =
  'Analysis & Debate Only on Testnet — Hedera Testnet has no liquid WETH/WBTC pool. Agents will buy live ETH/BTC intel via x402, debate, update ENSv2 signal & PnL, and log to HCS with zero DEX swap executed.';

export const HEDERA_ASSETS: Record<HederaAssetSymbol, HederaAsset> = {
  // HBAR routes through WHBAR on SaucerSwap.
  HBAR: {
    symbol: 'HBAR',
    decimals: SAUCERSWAP_TESTNET.whbarDecimals,
    tokenId: SAUCERSWAP_TESTNET.whbarTokenId,
    evm: SAUCERSWAP_TESTNET.whbarTokenEvm,
    tradableOnTestnet: true,
    quoteSymbol: 'SAUCE',
    coingeckoId: 'hedera-hashgraph',
    binanceSymbol: 'HBARUSDT',
  },
  SAUCE: {
    symbol: 'SAUCE',
    decimals: SAUCERSWAP_TESTNET.sauceDecimals,
    tokenId: SAUCERSWAP_TESTNET.sauceTokenId,
    evm: SAUCERSWAP_TESTNET.sauceTokenEvm,
    tradableOnTestnet: true,
    quoteSymbol: 'HBAR',
    coingeckoId: 'saucerswap',
  },
  // Verified live on SaucerSwap V1 by `pnpm migrate:v2` (HBAR -> USDC direct, SAUCE -> WHBAR -> USDC).
  USDC: {
    symbol: 'USDC',
    decimals: 6,
    tokenId: '0.0.429274',
    evm: '0x0000000000000000000000000000000000068cda',
    tradableOnTestnet: true,
    quoteSymbol: 'HBAR',
    coingeckoId: 'usd-coin',
    binanceSymbol: 'USDCUSDT',
  },
  ETH: {
    symbol: 'ETH',
    decimals: 18,
    tradableOnTestnet: false,
    analysisOnly: true,
    notice: ANALYSIS_ONLY_NOTICE,
    coingeckoId: 'ethereum',
    binanceSymbol: 'ETHUSDT',
  },
  BTC: {
    symbol: 'BTC',
    decimals: 8,
    tradableOnTestnet: false,
    analysisOnly: true,
    notice: ANALYSIS_ONLY_NOTICE,
    coingeckoId: 'bitcoin',
    binanceSymbol: 'BTCUSDT',
  },
};

/** xSAUCE: probed only when USDC has no V1 pool. */
export const XSAUCE_TOKEN = {
  tokenId: '0.0.1418651',
  evm: '0x000000000000000000000000000000000015a59b' as Address,
  decimals: 6,
};

export function isHederaAssetSymbol(value: unknown): value is HederaAssetSymbol {
  return typeof value === 'string' && (HEDERA_ASSET_SYMBOLS as readonly string[]).includes(value);
}

export function getTradableHederaTokens(): HederaAsset[] {
  return Object.values(HEDERA_ASSETS).filter((a) => a.tradableOnTestnet);
}

export function isTradableHederaSymbol(value: unknown): value is TradableHederaSymbol {
  return value === 'HBAR' || value === 'SAUCE' || value === 'USDC';
}

export const VAULT_TOKEN_SYMBOLS = ['MockUSDC', 'MockWETH', 'MockWBTC', 'MockDAI'] as const;
export type VaultTokenSymbol = (typeof VAULT_TOKEN_SYMBOLS)[number];
export type WhitelistedVaultSymbol = Exclude<VaultTokenSymbol, 'MockDAI'>;

export interface VaultToken {
  symbol: VaultTokenSymbol;
  address: Address | undefined;
  decimals: number;
  whitelisted: boolean;
  /** Default Scenario 2 amount: above the owner's auto-hold threshold. */
  defaultOversizedAmount: string;
}

function envAddress(name: string): Address | undefined {
  const raw = process.env[name]?.trim();
  return raw && isAddress(raw) ? raw : undefined;
}

/** Read lazily so scripts that write new addresses to process.env see them. */
export function getSepoliaVaultTokens(): Record<VaultTokenSymbol, VaultToken> {
  return {
    MockUSDC: {
      symbol: 'MockUSDC',
      address: SEPOLIA_ENSV2_ADDRESSES.MockUSDC,
      decimals: 6,
      whitelisted: true,
      defaultOversizedAmount: '50',
    },
    MockWETH: {
      symbol: 'MockWETH',
      address: envAddress('BLOXCHAIN_MOCK_WETH_ADDRESS'),
      decimals: 18,
      whitelisted: true,
      defaultOversizedAmount: '1',
    },
    MockWBTC: {
      symbol: 'MockWBTC',
      address: envAddress('BLOXCHAIN_MOCK_WBTC_ADDRESS'),
      decimals: 8,
      whitelisted: true,
      defaultOversizedAmount: '0.1',
    },
    // Never whitelisted: kept only for TargetNotWhitelisted revert proofs.
    MockDAI: {
      symbol: 'MockDAI',
      address: SEPOLIA_ENSV2_ADDRESSES.MockDAI,
      decimals: 18,
      whitelisted: false,
      defaultOversizedAmount: '0',
    },
  };
}

export function isWhitelistedVaultSymbol(value: unknown): value is WhitelistedVaultSymbol {
  return value === 'MockUSDC' || value === 'MockWETH' || value === 'MockWBTC';
}

export function getTokenDecimals(symbol: HederaAssetSymbol | VaultTokenSymbol): number {
  if (isHederaAssetSymbol(symbol)) return HEDERA_ASSETS[symbol].decimals;
  return getSepoliaVaultTokens()[symbol].decimals;
}

export function formatTokenAmount(raw: bigint, decimals: number): string {
  return formatUnits(raw, decimals);
}

/** Whitelisted vault tokens that have a configured address. */
export function getWhitelistedVaultTokens(): Array<VaultToken & { address: Address }> {
  return Object.values(getSepoliaVaultTokens()).filter(
    (t): t is VaultToken & { address: Address } => t.whitelisted && Boolean(t.address),
  );
}

export function getVaultTokenByAddress(address: string): (VaultToken & { address: Address }) | undefined {
  const lower = address.toLowerCase();
  return Object.values(getSepoliaVaultTokens()).find(
    (t): t is VaultToken & { address: Address } => Boolean(t.address) && t.address!.toLowerCase() === lower,
  );
}
