import {
  Address,
  concat,
  decodeAbiParameters,
  decodeFunctionResult,
  encodeAbiParameters,
  encodeFunctionData,
  Hex,
  keccak256,
  namehash,
  parseEventLogs,
  stringToHex,
  toHex,
} from 'viem';
import { normalize, packetToBytes } from 'viem/ens';
import { sepolia } from 'viem/chains';
import {
  ENSIP24_DATA_RESOLVER_ABI,
  PERMISSIONED_RESOLVER_ABI,
  UNIVERSAL_RESOLVER_V2_ABI,
  VERIFIABLE_FACTORY_ABI,
} from './abis';
import { SEPOLIA_ENSV2_ADDRESSES } from './addresses';
import { getUniversalResolverAddress, SepoliaPublicClient, SepoliaWalletClient } from './clients';
import { ALL_EAC_ROLES, encodeSetTextPermissionCalldata } from './eac';

export function dnsEncodeName(name: string): Hex {
  return toHex(packetToBytes(normalize(name)));
}

/**
 * Reads an ENSIP-24 arbitrary `bytes` data record (`data(bytes32 node, string key)`)
 * via the canonical Universal Resolver V2 (`sepolia.contracts.ensUniversalResolver.address`).
 */
export async function resolveEnsDataRecord(
  client: SepoliaPublicClient,
  name: string,
  key: string,
): Promise<Hex | null> {
  const normalized = normalize(name);
  const dnsName = dnsEncodeName(normalized);
  const node = namehash(normalized);
  const universalResolver = getUniversalResolverAddress(sepolia);

  const callData = encodeFunctionData({
    abi: ENSIP24_DATA_RESOLVER_ABI,
    functionName: 'data',
    args: [node, key],
  });

  try {
    const [result] = await client.readContract({
      address: universalResolver,
      abi: UNIVERSAL_RESOLVER_V2_ABI,
      functionName: 'resolve',
      args: [dnsName, callData],
    });

    const decoded = decodeFunctionResult({
      abi: ENSIP24_DATA_RESOLVER_ABI,
      functionName: 'data',
      data: result,
    });

    if (!decoded || decoded === '0x') {
      return null;
    }
    return decoded;
  } catch {
    return null;
  }
}

export async function safeGetEnsText(
  client: SepoliaPublicClient,
  name: string,
  key: string,
): Promise<string | null> {
  try {
    return await client.getEnsText({
      name: normalize(name),
      key,
    });
  } catch {
    return null;
  }
}

export async function safeGetEnsAddress(
  client: SepoliaPublicClient,
  name: string,
): Promise<Address | null> {
  try {
    return await client.getEnsAddress({
      name: normalize(name),
    });
  } catch {
    return null;
  }
}

export async function safeGetEnsResolver(
  client: SepoliaPublicClient,
  name: string,
): Promise<Address | null> {
  try {
    return await client.getEnsResolver({
      name: normalize(name),
    });
  } catch {
    return null;
  }
}

export async function predictVerifiableProxyAddress(params: {
  client: SepoliaPublicClient;
  deployer: Address;
  salt: bigint;
}): Promise<Address> {
  const { client, deployer, salt } = params;
  const proxyLogic = await client.readContract({
    address: SEPOLIA_ENSV2_ADDRESSES.VerifiableFactory,
    abi: VERIFIABLE_FACTORY_ABI,
    functionName: 'proxyLogic',
  });

  const outerSalt = keccak256(
    encodeAbiParameters([{ type: 'address' }, { type: 'uint256' }], [deployer, salt]),
  );

  const initCode = concat([
    '0x3d604d80600a3d3981f3363d3d373d3d3d363d73',
    proxyLogic,
    '0x5af43d82803e903d91602b57fd5bf3',
    outerSalt,
  ]);

  const { getCreate2Address } = await import('viem');
  return getCreate2Address({
    from: SEPOLIA_ENSV2_ADDRESSES.VerifiableFactory,
    salt: outerSalt,
    bytecodeHash: keccak256(initCode),
  });
}

/**
 * Deploys a fresh PermissionedResolver proxy via VerifiableFactory for a specific agent or parent,
 * granting `owner` ALL_EAC_ROLES on ROOT_RESOURCE and optionally executing initial record writes
 * inside `initialize(grants, calls)` in a single transaction.
 */
export async function deployPermissionedResolverProxy(params: {
  publicClient: SepoliaPublicClient;
  walletClient: SepoliaWalletClient;
  saltSeed: string;
  initialCalls?: Hex[];
}): Promise<{ resolverAddress: Address; txHash: Hex }> {
  const { publicClient, walletClient, saltSeed, initialCalls = [] } = params;
  const deployer = walletClient.account.address;

  let version = 0n;
  let chosenSalt = 0n;
  while (version < 50n) {
    const candidateSalt = BigInt(
      keccak256(
        encodeAbiParameters(
          [{ type: 'bytes32' }, { type: 'bytes32' }, { type: 'uint256' }],
          [keccak256(stringToHex('DarwinDeskResolver')), keccak256(stringToHex(saltSeed)), version],
        ),
      ),
    );
    const predicted = await predictVerifiableProxyAddress({
      client: publicClient,
      deployer,
      salt: candidateSalt,
    });
    const code = await publicClient.getCode({ address: predicted });
    if (!code || code === '0x') {
      chosenSalt = candidateSalt;
      break;
    }
    version += 1n;
  }

  const initData = encodeFunctionData({
    abi: PERMISSIONED_RESOLVER_ABI,
    functionName: 'initialize',
    args: [[{ account: deployer, roleBitmap: ALL_EAC_ROLES }], initialCalls],
  });

  const txHash = await walletClient.writeContract({
    address: SEPOLIA_ENSV2_ADDRESSES.VerifiableFactory,
    abi: VERIFIABLE_FACTORY_ABI,
    functionName: 'deployProxy',
    args: [SEPOLIA_ENSV2_ADDRESSES.PermissionedResolverImpl, chosenSalt, initData],
  });

  const receipt = await publicClient.waitForTransactionReceipt({
    hash: txHash,
    confirmations: 1,
  });
  const logs = parseEventLogs({
    abi: VERIFIABLE_FACTORY_ABI,
    eventName: 'ProxyDeployed',
    logs: receipt.logs,
  });

  if (logs.length === 0) {
    throw new Error(`ProxyDeployed event missing in tx ${txHash}`);
  }

  return {
    resolverAddress: logs[0].args.proxyAddress,
    txHash,
  };
}

/**
 * Builds encoded PermissionedResolver setter calldata for an agent's complete ENSIP profile.
 */
export function buildAgentInitialRecordCalls(params: {
  ensName: string;
  agentAddress: Address;
  texts: Array<{ key: string; value: string }>;
  dataRecords: Array<{ key: string; value: Hex }>;
}): Hex[] {
  const dnsName = dnsEncodeName(params.ensName);
  const calls: Hex[] = [
    encodeFunctionData({
      abi: PERMISSIONED_RESOLVER_ABI,
      functionName: 'setAddress',
      args: [dnsName, 60n, params.agentAddress],
    }),
  ];

  for (const { key, value } of params.texts) {
    calls.push(
      encodeFunctionData({
        abi: PERMISSIONED_RESOLVER_ABI,
        functionName: 'setText',
        args: [dnsName, key, value],
      }),
    );
  }

  for (const { key, value } of params.dataRecords) {
    calls.push(
      encodeFunctionData({
        abi: PERMISSIONED_RESOLVER_ABI,
        functionName: 'setData',
        args: [dnsName, key, value],
      }),
    );
  }

  return calls;
}

export function buildGrantScopedTextCalls(keys: readonly string[], agentAddress: Address): Hex[] {
  return keys.map((key) =>
    encodeFunctionData({
      abi: PERMISSIONED_RESOLVER_ABI,
      functionName: 'grantSetterRoles',
      args: [encodeSetTextPermissionCalldata(key), agentAddress],
    }),
  );
}

/**
 * Decodes ABI-encoded bytes returned by UniversalResolverV2 when calling data(node, key) directly.
 */
export function decodeRawBytesResult(encoded: Hex): Hex {
  const [raw] = decodeAbiParameters([{ type: 'bytes' }], encoded);
  return raw;
}
