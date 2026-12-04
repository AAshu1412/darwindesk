import { Address } from 'viem';

/**
 * Official Sepolia ENSv2 contract addresses (2026-10-01 deployment)
 * Source: https://docs.ens.domains/learn/deployments/ (contracts-v2 @ 07e55a05)
 *
 * NOTE: UniversalResolverV2 proxy is NOT hardcoded here for reads —
 * viem >= 2.35.0 routes through sepolia.contracts.ensUniversalResolver automatically.
 */
export const SEPOLIA_ENSV2_ADDRESSES = {
  RootRegistry: '0xb458d6a3a77919449d03e7a6903c26827c1ec43f' as Address,
  ETHRegistry: '0xd4ebcbbdf463c9c45784603db0ddd499bc44a8b4' as Address,
  ETHRegistrar: '0xf633e7fc17e2bbe0d0965d18ec1821dcb754a3d3' as Address,
  StandardRentPriceOracle: '0x8196665d4ca7488b6474a9ec8e7d2719fb42263a' as Address,
  MockUSDC: '0x240b0316df57887dbbe58b586508b19e633a14aa' as Address,
  MockDAI: '0xf6fac8a58a0be13b9197f27c41b73162fe32572b' as Address,
  VerifiableFactory: '0xda70306c98e97ece36f997a21368e53298572991' as Address,
  UserRegistryImpl: '0x9bd8a88719068d09ecee662f36c0e3856708366a' as Address,
  PermissionedResolverImpl: '0x115eb53f0c60696633855f90b138178fb40b2b2c' as Address,
  UniversalHelper: '0xd453e5bdb62cc3bea84341b1e306319c8ffd7dfe' as Address,
  /** Canonical Sepolia ERC-8004 IdentityRegistry (erc-8004/erc-8004-contracts) */
  ERC8004IdentityRegistry: '0x8004A818BFB912233c491871b3d84c89A494BD9e' as Address,
} as const;

export const SEPOLIA_CHAIN_ID = 11155111n;
export const ETH_COIN_TYPE = 60n;

export function sepoliaTxUrl(hash: string): string {
  return `https://sepolia.etherscan.io/tx/${hash}`;
}

export function sepoliaAddressUrl(address: string): string {
  return `https://sepolia.etherscan.io/address/${address}`;
}

export function sepoliaNftUrl(contract: string, tokenId: string | bigint): string {
  return `https://sepolia.etherscan.io/token/${contract}?a=${tokenId.toString()}`;
}

export function sepoliaEnsExplorerUrl(name: string): string {
  return `https://sepolia.app.ens.domains/${encodeURIComponent(name)}`;
}
