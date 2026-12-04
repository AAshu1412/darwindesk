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
5. **ESM-Only `"exports"` Map Under `tsx` / Non-ESM `package.json`**:
   - **Observed Behavior:** `@bloxchain/sdk/package.json` defines `"type": "module"` and exposes `"."` / `"./abi"` in `"exports"` strictly under `"import"` (with no `"require"` or `"default"` fallback). Running TypeScript CLI scripts via `tsx` inside a project whose `package.json` omits `"type": "module"` (for example, default `create-next-app` scaffolds) compiles `.ts` files as CommonJS and triggers `Error [ERR_PACKAGE_PATH_NOT_EXPORTED]: No "exports" main defined in node_modules/@bloxchain/sdk/package.json` on Node 22/24.
   - **Suggestion:** Call out `"type": "module"` (or `.mts` entrypoints) as a prerequisite in `sdk-setup` for Node CLI runners like `tsx`, or add `"default"` / Node `require(esm)`-compatible export entries if dual-resolution support is intended.
6. **`eth_estimateGas` Outer-Gas Trap on Batch Request-and-Approve Calls**:
   - **Observed Behavior:** Because `EngineBlox.executeTransaction` catches inner call `OutOfGas` (`success == false`, `result == 0x`) and commits `TxStatus.FAILED` without reverting the outer transaction, calling `guardConfigBatchRequestAndApprove` without an explicit `{ gas }` override caused Sepolia `eth_estimateGas` to return `2,660,173` gas — where the outer transaction succeeded (`2,275,366` gas used) while the inner `executeGuardConfigBatch` ran out of gas with `0x` revert data (re-simulating at `3,500,000` outer gas succeeded cleanly at `2,506,957` gas used).
   - **Suggestion:** Document passing explicit outer `gas` (or provide a padded default / `outerGasMargin` option in `BaseStateMachine` batch wrappers) alongside `GAS_ENVELOPE.guardConfigBatch` / `roleConfigBatch` so `eth_estimateGas` cannot stop at a `TxStatus.FAILED` boundary.
