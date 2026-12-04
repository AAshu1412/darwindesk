import { describe, expect, it } from 'vitest';
import {
  EngineBlox,
  GUARD_CONTROLLER_FUNCTION_SELECTORS,
  TxAction,
} from '@bloxchain/sdk';
import { decodeAbiParameters, isAddress, isAddressEqual, keccak256, parseUnits, toBytes } from 'viem';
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
import { buildErc20TransferParams, getDesiredDeskRoleSpecs } from '../../src/lib/bloxchain/policy';

const SAMPLE_ACTORS: DeskBloxchainActors = {
  parentDomain: 'darwindesk.eth',
  owner: {
    roleKey: 'owner',
    ensName: 'darwindesk.eth',
    address: '0x1111111111111111111111111111111111111111',
  },
  macro: {
    roleKey: 'macro',
    ensName: 'macro.darwindesk.eth',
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
    const recipient = SAMPLE_ACTORS.macro.address;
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
    expect(requesterSpec?.wallets).toEqual([
      SAMPLE_ACTORS.macro.address,
      SAMPLE_ACTORS.momentum.address,
    ]);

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
});
