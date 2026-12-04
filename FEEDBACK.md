# Bloxchain Protocol Developer Feedback (`@bloxchain/sdk@2.0.2` & `@bloxchain/contracts@2.0.0`)

**Project:** DarwinDesk — Evolutionary Governed Multi-Agent Trading Desk (Ethereum Sepolia)
**Integration Scope:** Official `BasicFactory` → `BasicAccount` clone deployment, `RuntimeRBAC` multi-agent role separation mapped to ENSv2 subnames, `GuardController` target allowlisting (`MockUSDC`), EIP-712 `MetaTransactionSigner` immediate execution, 86,400s `executeWithTimeLock` hold + cancel workflow, and `flowReadiness` verification.

---

## 1. What Worked Exceptionally Well

1. **Canonical Address & Gas Catalog (`official-deployed-addresses.json` + `basicFactorySendGasLimit`)**:
   - Loading Sepolia (`chainId: 11155111`) dynamically via `resolveOfficialNetwork` + `assertNetworkIsOfficial` + `getOfficialBasicMint` + `basicFactorySendGasLimit(network)` eliminated brittle hardcoded contract addresses and immediately picked up Sepolia's Glamsterdam `sendWithGasLimit: 100000000` overlay instead of failing with under-sized clone gas.
2. **`waitForTransactionAndAssertInner` & `InnerTransactionFailedError`**:
   - Because `EngineBlox` catches inner call reverts inside `requestAndApprove` / batch configurations and records `TxStatus.FAILED` while the outer tx mines with `status: 'success'`, `waitForTransactionAndAssertInner(..., { abi: ALL_ERROR_ABI })` saved us from silent false-positive role/whitelist configurations.
3. **`flowReadiness` + `resolveHandlerForSelectors` + `metaTxDeadlineFor`**:
   - `resolveHandlerForSelectors` eliminates `HandlerForSelectorMismatch` guesswork across built-in flexible schemas (`enforceHandlerRelations: false`) and runtime-registered strict schemas (`enforceHandlerRelations: true`).
   - `metaTxDeadlineFor` cleanly bridges block timestamp lag vs wall clock time for `createMetaTxParams`.
   - `explainError(..., { abi: ALL_ERROR_ABI })` cleanly decodes custom errors (`NoPermission`, `TargetNotWhitelisted`, etc.) for interactive UI feedback.

---

## 2. Friction Points & Concrete Improvement Suggestions

1. **Role-Gated Read Views Defaulting to `NoPermission(0x0)`**:
   - **Observed Behavior:** Calling `getSupportedRoles()`, `getActiveRolePermissions()`, `getAuthorizedWallets()`, `getFunctionSchema()`, or `getFunctionWhitelistTargets()` from a read-only `GuardController` / `RuntimeRBAC` instance without `readAs` sends `from = address(0)` and reverts `NoPermission(0x0)`.
   - **Suggestion:** Consider an optional SDK config warning when a read-only wrapper executes a known role-gated view with `getReadSender() === undefined`, or provide a helper like `createReadOnlyAccountWrappers(client, addr, readerAddr)` in the main quickstart examples.
2. **Dual Permission Grants (Execution Selector + Handler Selector)**:
   - **Observed Behavior:** Allowing an agent role to run `MockUSDC.transfer(address,uint256)` via `requestAndApproveExecution` or `executeWithTimeLock` requires granting matching `TxAction` flags on **both** `ERC20_TRANSFER_SELECTOR` **and** the handler selector (`REQUEST_AND_APPROVE_EXECUTION_SELECTOR` / `EXECUTE_WITH_TIMELOCK_SELECTOR` / `CANCEL_TIMELOCK_EXECUTION_SELECTOR`), plus adding `EXECUTE_META_REQUEST_AND_APPROVE` on `ERC20_TRANSFER_SELECTOR` to `BROADCASTER_ROLE`.
   - **Suggestion:** A higher-level SDK builder helper such as `encodeGrantFlowPermissions({ roleHash, executionSelector, handlers, actions })` would make common ERC-20 / DeFi allowlist policies 3–4x less verbose to configure.
3. **Clarifying Protected Role Mutability (`addFunctionToRole` vs `addWallet`)**:
   - **Observed Behavior:** In `RuntimeRBAC.sol`, `_executeAddWallet` / `_executeRevokeWallet` enforce `_requireRoleNotProtected(roleHash)` (`CannotModifyProtected`), whereas `_executeAddFunctionToRole` intentionally permits modifying `BROADCASTER_ROLE` so it can relay newly registered/external execution selectors.
   - **Suggestion:** Highlight this distinction directly in the `RuntimeRBAC` TypeScript quickstart docs (`readiness.ts` already shows `{ role: BROADCASTER_ROLE, actions: [TxAction.EXECUTE_META_REQUEST_AND_APPROVE] }`), so builders know adding execution selectors to `BROADCASTER_ROLE` is supported while wallet membership changes go through `SecureOwnable`.
4. **Bundle / TS Config Ergonomics for JSON Imports**:
   - **Observed Behavior:** `official-deployed-addresses.json` doc examples use ES import attributes (`with { type: 'json' }`), whereas Next.js App Router + `tsconfig.json` (`moduleResolution: "bundler"`, `resolveJsonModule: true`) works most seamlessly with a standard `import ... from '@bloxchain/contracts/official-deployed-addresses.json'`. Mentioning both patterns in `sdk-setup` helps Next.js full-stack teams integrate cleanly on the first compile.
