const { spawn } = require("node:child_process");
const fs = require("node:fs");
const path = require("node:path");
const { setTimeout: delay } = require("node:timers/promises");

const root = path.resolve(__dirname, "..");
const logPath = path.resolve(root, "..", "artifacts", "local-e2e", "run.log");
const rpcUrl = "http://127.0.0.1:8545";
const hardhatCli = path.join(root, "node_modules", "hardhat", "internal", "cli", "bootstrap.js");

async function rpc(method, params = []) {
  const response = await fetch(rpcUrl, {
    method: "POST",
    headers: { "content-type": "application/json" },
    body: JSON.stringify({ jsonrpc: "2.0", id: 1, method, params }),
  });
  if (!response.ok) throw new Error(`RPC ${method} returned HTTP ${response.status}`);
  const body = await response.json();
  if (body.error) throw new Error(`RPC ${method}: ${body.error.message}`);
  return body.result;
}

async function main() {
  fs.mkdirSync(path.dirname(logPath), { recursive: true });
  const log = fs.createWriteStream(logPath, { flags: "w" });
  const node = spawn(process.execPath, [hardhatCli, "node", "--hostname", "127.0.0.1"], {
    cwd: root, stdio: ["ignore", "pipe", "pipe"], windowsHide: true,
  });
  const attachSanitized = (stream) => {
    let pending = "";
    stream.on("data", (chunk) => {
      pending += chunk.toString();
      const lines = pending.split(/\r?\n/);
      pending = lines.pop();
      const safe = lines.map((line) => /^Private Key:/.test(line) ? "Private Key: [omitted; published Hardhat test key]" : line).join("\n") + "\n";
      log.write(safe);
      process.stdout.write(safe);
    });
    stream.on("end", () => {
      if (pending) {
        const safe = /^Private Key:/.test(pending) ? "Private Key: [omitted; published Hardhat test key]" : pending;
        log.write(`${safe}\n`);
        process.stdout.write(`${safe}\n`);
      }
    });
  };
  attachSanitized(node.stdout);
  attachSanitized(node.stderr);

  const stopNode = () => { if (!node.killed) node.kill(); };
  process.once("SIGINT", stopNode);
  process.once("SIGTERM", stopNode);
  try {
    let ready = false;
    for (let i = 0; i < 80; i++) {
      if (node.exitCode !== null) throw new Error(`Hardhat node exited (${node.exitCode})`);
      try {
        const chainId = await rpc("eth_chainId");
        if (chainId !== "0x7a69") throw new Error(`Expected chain 31337, got ${chainId}`);
        ready = true;
        break;
      } catch { await delay(250); }
    }
    if (!ready) throw new Error("Hardhat node did not become ready at 127.0.0.1:8545");

    console.log("Local RPC ready: http://127.0.0.1:8545 (chainId 31337)");
    const run = spawn(process.execPath, [hardhatCli, "run", "scripts/local_e2e_proof.js", "--network", "localhost"], {
      cwd: root, stdio: "inherit", windowsHide: true,
    });
    const exitCode = await new Promise((resolve, reject) => {
      run.once("error", reject);
      run.once("exit", (code, signal) => signal ? reject(new Error(`E2E stopped by ${signal}`)) : resolve(code));
    });
    if (exitCode !== 0) throw new Error(`Local E2E failed with exit code ${exitCode}`);

    const latest = BigInt(await rpc("eth_blockNumber"));
    const accounts = await rpc("eth_accounts");
    const balance = await rpc("eth_getBalance", [accounts[0], "latest"]);
    console.log(`Verified node: block ${latest}, test account ${accounts[0]}, local ETH ${BigInt(balance)} wei`);
    console.log(`Hardhat node output: ${logPath}`);
  } finally {
    stopNode();
    await delay(250);
    await new Promise((resolve) => log.end(resolve));
    const output = fs.readFileSync(logPath, "utf8");
    fs.writeFileSync(logPath, output.replace(/Private Key:\s*0x[a-fA-F0-9]{64}/g, "Private Key: [redacted local development key]"), "utf8");
  }
}

main().catch((error) => {
  console.error(error.stack || error.message);
  process.exitCode = 1;
});
