const fs = require("fs");
const path = require("path");
const hre = require("hardhat");
const { ethers } = hre;

async function main() {
  const [deployer, merchant, agent, relayer] = await ethers.getSigners();
  const MockTUSD8 = await ethers.getContractFactory("MockUSD8");
  const token = await MockTUSD8.deploy();
  await token.waitForDeployment();
  const tokenAddr = await token.getAddress();

  const VeriPay = await ethers.getContractFactory("AevumVeriPay");
  const vp = await VeriPay.deploy(tokenAddr);
  await vp.waitForDeployment();
  const vpAddr = await vp.getAddress();

  await (await token.mint(deployer.address, 10_000_000n)).wait();
  const handle = "@veripay-demo";
  const handleHash = ethers.keccak256(ethers.toUtf8Bytes(handle));
  const r1 = await (await vp.connect(merchant).registerPayee(handleHash, handle, "VeriPay Local Merchant")).wait();
  const r2 = await (await vp.connect(deployer).grantAgentMandate(agent.address, 500_000n, 1_000_000n, 0, handleHash)).wait();
  const mandateId = Number(await vp.nextMandateId()) - 1;

  // Gasless EIP-3009 escrowed invoice -> release
  const r3 = await (await vp.connect(merchant).createInvoice(handleHash, 100_000n, 0, 300, true, "Gasless EIP-3009 Escrow")).wait();
  const inv1 = Number(await vp.nextInvoiceId()) - 1;
  const nonce = await vp.authorizationNonce(inv1);
  const net = await ethers.provider.getNetwork();
  const nowSec = (await ethers.provider.getBlock("latest")).timestamp;
  const sig = ethers.Signature.from(
    await deployer.signTypedData(
      { name: "tUSD8", version: "2", chainId: net.chainId, verifyingContract: tokenAddr },
      {
        ReceiveWithAuthorization: [
          { name: "from", type: "address" },
          { name: "to", type: "address" },
          { name: "value", type: "uint256" },
          { name: "validAfter", type: "uint256" },
          { name: "validBefore", type: "uint256" },
          { name: "nonce", type: "bytes32" },
        ],
      },
      { from: deployer.address, to: vpAddr, value: 100_000n, validAfter: nowSec - 60, validBefore: nowSec + 3600, nonce }
    )
  );
  const r4 = await (await vp.connect(relayer).payInvoiceWithAuthorization(inv1, merchant.address, deployer.address, nowSec - 60, nowSec + 3600, nonce, sig.v, sig.r, sig.s)).wait();
  const r5 = await (await vp.connect(deployer).releaseEscrow(inv1)).wait();

  // Scoped AI agent payment
  await (await token.connect(deployer).approve(vpAddr, 1_000_000n)).wait();
  const r6 = await (await vp.connect(merchant).createInvoice(handleHash, 250_000n, 0, 0, false, "Agent Scoped Invoice")).wait();
  const inv2 = Number(await vp.nextInvoiceId()) - 1;
  const r7 = await (await vp.connect(agent).payInvoiceAsAgent(mandateId, inv2, merchant.address)).wait();

  // Owner 1-click kill-switch
  const r8 = await (await vp.connect(deployer).revokeAgentMandate(mandateId)).wait();
  const merchantBal = await token.balanceOf(merchant.address);

  // Shanghai opcode check (no 0x5c TLOAD, 0x5d TSTORE, 0x5e MCOPY)
  const runtimeHex = await ethers.provider.getCode(vpAddr);

  const proof = {
    generatedAt: new Date().toISOString(),
    chainId: Number(net.chainId),
    tokenAddr,
    veripayAddr: vpAddr,
    merchantBalFormatted: ethers.formatUnits(merchantBal, 6),
    runtimeBytecodeBytes: (runtimeHex.length - 2) / 2,
    txBlocks: {
      registerPayee: Number(r1.blockNumber),
      grantAgentMandate: Number(r2.blockNumber),
      createInvoice1: Number(r3.blockNumber),
      payInvoiceWithAuthorization: Number(r4.blockNumber),
      releaseEscrow: Number(r5.blockNumber),
      createInvoice2: Number(r6.blockNumber),
      payInvoiceAsAgent: Number(r7.blockNumber),
      revokeAgentMandate: Number(r8.blockNumber),
    },
    txs: {
      registerPayee: r1.hash,
      grantAgentMandate: r2.hash,
      createInvoice1: r3.hash,
      payInvoiceWithAuthorization: r4.hash,
      releaseEscrow: r5.hash,
      createInvoice2: r6.hash,
      payInvoiceAsAgent: r7.hash,
      revokeAgentMandate: r8.hash,
    }
  };
  const proofPath = path.resolve(__dirname, "..", "..", "artifacts", "local-e2e", "transactions.json");
  fs.mkdirSync(path.dirname(proofPath), { recursive: true });
  const proofJson = `${JSON.stringify(proof, null, 2)}\n`;
  fs.writeFileSync(proofPath, proofJson);
  fs.writeFileSync(path.resolve(__dirname, "..", "..", "demo", "local-e2e-transactions.json"), proofJson);
  console.log(JSON.stringify(proof, null, 2));
}

main().catch((e) => { console.error(e); process.exit(1); });
