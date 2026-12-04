const fs = require("fs");
const path = require("path");
const hre = require("hardhat");
const { ethers } = hre;

const AEVUM_TUSD8 = "0x456569838f1d43009A91ebA4263147Afd7233483";

async function main() {
  const network = await ethers.provider.getNetwork();
  const [deployer] = await ethers.getSigners();
  if (!deployer) {
    throw new Error("Missing DEPLOYER_PRIVATE_KEY in contracts/.env");
  }

  const bal = await ethers.provider.getBalance(deployer.address);
  console.log("Deploying AevumVeriPay v2 to chainId:", network.chainId.toString());
  console.log("Deployer:", deployer.address, "| Native tQDAY:", ethers.formatEther(bal));
  if (bal === 0n) {
    throw new Error("Deployer has 0 tQDAY on chain " + network.chainId.toString());
  }

  const tokenAddr = process.env.TUSD8_ADDRESS || (network.chainId === 44005n ? AEVUM_TUSD8 : "");
  if (!tokenAddr) {
    throw new Error("Set TUSD8_ADDRESS for non-Aevum deployments");
  }

  const deployBlockBefore = await ethers.provider.getBlockNumber();
  const Factory = await ethers.getContractFactory("AevumVeriPay");
  const contract = await Factory.deploy(tokenAddr);
  await contract.waitForDeployment();
  const contractAddr = await contract.getAddress();
  const deployTx = contract.deploymentTransaction();
  const receipt = deployTx ? await deployTx.wait(1) : null;

  console.log("AevumVeriPay v2 deployed at:", contractAddr);
  console.log("Deploy tx:", deployTx?.hash, "| Block:", receipt?.blockNumber ?? deployBlockBefore);

  const outDir = path.resolve(__dirname, "..", "deployments");
  fs.mkdirSync(outDir, { recursive: true });
  const manifest = {
    network: hre.network.name,
    chainId: Number(network.chainId),
    tokenAddress: tokenAddr,
    veripayAddress: contractAddr,
    deployer: deployer.address,
    deployTxHash: deployTx?.hash || null,
    deployBlock: receipt?.blockNumber ?? deployBlockBefore,
    deployedAt: new Date().toISOString(),
  };
  const outPath = path.join(outDir, `${hre.network.name}.json`);
  fs.writeFileSync(outPath, JSON.stringify(manifest, null, 2));
  console.log("Saved manifest:", outPath);
}

main().catch((err) => {
  console.error(err);
  process.exit(1);
});
