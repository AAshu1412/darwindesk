import officialDeployedAddresses from '@bloxchain/contracts/official-deployed-addresses.json';
import {
  assertNetworkIsOfficial,
  basicFactorySendGasLimit,
  EngineBlox,
  getOfficialAddress,
  getOfficialBasicMint,
  type OfficialAddressesFile,
  resolveOfficialNetwork,
  type ResolvedOfficialNetwork,
} from '@bloxchain/sdk';
import { Address, Hex, isAddress, keccak256, toBytes } from 'viem';
import { privateKeyToAccount } from 'viem/accounts';
import { sepolia } from 'viem/chains';
import {
  getAgentPrivateKey,
  getDeskOwnerPrivateKey,
  getPublicEnsConfig,
  getUserWalletPrivateKey,
} from '../config/env';

export const RISK_APPROVER_ROLE_NAME = 'RISK_APPROVER';
export const RISK_APPROVER_ROLE_HASH = keccak256(toBytes(RISK_APPROVER_ROLE_NAME));

export const DESK_REQUESTER_ROLE_NAME = 'DESK_REQUESTER';
export const DESK_REQUESTER_ROLE_HASH = keccak256(toBytes(DESK_REQUESTER_ROLE_NAME));

/** Official BasicAccount enforces a 1-day (86400s) minimum timelock period. */
export const MINIMUM_TIMELOCK_SECONDS = 86_400n;

/** Operation type hash matching GuardControllerDefinitions.sol `keccak256(bytes("ERC20_TRANSFER"))`. */
export const ERC20_TRANSFER_OPERATION: Hex = keccak256(toBytes('ERC20_TRANSFER'));

export interface OfficialSepoliaBloxchainConfig {
  chainId: number;
  network: ResolvedOfficialNetwork;
  basicFactory: Address;
  basicAccountImplementation: Address;
  guardControllerDefinitions: Address;
  runtimeRbacDefinitions: Address;
  secureOwnableDefinitions: Address;
  engineBlox: Address;
  sendGasLimit: bigint;
}

export interface DeskActorIdentity {
  roleKey: 'owner' | 'user' | 'macro' | 'momentum' | 'risk' | 'contrarian';
  ensName: string;
  address: Address;
}

export interface DeskBloxchainActors {
  parentDomain: string;
  owner: DeskActorIdentity;
  /** Human trader wallet: the only DESK_REQUESTER. */
  user: DeskActorIdentity;
  /** Retired agent; kept until the UI refactor removes it. */
  macro: DeskActorIdentity;
  momentum: DeskActorIdentity;
  risk: DeskActorIdentity;
  contrarian: DeskActorIdentity;
}

export function getOfficialSepoliaBloxchainConfig(): OfficialSepoliaBloxchainConfig {
  const catalog = officialDeployedAddresses as unknown as OfficialAddressesFile;
  const network = resolveOfficialNetwork(catalog, sepolia.id);
  assertNetworkIsOfficial(network);

  const mint = getOfficialBasicMint(network);
  return {
    chainId: sepolia.id,
    network,
    basicFactory: mint.factory,
    basicAccountImplementation: mint.implementation,
    guardControllerDefinitions: getOfficialAddress(network, 'GuardControllerDefinitions'),
    runtimeRbacDefinitions: getOfficialAddress(network, 'RuntimeRBACDefinitions'),
    secureOwnableDefinitions: getOfficialAddress(network, 'SecureOwnableDefinitions'),
    engineBlox: getOfficialAddress(network, 'EngineBlox'),
    sendGasLimit: basicFactorySendGasLimit(network),
  };
}

export function getConfiguredBloxchainCloneIndex(): bigint {
  const raw = process.env.BLOXCHAIN_CLONE_INDEX?.trim();
  if (raw && /^\d+$/.test(raw)) {
    return BigInt(raw);
  }
  return 0n;
}

export function getConfiguredBloxchainAccountAddress(): Address | undefined {
  const raw = process.env.BLOXCHAIN_ACCOUNT_ADDRESS?.trim();
  if (raw && isAddress(raw)) {
    return raw;
  }
  return undefined;
}

export function getBloxchainRoleCatalog() {
  return {
    OWNER_ROLE: { name: 'OWNER_ROLE', hash: EngineBlox.OWNER_ROLE as Hex, isProtected: true },
    BROADCASTER_ROLE: { name: 'BROADCASTER_ROLE', hash: EngineBlox.BROADCASTER_ROLE as Hex, isProtected: true },
    RECOVERY_ROLE: { name: 'RECOVERY_ROLE', hash: EngineBlox.RECOVERY_ROLE as Hex, isProtected: true },
    RISK_APPROVER: { name: RISK_APPROVER_ROLE_NAME, hash: RISK_APPROVER_ROLE_HASH, isProtected: false },
    DESK_REQUESTER: { name: DESK_REQUESTER_ROLE_NAME, hash: DESK_REQUESTER_ROLE_HASH, isProtected: false },
  } as const;
}

export function resolveDeskBloxchainActors(): DeskBloxchainActors {
  const { parentDomain } = getPublicEnsConfig();
  const ownerAccount = privateKeyToAccount(getDeskOwnerPrivateKey());
  const userAccount = privateKeyToAccount(getUserWalletPrivateKey());
  const macroAccount = privateKeyToAccount(getAgentPrivateKey('macro'));
  const momentumAccount = privateKeyToAccount(getAgentPrivateKey('momentum'));
  const riskAccount = privateKeyToAccount(getAgentPrivateKey('risk'));
  const contrarianAccount = privateKeyToAccount(getAgentPrivateKey('contrarian'));

  return {
    parentDomain,
    owner: {
      roleKey: 'owner',
      ensName: parentDomain,
      address: ownerAccount.address,
    },
    user: {
      roleKey: 'user',
      ensName: 'USER_WALLET',
      address: userAccount.address,
    },
    macro: {
      roleKey: 'macro',
      ensName: `macro.${parentDomain}`,
      address: macroAccount.address,
    },
    momentum: {
      roleKey: 'momentum',
      ensName: `momentum.${parentDomain}`,
      address: momentumAccount.address,
    },
    risk: {
      roleKey: 'risk',
      ensName: `risk.${parentDomain}`,
      address: riskAccount.address,
    },
    contrarian: {
      roleKey: 'contrarian',
      ensName: `contrarian.${parentDomain}`,
      address: contrarianAccount.address,
    },
  };
}
