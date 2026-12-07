# XBORDER implementation report

## Delivered

- Separate clone: `tqthinh704/aevum-veripay`, branch `xborder`, based on `main` at `f1919cc4ddf240426d25aac2e4ff486c58243dd0`. No commit or push was made; the dispatcher owns that step.
- Solidity 0.8.24 / Shanghai implementation extends the existing CoP payee registry and EIP-3009-compatible token foundation with VN_ENTITY, SG_TREASURY, VENDOR, LOGISTICS and OPS roles; ordered seven-milestone tracking; VN receipt and SG prefunding; settlement/payout; CoP-protected multi-recipient refunds; four refund stages; approval and amount limits.
- Cross-border Hardhat tests cover the four principal scenarios (successful shipment, stage 1, stage 2 and stage 3 refund), stage 2 fee-bearer policies, out-of-order milestones, over-refund, closed refund period, wrong payee and missing post-China approval.
- Web UI adds the seven-step timeline, VN/SG/vendor/refund funding table, refund-stage details, and a multi-recipient proposal form with CoP validation.
- `npm run demo:local` starts a local QDay-compatible chain (chain ID 44005), deploys and seeds four scenarios, and starts the demo server.
- README documents the small-trade proxy-payment problem, the Founder-provided flow, architecture, execution, and testnet/simulation limits.

## Verification (actual runs)

- `cd contracts; npm test` — **25 passing (2s)**, including the existing suite and cross-border tests.
- `cd web; npm run build` — **passed**; Vite transformed 182 modules and built the multi-page app.
- `npm run demo:local` — **passed**; local chain ID 44005, four seeded orders, and server at `http://127.0.0.1:3000` started. Read-back from the local RPC confirmed the four expected scenario states. Local deployment addresses: token `0x5FbDB2315678afecb367f032d93F642f64180aa3`; AevumVeriPay `0xe7f1725E7734CE288F8367e1Bb143E90bb3F0512` (ephemeral local chain only).
- Public QDay RPC read returned chain ID `0xabe5` (44005). No public deployment was performed: the available faucet provides 5 tQDAY per claim with a 24-hour cooldown, but the existing Edge CDP profile had no injected wallet/provider or dedicated signer. No private key was used and no funds were spent.

## Video and BUIDL

- Uploaded unlisted English-subtitled walkthrough (29 seconds): https://youtu.be/lHDm80SrF4E
- BUIDL 53542 was updated on DoraHacks; the Confirmation of Payee track was retained. Description now covers the seven milestones, roles, four refund stages, local-only simulation and limitations; it links the new video. Confirmation screenshot: `media/buidl-confirmation.png`.
- Deliverables copied here: `media/xborder-demo-en.mp4`, `media/xborder-demo-en.srt`, and `media/buidl-confirmation.png`.

## Licences and tooling

No paid APIs or models were used. Core project code is MIT (repository NOTICE). Components used:

- Solidity compiler 0.8.24 — GPL-3.0: https://github.com/ethereum/solidity/blob/develop/COPYING.GPL
- Hardhat / toolbox — MIT: https://github.com/NomicFoundation/hardhat/blob/main/LICENSE
- ethers.js — MIT: https://github.com/ethers-io/ethers.js/blob/main/LICENSE.md
- React / React DOM — MIT: https://github.com/facebook/react/blob/main/LICENSE
- Vite / React plugin — MIT: https://github.com/vitejs/vite/blob/main/LICENSE
- Playwright — Apache-2.0: https://github.com/microsoft/playwright/blob/main/LICENSE
- FFmpeg — LGPL-2.1-or-later: https://ffmpeg.org/legal.html
- Cisco OpenH264 — BSD-2-Clause: https://github.com/cisco/openh264/blob/master/LICENSE
- Microsoft Edge — proprietary, governed by Microsoft terms; existing installation used through CDP.

## Known gaps

- No deployment address on the public QDay network: deployment requires a tQDAY-capable signer, which was unavailable in the authorized CDP session. Local chain addresses above are ephemeral and must not be presented as public deployment addresses.
- The video is a short UI walkthrough with EN subtitles and no audio narration.
- npm install reported dependency advisories (contracts: 50 total—22 low, 15 moderate, 13 high; web: 4—1 moderate, 3 high). No `npm audit` remediation was performed.
- No legal, banking, fiat settlement, custody, or production-chain claim is made; this is a testnet/local simulation.
