import { Address, getAddress } from 'viem';
import { normalize } from 'viem/ens';
import { ERC8004_IDENTITY_REGISTRY_ABI } from './abis';
import { SepoliaPublicClient } from './clients';
import { decodeErc7930, encodeErc7930Evm } from './erc7930';

export interface Ensip25VerificationResult {
  verified: boolean;
  rawKey: string;
  value: string | null;
  registry: Address;
  chainId: string;
  agentId: string;
  erc7930Registry: string;
  erc8004Owner?: Address | null;
  erc8004TokenUri?: string | null;
  reason?: string;
}

/**
 * Builds the exact ENSIP-25 parameterized text record key:
 * `agent-registration[<erc7930_registry>][<agentId>]`
 */
export function buildEnsip25Key(
  chainId: bigint,
  registryAddress: Address,
  agentId: string | bigint,
): string {
  const idStr = typeof agentId === 'bigint' ? agentId.toString(10) : agentId.trim();
  if (!idStr || idStr.includes('[') || idStr.includes(']')) {
    throw new Error(`Invalid ENSIP-25 agentId: "${idStr}"`);
  }
  const erc7930 = encodeErc7930Evm(chainId, registryAddress).toLowerCase();
  return `agent-registration[${erc7930}][${idStr}]`;
}

export function parseEnsip25Key(key: string): {
  erc7930Registry: `0x${string}`;
  chainId: bigint | null;
  registryAddress: Address | null;
  agentId: string;
} | null {
  const match = key.match(/^agent-registration\[(0x[0-9a-fA-F]+)\]\[([^\[\]]+)\]$/);
  if (!match) return null;
  const erc7930Registry = match[1].toLowerCase() as `0x${string}`;
  const agentId = match[2];
  try {
    const decoded = decodeErc7930(erc7930Registry);
    return {
      erc7930Registry,
      chainId: decoded.chainId,
      registryAddress: decoded.evmAddress,
      agentId,
    };
  } catch {
    return null;
  }
}

export async function verifyEnsip25Record(
  client: SepoliaPublicClient,
  ensName: string,
  registryAddress: Address,
  chainId: bigint,
  agentId: string | bigint,
): Promise<Ensip25VerificationResult> {
  const idStr = typeof agentId === 'bigint' ? agentId.toString(10) : agentId.trim();
  const erc7930Registry = encodeErc7930Evm(chainId, registryAddress).toLowerCase();
  const rawKey = buildEnsip25Key(chainId, registryAddress, idStr);

  let value: string | null = null;
  try {
    value = await client.getEnsText({
      name: normalize(ensName),
      key: rawKey,
    });
  } catch (err) {
    return {
      verified: false,
      rawKey,
      value: null,
      registry: getAddress(registryAddress),
      chainId: chainId.toString(10),
      agentId: idStr,
      erc7930Registry,
      reason: err instanceof Error ? err.message : 'Failed to resolve ENSIP-25 text record',
    };
  }

  const hasAttestation = Boolean(value && value.trim().length > 0);

  let erc8004Owner: Address | null = null;
  let erc8004TokenUri: string | null = null;
  if (/^\d+$/.test(idStr)) {
    try {
      const [owner, uri] = await Promise.all([
        client.readContract({
          address: registryAddress,
          abi: ERC8004_IDENTITY_REGISTRY_ABI,
          functionName: 'ownerOf',
          args: [BigInt(idStr)],
        }),
        client.readContract({
          address: registryAddress,
          abi: ERC8004_IDENTITY_REGISTRY_ABI,
          functionName: 'tokenURI',
          args: [BigInt(idStr)],
        }),
      ]);
      erc8004Owner = owner;
      erc8004TokenUri = uri;
    } catch {
      // Registry lookup is informative if NFT exists; ENSIP-25 verification depends on non-empty text record
    }
  }

  return {
    verified: hasAttestation,
    rawKey,
    value,
    registry: getAddress(registryAddress),
    chainId: chainId.toString(10),
    agentId: idStr,
    erc7930Registry,
    erc8004Owner,
    erc8004TokenUri,
    reason: hasAttestation ? undefined : 'ENSIP-25 text record is missing or empty',
  };
}
