import { describe, expect, it } from 'vitest';
import {
  createBitmapFromActions,
  encodeAddFunctionToRole,
  encodeAddTargetToWhitelist,
  encodeAddWallet,
  encodeCreateRole,
  encodeRegisterFunction,
  EngineBlox,
  GUARD_CONTROLLER_FUNCTION_SELECTORS,
  GuardConfigActionType,
  guardConfigBatchExecutionParams,
  RoleConfigActionType,
  roleConfigBatchExecutionParams,
  RUNTIME_RBAC_FUNCTION_SELECTORS,
  TxAction,
} from '@bloxchain/sdk';
import { basicAccountAbi } from '@bloxchain/sdk/abi';
import {
  decodeAbiParameters,
  decodeFunctionData,
  Hex,
  isAddress,
  isAddressEqual,
  keccak256,
  parseAbiParameters,
  parseUnits,
  toBytes,
} from 'viem';
import { SEPOLIA_ENSV2_ADDRESSES } from '../../src/lib/ens/addresses';
import {
  DESK_REQUESTER_ROLE_HASH,
  DESK_REQUESTER_ROLE_NAME,
  type DeskBloxchainActors,
  ERC20_TRANSFER_OPERATION,
  getBloxchainRoleCatalog,
  getOfficialSepoliaBloxchainConfig,
  MINIMUM_TIMELOCK_SECONDS,
  RISK_APPROVER_ROLE_HASH,
  RISK_APPROVER_ROLE_NAME,
} from '../../src/lib/bloxchain/config';
import {
  buildErc20TransferParams,
  chunkArray,
  getDesiredDeskRoleSpecs,
  GUARD_CONFIG_BATCH_OUTER_GAS,
  MAX_RBAC_ACTIONS_PER_BATCH,
  META_TX_EXECUTION_OUTER_GAS,
  ROLE_CONFIG_BATCH_OUTER_GAS,
} from '../../src/lib/bloxchain/policy';
import { normalizeRoleInfo } from '../../src/lib/bloxchain/operations';

const SAMPLE_ACTORS: DeskBloxchainActors = {
  parentDomain: 'darwindesk.eth',
  owner: {
    roleKey: 'owner',
    ensName: 'darwindesk.eth',
    address: '0x1111111111111111111111111111111111111111',
  },
  user: {
    roleKey: 'user',
    ensName: 'USER_WALLET',
    address: '0x6666666666666666666666666666666666666666',
  },
  regime: {
    roleKey: 'regime',
    ensName: 'regime.darwindesk.eth',
    address: '0x2222222222222222222222222222222222222222',
  },
  momentum: {
    roleKey: 'momentum',
    ensName: 'momentum.darwindesk.eth',
    address: '0x3333333333333333333333333333333333333333',
  },
  risk: {
    roleKey: 'risk',
    ensName: 'risk.darwindesk.eth',
    address: '0x4444444444444444444444444444444444444444',
  },
  contrarian: {
    roleKey: 'contrarian',
    ensName: 'contrarian.darwindesk.eth',
    address: '0x5555555555555555555555555555555555555555',
  },
};

describe('Bloxchain Sepolia official catalog & policy configuration', () => {
  it('resolves official Sepolia BasicFactory / BasicAccount and gas overlay', () => {
    const cfg = getOfficialSepoliaBloxchainConfig();
    expect(cfg.chainId).toBe(11155111);
    expect(isAddress(cfg.basicFactory)).toBe(true);
    expect(isAddress(cfg.basicAccountImplementation)).toBe(true);
    expect(isAddress(cfg.guardControllerDefinitions)).toBe(true);
    expect(isAddress(cfg.runtimeRbacDefinitions)).toBe(true);
    expect(cfg.basicFactory.toLowerCase()).toBe('0xd0b7fb73518a6f02a06213c909ecb9f410c48da8');
    expect(cfg.basicAccountImplementation.toLowerCase()).toBe(
      '0xcd82b509a099b69e612ebc8c20bbe9f900b17402',
    );
    expect(cfg.sendGasLimit).toBe(100_000_000n);
    expect(MINIMUM_TIMELOCK_SECONDS).toBe(86_400n);
  });

  it('derives deterministic role hashes and ERC20_TRANSFER operation hash matching EngineBlox', () => {
    expect(ERC20_TRANSFER_OPERATION).toBe(keccak256(toBytes('ERC20_TRANSFER')));
    expect(RISK_APPROVER_ROLE_HASH).toBe(keccak256(toBytes(RISK_APPROVER_ROLE_NAME)));
    expect(DESK_REQUESTER_ROLE_HASH).toBe(keccak256(toBytes(DESK_REQUESTER_ROLE_NAME)));

    const catalog = getBloxchainRoleCatalog();
    expect(catalog.OWNER_ROLE.hash).toBe(EngineBlox.OWNER_ROLE);
    expect(catalog.BROADCASTER_ROLE.hash).toBe(EngineBlox.BROADCASTER_ROLE);
    expect(catalog.RECOVERY_ROLE.hash).toBe(EngineBlox.RECOVERY_ROLE);
  });

  it('encodes ERC20 transfer executionParams cleanly without a 4-byte selector', () => {
    const recipient = SAMPLE_ACTORS.regime.address;
    const rawAmount = parseUnits('12.5', 6);
    const params = buildErc20TransferParams(recipient, rawAmount);

    // 2 words * 32 bytes = 64 bytes => 0x + 128 hex chars
    expect(params).toHaveLength(130);

    const [decodedRecipient, decodedAmount] = decodeAbiParameters(
      [{ type: 'address' }, { type: 'uint256' }],
      params,
    );
    expect(isAddressEqual(decodedRecipient, recipient)).toBe(true);
    expect(decodedAmount).toBe(rawAmount);
  });

  it('enforces multi-actor RBAC isolation (contrarian has zero execution roles)', () => {
    const specs = getDesiredDeskRoleSpecs(SAMPLE_ACTORS);

    const allAssignedWallets = specs.flatMap((s) => s.wallets ?? []);
    expect(allAssignedWallets.some((w) => isAddressEqual(w, SAMPLE_ACTORS.contrarian.address))).toBe(
      false,
    );

    const riskSpec = specs.find((s) => s.roleHash === RISK_APPROVER_ROLE_HASH);
    expect(riskSpec).toBeDefined();
    expect(riskSpec?.wallets).toEqual([SAMPLE_ACTORS.risk.address]);
    const riskErc20Perm = riskSpec?.permissions.find(
      (p) => p.selector.toLowerCase() === EngineBlox.ERC20_TRANSFER_SELECTOR.toLowerCase(),
    );
    expect(riskErc20Perm?.actions).toContain(TxAction.SIGN_META_REQUEST_AND_APPROVE);
    expect(riskErc20Perm?.actions).toContain(TxAction.EXECUTE_TIME_DELAY_CANCEL);

    const riskMetaHandler = riskSpec?.permissions.find(
      (p) =>
        p.selector.toLowerCase() ===
        GUARD_CONTROLLER_FUNCTION_SELECTORS.REQUEST_AND_APPROVE_EXECUTION_SELECTOR.toLowerCase(),
    );
    expect(riskMetaHandler?.actions).toContain(TxAction.SIGN_META_REQUEST_AND_APPROVE);

    const requesterSpec = specs.find((s) => s.roleHash === DESK_REQUESTER_ROLE_HASH);
    // USER_WALLET is the only requester; retired macro and broadcaster momentum hold no request rights.
    expect(requesterSpec?.wallets).toEqual([SAMPLE_ACTORS.user.address]);

    const broadcasterSpec = specs.find(
      (s) => s.roleHash.toLowerCase() === EngineBlox.BROADCASTER_ROLE.toLowerCase(),
    );
    expect(broadcasterSpec?.permissions[0]?.selector.toLowerCase()).toBe(
      EngineBlox.ERC20_TRANSFER_SELECTOR.toLowerCase(),
    );
    expect(broadcasterSpec?.permissions[0]?.actions).toEqual([
      TxAction.EXECUTE_META_REQUEST_AND_APPROVE,
    ]);
  });

  it('encodes GuardConfigAction and RoleConfigAction batches matching BasicAccount ABI', () => {
    const cfg = getOfficialSepoliaBloxchainConfig();

    const registerData = encodeRegisterFunction(
      undefined as never,
      cfg.guardControllerDefinitions,
      'transfer(address,uint256)',
      'ERC20_TRANSFER',
      [TxAction.SIGN_META_REQUEST_AND_APPROVE, TxAction.EXECUTE_META_REQUEST_AND_APPROVE],
    );
    const whitelistData = encodeAddTargetToWhitelist(
      undefined as never,
      cfg.guardControllerDefinitions,
      EngineBlox.ERC20_TRANSFER_SELECTOR as Hex,
      SEPOLIA_ENSV2_ADDRESSES.MockUSDC,
    );

    const guardExecParams = guardConfigBatchExecutionParams(
      undefined as never,
      cfg.guardControllerDefinitions,
      [
        { actionType: GuardConfigActionType.REGISTER_FUNCTION, data: registerData },
        { actionType: GuardConfigActionType.ADD_TARGET_TO_WHITELIST, data: whitelistData },
      ],
    );

    const decodedGuardCall = decodeFunctionData({
      abi: basicAccountAbi,
      data: `${GUARD_CONTROLLER_FUNCTION_SELECTORS.GUARD_CONFIG_BATCH_EXECUTE_SELECTOR}${guardExecParams.slice(2)}` as Hex,
    });
    expect(decodedGuardCall.functionName).toBe('executeGuardConfigBatch');
    const guardActions = decodedGuardCall.args?.[0] as Array<{ actionType: number; data: Hex }>;
    expect(guardActions).toHaveLength(2);
    expect(guardActions[0].actionType).toBe(GuardConfigActionType.REGISTER_FUNCTION);
    expect(guardActions[1].actionType).toBe(GuardConfigActionType.ADD_TARGET_TO_WHITELIST);

    const [sig, opName, actions] = decodeAbiParameters(
      parseAbiParameters('string, string, uint8[]'),
      guardActions[0].data,
    );
    expect(sig).toBe('transfer(address,uint256)');
    expect(opName).toBe('ERC20_TRANSFER');
    expect(actions).toEqual([
      TxAction.SIGN_META_REQUEST_AND_APPROVE,
      TxAction.EXECUTE_META_REQUEST_AND_APPROVE,
    ]);

    const [sel, target] = decodeAbiParameters(
      parseAbiParameters('bytes4, address'),
      guardActions[1].data,
    );
    expect(sel.toLowerCase()).toBe(EngineBlox.ERC20_TRANSFER_SELECTOR.toLowerCase());
    expect(isAddressEqual(target, SEPOLIA_ENSV2_ADDRESSES.MockUSDC)).toBe(true);

    const createRoleData = encodeCreateRole(
      undefined as never,
      cfg.runtimeRbacDefinitions,
      RISK_APPROVER_ROLE_NAME,
      2n,
    );
    const addWalletData = encodeAddWallet(
      undefined as never,
      cfg.runtimeRbacDefinitions,
      RISK_APPROVER_ROLE_HASH,
      SAMPLE_ACTORS.risk.address,
    );
    const addFnData = encodeAddFunctionToRole(
      undefined as never,
      cfg.runtimeRbacDefinitions,
      RISK_APPROVER_ROLE_HASH,
      {
        functionSelector: EngineBlox.ERC20_TRANSFER_SELECTOR as Hex,
        grantedActionsBitmap: createBitmapFromActions([TxAction.SIGN_META_REQUEST_AND_APPROVE]),
        handlerForSelectors: [EngineBlox.ERC20_TRANSFER_SELECTOR as Hex],
      },
    );

    const roleExecParams = roleConfigBatchExecutionParams(
      undefined as never,
      cfg.runtimeRbacDefinitions,
      [
        { actionType: RoleConfigActionType.CREATE_ROLE, data: createRoleData },
        { actionType: RoleConfigActionType.ADD_WALLET, data: addWalletData },
        { actionType: RoleConfigActionType.ADD_FUNCTION_TO_ROLE, data: addFnData },
      ],
    );

    const decodedRoleCall = decodeFunctionData({
      abi: basicAccountAbi,
      data: `${RUNTIME_RBAC_FUNCTION_SELECTORS.ROLE_CONFIG_BATCH_EXECUTE_SELECTOR}${roleExecParams.slice(2)}` as Hex,
    });
    expect(decodedRoleCall.functionName).toBe('executeRoleConfigBatch');
    const roleActions = decodedRoleCall.args?.[0] as Array<{ actionType: number; data: Hex }>;
    expect(roleActions).toHaveLength(3);

    const [roleName, maxWallets] = decodeAbiParameters(
      parseAbiParameters('string, uint256'),
      roleActions[0].data,
    );
    expect(roleName).toBe(RISK_APPROVER_ROLE_NAME);
    expect(maxWallets).toBe(2n);

    const [walletRoleHash, walletAddr] = decodeAbiParameters(
      parseAbiParameters('bytes32, address'),
      roleActions[1].data,
    );
    expect(walletRoleHash).toBe(RISK_APPROVER_ROLE_HASH);
    expect(isAddressEqual(walletAddr, SAMPLE_ACTORS.risk.address)).toBe(true);

    const [permRoleHash, permTuple] = decodeAbiParameters(
      parseAbiParameters('bytes32, (bytes4, uint16, bytes4[])'),
      roleActions[2].data,
    );
    expect(permRoleHash).toBe(RISK_APPROVER_ROLE_HASH);
    expect(permTuple[0].toLowerCase()).toBe(EngineBlox.ERC20_TRANSFER_SELECTOR.toLowerCase());
    expect(permTuple[1]).toBe(createBitmapFromActions([TxAction.SIGN_META_REQUEST_AND_APPROVE]));
    expect(permTuple[2].map((h) => h.toLowerCase())).toEqual([
      EngineBlox.ERC20_TRANSFER_SELECTOR.toLowerCase(),
    ]);
  });

  it('sets explicit outer gas ceilings and splits RBAC batches below EIP-7825', () => {
    expect(GUARD_CONFIG_BATCH_OUTER_GAS).toBeGreaterThanOrEqual(3_500_000n);
    expect(ROLE_CONFIG_BATCH_OUTER_GAS).toBeGreaterThanOrEqual(10_000_000n);
    expect(ROLE_CONFIG_BATCH_OUTER_GAS).toBeLessThanOrEqual(16_777_216n);
    expect(META_TX_EXECUTION_OUTER_GAS).toBeGreaterThanOrEqual(2_000_000n);

    expect(MAX_RBAC_ACTIONS_PER_BATCH).toBe(3);
    const chunks = chunkArray([1, 2, 3, 4, 5, 6, 7, 8, 9, 10, 11, 12], MAX_RBAC_ACTIONS_PER_BATCH);
    expect(chunks).toEqual([
      [1, 2, 3],
      [4, 5, 6],
      [7, 8, 9],
      [10, 11, 12],
    ]);
  });

  it('normalizes getRole tuple array and object outputs without undefined.toString()', () => {
    const fromViemArray = normalizeRoleInfo(
      ['RISK_APPROVER', RISK_APPROVER_ROLE_HASH, 2n, 1n, false],
      'RISK_APPROVER',
      false,
    );
    expect(fromViemArray).toEqual({
      roleName: 'RISK_APPROVER',
      maxWallets: 2n,
      walletCount: 1n,
      isProtected: false,
    });

    const fromObj = normalizeRoleInfo(
      { roleName: 'OWNER_ROLE', maxWallets: 1n, walletCount: 1n, isProtected: true },
      'OWNER_ROLE',
      true,
    );
    expect(fromObj.maxWallets.toString()).toBe('1');
    expect(fromObj.isProtected).toBe(true);

    const fromMissing = normalizeRoleInfo(undefined, 'FALLBACK_ROLE', false);
    expect(fromMissing.maxWallets.toString()).toBe('0');
    expect(fromMissing.roleName).toBe('FALLBACK_ROLE');
  });
});
