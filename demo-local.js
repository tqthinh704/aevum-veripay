const { spawn } = require("node:child_process");
const { setTimeout: sleep } = require("node:timers/promises");
const path = require("node:path");
const root = __dirname;
const cli = path.join(root,"contracts","node_modules","hardhat","internal","cli","cli.js");
const children=[];
function run(args,cwd,env={},stdio="inherit"){const p=spawn(process.execPath,args,{cwd,env:{...process.env,...env},stdio,windowsHide:true});children.push(p);return p;}
async function waitRpc(){for(let i=0;i<80;i++){try{const r=await fetch("http://127.0.0.1:8545",{method:"POST",headers:{"content-type":"application/json"},body:JSON.stringify({jsonrpc:"2.0",id:1,method:"eth_chainId",params:[]})});if(r.ok)return;}catch{}await sleep(250);}throw Error("Hardhat RPC did not become ready on 127.0.0.1:8545");}
function stop(){for(const p of children)if(!p.killed)p.kill();}
process.on("SIGINT",()=>{stop();process.exit(130)});process.on("SIGTERM",()=>{stop();process.exit(143)});
(async()=>{try{
 const node=run([cli,"node","--hostname","127.0.0.1"],path.join(root,"contracts"),{},"ignore");
 await waitRpc();
 const seed=run([cli,"run","scripts/seed-local.js","--network","localhost"],path.join(root,"contracts"));
 const code=await new Promise((resolve,reject)=>{seed.once("exit",resolve);seed.once("error",reject)});if(code!==0)throw Error(`Seed failed (${code})`);
 console.log("Local QDay-compatible chain (44005), four seeded cross-border orders, and the contracts web server are ready.");
 const web=run(["server.mjs"],path.join(root,"web"));await Promise.race([new Promise(resolve=>web.once("exit",resolve)),new Promise(resolve=>node.once("exit",resolve))]);
 }catch(e){console.error(e);process.exitCode=1;}finally{stop();}})();
