import { BaseError, encodeFunctionData, Hex, keccak256, toHex } from 'viem';
import { PERMISSIONED_RESOLVER_ABI } from './abis';

export const ROOT_RESOURCE = 0n;

/** Grants every regular + admin role across all 32 nybbles */
export const ALL_EAC_ROLES =
  0x1111111111111111111111111111111111111111111111111111111111111111n;

/** RegistryRolesLib.sol constants */
export const REGISTRY_ROLES = {
  ROLE_REGISTRAR: 1n << 0n,
  ROLE_REGISTRAR_ADMIN: (1n << 0n) << 128n,
  ROLE_REGISTER_RESERVED: 1n << 4n,
  ROLE_REGISTER_RESERVED_ADMIN: (1n << 4n) << 128n,
  ROLE_SET_PARENT: 1n << 8n,
  ROLE_SET_PARENT_ADMIN: (1n << 8n) << 128n,
  ROLE_UNREGISTER: 1n << 12n,
  ROLE_UNREGISTER_ADMIN: (1n << 12n) << 128n,
  ROLE_RENEW: 1n << 16n,
  ROLE_RENEW_ADMIN: (1n << 16n) << 128n,
  ROLE_SET_SUBREGISTRY: 1n << 20n,
  ROLE_SET_SUBREGISTRY_ADMIN: (1n << 20n) << 128n,
  ROLE_SET_RESOLVER: 1n << 24n,
  ROLE_SET_RESOLVER_ADMIN: (1n << 24n) << 128n,
  ROLE_CAN_TRANSFER_ADMIN: (1n << 28n) << 128n,
  ROLE_SET_URI: 1n << 36n,
  ROLE_SET_URI_ADMIN: (1n << 36n) << 128n,
  ROLE_UPGRADE: 1n << 124n,
  ROLE_UPGRADE_ADMIN: (1n << 124n) << 128n,
} as const;

/** PermissionedResolverLib.sol constants */
export const RESOLVER_ROLES = {
  ROLE_SET_ADDRESS: 1n << 0n,
  ROLE_SET_ADDRESS_ADMIN: (1n << 0n) << 128n,
  ROLE_SET_TEXT: 1n << 4n,
  ROLE_SET_TEXT_ADMIN: (1n << 4n) << 128n,
  ROLE_SET_CONTENTHASH: 1n << 8n,
  ROLE_SET_CONTENTHASH_ADMIN: (1n << 8n) << 128n,
  ROLE_SET_ABI: 1n << 12n,
  ROLE_SET_ABI_ADMIN: (1n << 12n) << 128n,
  ROLE_SET_INTERFACE: 1n << 16n,
  ROLE_SET_INTERFACE_ADMIN: (1n << 16n) << 128n,
  ROLE_SET_NAME: 1n << 20n,
  ROLE_SET_NAME_ADMIN: (1n << 20n) << 128n,
  ROLE_SET_DATA: 1n << 24n,
  ROLE_SET_DATA_ADMIN: (1n << 24n) << 128n,
  ROLE_LINK: 1n << 28n,
  ROLE_LINK_ADMIN: (1n << 28n) << 128n,
  ROLE_CAN_NAME: 1n << 120n,
  ROLE_CAN_NAME_ADMIN: (1n << 120n) << 128n,
  ROLE_UPGRADE: 1n << 124n,
  ROLE_UPGRADE_ADMIN: (1n << 124n) << 128n,
} as const;

/**
 * Only these text keys are delegated to an agent EOA on its dedicated PermissionedResolver proxy.
 * Protected identity/admin keys (agent-registration[...], agent-context, agent-endpoint[*], setData, setAddress)
 * remain strictly restricted to DESK_OWNER.
 */
export const AGENT_MUTABLE_TEXT_KEYS = ['darwindesk.signal', 'darwindesk.pnl'] as const;

export function textKeyResource(key: string): bigint {
  return BigInt(keccak256(toHex(key)));
}

export function encodeSetTextPermissionCalldata(key: string): Hex {
  return encodeFunctionData({
    abi: PERMISSIONED_RESOLVER_ABI,
    functionName: 'setText',
    args: ['0x', key, ''],
  });
}

export interface DecodedEacRevert {
  isEacRevert: boolean;
  errorName: string;
  summary: string;
  resource?: string;
  roleBitmap?: string;
  account?: string;
  rawMessage: string;
}

export function decodeEacRevert(error: unknown): DecodedEacRevert {
  const rawMessage = error instanceof Error ? error.message : String(error);

  if (error instanceof BaseError) {
    const walked = error.walk((e) => {
      const candidate = e as { data?: { errorName?: string; args?: readonly unknown[] } };
      return Boolean(candidate?.data?.errorName);
    }) as { data?: { errorName?: string; args?: readonly unknown[] } } | null;

    if (walked?.data?.errorName) {
      const name = walked.data.errorName;
      const args = walked.data.args ?? [];
      if (
        name === 'EACUnauthorizedAccountRoles' ||
        name === 'EACCannotGrantRoles' ||
        name === 'EACCannotRevokeRoles'
      ) {
        const [resource, roleBitmap, account] = args;
        return {
          isEacRevert: true,
          errorName: name,
          resource: resource !== undefined ? `0x${BigInt(resource as bigint).toString(16)}` : undefined,
          roleBitmap:
            roleBitmap !== undefined ? `0x${BigInt(roleBitmap as bigint).toString(16)}` : undefined,
          account: account ? String(account) : undefined,
          summary: `${name}(resource=${resource?.toString()}, roleBitmap=0x${BigInt((roleBitmap ?? 0n) as bigint).toString(16)}, account=${account})`,
          rawMessage,
        };
      }
      return {
        isEacRevert: name.startsWith('EAC'),
        errorName: name,
        summary: `${name}(${args.map(String).join(', ')})`,
        rawMessage,
      };
    }
  }

  if (rawMessage.includes('0x4b27a133') || rawMessage.includes('EACUnauthorizedAccountRoles')) {
    return {
      isEacRevert: true,
      errorName: 'EACUnauthorizedAccountRoles',
      summary: 'EACUnauthorizedAccountRoles (0x4b27a133)',
      rawMessage,
    };
  }

  return {
    isEacRevert: false,
    errorName: 'ContractRevert',
    summary: rawMessage.split('\n')[0] || 'Transaction reverted',
    rawMessage,
  };
}
