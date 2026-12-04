import { parseAbi } from 'viem';

export const EAC_ERRORS_ABI = parseAbi([
  'error EACUnauthorizedAccountRoles(uint256 resource, uint256 roleBitmap, address account)',
  'error EACCannotGrantRoles(uint256 resource, uint256 roleBitmap, address account)',
  'error EACCannotRevokeRoles(uint256 resource, uint256 roleBitmap, address account)',
  'error EACRootResourceNotAllowed()',
  'error EACMaxAssignees(uint256 resource, uint256 role)',
  'error EACMinAssignees(uint256 resource, uint256 role)',
  'error EACInvalidRoleBitmap(uint256 roleBitmap)',
  'error EACInvalidAccount()',
]);

export const ETH_REGISTRAR_ABI = parseAbi([
  'function MIN_COMMITMENT_AGE() view returns (uint64)',
  'function MAX_COMMITMENT_AGE() view returns (uint64)',
  'function MIN_REGISTER_DURATION() view returns (uint64)',
  'function isAvailable(string label) view returns (bool)',
  'function commitmentAt(bytes32 commitment) view returns (uint64)',
  'function getRegisterPrice(string label, uint64 duration, address paymentToken) view returns (uint256 base, uint256 premium)',
  'function makeCommitment(string label, address owner, bytes32 secret, address subregistry, address resolver, uint64 duration, bytes32 referrer) pure returns (bytes32)',
  'function commit(bytes32 commitment)',
  'function register(string label, address owner, bytes32 secret, address subregistry, address resolver, uint64 duration, address paymentToken, bytes32 referrer) returns (uint256 tokenId)',
  'error UnexpiredCommitmentExists(bytes32 commitment)',
  'error CommitmentTooNew(bytes32 commitment, uint64 minTimestamp, uint64 currentTimestamp)',
  'error CommitmentTooOld(bytes32 commitment, uint64 maxTimestamp, uint64 currentTimestamp)',
  'error NameNotAvailable(string label)',
  'error DurationTooShort(uint64 duration, uint64 minDuration)',
]);

export const PERMISSIONED_REGISTRY_ABI = [
  ...EAC_ERRORS_ABI,
  ...parseAbi([
    'function initialize((address account, uint256 roleBitmap)[] grants)',
    'function register(string label, address owner, address registry, address resolver, uint256 roleBitmap, uint64 expiry) returns (uint256 tokenId)',
    'function unregister(uint256 anyId)',
    'function renew(uint256 anyId, uint64 newExpiry)',
    'function setSubregistry(uint256 anyId, address registry)',
    'function setResolver(uint256 anyId, address resolver)',
    'function setParent(address parent, string label)',
    'function grantRoles(uint256 anyId, uint256 roleBitmap, address account) returns (bool)',
    'function revokeRoles(uint256 anyId, uint256 roleBitmap, address account) returns (bool)',
    'function grantRootRoles(uint256 roleBitmap, address account) returns (bool)',
    'function revokeRootRoles(uint256 roleBitmap, address account) returns (bool)',
    'function getState(uint256 anyId) view returns ((uint8 status, uint64 expiry, address latestOwner, uint256 tokenId, uint256 resource))',
    'function getStatus(uint256 anyId) view returns (uint8)',
    'function findOwner(string label) view returns (address)',
    'function findExpiry(string label) view returns (uint64)',
    'function findTokenId(string label) view returns (uint256)',
    'function getSubregistry(string label) view returns (address)',
    'function getResolver(string label) view returns (address)',
    'function getParent() view returns (address parent, string label)',
    'function hasRoles(uint256 anyId, uint256 roleBitmap, address account) view returns (bool)',
    'function hasRootRoles(uint256 roleBitmap, address account) view returns (bool)',
    'function roles(uint256 anyId, address account) view returns (uint256)',
    'function isEmancipated() view returns (bool)',
    'event LabelRegistered(uint256 indexed tokenId, bytes32 indexed labelHash, string label, address owner, uint64 expiry, address indexed sender)',
    'event LabelUnregistered(uint256 indexed tokenId, address indexed sender)',
    'event ResolverUpdated(uint256 indexed tokenId, address resolver, address indexed sender)',
    'event SubregistryUpdated(uint256 indexed tokenId, address subregistry, address indexed sender)',
  ]),
] as const;

export const PERMISSIONED_RESOLVER_ABI = [
  ...EAC_ERRORS_ABI,
  ...parseAbi([
    'function initialize((address account, uint256 roleBitmap)[] grants, bytes[] calls)',
    'function setAddress(bytes name, uint256 coinType, bytes addressBytes)',
    'function setText(bytes name, string key, string value)',
    'function setData(bytes name, string key, bytes value)',
    'function setContenthash(bytes name, bytes hash)',
    'function setName(bytes name, string primaryName)',
    'function grantSetterRoles(bytes setter, address account) returns (bool)',
    'function grantRootRoles(uint256 roleBitmap, address account) returns (bool)',
    'function revokeRoles(uint256 resource, uint256 roleBitmap, address account) returns (bool)',
    'function revokeRootRoles(uint256 roleBitmap, address account) returns (bool)',
    'function hasRoles(uint256 resource, uint256 roleBitmap, address account) view returns (bool)',
    'function hasRootRoles(uint256 roleBitmap, address account) view returns (bool)',
    'function decodeSetter(bytes setter) view returns (bytes arg, uint256 resource, uint256 roleBitmap)',
    'function getRecordId(bytes32 node) view returns (uint256)',
    'function multicall(bytes[] calls) returns (bytes[] results)',
    'function resolve(bytes name, bytes data) view returns (bytes)',
    'event TextUpdated(uint256 indexed recordId, string indexed keyHash, string key, string value)',
    'event DataUpdated(uint256 indexed recordId, string indexed keyHash, string key, bytes value)',
    'event AddressUpdated(uint256 indexed recordId, uint256 coinType, bytes addressBytes)',
  ]),
] as const;

export const VERIFIABLE_FACTORY_ABI = parseAbi([
  'function deployProxy(address implementation, uint256 salt, bytes data) returns (address proxy)',
  'function verifyContract(address proxy) view returns (address implementation)',
  'function proxyLogic() view returns (address)',
  'event ProxyDeployed(address indexed sender, address indexed proxyAddress, uint256 salt, address implementation)',
  'error VerificationFailed(address proxy)',
]);

export const UNIVERSAL_HELPER_ABI = parseAbi([
  'function findExactRegistry(bytes name) view returns (address)',
  'function findParentRegistry(bytes name) view returns (address)',
  'function findCanonicalRegistry(bytes name) view returns (address)',
  'function findExactOwner(bytes name) view returns (address)',
  'function findCanonicalName(address registry) view returns (bytes)',
]);

export const UNIVERSAL_RESOLVER_V2_ABI = parseAbi([
  'function isENSv2() view returns (bool)',
  'function findResolver(bytes name) view returns (address resolver, bytes32 node, uint256 offset)',
  'function resolve(bytes name, bytes data) view returns (bytes result, address resolver)',
  'error ResolverNotFound(bytes name)',
  'error ResolverError(bytes errorData)',
]);

export const ENSIP24_DATA_RESOLVER_ABI = parseAbi([
  'function data(bytes32 node, string key) view returns (bytes)',
]);

export const MOCK_ERC20_ABI = parseAbi([
  'function mint(address to, uint256 amount)',
  'function approve(address spender, uint256 amount) returns (bool)',
  'function balanceOf(address owner) view returns (uint256)',
  'function allowance(address owner, address spender) view returns (uint256)',
  'function decimals() view returns (uint8)',
]);

export const ERC8004_IDENTITY_REGISTRY_ABI = parseAbi([
  'function register(string agentURI) returns (uint256 agentId)',
  'function setAgentURI(uint256 agentId, string newURI)',
  'function ownerOf(uint256 tokenId) view returns (address)',
  'function tokenURI(uint256 tokenId) view returns (string)',
  'function getAgentWallet(uint256 agentId) view returns (address)',
  'event Registered(uint256 indexed agentId, string agentURI, address indexed owner)',
]);
