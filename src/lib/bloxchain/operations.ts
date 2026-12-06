import {
  EngineBlox,
  explainError,
  type FlowReadiness,
  fromContractValue,
  getActionsFromBitmap,
  GUARD_CONTROLLER_FUNCTION_SELECTORS,
  metaTxDeadlineFor,
  TxAction,
  txActionName,
  txIdFromReceipt,
  TxStatus,
  txStatusName,
} from '@bloxchain/sdk';
import { ALL_ERROR_ABI, basicAccountAbi } from '@bloxchain/sdk/abi';
import {
  Address,
  decodeAbiParameters,
  formatEther,
  formatUnits,
  Hex,
  isAddress,
  isAddressEqual,
  parseUnits,
} from 'viem';
import { getAgentPrivateKey, getUserWalletPrivateKey } from '../config/env';
import { FLEET_AGENTS, type FleetAgentId, ROGUE_CALLERS } from '../config/fleet';
import {
  getSepoliaVaultTokens,
  getVaultTokenByAddress,
  getWhitelistedVaultTokens,
  type VaultTokenSymbol,
  type WhitelistedVaultSymbol,
} from '../config/tokens';
import { MOCK_ERC20_ABI } from '../ens/abis';
import { SEPOLIA_ENSV2_ADDRESSES, sepoliaAddressUrl, sepoliaTxUrl } from '../ens/addresses';
import { createSepoliaPublicClient, createSepoliaWalletClient } from '../ens/clients';
import { createBloxchainWrappers, resolveBasicAccountAddress } from './clients';
import {
  type DeskBloxchainActors,
  ERC20_TRANSFER_OPERATION,
  getBloxchainRoleCatalog,
  getOfficialSepoliaBloxchainConfig,
  type OfficialSepoliaBloxchainConfig,
  resolveDeskBloxchainActors,
} from './config';
import {
  buildErc20TransferParams,
  checkDeskExecutionReadiness,
  META_TX_EXECUTION_OUTER_GAS,
} from './policy';

export interface BloxchainRoleMemberView {
  address: Address;
  ensName: string;
}

export interface BloxchainPermissionView {
  functionSelector: Hex;
  actions: string[];
  handlerForSelectors: Hex[];
}

export interface BloxchainRoleMatrixRow {
  roleName: string;
  roleHash: Hex;
  isProtected: boolean;
  exists: boolean;
  maxWallets: string;
  members: BloxchainRoleMemberView[];
  permissions: BloxchainPermissionView[];
}

export interface DecodedTransferIntent {
  recipient: Address;
  tokenSymbol: VaultTokenSymbol | 'UNKNOWN';
  decimals: number;
  /** Human amount formatted with the token's own decimals. */
  amount: string;
}

export interface VaultTokenBalance {
  symbol: VaultTokenSymbol;
  address: Address;
  decimals: number;
  balance: string;
}

export interface ZeroRoleAgentStatus {
  id: FleetAgentId;
  ensName: string;
  address: Address;
  assignedRoleCount: number;
  note: string;
}

export interface BloxchainTxRecordView {
  txId: string;
  statusCode: number;
  statusName: string;
  releaseTime: string;
  releaseAtIso: string;
  requester: Address;
  requesterEnsName: string;
  target: Address;
  executionSelector: Hex;
  decodedTransfer?: DecodedTransferIntent;
}

export interface BloxchainTreasuryState {
  configured: boolean;
  setupReason?: string;
  chainId: number;
  accountAddress?: Address;
  accountExplorerUrl?: string;
  protocolVersion?: string;
  owner?: Address;
  recovery?: Address;
  broadcasters?: Address[];
  timeLockPeriodSec?: string;
  sepoliaEthBalance?: string;
  mockDaiAddress: Address;
  vaultBalances: VaultTokenBalance[];
  whitelistedTargets: Address[];
  readiness?: FlowReadiness;
  roles: BloxchainRoleMatrixRow[];
  zeroRoleAgents: ZeroRoleAgentStatus[];
  pendingTransactions: BloxchainTxRecordView[];
  recentTransactions: BloxchainTxRecordView[];
  officialConfig: {
    basicFactory: Address;
    basicAccountImplementation: Address;
    guardControllerDefinitions: Address;
    runtimeRbacDefinitions: Address;
    sendGasLimit: string;
  };
  actors: DeskBloxchainActors;
}

export interface AllowedTradeResult {
  status: 'EXECUTED';
  txHash: Hex;
  explorerUrl: string;
  accountAddress: Address;
  txId?: string;
  signerEnsName: string;
  broadcasterEnsName: string;
  recipient: Address;
  tokenSymbol: WhitelistedVaultSymbol;
  amount: string;
  treasuryBalanceBefore: string;
  treasuryBalanceAfter: string;
}

export type RejectionDemoMode = 'rogue-target' | 'unauthorized-caller';

export interface RejectedActionProof {
  status: 'REJECTED_BY_GUARDRAIL';
  mode: RejectionDemoMode;
  accountAddress: Address;
  callerAddress: Address;
  callerEnsName: string;
  targetContract: Address;
  targetLabel: string;
  functionSelector: Hex;
  amount: string;
  errorName: string;
  explanation: string;
  rawRevert?: Hex;
  txHash?: Hex;
  explorerUrl?: string;
  onChainReceiptStatus?: 'reverted' | 'success';
}

export interface HoldRequestResult {
  status: 'HELD_PENDING_TIMELOCK';
  txHash: Hex;
  explorerUrl: string;
  accountAddress: Address;
  txId: string;
  releaseTime: string;
  releaseAtIso: string;
  requesterEnsName: string;
  recipient: Address;
  tokenSymbol: WhitelistedVaultSymbol;
  amount: string;
}

export interface CancelHoldResult {
  status: 'CANCELLED';
  txHash: Hex;
  explorerUrl: string;
  accountAddress: Address;
  txId: string;
  cancelledByEnsName: string;
}

export interface ApproveHoldResult {
  status: 'APPROVED';
  txHash: Hex;
  explorerUrl: string;
  accountAddress: Address;
  txId: string;
  approvedByEnsName: string;
}

export function normalizeRoleInfo(
  raw: unknown,
  fallbackName: string,
  fallbackProtected: boolean,
): { roleName: string; maxWallets: bigint; walletCount: bigint; isProtected: boolean } {
  if (Array.isArray(raw)) {
    return {
      roleName: typeof raw[0] === 'string' && raw[0] ? raw[0] : fallbackName,
      maxWallets: typeof raw[2] === 'bigint' ? raw[2] : BigInt(raw[2] ?? 0),
      walletCount: typeof raw[3] === 'bigint' ? raw[3] : BigInt(raw[3] ?? 0),
      isProtected: typeof raw[4] === 'boolean' ? raw[4] : fallbackProtected,
    };
  }
  if (raw && typeof raw === 'object') {
    const obj = raw as {
      roleName?: unknown;
      maxWallets?: unknown;
      walletCount?: unknown;
      isProtected?: unknown;
    };
    return {
      roleName: typeof obj.roleName === 'string' && obj.roleName ? obj.roleName : fallbackName,
      maxWallets: typeof obj.maxWallets === 'bigint' ? obj.maxWallets : BigInt((obj.maxWallets as number | string | undefined) ?? 0),
      walletCount: typeof obj.walletCount === 'bigint' ? obj.walletCount : BigInt((obj.walletCount as number | string | undefined) ?? 0),
      isProtected: typeof obj.isProtected === 'boolean' ? obj.isProtected : fallbackProtected,
    };
  }
  return {
    roleName: fallbackName,
    maxWallets: 0n,
    walletCount: 0n,
    isProtected: fallbackProtected,
  };
}

function mapAddressToEnsName(address: Address, actors: DeskBloxchainActors): string {
  const candidates = [actors.owner, actors.user, ...FLEET_AGENTS.map((a) => actors[a.id])];
  const found = candidates.find((c) => isAddressEqual(c.address, address));
  return found ? found.ensName : `${address.slice(0, 8)}...${address.slice(-4)}`;
}

function serializeOfficialConfig(cfg: OfficialSepoliaBloxchainConfig) {
  return {
    basicFactory: cfg.basicFactory,
    basicAccountImplementation: cfg.basicAccountImplementation,
    guardControllerDefinitions: cfg.guardControllerDefinitions,
    runtimeRbacDefinitions: cfg.runtimeRbacDefinitions,
    sendGasLimit: cfg.sendGasLimit.toString(),
  };
}

/** Decodes an ERC20 transfer intent against any vault token (amount uses the target token's decimals). */
export function decodeVaultTransferIntent(
  target: Address,
  executionSelector: Hex,
  executionParams: Hex,
): DecodedTransferIntent | undefined {
  if (executionSelector.toLowerCase() !== EngineBlox.ERC20_TRANSFER_SELECTOR.toLowerCase()) {
    return undefined;
  }
  try {
    const [recipient, amount] = decodeAbiParameters(
      [{ type: 'address' }, { type: 'uint256' }],
      executionParams,
    );
    const token = getVaultTokenByAddress(target);
    const decimals = token?.decimals ?? 18;
    return {
      recipient,
      tokenSymbol: token?.symbol ?? 'UNKNOWN',
      decimals,
      amount: formatUnits(amount, decimals),
    };
  } catch {
    return undefined;
  }
}

function requireVaultToken(symbol: WhitelistedVaultSymbol) {
  const token = getSepoliaVaultTokens()[symbol];
  if (!token?.address) {
    throw new Error(`${symbol} address is not configured. Run \`pnpm migrate:v2\` and sync env.`);
  }
  return { ...token, address: token.address };
}

export async function getTreasuryState(
  explicitAccountAddress?: Address,
): Promise<BloxchainTreasuryState> {
  const publicClient = createSepoliaPublicClient();
  const cfg = getOfficialSepoliaBloxchainConfig();
  const actors = resolveDeskBloxchainActors();

  const vaultTokens = getWhitelistedVaultTokens();

  let accountAddress: Address;
  try {
    accountAddress = explicitAccountAddress ?? (await resolveBasicAccountAddress(publicClient));
  } catch (err) {
    return {
      configured: false,
      setupReason: err instanceof Error ? err.message : String(err),
      chainId: cfg.chainId,
      mockDaiAddress: SEPOLIA_ENSV2_ADDRESSES.MockDAI,
      vaultBalances: [],
      whitelistedTargets: [],
      roles: [],
      zeroRoleAgents: ROGUE_CALLERS.map((id) => ({
        id,
        ensName: actors[id].ensName,
        address: actors[id].address,
        assignedRoleCount: 0,
        note: 'Treasury not yet deployed.',
      })),
      pendingTransactions: [],
      recentTransactions: [],
      officialConfig: serializeOfficialConfig(cfg),
      actors,
    };
  }

  const { secureOwnable, runtimeRbac, guardController } = createBloxchainWrappers({
    publicClient,
    accountAddress,
    readAs: actors.owner.address,
  });

  const [
    owner,
    recovery,
    broadcasters,
    timeLockPeriodSec,
    protocolVersion,
    rawEthBalance,
    rawVaultBalances,
    supportedRoles,
    whitelistedTargets,
    readiness,
    pendingIds,
    historyRecords,
    zeroRoleAgentRoles,
  ] = await Promise.all([
    secureOwnable.owner(),
    secureOwnable.getRecovery(),
    secureOwnable.getBroadcasters(),
    secureOwnable.getTimeLockPeriodSec(),
    secureOwnable.protocolVersion(),
    publicClient.getBalance({ address: accountAddress }),
    Promise.all(
      vaultTokens.map((t) =>
        publicClient
          .readContract({ address: t.address, abi: MOCK_ERC20_ABI, functionName: 'balanceOf', args: [accountAddress] })
          .catch(() => 0n),
      ),
    ),
    runtimeRbac.getSupportedRoles(actors.owner.address),
    guardController.getFunctionWhitelistTargets(
      EngineBlox.ERC20_TRANSFER_SELECTOR as Hex,
      actors.owner.address,
    ),
    checkDeskExecutionReadiness(guardController),
    guardController.getPendingTransactions(actors.owner.address),
    guardController.getTransactionHistory(1n, 25n, actors.owner.address).catch(() => []),
    Promise.all(ROGUE_CALLERS.map((id) => runtimeRbac.getWalletRoles(actors[id].address, actors.owner.address))),
  ]);

  const roleSet = new Set(supportedRoles.map((r) => r.toLowerCase()));
  const catalog = getBloxchainRoleCatalog();
  const orderedRoles = [
    catalog.OWNER_ROLE,
    catalog.BROADCASTER_ROLE,
    catalog.RECOVERY_ROLE,
    catalog.RISK_APPROVER,
    catalog.DESK_REQUESTER,
  ];

  const roles: BloxchainRoleMatrixRow[] = [];
  for (const entry of orderedRoles) {
    if (!roleSet.has(entry.hash.toLowerCase())) {
      roles.push({
        roleName: entry.name,
        roleHash: entry.hash,
        isProtected: entry.isProtected,
        exists: false,
        maxWallets: '0',
        members: [],
        permissions: [],
      });
      continue;
    }

    const [roleInfo, wallets, rawPerms] = await Promise.all([
      runtimeRbac.getRole(entry.hash, actors.owner.address),
      runtimeRbac.getAuthorizedWallets(entry.hash, actors.owner.address),
      runtimeRbac.getActiveRolePermissions(entry.hash, actors.owner.address),
    ]);

    const permissions: BloxchainPermissionView[] = (
      (rawPerms ?? []) as Array<{
        functionSelector: Hex;
        grantedActionsBitmap: number | bigint;
        handlerForSelectors?: readonly Hex[];
      }>
    ).map((perm) => {
      const bitmap = fromContractValue(perm.grantedActionsBitmap ?? 0);
      return {
        functionSelector: perm.functionSelector,
        actions: getActionsFromBitmap(bitmap).map((a) => txActionName(a)),
        handlerForSelectors: [...(perm.handlerForSelectors ?? [])],
      };
    });

    const normalizedRole = normalizeRoleInfo(roleInfo, entry.name, entry.isProtected);

    roles.push({
      roleName: normalizedRole.roleName,
      roleHash: entry.hash,
      isProtected: normalizedRole.isProtected,
      exists: true,
      maxWallets: normalizedRole.maxWallets.toString(),
      members: (wallets ?? []).map((addr) => ({
        address: addr,
        ensName: mapAddressToEnsName(addr, actors),
      })),
      permissions,
    });
  }

  const formatRecord = (rec: {
    txId?: bigint;
    status?: number;
    releaseTime?: bigint;
    params?: {
      requester?: Address;
      target?: Address;
      executionSelector?: Hex;
      executionParams?: Hex;
    };
  }): BloxchainTxRecordView => {
    const txId = rec?.txId ?? 0n;
    const status = Number(rec?.status ?? 0);
    const releaseTime = rec?.releaseTime ?? 0n;
    const requester = rec?.params?.requester ?? ('0x0000000000000000000000000000000000000000' as Address);
    const target = rec?.params?.target ?? ('0x0000000000000000000000000000000000000000' as Address);
    const executionSelector = rec?.params?.executionSelector ?? ('0x00000000' as Hex);
    const executionParams = rec?.params?.executionParams ?? ('0x' as Hex);

    return {
      txId: txId.toString(),
      statusCode: status,
      statusName: txStatusName(status),
      releaseTime: releaseTime.toString(),
      releaseAtIso:
        releaseTime > 0n
          ? new Date(Number(releaseTime) * 1000).toISOString()
          : 'Immediate / N/A',
      requester,
      requesterEnsName: mapAddressToEnsName(requester, actors),
      target,
      executionSelector,
      decodedTransfer: decodeVaultTransferIntent(target, executionSelector, executionParams),
    };
  };

  const pendingRecordsRaw = await Promise.all(
    pendingIds.map((id) => guardController.getTransaction(id, actors.owner.address)),
  );

  const pendingTransactions = pendingRecordsRaw
    .map(formatRecord)
    .sort((a, b) => Number(BigInt(b.txId) - BigInt(a.txId)));

  const recentTransactions = [...historyRecords]
    .map(formatRecord)
    .sort((a, b) => Number(BigInt(b.txId) - BigInt(a.txId)))
    .slice(0, 12);

  return {
    configured: true,
    chainId: cfg.chainId,
    accountAddress,
    accountExplorerUrl: sepoliaAddressUrl(accountAddress),
    protocolVersion,
    owner,
    recovery,
    broadcasters,
    timeLockPeriodSec: (timeLockPeriodSec ?? 0n).toString(),
    sepoliaEthBalance: formatEther(rawEthBalance),
    mockDaiAddress: SEPOLIA_ENSV2_ADDRESSES.MockDAI,
    vaultBalances: vaultTokens.map((t, i) => ({
      symbol: t.symbol,
      address: t.address,
      decimals: t.decimals,
      balance: formatUnits(rawVaultBalances[i] ?? 0n, t.decimals),
    })),
    whitelistedTargets,
    readiness,
    roles,
    zeroRoleAgents: ROGUE_CALLERS.map((id, i) => {
      const assigned = zeroRoleAgentRoles[i] ?? [];
      return {
        id,
        ensName: actors[id].ensName,
        address: actors[id].address,
        assignedRoleCount: assigned.length,
        note:
          assigned.length === 0
            ? 'Zero execution roles assigned — any trade attempt reverts NoPermission.'
            : `Unexpected roles assigned: ${assigned.join(', ')}`,
      };
    }),
    pendingTransactions,
    recentTransactions,
    officialConfig: serializeOfficialConfig(cfg),
    actors,
  };
}

export async function executeAllowedTrade(input?: {
  token?: WhitelistedVaultSymbol;
  recipient?: string;
  amount?: string;
  accountAddress?: Address;
}): Promise<AllowedTradeResult> {
  const publicClient = createSepoliaPublicClient();
  const actors = resolveDeskBloxchainActors();
  const accountAddress = input?.accountAddress ?? (await resolveBasicAccountAddress(publicClient));
  const token = requireVaultToken(input?.token ?? 'MockUSDC');

  const targetRecipient: Address =
    input?.recipient && isAddress(input.recipient) ? input.recipient : actors.user.address;
  const amountText = input?.amount?.trim() || '0.1';
  const decimals = token.decimals;
  const rawAmount = parseUnits(amountText, decimals);
  if (rawAmount <= 0n) {
    throw new Error(`Trade amount must be greater than zero ${token.symbol}.`);
  }

  const rawBalanceBefore = await publicClient.readContract({
    address: token.address,
    abi: MOCK_ERC20_ABI,
    functionName: 'balanceOf',
    args: [accountAddress],
  });

  if (rawBalanceBefore < rawAmount) {
    throw new Error(
      `Treasury BasicAccount (${accountAddress}) holds ${formatUnits(rawBalanceBefore, decimals)} ${token.symbol}, which is less than ${amountText} ${token.symbol}.`,
    );
  }

  const riskPrivateKey = getAgentPrivateKey('risk');
  const broadcasterPrivateKey = getAgentPrivateKey('momentum');
  const broadcasterWallet = createSepoliaWalletClient(broadcasterPrivateKey);

  const { guardController: riskGuard, metaTxSigner } = createBloxchainWrappers({
    publicClient,
    accountAddress,
    readAs: actors.owner.address,
  });
  const { guardController: broadcasterGuard } = createBloxchainWrappers({
    publicClient,
    accountAddress,
    walletClient: broadcasterWallet,
    readAs: actors.owner.address,
  });

  const executionParams = buildErc20TransferParams(targetRecipient, rawAmount);
  const deadline = await metaTxDeadlineFor(publicClient, 600n);
  const metaTxParams = await riskGuard.createMetaTxParams(
    accountAddress,
    GUARD_CONTROLLER_FUNCTION_SELECTORS.REQUEST_AND_APPROVE_EXECUTION_SELECTOR,
    TxAction.SIGN_META_REQUEST_AND_APPROVE,
    deadline,
    0n,
    actors.risk.address,
  );

  const unsigned = await metaTxSigner.createUnsignedMetaTransactionForNew(
    {
      requester: actors.risk.address,
      target: token.address,
      value: 0n,
      gasLimit: 500_000n,
      operationType: ERC20_TRANSFER_OPERATION,
      executionSelector: EngineBlox.ERC20_TRANSFER_SELECTOR as Hex,
      executionParams,
    },
    metaTxParams,
  );

  const signed = await metaTxSigner.signMetaTransaction(unsigned, actors.risk.address, riskPrivateKey);
  const txRes = await broadcasterGuard.requestAndApproveExecution(signed, {
    from: actors.momentum.address,
    gas: META_TX_EXECUTION_OUTER_GAS,
  });
  const receipt = await broadcasterGuard.waitForTransactionAndAssertInner(txRes, {
    abi: ALL_ERROR_ABI,
  });

  const txId = txIdFromReceipt(receipt, { address: accountAddress });
  const rawBalanceAfter = await publicClient.readContract({
    address: token.address,
    abi: MOCK_ERC20_ABI,
    functionName: 'balanceOf',
    args: [accountAddress],
  });

  return {
    status: 'EXECUTED',
    txHash: txRes.hash,
    explorerUrl: sepoliaTxUrl(txRes.hash),
    accountAddress,
    txId: txId?.toString(),
    signerEnsName: actors.risk.ensName,
    broadcasterEnsName: actors.momentum.ensName,
    recipient: targetRecipient,
    tokenSymbol: token.symbol as WhitelistedVaultSymbol,
    amount: amountText,
    treasuryBalanceBefore: formatUnits(rawBalanceBefore, decimals),
    treasuryBalanceAfter: formatUnits(rawBalanceAfter, decimals),
  };
}

export async function simulateAndProveRejectedAction(input: {
  mode: RejectionDemoMode;
  /** Zero-role fleet agent used for the unauthorized-caller proof. */
  caller?: FleetAgentId;
  amount?: string;
  broadcast?: boolean;
  accountAddress?: Address;
}): Promise<RejectedActionProof> {
  const publicClient = createSepoliaPublicClient();
  const actors = resolveDeskBloxchainActors();
  const accountAddress = input.accountAddress ?? (await resolveBasicAccountAddress(publicClient));

  const amountText = input.amount?.trim() || '25';
  const decimals = 6;
  const rawAmount = parseUnits(amountText, decimals);

  const isRogueTarget = input.mode === 'rogue-target';
  const rogueId: FleetAgentId = input.caller ?? 'contrarian';
  if (!isRogueTarget && !ROGUE_CALLERS.includes(rogueId)) {
    throw new Error(`${rogueId} holds a Bloxchain role; pick a zero-role caller (${ROGUE_CALLERS.join(', ')}).`);
  }
  // Rogue target needs a caller that holds DESK_REQUESTER, so the revert is TargetNotWhitelisted, not NoPermission.
  const caller = isRogueTarget ? actors.user : actors[rogueId];
  const callerKey = isRogueTarget ? getUserWalletPrivateKey() : getAgentPrivateKey(rogueId);
  const targetContract = isRogueTarget
    ? SEPOLIA_ENSV2_ADDRESSES.MockDAI
    : SEPOLIA_ENSV2_ADDRESSES.MockUSDC;
  const targetLabel = isRogueTarget
    ? 'MockDAI (Non-Whitelisted Target)'
    : 'MockUSDC (Whitelisted Target, Unauthorized Caller)';

  const executionParams = buildErc20TransferParams(caller.address, rawAmount);
  const args = [
    targetContract,
    0n,
    EngineBlox.ERC20_TRANSFER_SELECTOR as Hex,
    executionParams,
    250_000n,
    ERC20_TRANSFER_OPERATION,
  ] as const;

  let errorName = 'GuardrailRejected';
  let explanation = 'Action blocked by Bloxchain GuardController / EngineBlox.';
  let rawRevert: Hex | undefined;

  try {
    await publicClient.simulateContract({
      address: accountAddress,
      abi: basicAccountAbi,
      functionName: 'executeWithTimeLock',
      args,
      account: caller.address,
    });
    throw new Error('Expected guardrail revert did not occur during simulation!');
  } catch (err) {
    if (err instanceof Error && err.message.startsWith('Expected guardrail revert')) {
      throw err;
    }
    const explained = explainError(err, { abi: ALL_ERROR_ABI });
    errorName = explained.errorName || 'ContractFunctionRevertedError';
    explanation = explained.message;
    rawRevert = explained.raw;
  }

  let txHash: Hex | undefined;
  let onChainReceiptStatus: 'reverted' | 'success' | undefined;
  if (input.broadcast) {
    const callerWallet = createSepoliaWalletClient(callerKey);
    // Bypass simulateContract by sending with explicit gas so Sepolia records the on-chain revert proof.
    txHash = await callerWallet.writeContract({
      address: accountAddress,
      abi: basicAccountAbi,
      functionName: 'executeWithTimeLock',
      args,
      gas: 300_000n,
    });
    const receipt = await publicClient.waitForTransactionReceipt({ hash: txHash });
    onChainReceiptStatus = receipt.status;
    if (receipt.status !== 'reverted') {
      throw new Error(`Expected reverted on-chain receipt for ${txHash}, got ${receipt.status}`);
    }
  }

  return {
    status: 'REJECTED_BY_GUARDRAIL',
    mode: input.mode,
    accountAddress,
    callerAddress: caller.address,
    callerEnsName: caller.ensName,
    targetContract,
    targetLabel,
    functionSelector: EngineBlox.ERC20_TRANSFER_SELECTOR as Hex,
    amount: amountText,
    errorName,
    explanation,
    rawRevert,
    txHash,
    explorerUrl: txHash ? sepoliaTxUrl(txHash) : undefined,
    onChainReceiptStatus,
  };
}

export async function submitHoldRequest(input?: {
  token?: WhitelistedVaultSymbol;
  recipient?: string;
  amount?: string;
  accountAddress?: Address;
}): Promise<HoldRequestResult> {
  const publicClient = createSepoliaPublicClient();
  const actors = resolveDeskBloxchainActors();
  const accountAddress = input?.accountAddress ?? (await resolveBasicAccountAddress(publicClient));
  const token = requireVaultToken(input?.token ?? 'MockUSDC');

  const targetRecipient: Address =
    input?.recipient && isAddress(input.recipient) ? input.recipient : actors.user.address;
  const amountText = input?.amount?.trim() || token.defaultOversizedAmount;
  const rawAmount = parseUnits(amountText, token.decimals);
  if (rawAmount <= 0n) {
    throw new Error(`Hold amount must be greater than zero ${token.symbol}.`);
  }

  const requesterWallet = createSepoliaWalletClient(getUserWalletPrivateKey());
  const { guardController: requesterGuard } = createBloxchainWrappers({
    publicClient,
    accountAddress,
    walletClient: requesterWallet,
    readAs: actors.owner.address,
  });

  const executionParams = buildErc20TransferParams(targetRecipient, rawAmount);
  const txRes = await requesterGuard.executeWithTimeLock(
    token.address,
    0n,
    EngineBlox.ERC20_TRANSFER_SELECTOR as Hex,
    executionParams,
    250_000n,
    ERC20_TRANSFER_OPERATION,
    { from: actors.user.address },
  );

  const receipt = await publicClient.waitForTransactionReceipt({ hash: txRes.hash });
  const txId = txIdFromReceipt(receipt, { address: accountAddress });
  if (txId === undefined) {
    throw new Error(`Could not extract txId from executeWithTimeLock receipt (${txRes.hash}).`);
  }

  const record = await requesterGuard.getTransaction(txId, actors.owner.address);
  if (Number(record.status) !== TxStatus.PENDING) {
    throw new Error(
      `Expected TxStatus.PENDING after executeWithTimeLock, got ${txStatusName(record.status)}`,
    );
  }

  return {
    status: 'HELD_PENDING_TIMELOCK',
    txHash: txRes.hash,
    explorerUrl: sepoliaTxUrl(txRes.hash),
    accountAddress,
    txId: txId.toString(),
    releaseTime: record.releaseTime.toString(),
    releaseAtIso: new Date(Number(record.releaseTime) * 1000).toISOString(),
    requesterEnsName: actors.user.ensName,
    recipient: targetRecipient,
    tokenSymbol: token.symbol as WhitelistedVaultSymbol,
    amount: amountText,
  };
}

export async function cancelHoldRequest(input: {
  txId: string | bigint;
  accountAddress?: Address;
}): Promise<CancelHoldResult> {
  const publicClient = createSepoliaPublicClient();
  const actors = resolveDeskBloxchainActors();
  const accountAddress = input.accountAddress ?? (await resolveBasicAccountAddress(publicClient));

  const parsedTxId = typeof input.txId === 'bigint' ? input.txId : BigInt(input.txId);
  const riskPrivateKey = getAgentPrivateKey('risk');
  const riskWallet = createSepoliaWalletClient(riskPrivateKey);
  const { guardController: riskGuard } = createBloxchainWrappers({
    publicClient,
    accountAddress,
    walletClient: riskWallet,
    readAs: actors.owner.address,
  });

  const txRes = await riskGuard.cancelTimeLockExecution(parsedTxId, { from: actors.risk.address });
  await publicClient.waitForTransactionReceipt({ hash: txRes.hash });

  const record = await riskGuard.getTransaction(parsedTxId, actors.owner.address);
  if (Number(record.status) !== TxStatus.CANCELLED) {
    throw new Error(
      `Expected TxStatus.CANCELLED after cancelTimeLockExecution, got ${txStatusName(record.status)}`,
    );
  }

  return {
    status: 'CANCELLED',
    txHash: txRes.hash,
    explorerUrl: sepoliaTxUrl(txRes.hash),
    accountAddress,
    txId: parsedTxId.toString(),
    cancelledByEnsName: actors.risk.ensName,
  };
}

export async function approveHoldRequest(input: {
  txId: string | bigint;
  accountAddress?: Address;
}): Promise<ApproveHoldResult> {
  const publicClient = createSepoliaPublicClient();
  const actors = resolveDeskBloxchainActors();
  const accountAddress = input.accountAddress ?? (await resolveBasicAccountAddress(publicClient));

  const parsedTxId = typeof input.txId === 'bigint' ? input.txId : BigInt(input.txId);
  const riskPrivateKey = getAgentPrivateKey('risk');
  const riskWallet = createSepoliaWalletClient(riskPrivateKey);
  const { guardController: riskGuard } = createBloxchainWrappers({
    publicClient,
    accountAddress,
    walletClient: riskWallet,
    readAs: actors.owner.address,
  });

  const txRes = await riskGuard.approveTimeLockExecution(parsedTxId, {
    from: actors.risk.address,
    gas: 1_000_000n,
  });
  await riskGuard.waitForTransactionAndAssertInner(txRes, { abi: ALL_ERROR_ABI });

  const record = await riskGuard.getTransaction(parsedTxId, actors.owner.address);
  if (Number(record.status) !== TxStatus.COMPLETED) {
    throw new Error(
      `Expected TxStatus.COMPLETED after approveTimeLockExecution, got ${txStatusName(record.status)}`,
    );
  }

  return {
    status: 'APPROVED',
    txHash: txRes.hash,
    explorerUrl: sepoliaTxUrl(txRes.hash),
    accountAddress,
    txId: parsedTxId.toString(),
    approvedByEnsName: actors.risk.ensName,
  };
}
