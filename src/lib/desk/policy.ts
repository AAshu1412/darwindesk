/**
 * Owner risk policy, stored on-chain as the `darwindesk.policy` text record on darwindesk.eth
 * (parent PermissionedResolver, written by DESK_OWNER). Survives serverless cold starts.
 */
import { getAddress, type Hex } from 'viem';
import { DEFAULT_OWNER_POLICY, type DeskPolicy } from '../config/fleet';
import { getDeskOwnerPrivateKey, getPublicEnsConfig } from '../config/env';
import { PERMISSIONED_REGISTRY_ABI, PERMISSIONED_RESOLVER_ABI } from '../ens/abis';
import { SEPOLIA_ENSV2_ADDRESSES, sepoliaTxUrl } from '../ens/addresses';
import { createSepoliaPublicClient, createSepoliaWalletClient } from '../ens/clients';
import { dnsEncodeName, safeGetEnsText } from '../ens/resolver';

export const DESK_POLICY_TEXT_KEY = 'darwindesk.policy';

export class DeskPausedError extends Error {
  constructor() {
    super('Desk paused by owner kill switch: no on-chain calls were made.');
    this.name = 'DeskPausedError';
  }
}

/** Validates + clamps the record; anything malformed falls back to defaults. */
export function parseDeskPolicy(text: string | null | undefined): DeskPolicy {
  const policy: DeskPolicy = { ...DEFAULT_OWNER_POLICY };
  if (!text) return policy;
  try {
    const raw = JSON.parse(text) as { paused?: unknown; cap?: unknown };
    if (typeof raw.paused === 'boolean') policy.paused = raw.paused;
    const cap = Number(raw.cap);
    if (Number.isFinite(cap)) {
      policy.maxInstantTradeHbar = Math.min(policy.maxCap, Math.max(policy.minCap, Number(cap.toFixed(2))));
    }
  } catch {
    // Malformed record: keep defaults.
  }
  return policy;
}

export function serializeDeskPolicy(policy: Pick<DeskPolicy, 'paused' | 'maxInstantTradeHbar'>): string {
  return JSON.stringify({ paused: policy.paused, cap: Number(policy.maxInstantTradeHbar.toFixed(2)) });
}

export async function readDeskPolicy(): Promise<DeskPolicy> {
  const cfg = getPublicEnsConfig();
  const text = await safeGetEnsText(createSepoliaPublicClient(cfg.sepoliaRpcUrl), cfg.parentDomain, DESK_POLICY_TEXT_KEY);
  return parseDeskPolicy(text);
}

export async function assertDeskActive(): Promise<DeskPolicy> {
  const policy = await readDeskPolicy();
  if (policy.paused) throw new DeskPausedError();
  return policy;
}

export async function writeDeskPolicy(update: {
  paused?: boolean;
  maxInstantTradeHbar?: number;
}): Promise<{ policy: DeskPolicy; txHash: Hex; etherscanUrl: string }> {
  const cfg = getPublicEnsConfig();
  const publicClient = createSepoliaPublicClient(cfg.sepoliaRpcUrl);
  const current = await readDeskPolicy();
  const next = parseDeskPolicy(
    serializeDeskPolicy({
      paused: update.paused ?? current.paused,
      maxInstantTradeHbar: update.maxInstantTradeHbar ?? current.maxInstantTradeHbar,
    }),
  );

  const resolver = await publicClient.readContract({
    address: SEPOLIA_ENSV2_ADDRESSES.ETHRegistry,
    abi: PERMISSIONED_REGISTRY_ABI,
    functionName: 'getResolver',
    args: [cfg.parentLabel],
  });
  if (/^0x0{40}$/i.test(resolver)) throw new Error(`No resolver set for ${cfg.parentDomain}.`);

  const owner = createSepoliaWalletClient(getDeskOwnerPrivateKey(), cfg.sepoliaRpcUrl);
  const txHash = await owner.writeContract({
    address: getAddress(resolver),
    abi: PERMISSIONED_RESOLVER_ABI,
    functionName: 'setText',
    args: [dnsEncodeName(cfg.parentDomain), DESK_POLICY_TEXT_KEY, serializeDeskPolicy(next)],
  });
  const receipt = await publicClient.waitForTransactionReceipt({ hash: txHash });
  if (receipt.status !== 'success') throw new Error(`Policy setText reverted: ${sepoliaTxUrl(txHash)}`);
  return { policy: next, txHash, etherscanUrl: sepoliaTxUrl(txHash) };
}
