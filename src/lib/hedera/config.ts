import { Address } from 'viem';

export const HEDERA_TESTNET_CAIP2 = 'hedera:testnet' as const;
export const HEDERA_TESTNET_CHAIN_ID = 296;
export const DEFAULT_HEDERA_RPC_URL = 'https://testnet.hashio.io/api';
export const DEFAULT_HEDERA_MIRROR_URL = 'https://testnet.mirrornode.hedera.com/api/v1';
export const DEFAULT_BLOCKY402_URL = 'https://api.testnet.blocky402.com';
export const TINYBARS_PER_HBAR = 100_000_000n;
export const WEIBARS_PER_TINYBAR = 10_000_000_000n;

/**
 * Verified SaucerSwap Hedera testnet deployments
 * Source: https://docs.saucerswap.finance/developers/contracts.md
 * Verified via https://testnet.mirrornode.hedera.com/api/v1
 */
export const SAUCERSWAP_TESTNET = {
  v1RouterId: '0.0.19264',
  v1RouterEvm: '0x0000000000000000000000000000000000004b40' as Address,
  v1FactoryId: '0.0.9959',
  v1FactoryEvm: '0x00000000000000000000000000000000000026e7' as Address,
  v2RouterId: '0.0.1414040',
  v2RouterEvm: '0x0000000000000000000000000000000000159398' as Address,
  v2QuoterId: '0.0.1390002',
  v2QuoterEvm: '0x00000000000000000000000000000000001535b2' as Address,
  whbarContractId: '0.0.15057',
  whbarContractEvm: '0x0000000000000000000000000000000000003ad1' as Address,
  whbarTokenId: '0.0.15058',
  whbarTokenEvm: '0x0000000000000000000000000000000000003ad2' as Address,
  whbarDecimals: 8,
  sauceTokenId: '0.0.1183558',
  sauceTokenEvm: '0x0000000000000000000000000000000000120f46' as Address,
  sauceDecimals: 6,
} as const;

export interface HederaRuntimeConfig {
  rpcUrl: string;
  mirrorUrl: string;
  blocky402Url: string;
  hcsTopicId?: string;
  operatorId?: string;
  operatorKey?: string;
}

export function getHederaRuntimeConfig(): HederaRuntimeConfig {
  return {
    rpcUrl: (process.env.HEDERA_RPC_URL?.trim() || DEFAULT_HEDERA_RPC_URL).replace(/\/+$/, ''),
    mirrorUrl: (process.env.HEDERA_MIRROR_URL?.trim() || DEFAULT_HEDERA_MIRROR_URL).replace(
      /\/+$/,
      '',
    ),
    blocky402Url: (process.env.BLOCKY402_URL?.trim() || DEFAULT_BLOCKY402_URL).replace(/\/+$/, ''),
    hcsTopicId: process.env.HEDERA_HCS_TOPIC_ID?.trim() || undefined,
    operatorId: process.env.HEDERA_OPERATOR_ID?.trim() || undefined,
    operatorKey: process.env.HEDERA_OPERATOR_KEY?.trim() || undefined,
  };
}

export function hashscanTxUrl(txOrHash: string): string {
  return `https://hashscan.io/testnet/transaction/${encodeURIComponent(txOrHash)}`;
}

export function hashscanTopicUrl(topicId: string): string {
  return `https://hashscan.io/testnet/topic/${encodeURIComponent(topicId)}`;
}

export function hashscanAccountUrl(accountIdOrEvm: string): string {
  return `https://hashscan.io/testnet/account/${encodeURIComponent(accountIdOrEvm)}`;
}

export function tinybarsToWeibars(tinybars: bigint): bigint {
  return tinybars * WEIBARS_PER_TINYBAR;
}

export function hbarToTinybars(hbarAmount: string | number): bigint {
  const numeric = typeof hbarAmount === 'number' ? hbarAmount : Number(hbarAmount);
  if (!Number.isFinite(numeric) || numeric <= 0) {
    throw new Error(`Invalid HBAR amount: ${hbarAmount}`);
  }
  return BigInt(Math.round(numeric * 100_000_000));
}
