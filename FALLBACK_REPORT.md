# QDay local fallback report

**Status (2026-12-07):** A repeatable local deployment and eight-transaction E2E proof are implemented. The QDay Aevum testnet submission is still faucet-blocked; this evidence is explicitly for Hardhat chain `31337`, not chain `44005`.

## Reproduce

From `qday-veripay/contracts/`:

```bash
npm ci
npm test
npm run demo:local
```

`demo:local` runs `local:e2e` then `local:video`. It starts a Hardhat RPC node bound to `127.0.0.1:8545`, verifies chain ID `31337`, deploys `MockUSD8` and `AevumVeriPay`, performs eight contract transactions, shuts down the node, then uses headless Playwright and FFmpeg to capture a receipt screen with English subtitles. It requires no `.env`, private key, QDay faucet funds, paid API, or live wallet.

The generated JSON receipt log is at `artifacts/local-e2e/transactions.json`; the runner's RPC log is at `artifacts/local-e2e/run.log`. A current transaction snapshot is also kept in `demo/local-e2e-transactions.json`. These are local-chain transaction hashes and cannot be looked up on a public explorer.

## Verified results

- `npm test` — **18 passing**, including CoP address mismatch rejection, EIP-3009 replay/front-run protection, escrow/dispute behavior, mandate limits and revoke, and Shanghai opcode compatibility.
- `npm run demo:local` — **exit 0** in the last full run. A fresh Hardhat node reached block `12`. `MockUSD8` deployed at `0x5FbDB2315678afecb367f032d93F642f64180aa3`; `AevumVeriPay` at `0xe7f1725E7734CE288F8367e1Bb143E90bb3F0512`. All eight transactions were mined; the merchant received `0.35` mock tUSD8; runtime bytecode measured `12,010` bytes. Transaction hashes are in the snapshot.
- FFmpeg output probe — encoder reported an H.264 MP4 video stream and embedded English `mov_text` subtitle stream, duration **26.0 seconds**, `1280×900`; file size **536,208 bytes**. The video scrolls through all eight transaction IDs; an external SRT is included as well.
- `web/npm run build` — **exit 0**, Vite production build completed in `1.17s`.

**Install note:** One `npm ci` overlapped a separate npm install in the shared directory and left an incomplete `node_modules`; Hardhat reported missing dependency files. A subsequent clean `npm ci` returned exit 0, and `npm test` passed with **18/18**. The package install also reports **50 dependency advisories** (22 low, 15 moderate, 13 high); dependency remediation was outside this fallback task.

## Demo files

- [Video demo — AevumVeriPay local E2E (MP4)](demo/aevum-veripay-local-e2e.mp4)
- [English subtitles (SRT)](demo/aevum-veripay-local-e2e.en.srt)
- [Transaction hash snapshot (local chain only)](demo/local-e2e-transactions.json)

## Components and licenses

| Component | License | Use |
|---|---|---|
| AevumVeriPay project | MIT | Contracts and UI (`NOTICE.md`) |
| Solidity compiler 0.8.24 | GPL-3.0 | Compile contract bytecode |
| Hardhat 2 / Hardhat Toolbox | MIT | Local EVM, deploy and contract tests |
| ethers.js 6 | MIT | EIP-712 signing and contract interaction |
| Playwright 1 | Apache-2.0 | Headless Chromium capture |
| FFmpeg static package/binary | npm wrapper MIT; bundled binary is GPL-3.0-or-later build (`--enable-gpl`, x264) | H.264 MP4 and subtitle mux |
| Node.js 22 | MIT | Local scripts and tooling |
| Chromium | BSD-3-Clause | Headless browser distributed by Playwright |

No AI model is used.

## Remaining before submission

1. Transfer this change set onto branch `fallback-local` of `tqthinh704/aevum-veripay`, then commit/push through the dispatcher. The supplied `qday-veripay/` snapshot has no `.git` metadata; the active Git worktree is the separate `projects/hq` repository. No commit or push was performed here.
2. Upload the MP4 and submit the DoraHacks build before **2026-12-11 15:00 ICT**.
3. Recheck chain 44005. If faucet funding returns, use a dedicated test-only deployer key, run the live deploy and live E2E scripts, and add clearly separated testnet receipts. Do not present local hashes as testnet evidence.
