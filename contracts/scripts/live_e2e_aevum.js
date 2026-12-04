const fs = require("fs");
const path = require("path");
const hre = require("hardhat");
const { ethers } = hre;

const AEVUM_TUSD8 = "0x456569838f1d43009A91ebA4263147Afd7233483";
const TUSD8_ABI = [
  "function balanceOf(address) view returns (uint256)",
  "function approve(address, uint256) returns (bool)",
  "function allowance(address, address) view returns (uint256)"
];

async function main() {
  const manifestPath = path.resolve(__dirname, "..", "deployments", `${hre.network.name}.json`);
  if (!fs.existsSync(manifestPath)) {
    throw new Error(`Missing deployment manifest ${manifestPath}. Run deploy.js first.`);
  }
  const manifest = JSON.parse(fs.readFileSync(manifestPath, "utf8"));
  const [deployer] = await ethers.getSigners();
  const veripay = await ethers.getContractAt("AevumVeriPay", manifest.veripayAddress, deployer);
  const tusd8 = new ethers.Contract(manifest.tokenAddress || AEVUM_TUSD8, TUSD8_ABI, deployer);

  const tokBal = await tusd8.balanceOf(deployer.address);
  console.log("Deployer tUSD8 balance:", ethers.formatUnits(tokBal, 6));
  if (tokBal < 250_000n) {
    throw new Error("Need at least 0.25 tUSD8 on Aevum testnet to run full E2E proof");
  }

  const txs = {};
  const handle = `@veripay-demo-${Math.floor(Date.now() / 1000)}`;
  const handleHash = ethers.keccak256(ethers.toUtf8Bytes(handle));

  // 1. Register CoP handle
  const txReg = await veripay.registerPayee(handleHash, handle, "VeriPay Official Merchant");
  await txReg.wait(1);
  txs.registerPayee = txReg.hash;
  console.log("1. registerPayee:", txReg.hash);

  // 2. Grant scoped AI agent mandate (max 0.50 tUSD8/tx, 1.00 total)
  const txMandate = await veripay.grantAgentMandate(
    deployer.address,
    500_000n,
    1_000_000n,
    0,
    handleHash
  );
  await txMandate.wait(1);
  txs.grantAgentMandate = txMandate.hash;
  const mandateId = Number(await veripay.nextMandateId()) - 1;
  console.log("2. grantAgentMandate:", txMandate.hash, "mandateId=", mandateId);

  // 3. Create escrowed invoice #1 (0.10 tUSD8)
  const txInv = await veripay.createInvoice(handleHash, 100_000n, 0, 300, true, "Live Aevum Gasless EIP-3009 Proof");
  await txInv.wait(1);
  txs.createInvoice1 = txInv.hash;
  const invoiceId1 = Number(await veripay.nextInvoiceId()) - 1;
  console.log("3. createInvoice #1:", txInv.hash, "invoiceId=", invoiceId1);

  // 4. Sign & execute front-run-proof Gasless EIP-3009 receiveWithAuthorization
  const nowSec = Math.floor(Date.now() / 1000);
  const nonce = await veripay.authorizationNonce(invoiceId1);
  const network = await ethers.provider.getNetwork();
  const sig = ethers.Signature.from(
    await deployer.signTypedData(
      { name: "tUSD8", version: "2", chainId: network.chainId, verifyingContract: manifest.tokenAddress },
      {
        ReceiveWithAuthorization: [
          { name: "from", type: "address" },
          { name: "to", type: "address" },
          { name: "value", type: "uint256" },
          { name: "validAfter", type: "uint256" },
          { name: "validBefore", type: "uint256" },
          { name: "nonce", type: "bytes32" }
        ]
      },
      {
        from: deployer.address,
        to: manifest.veripayAddress,
        value: 100_000n,
        validAfter: nowSec - 60,
        validBefore: nowSec + 3600,
        nonce
      }
    )
  );
  const txGasless = await veripay.payInvoiceWithAuthorization(
    invoiceId1,
    deployer.address,
    deployer.address,
    nowSec - 60,
    nowSec + 3600,
    nonce,
    sig.v,
    sig.r,
    sig.s
  );
  await txGasless.wait(1);
  txs.gaslessPayEscrow = txGasless.hash;
  console.log("4. gaslessPayEscrow (receiveWithAuthorization):", txGasless.hash);

  // 5. Release escrow to payee
  const txRelease = await veripay.releaseEscrow(invoiceId1);
  await txRelease.wait(1);
  txs.releaseEscrow = txRelease.hash;
  console.log("5. releaseEscrow:", txRelease.hash);

  // 6. Create instant invoice #2 (0.05 tUSD8) + approve + settle via Scoped AI Agent Mandate (payInvoiceAsAgent)
  const txInv2 = await veripay.createInvoice(handleHash, 50_000n, 0, 0, false, "Autonomous Agent Settlement Proof");
  await txInv2.wait(1);
  const invoiceId2 = Number(await veripay.nextInvoiceId()) - 1;
  txs.createInvoice2 = txInv2.hash;

  const curAllow = await tusd8.allowance(deployer.address, manifest.veripayAddress);
  if (curAllow < 100_000n) {
    const txApp = await tusd8.approve(manifest.veripayAddress, 100_000n);
    await txApp.wait(1);
    txs.approveAgentBudget = txApp.hash;
  }

  const txAgentPay = await veripay.payInvoiceAsAgent(mandateId, invoiceId2, deployer.address);
  await txAgentPay.wait(1);
  txs.payInvoiceAsAgent = txAgentPay.hash;
  console.log("6. payInvoiceAsAgent:", txAgentPay.hash);

  // 7. Instant Kill-Switch: revoke agent mandate on-chain
  const txRevoke = await veripay.revokeAgentMandate(mandateId);
  await txRevoke.wait(1);
  txs.revokeAgentMandate = txRevoke.hash;
  console.log("7. revokeAgentMandate:", txRevoke.hash);

  const proofPath = path.resolve(__dirname, "..", "deployments", `${hre.network.name}-proof.json`);
  fs.writeFileSync(proofPath, JSON.stringify({ ...manifest, handle, invoiceId1, invoiceId2, mandateId, txs }, null, 2));
  console.log("LIVE E2E PROOF SAVED:", proofPath);
}

main().catch((err) => {
  console.error(err);
  process.exit(1);
});
