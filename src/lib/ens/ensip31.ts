import { Address, concat, Hex } from 'viem';
import { SEPOLIA_CHAIN_ID, SEPOLIA_ENSV2_ADDRESSES } from './addresses';
import { DecodedErc7930, decodeErc7930Sequence, encodeErc7930Evm } from './erc7930';

export const ENSIP31_DATA_KEY = 'payment-preference';

export interface PaymentPreferenceAssetInput {
  chainId: bigint;
  tokenAddress?: Address;
}

export interface ParsedPaymentPreference {
  chainId: string | null;
  chainName: string;
  assetSymbol: string;
  tokenAddress: Address | null;
  isNative: boolean;
  erc7930Hex: Hex;
}

export interface Ensip31ParseResult {
  valid: boolean;
  rawHex: Hex;
  preferences: ParsedPaymentPreference[];
  error?: string;
}

const KNOWN_CHAINS: Record<string, string> = {
  '1': 'Ethereum',
  '11155111': 'Sepolia',
  '296': 'Hedera Testnet',
  '295': 'Hedera Mainnet',
  '8453': 'Base',
  '84532': 'Base Sepolia',
  '10': 'Optimism',
};

const KNOWN_NATIVE_SYMBOLS: Record<string, string> = {
  '1': 'ETH',
  '11155111': 'SepoliaETH',
  '296': 'HBAR',
  '295': 'HBAR',
  '8453': 'ETH',
  '10': 'ETH',
};

const KNOWN_TOKENS: Record<string, string> = {
  [`11155111:${SEPOLIA_ENSV2_ADDRESSES.MockUSDC.toLowerCase()}`]: 'MockUSDC',
  [`11155111:${SEPOLIA_ENSV2_ADDRESSES.MockDAI.toLowerCase()}`]: 'MockDAI',
  '1:0xa0b86991c6218b36c1d19d4a2e9eb0ce3606eb48': 'USDC',
  '8453:0x833589fcd6edb6e08f4c7c32d4f71b54bda02913': 'USDC',
  '11155111:0x1c7d4b196cb0c7b01d743fbc6116a902379c7238': 'USDC',
};

export function getDefaultAgentPaymentAssets(hederaChainId = 296n): PaymentPreferenceAssetInput[] {
  return [
    { chainId: hederaChainId }, // Native HBAR on Hedera Testnet (Chain Identifier)
    { chainId: SEPOLIA_CHAIN_ID, tokenAddress: SEPOLIA_ENSV2_ADDRESSES.MockUSDC }, // Sepolia MockUSDC
    { chainId: SEPOLIA_CHAIN_ID }, // Native Sepolia ETH
  ];
}

/**
 * ENSIP-31: Concatenates ERC-7930 v1 entries with NO delimiters.
 */
export function encodePaymentPreferences(assets: PaymentPreferenceAssetInput[]): Hex {
  if (assets.length === 0) return '0x';
  const encoded = assets.map((a) => encodeErc7930Evm(a.chainId, a.tokenAddress));
  return concat(encoded);
}

function labelEntry(entry: DecodedErc7930): ParsedPaymentPreference {
  const chainStr = entry.chainId !== null ? entry.chainId.toString(10) : 'unknown';
  const chainName = KNOWN_CHAINS[chainStr] ?? `Chain ${chainStr}`;

  let assetSymbol = 'TOKEN';
  if (entry.isNativeChainIdentifier) {
    assetSymbol = KNOWN_NATIVE_SYMBOLS[chainStr] ?? 'NATIVE';
  } else if (entry.evmAddress) {
    const tokenKey = `${chainStr}:${entry.evmAddress.toLowerCase()}`;
    assetSymbol =
      KNOWN_TOKENS[tokenKey] ??
      `${entry.evmAddress.slice(0, 6)}…${entry.evmAddress.slice(-4)}`;
  }

  return {
    chainId: entry.chainId !== null ? entry.chainId.toString(10) : null,
    chainName,
    assetSymbol,
    tokenAddress: entry.evmAddress,
    isNative: entry.isNativeChainIdentifier,
    erc7930Hex: entry.rawHex,
  };
}

/**
 * Strict ENSIP-31 parser: ignores/rejects the ENTIRE record if any entry is malformed.
 */
export function parsePaymentPreferences(dataHex: Hex | null): Ensip31ParseResult {
  if (!dataHex || dataHex === '0x') {
    return { valid: true, rawHex: '0x', preferences: [] };
  }
  try {
    const entries = decodeErc7930Sequence(dataHex);
    return {
      valid: true,
      rawHex: dataHex,
      preferences: entries.map(labelEntry),
    };
  } catch (err) {
    return {
      valid: false,
      rawHex: dataHex,
      preferences: [],
      error: err instanceof Error ? err.message : 'Malformed ENSIP-31 payment-preference payload',
    };
  }
}
