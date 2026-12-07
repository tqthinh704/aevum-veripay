import fs from "node:fs";
import path from "node:path";
import { spawnSync } from "node:child_process";
import { createRequire } from "node:module";

const root = path.resolve(import.meta.dirname, "..");
const require = createRequire(path.join(root,"web","package.json"));
const { chromium } = require("playwright-core");
const outDir = path.join(root,"media");
const framesDir = path.join(outDir,"frames");
fs.rmSync(framesDir,{recursive:true,force:true});
fs.mkdirSync(framesDir,{recursive:true});
const endpoint = (await (await fetch("http://127.0.0.1:9340/json/version")).json()).webSocketDebuggerUrl;
const browser = await chromium.connectOverCDP(endpoint);
const context = browser.contexts()[0];
const page = await context.newPage();
await page.setViewportSize({width:1680,height:1050});
await page.goto("http://127.0.0.1:3000/xborder.html",{waitUntil:"networkidle"});
const frames=[];
const fps=8;
const recordFor=async seconds=>{const end=Date.now()+seconds*1000,step=1000/fps;while(Date.now()<end){const started=Date.now();frames.push(await page.screenshot({type:"jpeg",quality:84}));await page.waitForTimeout(Math.max(0,step-(Date.now()-started)));}};
const show = async (label) => { await page.getByRole("button",{name:label}).click(); await recordFor(4.2); };
await recordFor(3.5);
await show(/Happy path/);
await show(/Stage 1/);
await show(/Stage 2/);
await show(/Stage 3/);
await page.getByRole("button",{name:"Simulate outdated account details"}).click();
await page.getByRole("button",{name:"Validate CoP & approval rule"}).click();
await recordFor(3);
await page.getByRole("button",{name:"Restore registered account"}).click();
await page.getByRole("button",{name:"Validate CoP & approval rule"}).click();
await recordFor(7);
if(frames.length<180) throw new Error(`CDP screenshots captured too few frames: ${frames.length}`);
for(let i=0;i<frames.length;i++) fs.writeFileSync(path.join(framesDir,`frame-${String(i+1).padStart(6,"0")}.jpg`),frames[i]);
const duration=frames.length/fps;
const srt=`1
00:00:00,000 --> 00:00:04,000
A fictional VN order is reported received. Singapore earmarks the matching funds before remittance settles.

2
00:00:04,000 --> 00:00:08,000
Happy path: SG pays the CN vendor, factory payment is recorded, and all seven logistics milestones complete.

3
00:00:08,000 --> 00:00:12,000
Stage 1: freeze before FIRST_MILE and return the full principal with zero fees.

4
00:00:12,000 --> 00:00:16,000
Stage 2: a CN border incident triggers the goods refund; the order records its first-mile fee bearer.

5
00:00:16,000 --> 00:00:20,000
Stage 3: customs costs have evidence and are split across three registered recipients.

6
00:00:20,000 --> 00:00:24,000
Confirmation of Payee blocks an outdated account binding before any refund can proceed.

7
00:00:23,000 --> 00:00:${String(Math.ceil(duration)).padStart(2,"0")},000
After restoring the registered account, the proposal is ready for Singapore Treasury and Operations approval.
`;
const subPath=path.join(outDir,"xborder-demo-en.srt");fs.writeFileSync(subPath,srt,"utf8");
const video=path.join(outDir,"xborder-demo-en.mp4");
const ff=spawnSync("ffmpeg",["-hide_banner","-loglevel","error","-y","-framerate",String(fps),"-i",path.join(framesDir,"frame-%06d.jpg"),"-i",subPath,"-map","0:v:0","-map","1:s:0","-vf","subtitles=media/xborder-demo-en.srt","-c:v","libopenh264","-b:v","4M","-pix_fmt","yuv420p","-c:s","mov_text","-shortest",video],{stdio:"inherit"});
if(ff.status!==0) throw new Error(`ffmpeg exited ${ff.status}`);
console.log(JSON.stringify({video,subtitle:subPath,frames:frames.length,durationSeconds:Number(duration.toFixed(2)),bytes:fs.statSync(video).size},null,2));
await page.close();
await browser.close();
