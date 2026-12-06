import { Address, Hex, isAddress } from 'viem';
import { SEPOLIA_ENSV2_ADDRESSES } from '../ens/addresses';

export interface PublicEnsConfig {
  sepoliaRpcUrl: string;
  parentDomain: string;
  parentLabel: string;
  appBaseUrl: string;
  userRegistryDeployBlock?: bigint;
  erc8004RegistryAddress: Address;
  hederaChainId: bigint;
}

function normalizeParentDomain(raw: string | undefined): string {
  const cleaned = (raw || 'darwindesk.eth').trim().toLowerCase();
  if (!cleaned.endsWith('.eth') || cleaned.split('.').length !== 2) {
    throw new Error(
      `PARENT_DOMAIN must be a second-level .eth name (e.g. "darwindesk.eth"), got "${cleaned}"`,
    );
  }
  return cleaned;
}

function normalizeBaseUrl(raw: string | undefined): string {
  const trimmed = (raw || '').trim();
  const vercelHost =
    process.env.VERCEL_PROJECT_PRODUCTION_URL?.trim() || process.env.VERCEL_URL?.trim();
  if (vercelHost && (!trimmed || (process.env.VERCEL === '1' && trimmed.includes('localhost')))) {
    const withScheme = vercelHost.startsWith('http') ? vercelHost : `https://${vercelHost}`;
    return withScheme.replace(/\/+$/, '');
  }
  const candidate = trimmed || 'http://localhost:3000';
  return candidate.replace(/\/+$/, '');
}

export function getPublicEnsConfig(): PublicEnsConfig {
  const parentDomain = normalizeParentDomain(process.env.PARENT_DOMAIN);
  const parentLabel = parentDomain.slice(0, -4);
  const deployBlockRaw = process.env.USER_REGISTRY_DEPLOY_BLOCK?.trim();
  let userRegistryDeployBlock: bigint | undefined;
  if (deployBlockRaw && /^\d+$/.test(deployBlockRaw)) {
    userRegistryDeployBlock = BigInt(deployBlockRaw);
  }

  const registryRaw = process.env.ERC8004_REGISTRY_ADDRESS?.trim();
  const erc8004RegistryAddress: Address =
    registryRaw && isAddress(registryRaw)
      ? registryRaw
      : SEPOLIA_ENSV2_ADDRESSES.ERC8004IdentityRegistry;

  const hederaChainRaw = process.env.HEDERA_CHAIN_ID?.trim();
  const hederaChainId =
    hederaChainRaw && /^\d+$/.test(hederaChainRaw) ? BigInt(hederaChainRaw) : 296n;

  return {
    sepoliaRpcUrl:
      process.env.SEPOLIA_RPC_URL?.trim() || 'https://ethereum-sepolia-rpc.publicnode.com',
    parentDomain,
    parentLabel,
    appBaseUrl: normalizeBaseUrl(process.env.APP_BASE_URL),
    userRegistryDeployBlock,
    erc8004RegistryAddress,
    hederaChainId,
  };
}

function normalizePrivateKey(raw: string | undefined, name: string): Hex {
  const val = raw?.trim();
  if (!val) {
    throw new Error(`Missing required environment variable: ${name}`);
  }
  const prefixed = val.startsWith('0x') ? val : `0x${val}`;
  if (!/^0x[0-9a-fA-F]{64}$/.test(prefixed)) {
    throw new Error(`Invalid private key format for ${name}`);
  }
  return prefixed as Hex;
}

export function getDeskOwnerPrivateKey(): Hex {
  return normalizePrivateKey(process.env.DESK_OWNER_PRIVATE_KEY, 'DESK_OWNER_PRIVATE_KEY');
}

/** Human trader wallet: pays x402, executes SaucerSwap swaps, holds DESK_REQUESTER on Bloxchain. */
export function getUserWalletPrivateKey(): Hex {
  return normalizePrivateKey(process.env.USER_WALLET_PRIVATE_KEY, 'USER_WALLET_PRIVATE_KEY');
}

export function getAgentPrivateKey(label: string): Hex {
  const normalized = label.toLowerCase().trim();
  const exactEnvKey = `AGENT_${normalized.replace(/[^a-z0-9]/g, '_').toUpperCase()}_PRIVATE_KEY`;
  if (process.env[exactEnvKey]?.trim()) {
    return normalizePrivateKey(process.env[exactEnvKey], exactEnvKey);
  }

  // Allow mutated generations (e.g. momentum-v2 -> AGENT_MOMENTUM_PRIVATE_KEY) to reuse base key if no dedicated key is set
  const baseLabel = normalized.replace(/-v\d+$/, '');
  const baseEnvKey = `AGENT_${baseLabel.replace(/[^a-z0-9]/g, '_').toUpperCase()}_PRIVATE_KEY`;
  return normalizePrivateKey(process.env[baseEnvKey], exactEnvKey);
}

export function getConfiguredErc8004AgentId(label: string): bigint | undefined {
  const normalized = label.toLowerCase().trim();
  const exactKey = `ERC8004_AGENT_ID_${normalized.replace(/[^a-z0-9]/g, '_').toUpperCase()}`;
  const raw = process.env[exactKey]?.trim();
  if (raw && /^\d+$/.test(raw)) {
    return BigInt(raw);
  }
  return undefined;
}
