import {
  Address,
  encodeAbiParameters,
  encodeFunctionData,
  getAddress,
  Hex,
  keccak256,
  namehash,
  parseAbiItem,
  parseEventLogs,
  stringToHex,
  toHex,
  zeroAddress,
} from 'viem';
import { privateKeyToAccount } from 'viem/accounts';
import { normalize } from 'viem/ens';
import {
  getAgentProfile,
  getCandidateAgentLabels,
  BASE_AGENT_LABELS,
} from '../config/agents';
import {
  getAgentPrivateKey,
  getConfiguredErc8004AgentId,
  getDeskOwnerPrivateKey,
  getPublicEnsConfig,
} from '../config/env';
import {
  ERC8004_IDENTITY_REGISTRY_ABI,
  PERMISSIONED_REGISTRY_ABI,
  PERMISSIONED_RESOLVER_ABI,
  UNIVERSAL_HELPER_ABI,
  VERIFIABLE_FACTORY_ABI,
} from './abis';
import {
  SEPOLIA_CHAIN_ID,
  SEPOLIA_ENSV2_ADDRESSES,
  sepoliaAddressUrl,
  sepoliaEnsExplorerUrl,
  sepoliaTxUrl,
} from './addresses';
import { createSepoliaPublicClient, createSepoliaWalletClient, SepoliaPublicClient } from './clients';
import {
  AGENT_MUTABLE_TEXT_KEYS,
  ALL_EAC_ROLES,
  DecodedEacRevert,
  decodeEacRevert,
  RESOLVER_ROLES,
  textKeyResource,
} from './eac';
import {
  buildEnsip25Key,
  Ensip25VerificationResult,
  verifyEnsip25Record,
} from './ensip25';
import { buildAgentContext, buildAgentEndpoints, Ensip26Endpoints } from './ensip26';
import {
  buildEnsip28AccountsKey,
  buildEnsip28ChainsKey,
  buildEnsip28ProofKey,
  decodeOwnedAccountChains,
  decodeOwnedAccountsList,
  encodeOwnedAccountChains,
  encodeOwnedAccountProof,
  encodeOwnedAccountsList,
  Ensip28AccountVerification,
  signEnsip28Consent,
  verifyEnsip28Consent,
} from './ensip28';
import {
  encodePaymentPreferences,
  ENSIP31_DATA_KEY,
  Ensip31ParseResult,
  getDefaultAgentPaymentAssets,
  parsePaymentPreferences,
} from './ensip31';
import {
  buildAgentInitialRecordCalls,
  buildGrantScopedTextCalls,
  deployPermissionedResolverProxy,
  dnsEncodeName,
  predictVerifiableProxyAddress,
  resolveEnsDataRecord,
  safeGetEnsAddress,
  safeGetEnsResolver,
  safeGetEnsText,
} from './resolver';

const LABEL_REGISTERED_EVENT = parseAbiItem(
  'event LabelRegistered(uint256 indexed tokenId, bytes32 indexed labelHash, string label, address owner, uint64 expiry, address indexed sender)',
);
const LABEL_UNREGISTERED_EVENT = parseAbiItem(
  'event LabelUnregistered(uint256 indexed tokenId, address indexed sender)',
);

export interface AgentFleetItem {
  label: string;
  fullName: string;
  ensExplorerUrl: string;
  tokenId: string;
  expiry: number;
  owner: Address;
  resolverAddress: Address | null;
  resolvedAddress: Address | null;
  signal: string | null;
  pnl: string | null;
  ensip25: Ensip25VerificationResult | null;
  ensip26: {
    context: string | null;
    endpoints: {
      mcp: string | null;
      a2a: string | null;
      web: string | null;
    };
  };
  ensip28: {
    chains: string[];
    accounts: Ensip28AccountVerification[];
  };
  ensip31: Ensip31ParseResult;
  eacPermissions: {
    canWriteSignal: boolean;
    canWritePnl: boolean;
    canWriteProtectedIdentity: boolean;
  };
}

export interface FleetSnapshot {
  chainId: number;
  parentDomain: string;
  parentLabel: string;
  parentOwner: Address | null;
  parentResolver: Address | null;
  parentExpiry: number | null;
  userRegistryAddress: Address | null;
  isCanonicalRegistry: boolean;
  erc8004RegistryAddress: Address;
  discoverySource: 'logs+state' | 'state-fallback' | 'uninitialized';
  agents: AgentFleetItem[];
  fetchedAt: string;
}

function isZeroAddr(addr: Address | null | undefined): boolean {
  return !addr || addr.toLowerCase() === zeroAddress;
}

/**
 * Discovers active subname labels on the UserRegistry in a way that never crashes
 * on free RPCs with strict eth_getLogs block-range limits.
 */
async function discoverActiveAgentLabels(
  client: SepoliaPublicClient,
  userRegistryAddress: Address,
  deployBlock?: bigint,
): Promise<{ labels: string[]; source: 'logs+state' | 'state-fallback' }> {
  const discovered = new Set<string>(getCandidateAgentLabels(5));
  let usedLogs = false;

  try {
    const latestBlock = await client.getBlockNumber();
    const startBlock =
      deployBlock !== undefined
        ? deployBlock
        : latestBlock > 45_000n
          ? latestBlock - 45_000n
          : 0n;

    const CHUNK_SIZE = 9_000n;
    const registeredMap = new Map<string, string>(); // tokenId -> label

    for (let from = startBlock; from <= latestBlock; from += CHUNK_SIZE + 1n) {
      const to = from + CHUNK_SIZE > latestBlock ? latestBlock : from + CHUNK_SIZE;
      const [regLogs, unregLogs] = await Promise.all([
        client.getLogs({
          address: userRegistryAddress,
          event: LABEL_REGISTERED_EVENT,
          fromBlock: from,
          toBlock: to,
        }),
        client.getLogs({
          address: userRegistryAddress,
          event: LABEL_UNREGISTERED_EVENT,
          fromBlock: from,
          toBlock: to,
        }),
      ]);

      for (const log of regLogs) {
        if (log.args.label && log.args.tokenId !== undefined) {
          registeredMap.set(log.args.tokenId.toString(), log.args.label);
        }
      }
      for (const log of unregLogs) {
        if (log.args.tokenId !== undefined) {
          registeredMap.delete(log.args.tokenId.toString());
        }
      }
    }

    for (const label of registeredMap.values()) {
      discovered.add(label);
    }
    usedLogs = true;
  } catch {
    // Graceful fallback: rely on direct UserRegistry.getState(labelhash) checks across candidate labels
    usedLogs = false;
  }

  // Verify every candidate label live on-chain via UserRegistry.getState(labelhash)
  const candidates = Array.from(discovered);
  const states = await Promise.all(
    candidates.map(async (label) => {
      try {
        const labelhash = BigInt(keccak256(toHex(label)));
        const state = await client.readContract({
          address: userRegistryAddress,
          abi: PERMISSIONED_REGISTRY_ABI,
          functionName: 'getState',
          args: [labelhash],
        });
        return { label, state };
      } catch {
        return { label, state: null };
      }
    }),
  );

  const nowSec = BigInt(Math.floor(Date.now() / 1000));
  const activeLabels = states
    .filter(
      (item) =>
        item.state !== null &&
        item.state.status === 2 && // REGISTERED
        item.state.expiry > nowSec,
    )
    .map((item) => item.label);

  // Preserve intuitive ordering: base agents first (with vN sorted naturally), then any extras
  const orderIndex = (lbl: string): number => {
    const base = lbl.replace(/-v\d+$/, '');
    const idx = BASE_AGENT_LABELS.indexOf(base);
    return idx === -1 ? 99 : idx;
  };
  activeLabels.sort((a, b) => orderIndex(a) - orderIndex(b) || a.localeCompare(b));

  return {
    labels: activeLabels,
    source: usedLogs ? 'logs+state' : 'state-fallback',
  };
}

/**
 * Inspects a single agent subname 100% live from Ethereum Sepolia through Universal Resolver V2.
 */
export async function inspectAgentOnChain(
  client: SepoliaPublicClient,
  userRegistryAddress: Address,
  label: string,
  parentDomain: string,
  erc8004RegistryAddress: Address,
): Promise<AgentFleetItem> {
  const fullName = `${label}.${parentDomain}`;
  const labelhash = BigInt(keccak256(toHex(label)));

  const [state, registryResolver, urResolver, resolvedAddress] = await Promise.all([
    client.readContract({
      address: userRegistryAddress,
      abi: PERMISSIONED_REGISTRY_ABI,
      functionName: 'getState',
      args: [labelhash],
    }),
    client
      .readContract({
        address: userRegistryAddress,
        abi: PERMISSIONED_REGISTRY_ABI,
        functionName: 'getResolver',
        args: [label],
      })
      .catch(() => zeroAddress),
    safeGetEnsResolver(client, fullName),
    safeGetEnsAddress(client, fullName),
  ]);

  const resolverAddress = !isZeroAddr(urResolver)
    ? urResolver
    : !isZeroAddr(registryResolver)
      ? registryResolver
      : null;

  const owner = getAddress(state.latestOwner);

  const [
    signal,
    pnl,
    agentContext,
    mcpEndpoint,
    a2aEndpoint,
    webEndpoint,
    chainsData,
    paymentPrefData,
  ] = await Promise.all([
    safeGetEnsText(client, fullName, 'darwindesk.signal'),
    safeGetEnsText(client, fullName, 'darwindesk.pnl'),
    safeGetEnsText(client, fullName, 'agent-context'),
    safeGetEnsText(client, fullName, 'agent-endpoint[mcp]'),
    safeGetEnsText(client, fullName, 'agent-endpoint[a2a]'),
    safeGetEnsText(client, fullName, 'agent-endpoint[web]'),
    resolveEnsDataRecord(client, fullName, buildEnsip28ChainsKey()),
    resolveEnsDataRecord(client, fullName, ENSIP31_DATA_KEY),
  ]);

  // ENSIP-25 verification: discover agentId from `erc8004.agentId` text record or env config
  let ensip25: Ensip25VerificationResult | null = null;
  const agentIdText = await safeGetEnsText(client, fullName, 'erc8004.agentId');
  const configuredId = getConfiguredErc8004AgentId(label);
  const candidateAgentId =
    agentIdText && agentIdText.trim().length > 0
      ? agentIdText.trim()
      : configuredId !== undefined
        ? configuredId.toString()
        : null;

  if (candidateAgentId) {
    ensip25 = await verifyEnsip25Record(
      client,
      fullName,
      erc8004RegistryAddress,
      SEPOLIA_CHAIN_ID,
      candidateAgentId,
    );
  }

  // ENSIP-28 verification across listed chains
  let declaredChains: bigint[] = [];
  if (chainsData) {
    try {
      declaredChains = decodeOwnedAccountChains(chainsData);
    } catch {
      declaredChains = [];
    }
  }
  if (declaredChains.length === 0) {
    // Fallback check for Sepolia + Hedera Testnet even if accounts-chains wasn't published
    declaredChains = [SEPOLIA_CHAIN_ID, getPublicEnsConfig().hederaChainId];
  }

  const verifiedAccounts: Ensip28AccountVerification[] = [];
  for (const chainId of declaredChains) {
    const accountsRaw = await resolveEnsDataRecord(
      client,
      fullName,
      buildEnsip28AccountsKey(chainId),
    );
    if (!accountsRaw) continue;
    let listed: Address[] = [];
    try {
      listed = decodeOwnedAccountsList(accountsRaw);
    } catch {
      continue;
    }
    for (const addr of listed) {
      const proofData = await resolveEnsDataRecord(
        client,
        fullName,
        buildEnsip28ProofKey(chainId, addr),
      );
      const verification = await verifyEnsip28Consent({
        publicClient: client,
        ensName: fullName,
        ensChainId: SEPOLIA_CHAIN_ID,
        accountChainId: chainId,
        expectedAddress: addr,
        proofData,
      });
      verifiedAccounts.push(verification);
    }
  }

  // ENSIP-31 strict parse
  const ensip31 = parsePaymentPreferences(paymentPrefData);

  // Check EAC permissions on the agent's PermissionedResolver
  let canWriteSignal = false;
  let canWritePnl = false;
  let canWriteProtectedIdentity = false;
  if (resolverAddress && !isZeroAddr(owner)) {
    const protectedKey = ensip25?.rawKey ?? 'agent-context';
    const [sigPerm, pnlPerm, idPerm] = await Promise.all([
      client
        .readContract({
          address: resolverAddress,
          abi: PERMISSIONED_RESOLVER_ABI,
          functionName: 'hasRoles',
          args: [textKeyResource('darwindesk.signal'), RESOLVER_ROLES.ROLE_SET_TEXT, owner],
        })
        .catch(() => false),
      client
        .readContract({
          address: resolverAddress,
          abi: PERMISSIONED_RESOLVER_ABI,
          functionName: 'hasRoles',
          args: [textKeyResource('darwindesk.pnl'), RESOLVER_ROLES.ROLE_SET_TEXT, owner],
        })
        .catch(() => false),
      client
        .readContract({
          address: resolverAddress,
          abi: PERMISSIONED_RESOLVER_ABI,
          functionName: 'hasRoles',
          args: [textKeyResource(protectedKey), RESOLVER_ROLES.ROLE_SET_TEXT, owner],
        })
        .catch(() => false),
    ]);
    canWriteSignal = Boolean(sigPerm);
    canWritePnl = Boolean(pnlPerm);
    canWriteProtectedIdentity = Boolean(idPerm);
  }

  return {
    label,
    fullName,
    ensExplorerUrl: sepoliaEnsExplorerUrl(fullName),
    tokenId: state.tokenId.toString(),
    expiry: Number(state.expiry),
    owner,
    resolverAddress,
    resolvedAddress,
    signal,
    pnl,
    ensip25,
    ensip26: {
      context: agentContext,
      endpoints: {
        mcp: mcpEndpoint,
        a2a: a2aEndpoint,
        web: webEndpoint,
      },
    },
    ensip28: {
      chains: declaredChains.map((c) => c.toString()),
      accounts: verifiedAccounts,
    },
    ensip31,
    eacPermissions: {
      canWriteSignal,
      canWritePnl,
      canWriteProtectedIdentity,
    },
  };
}

/**
 * Loads the complete live DarwinDesk ENSv2 fleet from Sepolia.
 */
export async function loadLiveFleetSnapshot(): Promise<FleetSnapshot> {
  const cfg = getPublicEnsConfig();
  const client = createSepoliaPublicClient(cfg.sepoliaRpcUrl);

  const parentDns = dnsEncodeName(cfg.parentDomain);
  const parentLabelHash = BigInt(keccak256(toHex(cfg.parentLabel)));

  const [parentState, parentResolver, subregistryAddr, canonicalSubregistry] = await Promise.all([
    client.readContract({
      address: SEPOLIA_ENSV2_ADDRESSES.ETHRegistry,
      abi: PERMISSIONED_REGISTRY_ABI,
      functionName: 'getState',
      args: [parentLabelHash],
    }),
    safeGetEnsResolver(client, cfg.parentDomain),
    client
      .readContract({
        address: SEPOLIA_ENSV2_ADDRESSES.ETHRegistry,
        abi: PERMISSIONED_REGISTRY_ABI,
        functionName: 'getSubregistry',
        args: [cfg.parentLabel],
      })
      .catch(() => zeroAddress),
    client
      .readContract({
        address: SEPOLIA_ENSV2_ADDRESSES.UniversalHelper,
        abi: UNIVERSAL_HELPER_ABI,
        functionName: 'findCanonicalRegistry',
        args: [parentDns],
      })
      .catch(() => zeroAddress),
  ]);

  const userRegistryAddress = !isZeroAddr(subregistryAddr) ? getAddress(subregistryAddr) : null;
  const isCanonicalRegistry =
    Boolean(userRegistryAddress) &&
    canonicalSubregistry.toLowerCase() === userRegistryAddress!.toLowerCase();

  if (!userRegistryAddress) {
    return {
      chainId: Number(SEPOLIA_CHAIN_ID),
      parentDomain: cfg.parentDomain,
      parentLabel: cfg.parentLabel,
      parentOwner: !isZeroAddr(parentState.latestOwner) ? getAddress(parentState.latestOwner) : null,
      parentResolver: !isZeroAddr(parentResolver) ? parentResolver : null,
      parentExpiry: parentState.expiry > 0n ? Number(parentState.expiry) : null,
      userRegistryAddress: null,
      isCanonicalRegistry: false,
      erc8004RegistryAddress: cfg.erc8004RegistryAddress,
      discoverySource: 'uninitialized',
      agents: [],
      fetchedAt: new Date().toISOString(),
    };
  }

  const { labels, source } = await discoverActiveAgentLabels(
    client,
    userRegistryAddress,
    cfg.userRegistryDeployBlock,
  );

  const agents = await Promise.all(
    labels.map((label) =>
      inspectAgentOnChain(
        client,
        userRegistryAddress,
        label,
        cfg.parentDomain,
        cfg.erc8004RegistryAddress,
      ),
    ),
  );

  return {
    chainId: Number(SEPOLIA_CHAIN_ID),
    parentDomain: cfg.parentDomain,
    parentLabel: cfg.parentLabel,
    parentOwner: !isZeroAddr(parentState.latestOwner) ? getAddress(parentState.latestOwner) : null,
    parentResolver: !isZeroAddr(parentResolver) ? parentResolver : null,
    parentExpiry: parentState.expiry > 0n ? Number(parentState.expiry) : null,
    userRegistryAddress,
    isCanonicalRegistry,
    erc8004RegistryAddress: cfg.erc8004RegistryAddress,
    discoverySource: source,
    agents,
    fetchedAt: new Date().toISOString(),
  };
}

/**
 * Looks up the live UserRegistry for PARENT_DOMAIN via ETHRegistry.getSubregistry.
 */
export async function requireUserRegistryAddress(
  client: SepoliaPublicClient,
  parentLabel: string,
): Promise<Address> {
  const addr = await client.readContract({
    address: SEPOLIA_ENSV2_ADDRESSES.ETHRegistry,
    abi: PERMISSIONED_REGISTRY_ABI,
    functionName: 'getSubregistry',
    args: [parentLabel],
  });
  if (isZeroAddr(addr)) {
    throw new Error(
      `No UserRegistry attached to ${parentLabel}.eth yet. Run \`pnpm ens:bootstrap\` first.`,
    );
  }
  return getAddress(addr);
}

/**
 * Executes an ALLOWED live Sepolia write: the agent EOA updates its own EAC-scoped text records
 * (`darwindesk.signal`, `darwindesk.pnl`) in one PermissionedResolver multicall transaction.
 */
export async function executeAgentRecordsUpdate(params: {
  label: string;
  records: Record<string, string>;
}): Promise<{
  label: string;
  fullName: string;
  agentAddress: Address;
  resolverAddress: Address;
  records: Record<string, string>;
  txHash: Hex;
  etherscanUrl: string;
}> {
  const entries = Object.entries(params.records).filter(([, v]) => v.trim());
  if (entries.length === 0) throw new Error('No ENS records to update.');
  const cfg = getPublicEnsConfig();
  const publicClient = createSepoliaPublicClient(cfg.sepoliaRpcUrl);
  const agentWallet = createSepoliaWalletClient(getAgentPrivateKey(params.label), cfg.sepoliaRpcUrl);

  const userRegistry = await requireUserRegistryAddress(publicClient, cfg.parentLabel);
  const resolverAddress = await publicClient.readContract({
    address: userRegistry,
    abi: PERMISSIONED_REGISTRY_ABI,
    functionName: 'getResolver',
    args: [params.label],
  });
  if (isZeroAddr(resolverAddress)) {
    throw new Error(`No resolver set for ${params.label}.${cfg.parentDomain}`);
  }

  const fullName = `${params.label}.${cfg.parentDomain}`;
  const dnsName = dnsEncodeName(fullName);
  const calls = entries.map(([key, value]) =>
    encodeFunctionData({ abi: PERMISSIONED_RESOLVER_ABI, functionName: 'setText', args: [dnsName, key, value] }),
  );

  const txHash =
    calls.length === 1
      ? await agentWallet.writeContract({
          address: getAddress(resolverAddress),
          abi: PERMISSIONED_RESOLVER_ABI,
          functionName: 'setText',
          args: [dnsName, entries[0][0], entries[0][1]],
        })
      : await agentWallet.writeContract({
          address: getAddress(resolverAddress),
          abi: PERMISSIONED_RESOLVER_ABI,
          functionName: 'multicall',
          args: [calls],
        });

  const receipt = await publicClient.waitForTransactionReceipt({ hash: txHash, confirmations: 1 });
  if (receipt.status !== 'success') {
    throw new Error(`ENS record update reverted for ${fullName}: ${sepoliaTxUrl(txHash)}`);
  }

  return {
    label: params.label,
    fullName,
    agentAddress: agentWallet.account.address,
    resolverAddress: getAddress(resolverAddress),
    records: Object.fromEntries(entries),
    txHash,
    etherscanUrl: sepoliaTxUrl(txHash),
  };
}

/** Single `darwindesk.signal` write (used by the ENS test-update route). */
export async function executeAllowedSignalUpdate(params: { label: string; signalText?: string }) {
  const signalText =
    params.signalText?.trim() ||
    `LIVE SIGNAL (${new Date().toISOString().slice(11, 19)}Z) | ${params.label.toUpperCase()} active bias verified via ENSv2 EAC`;
  const res = await executeAgentRecordsUpdate({ label: params.label, records: { 'darwindesk.signal': signalText } });
  return { ...res, signalText };
}

/**
 * Proves Enhanced Access Control (EAC) tamper protection live against Sepolia:
 * - Cross-agent attack: `attackerLabel` attempts to overwrite `targetLabel`'s `darwindesk.pnl`
 * - Protected-key attack (if attackerLabel === targetLabel): attempts to overwrite `agent-context` or `agent-registration[...]`
 */
export async function simulateTamperAttack(params: {
  attackerLabel: string;
  targetLabel: string;
  key?: string;
  value?: string;
}): Promise<{
  blocked: boolean;
  attackerLabel: string;
  attackerAddress: Address;
  targetFullName: string;
  targetResolver: Address;
  attemptedKey: string;
  revert: DecodedEacRevert;
  resolverUrl: string;
}> {
  const cfg = getPublicEnsConfig();
  const publicClient = createSepoliaPublicClient(cfg.sepoliaRpcUrl);
  const attackerAccount = privateKeyToAccount(getAgentPrivateKey(params.attackerLabel));

  const userRegistry = await requireUserRegistryAddress(publicClient, cfg.parentLabel);
  const targetFullName = `${params.targetLabel}.${cfg.parentDomain}`;
  const targetResolver = await publicClient.readContract({
    address: userRegistry,
    abi: PERMISSIONED_REGISTRY_ABI,
    functionName: 'getResolver',
    args: [params.targetLabel],
  });

  if (isZeroAddr(targetResolver)) {
    throw new Error(`Target ${targetFullName} has no resolver configured`);
  }

  const attemptedKey =
    params.key ||
    (params.attackerLabel === params.targetLabel ? 'agent-context' : 'darwindesk.pnl');
  const attemptedValue = params.value || 'TAMPERED_BY_ROGUE_AGENT';

  try {
    await publicClient.simulateContract({
      account: attackerAccount,
      address: getAddress(targetResolver),
      abi: PERMISSIONED_RESOLVER_ABI,
      functionName: 'setText',
      args: [dnsEncodeName(targetFullName), attemptedKey, attemptedValue],
    });

    return {
      blocked: false,
      attackerLabel: params.attackerLabel,
      attackerAddress: attackerAccount.address,
      targetFullName,
      targetResolver: getAddress(targetResolver),
      attemptedKey,
      revert: {
        isEacRevert: false,
        errorName: 'UNEXPECTED_SUCCESS',
        summary: 'Simulation succeeded unexpectedly — check EAC permissions!',
        rawMessage: '',
      },
      resolverUrl: sepoliaAddressUrl(targetResolver),
    };
  } catch (err) {
    const decoded = decodeEacRevert(err);
    return {
      blocked: true,
      attackerLabel: params.attackerLabel,
      attackerAddress: attackerAccount.address,
      targetFullName,
      targetResolver: getAddress(targetResolver),
      attemptedKey,
      revert: decoded,
      resolverUrl: sepoliaAddressUrl(targetResolver),
    };
  }
}

/**
 * Registers or reuses an ERC-8004 IdentityRegistry agent NFT on Sepolia.
 */
export async function ensureErc8004AgentId(params: {
  publicClient: SepoliaPublicClient;
  walletClient: ReturnType<typeof createSepoliaWalletClient>;
  erc8004Registry: Address;
  label: string;
  agentUri: string;
}): Promise<{ agentId: bigint; txHash?: Hex }> {
  const configured = getConfiguredErc8004AgentId(params.label);
  if (configured !== undefined) {
    return { agentId: configured };
  }

  const txHash = await params.walletClient.writeContract({
    address: params.erc8004Registry,
    abi: ERC8004_IDENTITY_REGISTRY_ABI,
    functionName: 'register',
    args: [params.agentUri],
  });
  const receipt = await params.publicClient.waitForTransactionReceipt({
    hash: txHash,
    confirmations: 1,
  });
  const logs = parseEventLogs({
    abi: ERC8004_IDENTITY_REGISTRY_ABI,
    eventName: 'Registered',
    logs: receipt.logs,
  });
  if (logs.length === 0) {
    throw new Error(`ERC-8004 Registered event not found in tx ${txHash}`);
  }
  return { agentId: logs[0].args.agentId, txHash };
}

/**
 * Full single-agent provisioning helper:
 * - Deploys dedicated PermissionedResolver proxy (with initial records written in `initialize.calls`)
 * - Signs ENSIP-28 EIP-712 Consent for Sepolia + Hedera Testnet
 * - Encodes ENSIP-31 payment preferences
 * - Grants argument-scoped `ROLE_SET_TEXT` ONLY for `darwindesk.signal` & `darwindesk.pnl`
 * - Registers subname in `UserRegistry` with `roleBitmap = 0n` (zero escalation privileges)
 */
export async function spawnAgentSubname(params: {
  label: string;
  agentPrivateKey?: Hex;
  expirySeconds?: bigint;
}): Promise<{
  label: string;
  fullName: string;
  agentAddress: Address;
  resolverAddress: Address;
  erc8004AgentId: bigint;
  alreadyRegistered: boolean;
  deployResolverTxHash: Hex | null;
  grantRolesTxHash: Hex | null;
  registerSubnameTxHash: Hex | null;
}> {
  const cfg = getPublicEnsConfig();
  const publicClient = createSepoliaPublicClient(cfg.sepoliaRpcUrl);
  const ownerWallet = createSepoliaWalletClient(getDeskOwnerPrivateKey(), cfg.sepoliaRpcUrl);
  const agentKey = params.agentPrivateKey ?? getAgentPrivateKey(params.label);
  const agentAccount = privateKeyToAccount(agentKey);
  const agentWallet = createSepoliaWalletClient(agentKey, cfg.sepoliaRpcUrl);

  const userRegistry = await requireUserRegistryAddress(publicClient, cfg.parentLabel);
  const fullName = `${params.label}.${cfg.parentDomain}`;

  // Idempotent guard: if next-gen subname is already REGISTERED, skip re-deploying & re-registering
  const existingState = await publicClient.readContract({
    address: userRegistry,
    abi: PERMISSIONED_REGISTRY_ABI,
    functionName: 'getState',
    args: [BigInt(keccak256(toHex(params.label)))],
  });
  if (existingState.status === 2) {
    const existingResolver = await publicClient.readContract({
      address: userRegistry,
      abi: PERMISSIONED_REGISTRY_ABI,
      functionName: 'getResolver',
      args: [params.label],
    });
    const configuredId = getConfiguredErc8004AgentId(params.label);
    let erc8004AgentId = configuredId ?? 0n;
    if (configuredId === undefined) {
      const idText = await safeGetEnsText(publicClient, fullName, 'erc8004.agentId').catch(() => null);
      if (idText && /^\d+$/.test(idText.trim())) {
        erc8004AgentId = BigInt(idText.trim());
      }
    }
    return {
      label: params.label,
      fullName,
      agentAddress: agentAccount.address,
      resolverAddress: getAddress(existingResolver),
      erc8004AgentId,
      alreadyRegistered: true,
      deployResolverTxHash: null,
      grantRolesTxHash: null,
      registerSubnameTxHash: null,
    };
  }

  const profile = getAgentProfile(params.label);
  const endpoints: Ensip26Endpoints = buildAgentEndpoints(params.label, cfg.appBaseUrl);

  // Determine expiry (capped by parent domain expiry if available)
  let expiry = params.expirySeconds;
  if (!expiry) {
    const parentState = await publicClient.readContract({
      address: SEPOLIA_ENSV2_ADDRESSES.ETHRegistry,
      abi: PERMISSIONED_REGISTRY_ABI,
      functionName: 'getState',
      args: [BigInt(keccak256(toHex(cfg.parentLabel)))],
    });
    const oneYearFromNow = BigInt(Math.floor(Date.now() / 1000)) + 365n * 24n * 60n * 60n;
    expiry =
      parentState.expiry > 0n && parentState.expiry < oneYearFromNow
        ? parentState.expiry
        : oneYearFromNow;
  }

  // Mint or load ERC-8004 identity (owned by agent wallet so agent NFT ownership matches!)
  const { agentId: erc8004AgentId } = await ensureErc8004AgentId({
    publicClient,
    walletClient: agentWallet,
    erc8004Registry: cfg.erc8004RegistryAddress,
    label: params.label,
    agentUri: endpoints.a2a,
  });

  // ENSIP-25 + ENSIP-26 + operational records
  const ensip25Key = buildEnsip25Key(SEPOLIA_CHAIN_ID, cfg.erc8004RegistryAddress, erc8004AgentId);
  const contextMarkdown = buildAgentContext({
    profile,
    ensName: fullName,
    appBaseUrl: cfg.appBaseUrl,
    erc8004Registry: cfg.erc8004RegistryAddress,
    erc8004ChainId: SEPOLIA_CHAIN_ID,
    erc8004AgentId,
  });

  const texts = [
    { key: ensip25Key, value: '1' },
    { key: 'erc8004.agentId', value: erc8004AgentId.toString(10) },
    { key: 'agent-context', value: contextMarkdown },
    { key: 'agent-endpoint[mcp]', value: endpoints.mcp },
    { key: 'agent-endpoint[a2a]', value: endpoints.a2a },
    { key: 'agent-endpoint[web]', value: endpoints.web },
    { key: 'darwindesk.signal', value: profile.defaultSignal },
    { key: 'darwindesk.pnl', value: profile.defaultPnl },
  ];

  // ENSIP-28: Sign EIP-712 Consent for both Ethereum Sepolia and Hedera Testnet
  const nowSec = BigInt(Math.floor(Date.now() / 1000));
  const consentExpiry = nowSec + 365n * 24n * 60n * 60n; // 1 year (< 2 year max)
  const ownedChains = [SEPOLIA_CHAIN_ID, cfg.hederaChainId];

  const [sepoliaSig, hederaSig] = await Promise.all([
    signEnsip28Consent({
      account: agentAccount,
      ensName: fullName,
      ensChainId: SEPOLIA_CHAIN_ID,
      accountChainId: SEPOLIA_CHAIN_ID,
      expiresAt: consentExpiry,
    }),
    signEnsip28Consent({
      account: agentAccount,
      ensName: fullName,
      ensChainId: SEPOLIA_CHAIN_ID,
      accountChainId: cfg.hederaChainId,
      expiresAt: consentExpiry,
    }),
  ]);

  const paymentPrefBytes = encodePaymentPreferences(
    getDefaultAgentPaymentAssets(cfg.hederaChainId),
  );

  const dataRecords = [
    { key: buildEnsip28ChainsKey(), value: encodeOwnedAccountChains(ownedChains) },
    {
      key: buildEnsip28AccountsKey(SEPOLIA_CHAIN_ID),
      value: encodeOwnedAccountsList([agentAccount.address]),
    },
    {
      key: buildEnsip28ProofKey(SEPOLIA_CHAIN_ID, agentAccount.address),
      value: encodeOwnedAccountProof(consentExpiry, sepoliaSig),
    },
    {
      key: buildEnsip28AccountsKey(cfg.hederaChainId),
      value: encodeOwnedAccountsList([agentAccount.address]),
    },
    {
      key: buildEnsip28ProofKey(cfg.hederaChainId, agentAccount.address),
      value: encodeOwnedAccountProof(consentExpiry, hederaSig),
    },
    { key: ENSIP31_DATA_KEY, value: paymentPrefBytes },
  ];

  const initialCalls = buildAgentInitialRecordCalls({
    ensName: fullName,
    agentAddress: agentAccount.address,
    texts,
    dataRecords,
  });

  const { resolverAddress, txHash: deployResolverTxHash } = await deployPermissionedResolverProxy({
    publicClient,
    walletClient: ownerWallet,
    saltSeed: `${fullName}:${Date.now()}`,
    initialCalls,
  });

  // Grant scoped ROLE_SET_TEXT strictly for darwindesk.signal and darwindesk.pnl
  const grantCalls = buildGrantScopedTextCalls(AGENT_MUTABLE_TEXT_KEYS, agentAccount.address);
  const grantRolesTxHash = await ownerWallet.writeContract({
    address: resolverAddress,
    abi: PERMISSIONED_RESOLVER_ABI,
    functionName: 'multicall',
    args: [grantCalls],
  });
  await publicClient.waitForTransactionReceipt({ hash: grantRolesTxHash, confirmations: 1 });

  // Register subname in UserRegistry with 0n roleBitmap (zero escalation/transfer rights for agent)
  const registerSubnameTxHash = await ownerWallet.writeContract({
    address: userRegistry,
    abi: PERMISSIONED_REGISTRY_ABI,
    functionName: 'register',
    args: [params.label, agentAccount.address, zeroAddress, resolverAddress, 0n, expiry],
  });
  await publicClient.waitForTransactionReceipt({ hash: registerSubnameTxHash, confirmations: 1 });

  return {
    label: params.label,
    fullName,
    agentAddress: agentAccount.address,
    resolverAddress,
    erc8004AgentId,
    alreadyRegistered: false,
    deployResolverTxHash,
    grantRolesTxHash,
    registerSubnameTxHash,
  };
}

/**
 * Prunes a losing agent subname on-chain cleanly and idempotently:
 * 1. If already unregistered, returns cleanly without failing so retries recover mid-flight timeouts.
 * 2. Otherwise revokes its EAC permissions on its PermissionedResolver proxy.
 * 3. Calls UserRegistry.unregister(currentTokenId) to burn its ERC-1155 token.
 */
export async function pruneAgentSubname(label: string): Promise<{
  label: string;
  fullName: string;
  alreadyUnregistered: boolean;
  revokedResolverRolesTxHash: Hex | null;
  unregisterTxHash: Hex | null;
}> {
  const cfg = getPublicEnsConfig();
  const publicClient = createSepoliaPublicClient(cfg.sepoliaRpcUrl);
  const ownerWallet = createSepoliaWalletClient(getDeskOwnerPrivateKey(), cfg.sepoliaRpcUrl);
  const userRegistry = await requireUserRegistryAddress(publicClient, cfg.parentLabel);
  const fullName = `${label}.${cfg.parentDomain}`;

  const labelhash = BigInt(keccak256(toHex(label)));
  const state = await publicClient.readContract({
    address: userRegistry,
    abi: PERMISSIONED_REGISTRY_ABI,
    functionName: 'getState',
    args: [labelhash],
  });

  if (state.status !== 2) {
    return {
      label,
      fullName,
      alreadyUnregistered: true,
      revokedResolverRolesTxHash: null,
      unregisterTxHash: null,
    };
  }

  const resolverAddress = await publicClient.readContract({
    address: userRegistry,
    abi: PERMISSIONED_REGISTRY_ABI,
    functionName: 'getResolver',
    args: [label],
  });

  let revokedResolverRolesTxHash: Hex | null = null;
  if (!isZeroAddr(resolverAddress) && !isZeroAddr(state.latestOwner)) {
    const revokeCalls = AGENT_MUTABLE_TEXT_KEYS.map((key) =>
      encodeFunctionData({
        abi: PERMISSIONED_RESOLVER_ABI,
        functionName: 'revokeRoles',
        args: [textKeyResource(key), RESOLVER_ROLES.ROLE_SET_TEXT, state.latestOwner],
      }),
    );
    revokedResolverRolesTxHash = await ownerWallet.writeContract({
      address: getAddress(resolverAddress),
      abi: PERMISSIONED_RESOLVER_ABI,
      functionName: 'multicall',
      args: [revokeCalls],
    });
    await publicClient.waitForTransactionReceipt({ hash: revokedResolverRolesTxHash, confirmations: 1 });
  }

  // Always pass fresh state.tokenId (ENSv2 mutable token IDs!)
  const unregisterTxHash = await ownerWallet.writeContract({
    address: userRegistry,
    abi: PERMISSIONED_REGISTRY_ABI,
    functionName: 'unregister',
    args: [state.tokenId],
  });
  await publicClient.waitForTransactionReceipt({ hash: unregisterTxHash, confirmations: 1 });

  return {
    label,
    fullName,
    alreadyUnregistered: false,
    revokedResolverRolesTxHash,
    unregisterTxHash,
  };
}

/**
 * Predicts next generation label when evolving an agent (e.g. momentum -> momentum-v2 -> momentum-v3).
 */
export function nextGenerationLabel(currentLabel: string): string {
  const match = currentLabel.match(/^([a-z0-9-]+?)(?:-v(\d+))?$/);
  const base = match?.[1] ?? currentLabel;
  const currentGen = match?.[2] ? Number(match[2]) : 1;
  return `${base}-v${currentGen + 1}`;
}

export async function deployUserRegistryProxyForParent(params: {
  publicClient: SepoliaPublicClient;
  ownerWallet: ReturnType<typeof createSepoliaWalletClient>;
  parentDomain: string;
}): Promise<{ userRegistryAddress: Address; deployBlock: bigint; txHash: Hex }> {
  const { publicClient, ownerWallet, parentDomain } = params;
  const deployer = ownerWallet.account.address;
  const domainNode = namehash(normalize(parentDomain));

  let version = 0n;
  let chosenSalt = 0n;
  while (version < 20n) {
    const salt = BigInt(
      keccak256(
        encodeAbiParameters(
          [{ type: 'bytes32' }, { type: 'bytes32' }, { type: 'uint256' }],
          [keccak256(stringToHex('UserRegistry')), domainNode, version],
        ),
      ),
    );
    const predicted = await predictVerifiableProxyAddress({
      client: publicClient,
      deployer,
      salt,
    });
    const code = await publicClient.getCode({ address: predicted });
    if (!code || code === '0x') {
      chosenSalt = salt;
      break;
    }
    version += 1n;
  }

  const initData = encodeFunctionData({
    abi: PERMISSIONED_REGISTRY_ABI,
    functionName: 'initialize',
    args: [[{ account: deployer, roleBitmap: ALL_EAC_ROLES }]],
  });

  const txHash = await ownerWallet.writeContract({
    address: SEPOLIA_ENSV2_ADDRESSES.VerifiableFactory,
    abi: VERIFIABLE_FACTORY_ABI,
    functionName: 'deployProxy',
    args: [SEPOLIA_ENSV2_ADDRESSES.UserRegistryImpl, chosenSalt, initData],
  });
  const receipt = await publicClient.waitForTransactionReceipt({ hash: txHash, confirmations: 1 });
  const logs = parseEventLogs({
    abi: VERIFIABLE_FACTORY_ABI,
    eventName: 'ProxyDeployed',
    logs: receipt.logs,
  });

  if (logs.length === 0) {
    throw new Error(`ProxyDeployed event missing in tx ${txHash}`);
  }

  return {
    userRegistryAddress: logs[0].args.proxyAddress,
    deployBlock: receipt.blockNumber,
    txHash,
  };
}
