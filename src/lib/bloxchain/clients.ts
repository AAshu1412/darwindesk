import {
  assertOwnedAccount,
  BasicFactory,
  GuardController,
  MetaTransactionSigner,
  RuntimeRBAC,
  SecureOwnable,
} from '@bloxchain/sdk';
import { Address, isAddressEqual } from 'viem';
import { privateKeyToAccount } from 'viem/accounts';
import { sepolia } from 'viem/chains';
import { getDeskOwnerPrivateKey } from '../config/env';
import {
  createSepoliaPublicClient,
  type SepoliaPublicClient,
  type SepoliaWalletClient,
} from '../ens/clients';
import {
  getConfiguredBloxchainAccountAddress,
  getConfiguredBloxchainCloneIndex,
  getOfficialSepoliaBloxchainConfig,
} from './config';

export interface BloxchainWrappers {
  accountAddress: Address;
  secureOwnable: SecureOwnable;
  runtimeRbac: RuntimeRBAC;
  guardController: GuardController;
  metaTxSigner: MetaTransactionSigner;
}

export function createBasicFactoryClient(
  publicClient: SepoliaPublicClient = createSepoliaPublicClient(),
  walletClient?: SepoliaWalletClient,
): BasicFactory {
  const cfg = getOfficialSepoliaBloxchainConfig();
  return new BasicFactory(publicClient, walletClient, cfg.basicFactory, sepolia, cfg.sendGasLimit);
}

export function createBloxchainWrappers(params: {
  publicClient: SepoliaPublicClient;
  accountAddress: Address;
  walletClient?: SepoliaWalletClient;
  readAs?: Address;
}): BloxchainWrappers {
  const { publicClient, accountAddress, walletClient, readAs } = params;
  const effectiveReadAs = readAs ?? walletClient?.account?.address;

  return {
    accountAddress,
    secureOwnable: new SecureOwnable(publicClient, walletClient, accountAddress, sepolia, effectiveReadAs),
    runtimeRbac: new RuntimeRBAC(publicClient, walletClient, accountAddress, sepolia, effectiveReadAs),
    guardController: new GuardController(publicClient, walletClient, accountAddress, sepolia, effectiveReadAs),
    metaTxSigner: new MetaTransactionSigner(publicClient, walletClient, accountAddress, sepolia),
  };
}

/**
 * Resolves the active DarwinDesk BasicAccount treasury on Sepolia.
 * Uses `BLOXCHAIN_ACCOUNT_ADDRESS` when set, otherwise checks the deterministic CREATE2
 * address owned by `DESK_OWNER` for `BLOXCHAIN_CLONE_INDEX`.
 */
export async function resolveBasicAccountAddress(
  publicClient: SepoliaPublicClient = createSepoliaPublicClient(),
): Promise<Address> {
  const cfg = getOfficialSepoliaBloxchainConfig();
  const factory = createBasicFactoryClient(publicClient);
  const configured = getConfiguredBloxchainAccountAddress();

  if (configured) {
    const isClone = await factory.isClone(configured);
    if (!isClone) {
      throw new Error(
        `BLOXCHAIN_ACCOUNT_ADDRESS (${configured}) is not a clone minted by official BasicFactory (${cfg.basicFactory}).`,
      );
    }
    return configured;
  }

  const ownerAddress = privateKeyToAccount(getDeskOwnerPrivateKey()).address;
  const index = getConfiguredBloxchainCloneIndex();
  const predicted = BasicFactory.computeCloneAddress(cfg.basicFactory, cfg.basicAccountImplementation, {
    deployer: ownerAddress,
    initialOwner: ownerAddress,
    index,
  });

  const exists = await factory.isClone(predicted);
  if (!exists) {
    throw new Error(
      `No official BasicAccount treasury deployed yet at deterministic slot index ${index.toString()} (${predicted}). Run \`pnpm blox:deploy\` first.`,
    );
  }

  const actualOwner = await assertOwnedAccount(publicClient, predicted, ownerAddress);
  if (!isAddressEqual(actualOwner, ownerAddress)) {
    throw new Error(`Predicted BasicAccount ${predicted} is owned by ${actualOwner}, expected ${ownerAddress}.`);
  }

  return predicted;
}
