# AevumVeriPay — CoP, Time-Locked Escrow, Gasless `tUSD8` & Scoped AI Agent Mandates on QDay Aevum

**DoraHacks — QDay Aevum Builder Challenge #1 (`$1,500 USDT`, December 2026)**

`AevumVeriPay` eliminates three structural failures in programmable stablecoin commerce—irreversible wrong-address transfers, pre-delivery settlement risk, and runaway prompt-injected AI agent spending—by combining:

1. **On-Chain Confirmation of Payee (CoP) Shield:** Human-readable `@handle` bindings (`keccak256(handle) -> (wallet, displayName)`) verified client-side and **enforced inside the Solidity contract** (`PayeeMismatch` revert guard) before any `tUSD8` moves.
2. **Front-Run-Proof Gasless EIP-3009 Settlement (`receiveWithAuthorization`):** Payers sign an EIP-712 `ReceiveWithAuthorization` bound to `AevumVeriPay.authorizationNonce(invoiceId)` (preventing front-running and cross-invoice replay), while `/api/relay` simulates via `eth_call` and pays `tQDAY` gas.
3. **Scoped AI Agent Spending Mandates (Least Privilege):** Owners grant on-chain agent mandates enforcing `maxPerTx`, `maxTotalSpend`, `expiresAt`, and `allowedPayeeHandleHash`, plus an owner **1-click instant kill-switch (`revokeAgentMandate`)** and an interactive Prompt-Injection Red-Team Simulator.
4. **Time-Locked Stablecoin Escrow:** Supports instant checkout and escrow flows (`OPEN -> ESCROWED -> SETTLED / DISPUTED / REFUNDED`) with payer early release, timelocked auto-release, dispute freeze, and merchant refund.
5. **QDay Aevum Native Compliance:** Compiled cleanly with Solidity `0.8.24` (`evmVersion: "shanghai"`, audited for zero Cancun opcodes `TLOAD`/`TSTORE`/`MCOPY`) and paired with a **chunked log indexer (`<= 950` blocks/query)** matching QDay RPC's 1,000-block `eth_getLogs` limit.

---

## Architecture & Settlement Flows

```mermaid
flowchart LR
  Payer[Payer / AI Agent UI] -->|1. CoP Check verifyPayee| Contract[AevumVeriPay.sol<br/>EVM Shanghai · 44005]
  Payer -->|2a. Sign EIP-712 ReceiveWithAuthorization| Relayer[/api/relay Node Server<br/>staticCall + rate-limit/]
  Relayer -->|2b. payInvoiceWithAuthorization| Contract
  Contract -->|3. tUSD8.receiveWithAuthorization| tUSD8[tUSD8 Contract<br/>0x4565...3483]
  Contract -->|Instant| Merchant[Merchant Wallet]
  Contract -->|Escrow Hold| Escrow[Contract Escrow Vault]
```

### Gasless EIP-3009 Sequence (`ReceiveWithAuthorization`)

```mermaid
sequenceDiagram
  participant User as Payer (0 tQDAY required)
  participant Relay as /api/relay (Simulates + Rate-Limits)
  participant VP as AevumVeriPay.sol
  participant Token as tUSD8 (44005)
  User->>VP: Read authorizationNonce(invoiceId)
  User->>Relay: POST signed ReceiveWithAuthorization (to=VP, nonce)
  Relay->>VP: staticCall pre-flight simulation
  Relay->>VP: payInvoiceWithAuthorization(...)
  VP->>Token: receiveWithAuthorization(from=User, to=VP, nonce)
  VP-->>Merchant: Settle tUSD8 (or hold in Escrow)
```

---

## QDay Aevum Testnet Parameters & Quirk Mitigations

| Parameter | Value | Mitigation Built Into AevumVeriPay |
|---|---|---|
| Chain ID | `44005` (`0xabe5`) | Configured across `hardhat.config.js`, `server.mjs`, and 1-click MetaMask/Rabby switcher |
| RPC URL | `https://rpc-test.qday.info` | Native HTTP JSON-RPC (`eth_getLogs` limited to 1,000 blocks -> `getLogsChunked(..., 950)`) |
| `tUSD8` Address | `0x456569838f1d43009A91ebA4263147Afd7233483` | 6 decimals; EIP-712 domain `name="tUSD8"`, `version="2"`; `receiveWithAuthorization` |
| EVM Version | **Shanghai** | `solc 0.8.24` (`evmVersion: "shanghai"`) + automated bytecode check for `0x5c`/`0x5d`/`0x5e` |

---

## API Reference (`web/server.mjs`)

- **`GET /api/health`:** Returns relayer readiness and Aevum RPC chain metadata.
- **`GET /api/config`:** Returns public `veripayAddress`, `deployBlock`, `tusd8Address`, and public `relayerAddress` (reads `contracts/deployments/aevum.json` if present; never exposes secrets).
- **`POST /api/relay`:** Validates `invoiceId`, checks `OPEN` status and `authorizationNonce(invoiceId)`, blocks Anvil default keys on `44005`, enforces 10 req/min/IP sliding window, runs `staticCall` pre-flight simulation, and broadcasts `payInvoiceWithAuthorization`.

---

## Utility, Business Model & Mainnet Roadmap

- **Target Users:** Cross-border B2B SaaS merchants, freelance escrow marketplaces, and AI-agent operators executing autonomous stablecoin micropayments without handing agents raw wallet keys.
- **Monetization:** Zero fees on standard wallet transfers; optional `0.10%–0.25%` relayer convenience spread on gasless `ReceiveWithAuthorization` settlements and enterprise multi-agent mandate auditing dashboards.
- **Mainnet Path:** Audited OpenZeppelin/formal invariants verification -> blockscout contract verification upon QDay mainnet launch -> hardware-backed KMS relayer + Redis distributed rate limiter.

---

## Testnet status + how to verify locally

**QDay Aevum testnet (chain 44005) is currently blocked by the exhausted faucet.** The deployer wallet and both official faucet contracts were observed at zero test tokens on 2026-12-07; therefore this repository does not claim a live testnet deployment. The local proof uses a fresh Hardhat node on chain ID `31337`, the repository's `MockUSD8`, and Hardhat's public development accounts only. Never send real assets to those accounts or use their keys on a public network.

From `contracts/`, run the full contract suite and then start a disposable local node, deploy both contracts, execute the eight-transaction payment flow, and save transaction receipts/logs:

```bash
npm ci
npm test
npm run demo:local
```

`npm run demo:local` runs the contract E2E followed by a headless Playwright capture and FFmpeg encode. It verifies chain ID `31337`, deploys both contracts, and writes `artifacts/local-e2e/transactions.json` plus `artifacts/local-e2e/run.log` (generated local evidence). The video reads that fresh JSON, displays the deployed addresses and all eight local transaction hashes, and writes `demo/aevum-veripay-local-e2e.mp4` plus the English subtitle file `demo/aevum-veripay-local-e2e.en.srt`. Run `npm run local:e2e` and `npm run local:video` separately if you want to inspect each step.

This local deployment demonstrates contract behavior and reproducibility only. It is not a QDay testnet deployment and its local transaction hashes are not explorer-verifiable. A live 44005 deployment still requires faucet funds and a separately recorded live E2E run.

## Quick Reproduction

```bash
# 1. Run all 18 contract tests + Shanghai bytecode opcode audit
cd contracts
npm install
npx hardhat test

# 2. Build & run frontend + relayer
cd ../web
npm install
npm run build
npm start
# Open http://127.0.0.1:3000

# 3. Deploy to Aevum Testnet (44005) & generate live E2E tx proof
cd ../contracts
# Add TESTNET-ONLY DEPLOYER_PRIVATE_KEY to contracts/.env
npx hardhat run scripts/deploy.js --network aevum
npx hardhat run scripts/live_e2e_aevum.js --network aevum
```
