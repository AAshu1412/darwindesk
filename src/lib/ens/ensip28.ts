import {
  Account,
  Address,
  decodeAbiParameters,
  encodeAbiParameters,
  getAddress,
  Hex,
  namehash,
  verifyTypedData,
} from 'viem';
import { normalize } from 'viem/ens';
import { SepoliaPublicClient } from './clients';

export const ENSIP28_DOMAIN_NAME = 'ENS Name Owned Accounts';
export const ENSIP28_DOMAIN_VERSION = '1';
export const ENSIP28_MAX_VALIDITY_SECONDS = 2n * 365n * 24n * 60n * 60n;

export const ENSIP28_CONSENT_TYPES = {
  Consent: [
    { name: 'node', type: 'bytes32' },
    { name: 'accountChainId', type: 'uint256' },
    { name: 'account', type: 'address' },
    { name: 'expiresAt', type: 'uint256' },
  ],
} as const;

const ERC1271_ABI = [
  {
    name: 'isValidSignature',
    type: 'function',
    stateMutability: 'view',
    inputs: [
      { name: 'hash', type: 'bytes32' },
      { name: 'signature', type: 'bytes' },
    ],
    outputs: [{ name: 'magicValue', type: 'bytes4' }],
  },
] as const;

const ERC1271_MAGIC_VALUE = '0x1626ba7e';

export function buildEnsip28ChainsKey(): string {
  return 'accounts-chains';
}

export function buildEnsip28AccountsKey(chainId: bigint): string {
  return `accounts[${chainId.toString(10)}]`;
}

export function buildEnsip28ProofKey(chainId: bigint, account: Address): string {
  return `accounts[${chainId.toString(10)}][${account.toLowerCase()}]`;
}

/**
 * ENSIP-28: `abi.encode(uint256 chainId1, uint256 chainId2, ...)` — consecutive 32-byte words.
 */
export function encodeOwnedAccountChains(chainIds: bigint[]): Hex {
  if (chainIds.length === 0) return '0x';
  return encodeAbiParameters(
    chainIds.map(() => ({ type: 'uint256' as const })),
    chainIds,
  );
}

export function decodeOwnedAccountChains(data: Hex): bigint[] {
  if (!data || data === '0x') return [];
  const hex = data.slice(2);
  if (hex.length % 64 !== 0) {
    throw new Error('Malformed ENSIP-28 accounts-chains data: length is not a multiple of 32 bytes');
  }
  const wordCount = hex.length / 64;
  const result = decodeAbiParameters(
    Array.from({ length: wordCount }, () => ({ type: 'uint256' as const })),
    data,
  );
  return (result as unknown as readonly (bigint | number | string)[]).map((v) => BigInt(v));
}

/**
 * ENSIP-28: `abi.encode(address account1, address account2, ...)` — consecutive 32-byte words.
 */
export function encodeOwnedAccountsList(addresses: Address[]): Hex {
  if (addresses.length === 0) return '0x';
  return encodeAbiParameters(
    addresses.map(() => ({ type: 'address' as const })),
    addresses.map((a) => getAddress(a)),
  );
}

export function decodeOwnedAccountsList(data: Hex): Address[] {
  if (!data || data === '0x') return [];
  const hex = data.slice(2);
  if (hex.length % 64 !== 0) {
    throw new Error('Malformed ENSIP-28 accounts[<chainId>] data: length is not a multiple of 32 bytes');
  }
  const wordCount = hex.length / 64;
  const result = decodeAbiParameters(
    Array.from({ length: wordCount }, () => ({ type: 'address' as const })),
    data,
  );
  return (result as unknown as readonly string[]).map((a) => getAddress(a));
}

/**
 * ENSIP-28: `abi.encode(uint256 expiresAt, bytes signature)`
 */
export function encodeOwnedAccountProof(expiresAt: bigint, signature: Hex): Hex {
  return encodeAbiParameters(
    [{ type: 'uint256' }, { type: 'bytes' }],
    [expiresAt, signature],
  );
}

export function decodeOwnedAccountProof(data: Hex): { expiresAt: bigint; signature: Hex } {
  const [expiresAt, signature] = decodeAbiParameters(
    [{ type: 'uint256' }, { type: 'bytes' }],
    data,
  );
  return { expiresAt: BigInt(expiresAt), signature };
}

export async function signEnsip28Consent(params: {
  account: Account;
  ensName: string;
  ensChainId: bigint;
  accountChainId: bigint;
  expiresAt: bigint;
}): Promise<Hex> {
  const { account, ensName, ensChainId, accountChainId, expiresAt } = params;
  if (!account.signTypedData) {
    throw new Error('Account does not support signTypedData');
  }
  const node = namehash(normalize(ensName));
  return account.signTypedData({
    domain: {
      name: ENSIP28_DOMAIN_NAME,
      version: ENSIP28_DOMAIN_VERSION,
      chainId: Number(ensChainId),
    },
    types: ENSIP28_CONSENT_TYPES,
    primaryType: 'Consent',
    message: {
      node,
      accountChainId,
      account: getAddress(account.address),
      expiresAt,
    },
  });
}

export interface Ensip28AccountVerification {
  chainId: string;
  address: Address;
  expiresAt: number;
  verified: boolean;
  method: 'ecrecover' | 'erc1271' | 'unverified';
  reason?: string;
}

export async function verifyEnsip28Consent(params: {
  publicClient: SepoliaPublicClient;
  accountChainClient?: SepoliaPublicClient;
  ensName: string;
  ensChainId: bigint;
  accountChainId: bigint;
  expectedAddress: Address;
  proofData: Hex | null;
  nowSeconds?: bigint;
}): Promise<Ensip28AccountVerification> {
  const {
    publicClient,
    accountChainClient,
    ensName,
    ensChainId,
    accountChainId,
    expectedAddress,
    proofData,
    nowSeconds = BigInt(Math.floor(Date.now() / 1000)),
  } = params;

  const checksummed = getAddress(expectedAddress);
  const chainIdStr = accountChainId.toString(10);
  if (!proofData || proofData === '0x') {
    return {
      chainId: chainIdStr,
      address: checksummed,
      expiresAt: 0,
      verified: false,
      method: 'unverified',
      reason: 'Missing ENSIP-28 proof record',
    };
  }

  let expiresAt: bigint;
  let signature: Hex;
  try {
    ({ expiresAt, signature } = decodeOwnedAccountProof(proofData));
  } catch (err) {
    return {
      chainId: chainIdStr,
      address: checksummed,
      expiresAt: 0,
      verified: false,
      method: 'unverified',
      reason: err instanceof Error ? err.message : 'Invalid ENSIP-28 proof ABI encoding',
    };
  }

  const expiresAtNum = Number(expiresAt);

  if (expiresAt === 0n) {
    return {
      chainId: chainIdStr,
      address: checksummed,
      expiresAt: expiresAtNum,
      verified: false,
      method: 'unverified',
      reason: 'expiresAt must be non-zero',
    };
  }
  if (nowSeconds >= expiresAt) {
    return {
      chainId: chainIdStr,
      address: checksummed,
      expiresAt: expiresAtNum,
      verified: false,
      method: 'unverified',
      reason: 'ENSIP-28 consent signature expired',
    };
  }
  if (expiresAt > nowSeconds + ENSIP28_MAX_VALIDITY_SECONDS) {
    return {
      chainId: chainIdStr,
      address: checksummed,
      expiresAt: expiresAtNum,
      verified: false,
      method: 'unverified',
      reason: 'expiresAt exceeds maximum 2-year validity window',
    };
  }
  if (!signature || signature === '0x') {
    return {
      chainId: chainIdStr,
      address: checksummed,
      expiresAt: expiresAtNum,
      verified: false,
      method: 'unverified',
      reason: 'Empty consent signature',
    };
  }

  const node = namehash(normalize(ensName));
  const domain = {
    name: ENSIP28_DOMAIN_NAME,
    version: ENSIP28_DOMAIN_VERSION,
    chainId: Number(ensChainId),
  } as const;
  const message = {
    node,
    accountChainId,
    account: checksummed,
    expiresAt,
  } as const;

  // Check if contract account on target chain (if client available for that chain)
  const chainClient =
    accountChainClient ?? (accountChainId === ensChainId ? publicClient : undefined);

  if (chainClient) {
    try {
      const code = await chainClient.getCode({ address: checksummed });
      if (code && code !== '0x') {
        const { hashTypedData } = await import('viem');
        const digest = hashTypedData({
          domain,
          types: ENSIP28_CONSENT_TYPES,
          primaryType: 'Consent',
          message,
        });
        const magic = await chainClient.readContract({
          address: checksummed,
          abi: ERC1271_ABI,
          functionName: 'isValidSignature',
          args: [digest, signature],
        });
        const ok = magic.toLowerCase() === ERC1271_MAGIC_VALUE;
        return {
          chainId: chainIdStr,
          address: checksummed,
          expiresAt: expiresAtNum,
          verified: ok,
          method: 'erc1271',
          reason: ok ? undefined : 'ERC-1271 isValidSignature did not return magic value',
        };
      }
    } catch (err) {
      return {
        chainId: chainIdStr,
        address: checksummed,
        expiresAt: expiresAtNum,
        verified: false,
        method: 'erc1271',
        reason: err instanceof Error ? err.message : 'ERC-1271 verification failed',
      };
    }
  }

  try {
    const ok = await verifyTypedData({
      address: checksummed,
      domain,
      types: ENSIP28_CONSENT_TYPES,
      primaryType: 'Consent',
      message,
      signature,
    });
    return {
      chainId: chainIdStr,
      address: checksummed,
      expiresAt: expiresAtNum,
      verified: ok,
      method: 'ecrecover',
      reason: ok ? undefined : 'Recovered signer does not match listed account',
    };
  } catch (err) {
    return {
      chainId: chainIdStr,
      address: checksummed,
      expiresAt: expiresAtNum,
      verified: false,
      method: 'ecrecover',
      reason: err instanceof Error ? err.message : 'ECDSA recovery failed',
    };
  }
}
