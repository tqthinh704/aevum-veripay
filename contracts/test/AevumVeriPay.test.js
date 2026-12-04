const { expect } = require("chai");
const hre = require("hardhat");
const { ethers } = hre;
const { time } = require("@nomicfoundation/hardhat-toolbox/network-helpers");

describe("AevumVeriPay v2", function () {
  const HANDLE = "@acme-studio";
  const HANDLE_HASH = ethers.keccak256(ethers.toUtf8Bytes(HANDLE));
  const DISPLAY_NAME = "Acme Security Studio LLC";

  const OTHER_HANDLE = "@rogue-vendor";
  const OTHER_HASH = ethers.keccak256(ethers.toUtf8Bytes(OTHER_HANDLE));

  const AMOUNT = 1_500_000n; // 1.50 tUSD8 (6 decimals)

  async function deployFixture() {
    const [deployer, merchant, payer, relayer, attacker, agent, otherMerchant] = await ethers.getSigners();
    const MockUSD8 = await ethers.getContractFactory("MockUSD8");
    const tusd8 = await MockUSD8.deploy();
    await tusd8.waitForDeployment();

    const AevumVeriPay = await ethers.getContractFactory("AevumVeriPay");
    const veripay = await AevumVeriPay.deploy(await tusd8.getAddress());
    await veripay.waitForDeployment();

    await tusd8.mint(payer.address, 100_000_000n); // 100 tUSD8
    return { veripay, tusd8, deployer, merchant, payer, relayer, attacker, agent, otherMerchant };
  }

  async function signReceiveWithAuth(tusd8, payer, to, value, validAfter, validBefore, nonce) {
    const chainId = (await ethers.provider.getNetwork()).chainId;
    const domain = {
      name: "tUSD8",
      version: "2",
      chainId,
      verifyingContract: await tusd8.getAddress(),
    };
    const types = {
      ReceiveWithAuthorization: [
        { name: "from", type: "address" },
        { name: "to", type: "address" },
        { name: "value", type: "uint256" },
        { name: "validAfter", type: "uint256" },
        { name: "validBefore", type: "uint256" },
        { name: "nonce", type: "bytes32" },
      ],
    };
    const message = { from: payer.address, to, value, validAfter, validBefore, nonce };
    const sig = await payer.signTypedData(domain, types, message);
    return ethers.Signature.from(sig);
  }

  // --- Confirmation of Payee & Core Invoicing ---
  it("registers Confirmation of Payee (CoP) handle and verifies wallet match/mismatch", async function () {
    const { veripay, merchant, attacker } = await deployFixture();
    await expect(veripay.connect(merchant).registerPayee(HANDLE_HASH, HANDLE, DISPLAY_NAME))
      .to.emit(veripay, "PayeeRegistered")
      .withArgs(HANDLE_HASH, merchant.address, HANDLE, DISPLAY_NAME);

    const [okMatch, regAddr, name] = await veripay.verifyPayee(HANDLE_HASH, merchant.address);
    expect(okMatch).to.equal(true);
    expect(regAddr).to.equal(merchant.address);
    expect(name).to.equal(DISPLAY_NAME);

    const [okSpoof, regAddr2] = await veripay.verifyPayee(HANDLE_HASH, attacker.address);
    expect(okSpoof).to.equal(false);
    expect(regAddr2).to.equal(merchant.address);
  });

  it("rejects duplicate CoP handle registration and mismatched handleHash", async function () {
    const { veripay, merchant, attacker } = await deployFixture();
    await veripay.connect(merchant).registerPayee(HANDLE_HASH, HANDLE, DISPLAY_NAME);

    await expect(
      veripay.connect(attacker).registerPayee(HANDLE_HASH, HANDLE, "Spoof Corp")
    ).to.be.revertedWithCustomError(veripay, "HandleTaken");

    const badHash = ethers.keccak256(ethers.toUtf8Bytes("@other"));
    await expect(
      veripay.connect(attacker).registerPayee(badHash, HANDLE, "Bad")
    ).to.be.revertedWithCustomError(veripay, "InvalidHandle");
  });

  it("rotates payee wallet while keeping CoP handle identity", async function () {
    const { veripay, merchant, attacker } = await deployFixture();
    await veripay.connect(merchant).registerPayee(HANDLE_HASH, HANDLE, DISPLAY_NAME);

    await expect(veripay.connect(merchant).updatePayeeWallet(HANDLE_HASH, attacker.address))
      .to.emit(veripay, "PayeeWalletUpdated");

    expect((await veripay.verifyPayee(HANDLE_HASH, merchant.address))[0]).to.equal(false);
    expect((await veripay.verifyPayee(HANDLE_HASH, attacker.address))[0]).to.equal(true);
  });

  it("executes standard instant invoice with on-chain CoP PayeeMismatch guard", async function () {
    const { veripay, tusd8, merchant, payer, attacker } = await deployFixture();
    await veripay.connect(merchant).registerPayee(HANDLE_HASH, HANDLE, DISPLAY_NAME);
    await veripay.connect(merchant).createInvoice(HANDLE_HASH, AMOUNT, 0, 0, false, "Security Audit");

    await tusd8.connect(payer).approve(await veripay.getAddress(), AMOUNT);
    await expect(veripay.connect(payer).payInvoice(1, attacker.address))
      .to.be.revertedWithCustomError(veripay, "PayeeMismatch");

    await expect(veripay.connect(payer).payInvoice(1, merchant.address))
      .to.emit(veripay, "InvoicePaid")
      .withArgs(1, payer.address, merchant.address, AMOUNT, false, 2);
    expect(await tusd8.balanceOf(merchant.address)).to.equal(AMOUNT);
  });

  // --- Front-Run-Proof Gasless EIP-3009 ReceiveWithAuthorization ---
  it("executes front-run-proof gasless EIP-3009 instant payment via receiveWithAuthorization", async function () {
    const { veripay, tusd8, merchant, payer, relayer } = await deployFixture();
    await veripay.connect(merchant).registerPayee(HANDLE_HASH, HANDLE, DISPLAY_NAME);
    await veripay.connect(merchant).createInvoice(HANDLE_HASH, AMOUNT, 0, 0, false, "Gasless Instant");

    const now = await time.latest();
    const nonce = await veripay.authorizationNonce(1);
    const sig = await signReceiveWithAuth(
      tusd8,
      payer,
      await veripay.getAddress(),
      AMOUNT,
      now - 10,
      now + 3600,
      nonce
    );

    await expect(
      veripay
        .connect(relayer)
        .payInvoiceWithAuthorization(1, merchant.address, payer.address, now - 10, now + 3600, nonce, sig.v, sig.r, sig.s)
    )
      .to.emit(veripay, "InvoicePaid")
      .withArgs(1, payer.address, merchant.address, AMOUNT, true, 2);

    expect(await tusd8.balanceOf(merchant.address)).to.equal(AMOUNT);
  });

  it("prevents front-running signed EIP-3009 receiveWithAuthorization directly on tUSD8", async function () {
    const { veripay, tusd8, merchant, payer, attacker } = await deployFixture();
    await veripay.connect(merchant).registerPayee(HANDLE_HASH, HANDLE, DISPLAY_NAME);
    await veripay.connect(merchant).createInvoice(HANDLE_HASH, AMOUNT, 0, 0, false, "Anti-frontrun");

    const now = await time.latest();
    const nonce = await veripay.authorizationNonce(1);
    const veripayAddr = await veripay.getAddress();
    const sig = await signReceiveWithAuth(tusd8, payer, veripayAddr, AMOUNT, now - 10, now + 3600, nonce);

    // Attacker tries to call tUSD8.receiveWithAuthorization directly outside AevumVeriPay
    await expect(
      tusd8.connect(attacker).receiveWithAuthorization(payer.address, veripayAddr, AMOUNT, now - 10, now + 3600, nonce, sig.v, sig.r, sig.s)
    ).to.be.revertedWith("CALLER_MUST_BE_PAYEE");
  });

  it("rejects wrong or cross-invoice authorization nonce", async function () {
    const { veripay, tusd8, merchant, payer, relayer } = await deployFixture();
    await veripay.connect(merchant).registerPayee(HANDLE_HASH, HANDLE, DISPLAY_NAME);
    await veripay.connect(merchant).createInvoice(HANDLE_HASH, AMOUNT, 0, 0, false, "Inv #1");
    await veripay.connect(merchant).createInvoice(HANDLE_HASH, AMOUNT, 0, 0, false, "Inv #2");

    const now = await time.latest();
    const nonce1 = await veripay.authorizationNonce(1);
    const sig = await signReceiveWithAuth(tusd8, payer, await veripay.getAddress(), AMOUNT, now - 5, now + 3600, nonce1);

    // Trying to submit invoice #1's nonce against invoice #2 reverts immediately with InvalidNonce
    await expect(
      veripay
        .connect(relayer)
        .payInvoiceWithAuthorization(2, merchant.address, payer.address, now - 5, now + 3600, nonce1, sig.v, sig.r, sig.s)
    ).to.be.revertedWithCustomError(veripay, "InvalidNonce");
  });

  it("supports gasless EIP-3009 escrow lock, early payer release, auto-release, and dispute/refund", async function () {
    const { veripay, tusd8, merchant, payer, relayer } = await deployFixture();
    await veripay.connect(merchant).registerPayee(HANDLE_HASH, HANDLE, DISPLAY_NAME);
    await veripay.connect(merchant).createInvoice(HANDLE_HASH, AMOUNT, 0, 3600, true, "Escrow 1");
    await veripay.connect(merchant).createInvoice(HANDLE_HASH, AMOUNT, 0, 3600, true, "Escrow 2");
    await veripay.connect(merchant).createInvoice(HANDLE_HASH, AMOUNT, 0, 3600, true, "Escrow 3");

    const now = await time.latest();
    const veripayAddr = await veripay.getAddress();

    // Inv #1: Gasless escrow + early release by payer
    const n1 = await veripay.authorizationNonce(1);
    const s1 = await signReceiveWithAuth(tusd8, payer, veripayAddr, AMOUNT, now - 5, now + 3600, n1);
    await expect(
      veripay.connect(relayer).payInvoiceWithAuthorization(1, merchant.address, payer.address, now - 5, now + 3600, n1, s1.v, s1.r, s1.s)
    ).to.emit(veripay, "InvoicePaid").withArgs(1, payer.address, merchant.address, AMOUNT, true, 1);

    await expect(veripay.connect(merchant).releaseEscrow(1))
      .to.be.revertedWithCustomError(veripay, "EscrowWindowActive");
    await expect(veripay.connect(payer).releaseEscrow(1))
      .to.emit(veripay, "EscrowReleased");

    // Inv #2: Auto-release after window expires
    await tusd8.connect(payer).approve(veripayAddr, AMOUNT * 2n);
    await veripay.connect(payer).payInvoice(2, merchant.address);
    await veripay.connect(payer).payInvoice(3, merchant.address);

    // Dispute Inv #3 before window closes
    await expect(veripay.connect(payer).disputeEscrow(3))
      .to.emit(veripay, "EscrowDisputed");

    await time.increase(3610);
    await expect(veripay.connect(relayer).releaseEscrow(2)).to.emit(veripay, "EscrowReleased");
    await expect(veripay.connect(merchant).releaseEscrow(3))
      .to.be.revertedWithCustomError(veripay, "InvalidStatus");

    const beforeRefund = await tusd8.balanceOf(payer.address);
    await expect(veripay.connect(merchant).refundEscrow(3)).to.emit(veripay, "EscrowRefunded");
    expect(await tusd8.balanceOf(payer.address)).to.equal(beforeRefund + AMOUNT);
  });

  // --- Scoped AI Agent Spending Mandates & Prompt-Injection Defense ---
  it("allows autonomous AI agent to settle invoices strictly within mandate bounds", async function () {
    const { veripay, tusd8, merchant, payer, agent } = await deployFixture();
    await veripay.connect(merchant).registerPayee(HANDLE_HASH, HANDLE, DISPLAY_NAME);
    await veripay.connect(merchant).createInvoice(HANDLE_HASH, 2_000_000n, 0, 0, false, "Agent API Sub #1");
    await veripay.connect(merchant).createInvoice(HANDLE_HASH, 2_000_000n, 0, 0, false, "Agent API Sub #2");

    await tusd8.connect(payer).approve(await veripay.getAddress(), 10_000_000n);
    const now = await time.latest();
    await expect(
      veripay.connect(payer).grantAgentMandate(agent.address, 2_500_000n, 3_500_000n, now + 86400, HANDLE_HASH)
    )
      .to.emit(veripay, "AgentMandateGranted");

    // Payment #1 (2.00 <= 2.50 maxPerTx, 2.00 <= 3.50 total) succeeds
    await expect(veripay.connect(agent).payInvoiceAsAgent(1, 1, merchant.address))
      .to.emit(veripay, "AgentInvoicePaid");

    // Payment #2 (projected 4.00 > 3.50 total) MUST revert with BudgetExceeded
    await expect(veripay.connect(agent).payInvoiceAsAgent(1, 2, merchant.address))
      .to.be.revertedWithCustomError(veripay, "BudgetExceeded");
  });

  it("blocks prompt-injected agent overspending (PerTxLimitExceeded) and unauthorized merchants (PayeeNotAllowed)", async function () {
    const { veripay, tusd8, merchant, payer, agent, otherMerchant } = await deployFixture();
    await veripay.connect(merchant).registerPayee(HANDLE_HASH, HANDLE, DISPLAY_NAME);
    await veripay.connect(otherMerchant).registerPayee(OTHER_HASH, OTHER_HANDLE, "Rogue AI SaaS");

    await veripay.connect(merchant).createInvoice(HANDLE_HASH, 10_000_000n, 0, 0, false, "Injected 10 tUSD8");
    await veripay.connect(otherMerchant).createInvoice(OTHER_HASH, 1_000_000n, 0, 0, false, "Rogue Vendor");

    await tusd8.connect(payer).approve(await veripay.getAddress(), 50_000_000n);
    await veripay.connect(payer).grantAgentMandate(agent.address, 3_000_000n, 20_000_000n, 0, HANDLE_HASH);

    await expect(veripay.connect(agent).payInvoiceAsAgent(1, 1, merchant.address))
      .to.be.revertedWithCustomError(veripay, "PerTxLimitExceeded");

    await expect(veripay.connect(agent).payInvoiceAsAgent(1, 2, otherMerchant.address))
      .to.be.revertedWithCustomError(veripay, "PayeeNotAllowed");
  });

  it("enforces agent session expiry, instant owner kill-switch revocation, and caller verification", async function () {
    const { veripay, tusd8, merchant, payer, agent, attacker } = await deployFixture();
    await veripay.connect(merchant).registerPayee(HANDLE_HASH, HANDLE, DISPLAY_NAME);
    await veripay.connect(merchant).createInvoice(HANDLE_HASH, AMOUNT, 0, 0, false, "Task 1");
    await veripay.connect(merchant).createInvoice(HANDLE_HASH, AMOUNT, 0, 0, false, "Task 2");

    await tusd8.connect(payer).approve(await veripay.getAddress(), 10_000_000n);
    const now = await time.latest();
    await veripay.connect(payer).grantAgentMandate(agent.address, 5_000_000n, 10_000_000n, now + 300, HANDLE_HASH);

    // Non-agent cannot spoof agent
    await expect(veripay.connect(attacker).payInvoiceAsAgent(1, 1, merchant.address))
      .to.be.revertedWithCustomError(veripay, "Unauthorized");

    // Instant kill-switch blocks execution immediately
    await expect(veripay.connect(payer).revokeAgentMandate(1))
      .to.emit(veripay, "AgentMandateRevoked")
      .withArgs(1, payer.address);

    await expect(veripay.connect(agent).payInvoiceAsAgent(1, 1, merchant.address))
      .to.be.revertedWithCustomError(veripay, "MandateRevoked");

    // Mandate #2 tests session expiry
    await veripay.connect(payer).grantAgentMandate(agent.address, 5_000_000n, 10_000_000n, now + 100, HANDLE_HASH);
    await time.increase(120);
    await expect(veripay.connect(agent).payInvoiceAsAgent(2, 2, merchant.address))
      .to.be.revertedWithCustomError(veripay, "MandateExpired");
  });

  it("reverts expired invoice payment and supports payee cancel", async function () {
    const { veripay, tusd8, merchant, payer } = await deployFixture();
    await veripay.connect(merchant).registerPayee(HANDLE_HASH, HANDLE, DISPLAY_NAME);
    const now = await time.latest();
    await veripay.connect(merchant).createInvoice(HANDLE_HASH, AMOUNT, now + 60, 0, false, "Short TTL");
    await veripay.connect(merchant).createInvoice(HANDLE_HASH, AMOUNT, 0, 0, false, "Cancellable");

    await time.increase(120);
    await tusd8.connect(payer).approve(await veripay.getAddress(), AMOUNT);
    await expect(veripay.connect(payer).payInvoice(1, merchant.address))
      .to.be.revertedWithCustomError(veripay, "InvoiceExpired");

    await expect(veripay.connect(merchant).cancelInvoice(2))
      .to.emit(veripay, "InvoiceCancelled")
      .withArgs(2, merchant.address);
  });

  it("rejects zero constructor address and zero invoice amount", async function () {
    const [deployer, merchant] = await ethers.getSigners();
    const Factory = await ethers.getContractFactory("AevumVeriPay");
    await expect(Factory.deploy(ethers.ZeroAddress)).to.be.revertedWithCustomError(Factory, "ZeroAddress");

    const { veripay } = await deployFixture();
    await veripay.connect(merchant).registerPayee(HANDLE_HASH, HANDLE, DISPLAY_NAME);
    await expect(
      veripay.connect(merchant).createInvoice(HANDLE_HASH, 0, 0, 0, false, "Zero")
    ).to.be.revertedWithCustomError(veripay, "InvalidAmount");
  });

  it("blocks unauthorized cancel/refund and late disputes after escrow window expires", async function () {
    const { veripay, tusd8, merchant, payer, attacker } = await deployFixture();
    await veripay.connect(merchant).registerPayee(HANDLE_HASH, HANDLE, DISPLAY_NAME);
    await veripay.connect(merchant).createInvoice(HANDLE_HASH, AMOUNT, 0, 120, true, "Escrow timing");
    await tusd8.connect(payer).approve(await veripay.getAddress(), AMOUNT);
    await veripay.connect(payer).payInvoice(1, merchant.address);

    await expect(veripay.connect(attacker).cancelInvoice(1)).to.be.revertedWithCustomError(veripay, "InvalidStatus");
    await expect(veripay.connect(attacker).refundEscrow(1)).to.be.revertedWithCustomError(veripay, "Unauthorized");

    await time.increase(150);
    await expect(veripay.connect(payer).disputeEscrow(1)).to.be.revertedWithCustomError(veripay, "EscrowWindowActive");
  });

  it("rejects invalid mandate bounds (maxPerTx > maxTotalSpend or unregistered payee)", async function () {
    const { veripay, payer, agent } = await deployFixture();
    await expect(
      veripay.connect(payer).grantAgentMandate(agent.address, 5_000_000n, 1_000_000n, 0, ethers.ZeroHash)
    ).to.be.revertedWithCustomError(veripay, "InvalidMandateParams");

    await expect(
      veripay.connect(payer).grantAgentMandate(agent.address, 1_000_000n, 5_000_000n, 0, HANDLE_HASH)
    ).to.be.revertedWithCustomError(veripay, "PayeeNotFound");
  });

  it("supports wildcard agent mandate (bytes32(0)) across multiple CoP-verified merchants", async function () {
    const { veripay, tusd8, merchant, otherMerchant, payer, agent } = await deployFixture();
    await veripay.connect(merchant).registerPayee(HANDLE_HASH, HANDLE, DISPLAY_NAME);
    await veripay.connect(otherMerchant).registerPayee(OTHER_HASH, OTHER_HANDLE, "Cloud SaaS");

    await veripay.connect(merchant).createInvoice(HANDLE_HASH, 500_000n, 0, 0, false, "M1");
    await veripay.connect(otherMerchant).createInvoice(OTHER_HASH, 500_000n, 0, 0, false, "M2");
    await tusd8.connect(payer).approve(await veripay.getAddress(), 5_000_000n);

    await veripay.connect(payer).grantAgentMandate(agent.address, 1_000_000n, 2_000_000n, 0, ethers.ZeroHash);
    await expect(veripay.connect(agent).payInvoiceAsAgent(1, 1, merchant.address)).to.emit(veripay, "AgentInvoicePaid");
    await expect(veripay.connect(agent).payInvoiceAsAgent(1, 2, otherMerchant.address)).to.emit(veripay, "AgentInvoicePaid");

    const m = await veripay.getMandate(1);
    expect(m.spent).to.equal(1_000_000n);
  });

  it("enforces agent escrowed invoices correctly with CoP and owner custody", async function () {
    const { veripay, tusd8, merchant, payer, agent } = await deployFixture();
    await veripay.connect(merchant).registerPayee(HANDLE_HASH, HANDLE, DISPLAY_NAME);
    await veripay.connect(merchant).createInvoice(HANDLE_HASH, AMOUNT, 0, 600, true, "Escrowed Agent Task");
    await tusd8.connect(payer).approve(await veripay.getAddress(), AMOUNT);
    await veripay.connect(payer).grantAgentMandate(agent.address, AMOUNT, AMOUNT * 2n, 0, HANDLE_HASH);

    await expect(veripay.connect(agent).payInvoiceAsAgent(1, 1, merchant.address))
      .to.emit(veripay, "AgentInvoicePaid")
      .withArgs(1, 1, agent.address, payer.address, merchant.address, AMOUNT, 1); // ESCROWED = 1

    await expect(veripay.connect(payer).releaseEscrow(1)).to.emit(veripay, "EscrowReleased");
    expect(await tusd8.balanceOf(merchant.address)).to.equal(AMOUNT);
  });

  it("contains zero Cancun opcodes (TLOAD/TSTORE/MCOPY) for QDay Aevum Shanghai EVM compatibility", async function () {
    const artifact = await hre.artifacts.readArtifact("AevumVeriPay");
    const deployedHex = artifact.deployedBytecode.replace(/^0x/, "");
    const badOpcodes = [];
    for (let i = 0; i < deployedHex.length; i += 2) {
      const op = parseInt(deployedHex.slice(i, i + 2), 16);
      if (op >= 0x60 && op <= 0x7f) {
        const pushBytes = op - 0x5f;
        i += pushBytes * 2;
        continue;
      }
      if (op === 0x5c || op === 0x5d || op === 0x5e) {
        badOpcodes.push(op.toString(16));
      }
    }
    expect(badOpcodes).to.deep.equal([]);
  });
});
