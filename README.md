# AevumVeriPay · VN → Singapore → China

AevumVeriPay models an operational gap in small-lot cross-border purchasing: the Vietnam entity may confirm a customer receipt before funds can move to its Singapore entity, while the Singapore treasury must earmark matching liquidity immediately. The Singapore entity pays the China vendor; the vendor reports the factory payment; logistics then attest each contracted shipment checkpoint. At each outflow, Confirmation of Payee binds a human-readable recipient to a registered wallet. Refunds can split across the customer, factory, and cost recipients while preserving that check.

This is a technical testnet model. VN receipt, actual bank transfers, commercial evidence, customs documents, and logistics attestations remain off-chain inputs. It does not represent a bank, payment provider, licensed remittance service, FX service, or legal/compliance opinion. Demo names and balances are fictional.

## Business flow

1. `VN_ENTITY` attests the customer receipt and a reference hash.
2. Before VN funds arrive in Singapore, `SG_TREASURY` locks the order amount from its prefund balance. The dashboard displays that advance explicitly.
3. Singapore pays the registered CN vendor. The vendor records the factory payment percentage (100% by default, with contract exceptions).
4. `LOGISTICS` attests only the milestones declared by the order, in order: `FIRST_MILE`, `CN_DOMESTIC`, `AT_CN_BORDER`, `CN_CUSTOMS_CLEARED`, `VN_CUSTOMS_CLEARED`, `VN_WAREHOUSE`, `LAST_MILE_DELIVERED`.
5. Refund windows derive from the attested progress: before FIRST_MILE, full refund and zero fee; after FIRST_MILE and before CN customs, full goods refund with the contracted first-mile fee bearer; after CN customs but before VN customs, full goods plus evidenced customs costs, approved by SG Treasury and OPS; after VN customs, refund is closed with `RefundWindowClosed`.
6. Every refund line contains a registered payee handle, amount, and kind. Goods must sum to the full order principal; stage 3 customs lines require evidence and stay within the order limit. Execution re-resolves each handle through the existing CoP registry. After vendor settlement, execution pulls the refund amount back from the vendor using its token allowance before paying recipients.

## Architecture

- `contracts/src/AevumVeriPay.sol`: retains the existing CoP registry, EIP-3009 tUSD8 authorization, escrow, and agent mandates; adds roles `VN_ENTITY`, `SG_TREASURY`, `VENDOR`, `LOGISTICS`, `OPS` and cross-border orders/refunds.
- `contracts/src/MockUSD8.sol`: local-only token matching the tUSD8 6-decimal and EIP-3009 surface used in Hardhat tests.
- Solidity `0.8.24`, optimizer enabled, `evmVersion: shanghai`. Local Hardhat and localhost JSON-RPC use chain ID `44005`; the real QDay testnet also reports `44005`. No Cancun opcodes are present in the compiled contract bytecode.
- `web/xborder.html`: standalone order dashboard. Shows seven milestone checkpoints, four refund stages, VN/SG/vendor/refund amounts, editable multi-recipient proposals, CoP binding status, and approval rules.
- `contracts/scripts/seed-local.js` and root `demo-local.js`: deploy local mocks, seed all four scenarios with local chain transactions, then serve the built UI.

## Run locally

**Walkthrough (unlisted, 29 seconds, English subtitles):** [AevumVeriPay cross-border CoP demo](https://youtu.be/lHDm80SrF4E)

Install dependencies once:

```powershell
cd contracts; npm ci
cd ..\web; npm ci; npm run build
cd ..
```

Start a fresh local chain (chain ID 44005), deploy and seed four scenarios, and serve the dashboard:

```powershell
npm run demo:local
```

Open `http://127.0.0.1:3000/xborder.html`. RPC: `http://127.0.0.1:8545`. Stop the process with Ctrl+C. Hardhat's standard local test accounts and keys are only for this local chain; never fund them or reuse them on a public network.

Run Solidity tests and Shanghai opcode audit:

```powershell
cd contracts; npm test
```

Build the UI:

```powershell
cd web; npm run build
```

Deploy to QDay testnet only with a dedicated disposable testnet signer and funded tQDAY. The current `scripts/deploy.js` deploys the base token-integrated AevumVeriPay contract; role assignment and CoP setup must be performed for the deployment before using cross-border methods. Never use a production key.

## Current scope and limitations

- The dashboard's fictional sample scenarios are explanatory UI states; the contract tests and local seed script exercise real transactions against Hardhat. The UI editor validates its displayed sample registry client-side; it does not submit refund transactions.
- VN receipt and transfer settlement evidence are attestations, not independently verified bank statements or cross-border wire confirmation.
- A post-vendor refund requires the vendor to approve the pull-back amount. A live deployment needs operational recovery agreements and a contract-specific custody/reconciliation review.
- Stage 2 requires first-mile fee lines to equal the declared fee. A customer-borne fee reduces the customer's goods refund by that amount; vendor/company-borne fees preserve the full goods refund and are recovered from the vendor or SG Treasury allowance. Carrier-side settlement remains an off-chain commercial obligation. Customs cost lines are proof-hash gated.
- The local token is a mock. The real tUSD8 token is used only in a dedicated live deployment and must not be replaced by mock tokens on 44005.
- Do not infer licensing, legality, foreign-exchange compliance, or banking status from the demo.

## Component licences

See [`NOTICE.md`](./NOTICE.md) for dependency attributions. Core contract and UI source are MIT licensed. No paid API is used. Video recording uses the already-running Edge CDP session and ffmpeg.
