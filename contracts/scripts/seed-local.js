const hre = require("hardhat");
const fs = require("node:fs");
const path = require("node:path");
const { ethers } = hre;
const hash = (s) => ethers.keccak256(ethers.toUtf8Bytes(s));
const ev = hash("qday-xborder-local-demo-evidence");
async function main() {
 const [admin,vn,sg,vendor,logistics,ops,customer,factory,customsA,customsB]=await ethers.getSigners();
 const T=await ethers.getContractFactory("MockUSD8"),token=await T.deploy();await token.waitForDeployment();
 const F=await ethers.getContractFactory("AevumVeriPay"),vp=await F.deploy(await token.getAddress());await vp.waitForDeployment();
 for(const [s,r] of [[vn,1],[sg,2],[vendor,3],[logistics,4],[ops,5]]) await (await vp.assignRole(s.address,r)).wait();
 const names=[[customer,"@orchid-buyers","Orchid Buying Desk"],[vendor,"@river-vendor","River Trading House"],[factory,"@loom-workshop","Loom Workshop"],[customsA,"@border-cargo","Border Cargo Desk"],[customsB,"@customs-docs","Customs Document Desk"]];
 for(const [s,h,n] of names) await (await vp.connect(s).registerPayee(hash(h),h,n)).wait();
 async function make(amount,opts={}) {
  await (await vp.connect(ops).createCrossBorderOrder(hash("@orchid-buyers"),hash("@river-vendor"),amount,opts.factoryPct??100,127,opts.feeBearer??0,opts.fee??0,opts.customs??0)).wait();
  const id=await vp.nextCrossBorderOrderId()-1n;
  await (await token.mint(vn.address,amount)).wait(); await (await token.connect(vn).approve(await vp.getAddress(),amount)).wait();
  await (await vp.connect(vn).attestVnReceipt(id,amount,ev)).wait(); await (await token.mint(sg.address,amount)).wait(); await (await token.connect(sg).approve(await vp.getAddress(),amount)).wait(); await (await vp.connect(sg).lockSg(id)).wait();
  await (await vp.connect(vn).settleVnToSg(id)).wait();
  return id;
 }
 async function ms(id,last){for(let m=1;m<=last;m++)await(await vp.connect(logistics).attestMilestone(id,m,ev)).wait();}
 const orders={};
 orders.happy=String(await make(12_800_000_000n,{factoryPct:80}));
 await(await vp.connect(sg).payVendor(orders.happy)).wait(); await(await vp.connect(vendor).recordFactoryPayment(orders.happy,80,ev)).wait(); await ms(orders.happy,7);
 orders.stage1=String(await make(8_600_000_000n)); await(await vp.connect(ops).freeze(orders.stage1,ev)).wait();
 await(await vp.connect(ops).proposeRefund(orders.stage1,[[hash("@orchid-buyers"),8_600_000_000n,0,ev]])).wait();await(await vp.connect(ops).approveRefund(orders.stage1)).wait();await(await vp.executeRefund(orders.stage1)).wait();
 orders.stage2=String(await make(15_400_000_000n,{feeBearer:1,fee:220_000_000n}));await(await vp.connect(sg).payVendor(orders.stage2)).wait();
 await(await token.mint(vendor.address,15_620_000_000n)).wait();await(await token.connect(vendor).approve(await vp.getAddress(),15_620_000_000n)).wait();await ms(orders.stage2,3);await(await vp.connect(ops).freeze(orders.stage2,ev)).wait();
 await(await vp.connect(ops).proposeRefund(orders.stage2,[[hash("@orchid-buyers"),15_400_000_000n,0,ev],[hash("@border-cargo"),220_000_000n,1,ev]])).wait();await(await vp.connect(vn).approveRefund(orders.stage2)).wait();await(await vp.executeRefund(orders.stage2)).wait();
 orders.stage3=String(await make(19_600_000_000n,{customs:400_000_000n}));await(await vp.connect(sg).payVendor(orders.stage3)).wait();
 await(await token.mint(vendor.address,20_000_000_000n)).wait();await(await token.connect(vendor).approve(await vp.getAddress(),20_000_000_000n)).wait();await ms(orders.stage3,4);await(await vp.connect(ops).freeze(orders.stage3,ev)).wait();
 const L=[["@orchid-buyers",19_600_000_000n,0,ev],["@loom-workshop",180_000_000n,2,ev],["@border-cargo",120_000_000n,2,ev],["@customs-docs",100_000_000n,2,ev]].map(x=>[hash(x[0]),...x.slice(1)]);
 await(await vp.connect(ops).proposeRefund(orders.stage3,L)).wait();await(await vp.connect(sg).approveRefund(orders.stage3)).wait();await(await vp.connect(ops).approveRefund(orders.stage3)).wait();await(await vp.executeRefund(orders.stage3)).wait();
 const deployTx=vp.deploymentTransaction();const receipt=await deployTx.wait();const out={network:"qday-local",chainId:Number((await ethers.provider.getNetwork()).chainId),tokenAddress:await token.getAddress(),veripayAddress:await vp.getAddress(),deployBlock:receipt.blockNumber,orders,actors:Object.fromEntries([["vn",vn.address],["sg",sg.address],["vendor",vendor.address],["logistics",logistics.address],["ops",ops.address]]),seededAt:new Date().toISOString()};
 const dir=path.resolve(__dirname,"..","deployments");fs.mkdirSync(dir,{recursive:true});fs.writeFileSync(path.join(dir,"local-demo.json"),JSON.stringify(out,null,2));console.log(JSON.stringify(out,null,2));
}
main().catch(e=>{console.error(e);process.exitCode=1;});
