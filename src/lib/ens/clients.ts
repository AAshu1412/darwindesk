import {
  Account,
  Chain,
  createPublicClient,
  createWalletClient,
  http,
  PublicClient,
  Transport,
  WalletClient,
} from 'viem';
import { privateKeyToAccount } from 'viem/accounts';
import { sepolia } from 'viem/chains';
import { getPublicEnsConfig } from '../config/env';

export type SepoliaPublicClient = PublicClient<Transport, typeof sepolia>;
export type SepoliaWalletClient = WalletClient<Transport, typeof sepolia, Account>;

export function createSepoliaPublicClient(rpcUrl?: string): SepoliaPublicClient {
  const url = rpcUrl ?? getPublicEnsConfig().sepoliaRpcUrl;
  return createPublicClient({
    chain: sepolia,
    transport: http(url, {
      retryCount: 2,
      retryDelay: 400,
      timeout: 15_000,
    }),
  });
}

export function createSepoliaWalletClient(
  privateKey: `0x${string}`,
  rpcUrl?: string,
): SepoliaWalletClient {
  const url = rpcUrl ?? getPublicEnsConfig().sepoliaRpcUrl;
  const account = privateKeyToAccount(privateKey);
  return createWalletClient({
    account,
    chain: sepolia,
    transport: http(url, {
      retryCount: 2,
      retryDelay: 400,
      timeout: 20_000,
    }),
  });
}

/**
 * Resolves the canonical Universal Resolver address from viem's chain definition
 * (never hardcoded in app read paths).
 */
export function getUniversalResolverAddress(chain: Chain = sepolia): `0x${string}` {
  const addr = chain.contracts?.ensUniversalResolver?.address;
  if (!addr) {
    throw new Error(`Chain ${chain.name} does not configure ensUniversalResolver`);
  }
  return addr;
}
