import {
  createBitmapFromActions,
  encodeAddFunctionToRole,
  encodeAddTargetToWhitelist,
  encodeAddWallet,
  encodeCreateRole,
  encodeRegisterFunction,
  encodeRemoveFunctionFromRole,
  encodeRevokeWallet,
  EngineBlox,
  explainError,
  flowReadiness,
  type FlowReadiness,
  GUARD_CONTROLLER_FUNCTION_SELECTORS,
  GUARD_CONTROLLER_OPERATION_TYPES,
  type GuardConfigAction,
  GuardConfigActionType,
  guardConfigBatchExecutionParams,
  GuardController,
  MetaTransactionSigner,
  metaTxDeadlineFor,
  resolveHandlerForSelectors,
  type RoleConfigAction,
  RoleConfigActionType,
  roleConfigBatchExecutionParams,
  RUNTIME_RBAC_FUNCTION_SELECTORS,
  RUNTIME_RBAC_OPERATION_TYPES,
  RuntimeRBAC,
  TxAction,
} from '@bloxchain/sdk';
import { ALL_ERROR_ABI } from '@bloxchain/sdk/abi';
import { Address, encodeAbiParameters, Hex, isAddressEqual } from 'viem';
import { getAgentPrivateKey, getDeskOwnerPrivateKey } from '../config/env';
import { getAgentsWithBloxchainRole } from '../config/fleet';
import { getWhitelistedVaultTokens } from '../config/tokens';
import { SEPOLIA_ENSV2_ADDRESSES } from '../ens/addresses';
import {
  createSepoliaPublicClient,
  createSepoliaWalletClient,
  type SepoliaPublicClient,
} from '../ens/clients';
import { createBloxchainWrappers } from './clients';
import {
  DESK_REQUESTER_ROLE_HASH,
  DESK_REQUESTER_ROLE_NAME,
  type DeskBloxchainActors,
  getOfficialSepoliaBloxchainConfig,
  resolveDeskBloxchainActors,
  RISK_APPROVER_ROLE_HASH,
  RISK_APPROVER_ROLE_NAME,
} from './config';

/**
 * Explicit outer transaction gas ceilings for Bloxchain meta-tx batches.
 * EngineBlox catches inner call failures (e.g. OOG -> TxStatus.FAILED) without
 * reverting the outer tx, which can cause eth_estimateGas to stop below the
 * gas needed for the inner self-call (63/64 EIP-150 forwarding).
 */
export const GUARD_CONFIG_BATCH_OUTER_GAS = 4_000_000n;
/**
 * 12 RBAC actions in a single batch measured ~20.68M gas on Sepolia (> 16.77M EIP-7825 cap).
 * Chunking at 3 actions per batch keeps each batch ~6-8M gas with a 12M outer ceiling.
 */
export const MAX_RBAC_ACTIONS_PER_BATCH = 3;
export const ROLE_CONFIG_BATCH_OUTER_GAS = 12_000_000n;
export const META_TX_EXECUTION_OUTER_GAS = 3_000_000n;

export function chunkArray<T>(items: readonly T[], chunkSize: number): T[][] {
  if (chunkSize <= 0) {
    throw new Error(`chunkSize must be positive, got ${chunkSize}`);
  }
  const chunks: T[][] = [];
  for (let i = 0; i < items.length; i += chunkSize) {
    chunks.push(items.slice(i, i + chunkSize));
  }
  return chunks;
}

export interface WhitelistSyncResult {
  changed: boolean;
  registeredFunction: boolean;
  addedTarget: boolean;
  txHash?: Hex;
  gasUsed?: string;
  outerGas?: string;
  whitelistedTargets: Address[];
}

export interface RoleBatchExecutionDetail {
  batchIndex: number;
  actionsCount: number;
  txHash: Hex;
  gasUsed: string;
  outerGas: string;
}

export interface RoleSyncResult {
  changed: boolean;
  actionsCount: number;
  txHash?: Hex;
  batches?: RoleBatchExecutionDetail[];
  supportedRoles: Hex[];
}

export interface PolicySyncReport {
  accountAddress: Address;
  whitelist: WhitelistSyncResult;
  roles: RoleSyncResult;
  readiness: FlowReadiness;
}

export interface DeskRoleGrantSpec {
  roleName: string;
  roleHash: Hex;
  maxWallets?: bigint;
  wallets?: Address[];
  permissions: {
    selector: Hex;
    actions: TxAction[];
  }[];
}

export function buildErc20TransferParams(recipient: Address, rawAmount: bigint): Hex {
  return encodeAbiParameters(
    [{ type: 'address' }, { type: 'uint256' }],
    [recipient, rawAmount],
  );
}

export function getDesiredDeskRoleSpecs(actors: DeskBloxchainActors): DeskRoleGrantSpec[] {
  return [
    {
      roleName: RISK_APPROVER_ROLE_NAME,
      roleHash: RISK_APPROVER_ROLE_HASH,
      maxWallets: 2n,
      wallets: getAgentsWithBloxchainRole('RISK_APPROVER')
        .map((a) => (actors as unknown as Record<string, { address: Address } | undefined>)[a.id]?.address)
        .filter((addr): addr is Address => Boolean(addr)),
      permissions: [
        {
          selector: EngineBlox.ERC20_TRANSFER_SELECTOR as Hex,
          actions: [
            TxAction.SIGN_META_REQUEST_AND_APPROVE,
            TxAction.EXECUTE_TIME_DELAY_APPROVE,
            TxAction.EXECUTE_TIME_DELAY_CANCEL,
          ],
        },
        {
          selector: GUARD_CONTROLLER_FUNCTION_SELECTORS.REQUEST_AND_APPROVE_EXECUTION_SELECTOR,
          actions: [TxAction.SIGN_META_REQUEST_AND_APPROVE],
        },
        {
          selector: GUARD_CONTROLLER_FUNCTION_SELECTORS.APPROVE_TIMELOCK_EXECUTION_SELECTOR,
          actions: [TxAction.EXECUTE_TIME_DELAY_APPROVE],
        },
        {
          selector: GUARD_CONTROLLER_FUNCTION_SELECTORS.CANCEL_TIMELOCK_EXECUTION_SELECTOR,
          actions: [TxAction.EXECUTE_TIME_DELAY_CANCEL],
        },
      ],
    },
    {
      roleName: DESK_REQUESTER_ROLE_NAME,
      roleHash: DESK_REQUESTER_ROLE_HASH,
      maxWallets: 4n,
      // The human trader wallet is the only requester; retired/agent wallets are revoked on sync.
      wallets: [actors.user.address],
      permissions: [
        {
          selector: EngineBlox.ERC20_TRANSFER_SELECTOR as Hex,
          actions: [TxAction.EXECUTE_TIME_DELAY_REQUEST],
        },
        {
          selector: GUARD_CONTROLLER_FUNCTION_SELECTORS.EXECUTE_WITH_TIMELOCK_SELECTOR,
          actions: [TxAction.EXECUTE_TIME_DELAY_REQUEST],
        },
      ],
    },
    {
      // BROADCASTER_ROLE is protected only for wallet add/revoke; RuntimeRBAC permits adding
      // execution selector permissions so momentum (initial broadcaster) can relay MockUSDC meta-txs.
      roleName: 'BROADCASTER_ROLE',
      roleHash: EngineBlox.BROADCASTER_ROLE as Hex,
      permissions: [
        {
          selector: EngineBlox.ERC20_TRANSFER_SELECTOR as Hex,
          actions: [TxAction.EXECUTE_META_REQUEST_AND_APPROVE],
        },
      ],
    },
  ];
}

function sameSelectorSet(a: readonly Hex[], b: readonly Hex[]): boolean {
  if (a.length !== b.length) return false;
  const setA = new Set(a.map((x) => x.toLowerCase()));
  return b.every((x) => setA.has(x.toLowerCase()));
}

async function hasErc20TransferSchema(
  guardController: GuardController,
  readAs: Address,
): Promise<boolean> {
  try {
    const supported = await guardController.getSupportedFunctions(readAs);
    const hasSelector = supported.some(
      (sel) => sel.toLowerCase() === EngineBlox.ERC20_TRANSFER_SELECTOR.toLowerCase(),
    );
    if (!hasSelector) return false;
    await guardController.getFunctionSchema(EngineBlox.ERC20_TRANSFER_SELECTOR as Hex, readAs);
    return true;
  } catch {
    return false;
  }
}

export async function ensureMockUsdcWhitelisted(params: {
  publicClient: SepoliaPublicClient;
  accountAddress: Address;
  ownerAddress: Address;
  ownerPrivateKey: Hex;
  broadcasterAddress: Address;
  broadcasterPrivateKey: Hex;
  /** ERC-20 contracts to whitelist for transfer(); defaults to MockUSDC only. */
  targets?: readonly Address[];
}): Promise<WhitelistSyncResult> {
  const {
    publicClient,
    accountAddress,
    ownerAddress,
    ownerPrivateKey,
    broadcasterAddress,
    broadcasterPrivateKey,
  } = params;
  const targets = params.targets ?? [SEPOLIA_ENSV2_ADDRESSES.MockUSDC];

  const cfg = getOfficialSepoliaBloxchainConfig();
  const broadcasterWallet = createSepoliaWalletClient(broadcasterPrivateKey);
  const { guardController: ownerGuard, metaTxSigner } = createBloxchainWrappers({
    publicClient,
    accountAddress,
    readAs: ownerAddress,
  });
  const { guardController: broadcasterGuard } = createBloxchainWrappers({
    publicClient,
    accountAddress,
    walletClient: broadcasterWallet,
    readAs: ownerAddress,
  });

  const actions: GuardConfigAction[] = [];
  let registeredFunction = false;
  let addedTarget = false;

  const schemaExists = await hasErc20TransferSchema(ownerGuard, ownerAddress);
  if (!schemaExists) {
    actions.push({
      actionType: GuardConfigActionType.REGISTER_FUNCTION,
      data: encodeRegisterFunction(
        publicClient,
        cfg.guardControllerDefinitions,
        'transfer(address,uint256)',
        'ERC20_TRANSFER',
        [
          TxAction.EXECUTE_TIME_DELAY_REQUEST,
          TxAction.EXECUTE_TIME_DELAY_APPROVE,
          TxAction.EXECUTE_TIME_DELAY_CANCEL,
          TxAction.SIGN_META_REQUEST_AND_APPROVE,
          TxAction.EXECUTE_META_REQUEST_AND_APPROVE,
          TxAction.SIGN_META_APPROVE,
          TxAction.SIGN_META_CANCEL,
          TxAction.EXECUTE_META_APPROVE,
          TxAction.EXECUTE_META_CANCEL,
        ],
      ),
    });
    registeredFunction = true;
  }

  let currentTargets: Address[] = [];
  if (schemaExists) {
    currentTargets = await ownerGuard.getFunctionWhitelistTargets(
      EngineBlox.ERC20_TRANSFER_SELECTOR as Hex,
      ownerAddress,
    );
  }

  for (const target of targets) {
    if (currentTargets.some((t) => isAddressEqual(t, target))) continue;
    actions.push({
      actionType: GuardConfigActionType.ADD_TARGET_TO_WHITELIST,
      data: encodeAddTargetToWhitelist(
        publicClient,
        cfg.guardControllerDefinitions,
        EngineBlox.ERC20_TRANSFER_SELECTOR as Hex,
        target,
      ),
    });
    addedTarget = true;
  }

  if (actions.length === 0) {
    return {
      changed: false,
      registeredFunction: false,
      addedTarget: false,
      whitelistedTargets: currentTargets,
    };
  }

  const executionParams = guardConfigBatchExecutionParams(
    publicClient,
    cfg.guardControllerDefinitions,
    actions,
  );

  const deadline = await metaTxDeadlineFor(publicClient, 600n);
  const metaTxParams = await ownerGuard.createMetaTxParams(
    accountAddress,
    GUARD_CONTROLLER_FUNCTION_SELECTORS.GUARD_CONFIG_BATCH_META_SELECTOR,
    TxAction.SIGN_META_REQUEST_AND_APPROVE,
    deadline,
    0n,
    ownerAddress,
  );

  const unsigned = await metaTxSigner.createUnsignedMetaTransactionForNew(
    {
      requester: ownerAddress,
      target: accountAddress,
      value: 0n,
      gasLimit: 0n, // EngineBlox: 0 forwards all remaining 63/64 gas to executeGuardConfigBatch
      operationType: GUARD_CONTROLLER_OPERATION_TYPES.CONTROLLER_CONFIG_BATCH,
      executionSelector: GUARD_CONTROLLER_FUNCTION_SELECTORS.GUARD_CONFIG_BATCH_EXECUTE_SELECTOR,
      executionParams,
    },
    metaTxParams,
  );

  const signed = await metaTxSigner.signMetaTransaction(unsigned, ownerAddress, ownerPrivateKey);
  const txRes = await broadcasterGuard.guardConfigBatchRequestAndApprove(signed, {
    from: broadcasterAddress,
    gas: GUARD_CONFIG_BATCH_OUTER_GAS,
    simulationMode: 'strict',
  });
  const receipt = await broadcasterGuard.waitForTransactionAndAssertInner(txRes, {
    abi: ALL_ERROR_ABI,
  });

  const updatedTargets = await ownerGuard.getFunctionWhitelistTargets(
    EngineBlox.ERC20_TRANSFER_SELECTOR as Hex,
    ownerAddress,
  );

  return {
    changed: true,
    registeredFunction,
    addedTarget,
    txHash: txRes.hash,
    gasUsed: receipt.gasUsed.toString(),
    outerGas: GUARD_CONFIG_BATCH_OUTER_GAS.toString(),
    whitelistedTargets: updatedTargets,
  };
}

async function waitForExpectedSignerNonce(
  rbac: RuntimeRBAC,
  signerAddress: Address,
  minNonce: bigint,
): Promise<bigint> {
  for (let attempt = 0; attempt < 8; attempt++) {
    const current = await rbac.getSignerNonce(signerAddress, signerAddress);
    if (current >= minNonce) {
      return current;
    }
    await new Promise((resolve) => setTimeout(resolve, 1000));
  }
  return rbac.getSignerNonce(signerAddress, signerAddress);
}

export async function ensureAgentRolesConfigured(params: {
  publicClient: SepoliaPublicClient;
  accountAddress: Address;
  ownerAddress: Address;
  ownerPrivateKey: Hex;
  broadcasterAddress: Address;
  broadcasterPrivateKey: Hex;
  actors: DeskBloxchainActors;
}): Promise<RoleSyncResult> {
  const {
    publicClient,
    accountAddress,
    ownerAddress,
    ownerPrivateKey,
    broadcasterAddress,
    broadcasterPrivateKey,
    actors,
  } = params;

  const cfg = getOfficialSepoliaBloxchainConfig();
  const broadcasterWallet = createSepoliaWalletClient(broadcasterPrivateKey);
  const { guardController: ownerGuard, runtimeRbac: ownerRbac, metaTxSigner } = createBloxchainWrappers({
    publicClient,
    accountAddress,
    readAs: ownerAddress,
  });
  const { runtimeRbac: broadcasterRbac } = createBloxchainWrappers({
    publicClient,
    accountAddress,
    walletClient: broadcasterWallet,
    readAs: ownerAddress,
  });

  const supportedRoles = await ownerRbac.getSupportedRoles(ownerAddress);
  const roleSet = new Set(supportedRoles.map((r) => r.toLowerCase()));

  const createActions: RoleConfigAction[] = [];
  const walletActions: RoleConfigAction[] = [];
  const removePermActions: RoleConfigAction[] = [];
  const addPermActions: RoleConfigAction[] = [];

  const specs = getDesiredDeskRoleSpecs(actors);

  for (const spec of specs) {
    const exists = roleSet.has(spec.roleHash.toLowerCase());
    if (!exists && spec.maxWallets !== undefined) {
      createActions.push({
        actionType: RoleConfigActionType.CREATE_ROLE,
        data: encodeCreateRole(publicClient, cfg.runtimeRbacDefinitions, spec.roleName, spec.maxWallets),
      });
    }

    if (spec.wallets && spec.wallets.length > 0) {
      const currentWallets = exists
        ? await ownerRbac.getAuthorizedWallets(spec.roleHash, ownerAddress)
        : [];
      // Revoke before add so a full role (maxWallets) can still take the new wallet.
      for (const current of currentWallets) {
        if (!spec.wallets.some((w) => isAddressEqual(w, current))) {
          walletActions.push({
            actionType: RoleConfigActionType.REVOKE_WALLET,
            data: encodeRevokeWallet(publicClient, cfg.runtimeRbacDefinitions, spec.roleHash, current),
          });
        }
      }
      for (const wallet of spec.wallets) {
        if (!currentWallets.some((w) => isAddressEqual(w, wallet))) {
          walletActions.push({
            actionType: RoleConfigActionType.ADD_WALLET,
            data: encodeAddWallet(publicClient, cfg.runtimeRbacDefinitions, spec.roleHash, wallet),
          });
        }
      }
    }

    const existingPerms: Array<{
      functionSelector: Hex;
      grantedActionsBitmap: number | bigint;
      handlerForSelectors: readonly Hex[];
    }> = exists ? await ownerRbac.getActiveRolePermissions(spec.roleHash, ownerAddress) : [];

    for (const perm of spec.permissions) {
      const desiredBitmap = createBitmapFromActions(perm.actions);
      const handlerForSelectors = await resolveHandlerForSelectors(ownerGuard, perm.selector);
      const existing = existingPerms.find(
        (p) => p.functionSelector.toLowerCase() === perm.selector.toLowerCase(),
      );

      if (
        existing &&
        Number(existing.grantedActionsBitmap) === desiredBitmap &&
        sameSelectorSet(existing.handlerForSelectors, handlerForSelectors)
      ) {
        continue;
      }

      if (existing) {
        removePermActions.push({
          actionType: RoleConfigActionType.REMOVE_FUNCTION_FROM_ROLE,
          data: encodeRemoveFunctionFromRole(
            publicClient,
            cfg.runtimeRbacDefinitions,
            spec.roleHash,
            perm.selector,
          ),
        });
      }

      addPermActions.push({
        actionType: RoleConfigActionType.ADD_FUNCTION_TO_ROLE,
        data: encodeAddFunctionToRole(publicClient, cfg.runtimeRbacDefinitions, spec.roleHash, {
          functionSelector: perm.selector,
          grantedActionsBitmap: desiredBitmap,
          handlerForSelectors,
        }),
      });
    }
  }

  // Required RuntimeRBAC ordering: CREATE_ROLE -> ADD_WALLET / REMOVE_FUNCTION_FROM_ROLE -> ADD_FUNCTION_TO_ROLE
  const actions: RoleConfigAction[] = [
    ...createActions,
    ...walletActions,
    ...removePermActions,
    ...addPermActions,
  ];

  if (actions.length === 0) {
    return {
      changed: false,
      actionsCount: 0,
      supportedRoles,
    };
  }

  const chunks = chunkArray(actions, MAX_RBAC_ACTIONS_PER_BATCH);
  const batches: RoleBatchExecutionDetail[] = [];
  let expectedMinNonce = await ownerRbac.getSignerNonce(ownerAddress, ownerAddress);

  for (let i = 0; i < chunks.length; i++) {
    const chunk = chunks[i];
    const executionParams = roleConfigBatchExecutionParams(
      publicClient,
      cfg.runtimeRbacDefinitions,
      chunk,
    );

    await waitForExpectedSignerNonce(ownerRbac, ownerAddress, expectedMinNonce);
    const deadline = await metaTxDeadlineFor(publicClient, 600n);
    const metaTxParams = await ownerRbac.createMetaTxParams(
      accountAddress,
      RUNTIME_RBAC_FUNCTION_SELECTORS.ROLE_CONFIG_BATCH_META_SELECTOR,
      TxAction.SIGN_META_REQUEST_AND_APPROVE,
      deadline,
      0n,
      ownerAddress,
    );

    const unsigned = await metaTxSigner.createUnsignedMetaTransactionForNew(
      {
        requester: ownerAddress,
        target: accountAddress,
        value: 0n,
        gasLimit: 0n, // EngineBlox: 0 forwards all remaining 63/64 gas to executeRoleConfigBatch
        operationType: RUNTIME_RBAC_OPERATION_TYPES.ROLE_CONFIG_BATCH,
        executionSelector: RUNTIME_RBAC_FUNCTION_SELECTORS.ROLE_CONFIG_BATCH_EXECUTE_SELECTOR,
        executionParams,
      },
      metaTxParams,
    );

    const signed = await metaTxSigner.signMetaTransaction(unsigned, ownerAddress, ownerPrivateKey);

    try {
      const txRes = await broadcasterRbac.roleConfigBatchRequestAndApprove(signed, {
        from: broadcasterAddress,
        gas: ROLE_CONFIG_BATCH_OUTER_GAS,
        simulationMode: 'strict',
      });
      const receipt = await broadcasterRbac.waitForTransactionAndAssertInner(txRes, {
        abi: ALL_ERROR_ABI,
      });

      batches.push({
        batchIndex: i + 1,
        actionsCount: chunk.length,
        txHash: txRes.hash,
        gasUsed: receipt.gasUsed.toString(),
        outerGas: ROLE_CONFIG_BATCH_OUTER_GAS.toString(),
      });
      expectedMinNonce = metaTxParams.nonce + 1n;
    } catch (err) {
      const explained = explainError(err, { abi: ALL_ERROR_ABI });
      const msg = err instanceof Error ? err.message : String(err);
      throw new Error(
        `RBAC batch ${i + 1}/${chunks.length} (${chunk.length} actions, outerGas=${ROLE_CONFIG_BATCH_OUTER_GAS.toString()}, nonce=${metaTxParams.nonce.toString()}) failed: ${explained.errorName || 'Error'} — ${explained.message || msg}`,
      );
    }
  }

  const updatedRoles = await ownerRbac.getSupportedRoles(ownerAddress);
  return {
    changed: true,
    actionsCount: actions.length,
    txHash: batches.at(-1)?.txHash,
    batches,
    supportedRoles: updatedRoles,
  };
}

export async function checkDeskExecutionReadiness(
  guardController: GuardController,
): Promise<FlowReadiness> {
  return flowReadiness(guardController, {
    selector: EngineBlox.ERC20_TRANSFER_SELECTOR as Hex,
    targets: getWhitelistedVaultTokens().map((t) => t.address),
    roles: [
      {
        role: RISK_APPROVER_ROLE_HASH,
        actions: [
          TxAction.SIGN_META_REQUEST_AND_APPROVE,
          TxAction.EXECUTE_TIME_DELAY_APPROVE,
          TxAction.EXECUTE_TIME_DELAY_CANCEL,
        ],
      },
      {
        role: DESK_REQUESTER_ROLE_HASH,
        actions: [TxAction.EXECUTE_TIME_DELAY_REQUEST],
      },
      {
        role: EngineBlox.BROADCASTER_ROLE as Hex,
        actions: [TxAction.EXECUTE_META_REQUEST_AND_APPROVE],
      },
    ],
  });
}

export async function configureDeskPolicy(accountAddress: Address): Promise<PolicySyncReport> {
  const publicClient = createSepoliaPublicClient();
  const actors = resolveDeskBloxchainActors();
  const ownerPrivateKey = getDeskOwnerPrivateKey();
  const broadcasterPrivateKey = getAgentPrivateKey('momentum');

  const whitelist = await ensureMockUsdcWhitelisted({
    publicClient,
    accountAddress,
    ownerAddress: actors.owner.address,
    ownerPrivateKey,
    broadcasterAddress: actors.momentum.address,
    broadcasterPrivateKey,
  });

  const roles = await ensureAgentRolesConfigured({
    publicClient,
    accountAddress,
    ownerAddress: actors.owner.address,
    ownerPrivateKey,
    broadcasterAddress: actors.momentum.address,
    broadcasterPrivateKey,
    actors,
  });

  const { guardController } = createBloxchainWrappers({
    publicClient,
    accountAddress,
    readAs: actors.owner.address,
  });
  const readiness = await checkDeskExecutionReadiness(guardController);

  return {
    accountAddress,
    whitelist,
    roles,
    readiness,
  };
}
