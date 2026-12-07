# AevumVeriPay v2 — Bằng chứng Kiểm thử & E2E Cục bộ (Sẵn sàng Nộp Fallback `10/12` nếu QDay Faucet Tiếp tục Cạn)

- **Ngày kiểm chứng:** `2026-12-07 03:27 ICT`
- **Repo công khai:** https://github.com/tqthinh704/aevum-veripay
- **Hạn chót DoraHacks QDay Aevum Builder Challenge #1 (`$1,500 USDT`):** `2026-12-11 15:00 ICT`

## 1. Trạng thái Chain 44005 (`https://rpc-test.qday.info`) đã đo trực tiếp
- **Block gần nhất đã kiểm:** `5,074,975` (`2026-12-07 09:17 ICT`, `task-5070` — tăng `+10,632` block so với `5,064,343` lúc `06:17 ICT`)
- **Ví deployer test-only (`0x2ae3500E644aba5CC9F9ed1018D1377cE6FBd157`):** `tQDAY = 0.000000`, `tUSD8 = 0.000000`.
- **Hợp đồng Faucet chính thức trên Chain `44005` (`07/12 09:17 ICT`):**
  - `faucet.qday.info` (`0x33d19Bde2e1798c13808f17BfBa1780b28e4bACC`): `tQDAY = 0.0000`, `tUSD8 = 0.0000`.
  - `wiki.qday.info` (`0xE5074CBbd046AFb491EB8692abD6cF7ECCC6dEE5`): `tQDAY = 0.0000`, `tUSD8 = 0.0000`.
- **Discord QDay `#faucet` & `#dev-support` (`05–06/12`):** Bot báo `"The faucet is temporarily out of funds. The team has been notified."` — nhiều builder khác cũng bị chặn tương tự. Lịch kiểm tra tự động `task-5070` tiếp tục quét RPC mỗi 3 giờ tới hạn `10/12`: có `tQDAY` là chạy ngay `scripts/deploy.js` + `scripts/live_e2e_aevum.js` trên Chain `44005`.

## 2. Kết quả Bộ Test Hợp đồng Thông minh (`npx hardhat test`)
- **Tỷ lệ đạt:** **`18 / 18` tests PASS (`2s`)** — gồm Confirmation of Payee (`PayeeMismatch`), chống front-run EIP-3009 (`authorizationNonce(invoiceId)`), Escrow + auto-release/dispute, Scoped AI Agent Mandate (`maxPerTx`, `maxTotalSpend`, expiry, wildcard, `revokeAgentMandate` kill-switch), và kiểm định opcode **`shanghai`** (`0` lệnh Cancun `TLOAD`/`TSTORE`/`MCOPY`).

## 3. Kết quả Chạy E2E 8 Giao dịch Hoàn chỉnh (`npx hardhat run scripts/local_e2e_proof.js`)
- **Mạng mô phỏng Hardhat EVM (`chainId: 31337`, compiler `solc 0.8.24`, `evmVersion: "shanghai"`):**
  - `MockUSD8`: `0x5FbDB2315678afecb367f032d93F642f64180aa3`
  - `AevumVeriPay`: `0xe7f1725E7734CE288F8367e1Bb143E90bb3F0512` (`12,010 bytes` runtime bytecode)
  - **Số dư merchant thực nhận sau chuỗi giao dịch:** **`0.35 tUSD8`** (`0.10` qua Gasless EIP-3009 Escrow Release + `0.25` qua AI Agent Scoped Payment).
- **8 Transaction Hashes cục bộ đã chạy thành công:**
  1. `registerPayee` (`@veripay-demo`): `0x51aad8d1bc682334e19afe5fd9ab50381f3f03764e62f940102234ce088aeb4e`
  2. `grantAgentMandate` (`maxPerTx=0.50`, `maxTotal=1.00`): `0x0f20201720c1d19efc6261a092c7908535e49a2faf7726a879be1219d7c5053c`
  3. `createInvoice1` (`0.10 tUSD8`, Escrow): `0x3d51a475e8fceefac81eb6bda816cf1ea4c57fe9e92b98ee56ea3a59a909b723`
  4. `payInvoiceWithAuthorization` (Gasless EIP-3009 bởi `relayer`): `0xdc9cf52fcfe6779e07488379af3dc039822d1cee49f127c12e120cd3e8a8e6b0`
  5. `releaseEscrow`: `0x1b2f53d42e5b1fd1c0843d79d5c321b12dae7ba0395d7afb5125e528248b97d7`
  6. `createInvoice2` (`0.25 tUSD8`, Instant): `0x3c1935ab36868382441cea6d953ed522072352045cf0a74c60c9a03cea838e4b`
  7. `payInvoiceAsAgent`: `0x3d77021ec97068ec2591d822ee6a748005d655dc6622a05d73ead85feb8e310e`
  8. `revokeAgentMandate` (1-click Kill-Switch): `0x88abdf8fbef21bd7e1e1647094afde6b734ca349889f63db5493e98b82ef766b`
