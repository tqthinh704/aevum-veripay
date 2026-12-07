const { expect } = require("chai");
const { ethers } = require("hardhat");
describe("AevumVeriPay cross-border flows", function () {
 const h=s=>ethers.keccak256(ethers.toUtf8Bytes(s)), ev=h("evidence");
 async function setup(){
  const [admin,vn,sg,vendor,logistics,ops,customer,factory,customsA,customsB]=await ethers.getSigners();
  const T=await ethers.getContractFactory("MockUSD8"), token=await T.deploy();
  const F=await ethers.getContractFactory("AevumVeriPay"), vp=await F.deploy(await token.getAddress());
  for(const [s,r] of [[vn,1],[sg,2],[vendor,3],[logistics,4],[ops,5]]) await vp.assignRole(s.address,r);
  for(const [s,n] of [[customer,"customer"],[vendor,"vendor"],[factory,"factory"],[customsA,"customs-a"],[customsB,"customs-b"]]) await vp.connect(s).registerPayee(h(`@${n}`),`@${n}`,n);
  return {admin,vn,sg,vendor,logistics,ops,customer,factory,customsA,customsB,token,vp};
 }
 async function order(c,{factoryPct=100,feeBearer=0,firstFee=0,customsLimit=0}={}){
  await c.vp.connect(c.ops).createCrossBorderOrder(h("@customer"),h("@vendor"),100_000_000n,factoryPct,127,feeBearer,firstFee,customsLimit);
  const id=await c.vp.nextCrossBorderOrderId()-1n;
  await c.token.mint(c.sg.address,100_000_000n); await c.token.connect(c.sg).approve(await c.vp.getAddress(),100_000_000n);
  await c.vp.connect(c.vn).attestVnReceipt(id,100_000_000n,ev); await c.vp.connect(c.sg).lockSg(id);
  await c.token.mint(c.vn.address,100_000_000n); await c.token.connect(c.vn).approve(await c.vp.getAddress(),100_000_000n);
  await c.vp.connect(c.vn).settleVnToSg(id); return id;
 }
 const ms=async(c,id,m)=>c.vp.connect(c.logistics).attestMilestone(id,m,ev);
 it("happy path runs receipt, prefund, vendor, partial factory, seven milestones and closes refunds",async()=>{
  const c=await setup(),id=await order(c,{factoryPct:80}); expect((await c.vp.getCrossBorderOrder(id)).sgLocked).eq(true); expect(await c.token.balanceOf(c.sg.address)).eq(100_000_000n);
  await c.vp.connect(c.sg).payVendor(id); await c.vp.connect(c.vendor).recordFactoryPayment(id,80,ev);
  for(let m=1;m<=7;m++) await ms(c,id,m); expect(await c.vp.refundStage(id)).eq(4);
  await expect(c.vp.connect(c.ops).freeze(id,ev)).revertedWithCustomError(c.vp,"RefundWindowClosed");
 });
 it("stage 1 returns full prefund before first mile with no fee",async()=>{
  const c=await setup(),id=await order(c); await c.vp.connect(c.ops).freeze(id,ev);
  await c.vp.connect(c.ops).proposeRefund(id,[[h("@customer"),100_000_000n,0,ev]]);
  await c.vp.connect(c.ops).approveRefund(id); await c.vp.executeRefund(id);
  expect(await c.token.balanceOf(c.customer.address)).eq(100_000_000n);
 });
 it("stage 2 freezes at CN border and returns full goods to CoP-registered customer",async()=>{
  const c=await setup(),id=await order(c,{feeBearer:1,firstFee:3_000_000n}); await c.vp.connect(c.sg).payVendor(id);
  await c.token.mint(c.vendor.address,103_000_000n); await c.token.connect(c.vendor).approve(await c.vp.getAddress(),103_000_000n);
  for(let m=1;m<=3;m++) await ms(c,id,m); expect(await c.vp.refundStage(id)).eq(2);
  await c.vp.connect(c.ops).freeze(id,ev); await c.vp.connect(c.ops).proposeRefund(id,[[h("@customer"),100_000_000n,0,ev],[h("@customs-a"),3_000_000n,1,ev]]);
  await c.vp.connect(c.vn).approveRefund(id); await c.vp.executeRefund(id);
  expect(await c.token.balanceOf(c.customer.address)).eq(100_000_000n); expect(await c.token.balanceOf(c.customsA.address)).eq(3_000_000n); expect((await c.vp.getCrossBorderOrder(id)).feeBearer).eq(1);
 });
 it("stage 2 deducts the declared first-mile fee when the customer bears it",async()=>{
  const c=await setup(),id=await order(c,{feeBearer:0,firstFee:5_000_000n}); await c.vp.connect(c.sg).payVendor(id);
  await c.token.mint(c.vendor.address,100_000_000n); await c.token.connect(c.vendor).approve(await c.vp.getAddress(),100_000_000n);
  for(let m=1;m<=3;m++) await ms(c,id,m); await c.vp.connect(c.ops).freeze(id,ev);
  await c.vp.connect(c.ops).proposeRefund(id,[[h("@customer"),95_000_000n,0,ev],[h("@customs-a"),5_000_000n,1,ev]]);
  await c.vp.connect(c.vn).approveRefund(id); await c.vp.executeRefund(id);
  expect(await c.token.balanceOf(c.customer.address)).eq(95_000_000n); expect(await c.token.balanceOf(c.customsA.address)).eq(5_000_000n);
 });
 it("stage 2 charges the declared first-mile fee to SG when the company bears it",async()=>{
  const c=await setup(),id=await order(c,{feeBearer:2,firstFee:4_000_000n}); await c.vp.connect(c.sg).payVendor(id);
  await c.token.mint(c.vendor.address,100_000_000n); await c.token.connect(c.vendor).approve(await c.vp.getAddress(),100_000_000n);
  await c.token.mint(c.sg.address,4_000_000n); await c.token.connect(c.sg).approve(await c.vp.getAddress(),4_000_000n);
  for(let m=1;m<=3;m++) await ms(c,id,m); await c.vp.connect(c.ops).freeze(id,ev);
  await c.vp.connect(c.ops).proposeRefund(id,[[h("@customer"),100_000_000n,0,ev],[h("@customs-a"),4_000_000n,1,ev]]);
  await c.vp.connect(c.vn).approveRefund(id); await c.vp.executeRefund(id);
  expect(await c.token.balanceOf(c.customer.address)).eq(100_000_000n); expect(await c.token.balanceOf(c.customsA.address)).eq(4_000_000n);
 });
 it("stage 3 allocates customs among 3 PICs, requires SG+OPS, and checks CoP",async()=>{
  const c=await setup(),id=await order(c,{customsLimit:8_000_000n}); await c.vp.connect(c.sg).payVendor(id);
  await c.token.mint(c.vendor.address,108_000_000n); await c.token.connect(c.vendor).approve(await c.vp.getAddress(),108_000_000n);
  for(let m=1;m<=4;m++) await ms(c,id,m); expect(await c.vp.refundStage(id)).eq(3); await c.vp.connect(c.ops).freeze(id,ev);
  const lines=[[h("@customer"),100_000_000n,0,ev],[h("@factory"),2_000_000n,2,ev],[h("@customs-a"),3_000_000n,2,ev],[h("@customs-b"),3_000_000n,2,ev]];
  await c.vp.connect(c.ops).proposeRefund(id,lines); await expect(c.vp.executeRefund(id)).revertedWithCustomError(c.vp,"RefundNotApproved");
  await c.vp.connect(c.sg).approveRefund(id); await expect(c.vp.executeRefund(id)).revertedWithCustomError(c.vp,"RefundNotApproved");
  await c.vp.connect(c.ops).approveRefund(id); await c.vp.executeRefund(id);
  expect(await c.token.balanceOf(c.customer.address)).eq(100_000_000n); expect(await c.token.balanceOf(c.factory.address)).eq(2_000_000n);
  const bad=await setup(),badId=await order(bad,{customsLimit:8_000_000n}); await bad.vp.connect(bad.sg).payVendor(badId);
  for(let m=1;m<=4;m++) await ms(bad,badId,m); await bad.vp.connect(bad.ops).freeze(badId,ev);
  await expect(bad.vp.connect(bad.ops).proposeRefund(badId,[[h("@missing"),100_000_000n,0,ev]])).revertedWithCustomError(bad.vp,"PayeeNotFound");
 });
 it("reverts skipped milestone order, over-refund and refund after VN customs",async()=>{
  const c=await setup(),id=await order(c); await expect(ms(c,id,2)).revertedWithCustomError(c.vp,"InvalidMilestone");
  await c.vp.connect(c.ops).freeze(id,ev); await expect(c.vp.connect(c.ops).proposeRefund(id,[[h("@customer"),100_000_001n,0,ev]])).revertedWithCustomError(c.vp,"InvalidRefund");
  const d=await setup(),id2=await order(d); await d.vp.connect(d.sg).payVendor(id2); for(let m=1;m<=5;m++) await ms(d,id2,m);
  expect(await d.vp.refundStage(id2)).eq(4); await expect(d.vp.connect(d.ops).freeze(id2,ev)).revertedWithCustomError(d.vp,"RefundWindowClosed");
 });
});

