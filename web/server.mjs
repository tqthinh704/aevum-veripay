import http from "node:http";
import fs from "node:fs";
import path from "node:path";
import { fileURLToPath } from "node:url";
import { ethers } from "ethers";

const __dirname = path.dirname(fileURLToPath(import.meta.url));
const DIST_DIR = path.join(__dirname, "dist");
const DEPLOY_FILE = path.resolve(__dirname, "..", "contracts", "deployments", "aevum.json");

const PORT = Number(process.env.PORT || 3000);
const AEVUM_RPC = process.env.AEVUM_RPC_URL || "https://rpc-test.qday.info";
const AEVUM_CHAIN_ID = 44005;
const TUSD8_ADDRESS = "0x456569838f1d43009A91ebA4263147Afd7233483";
const RELAYER_PK = process.env.RELAYER_PRIVATE_KEY || "";

// Reject known Anvil default private keys on live Aevum Testnet (44005)
const ANVIL_DEFAULT_KEYS = new Set([
  "0xac0974bec39a17e36ba4a6b4d238ff944bacb478cbed5efcae784d7bf4f2ff80",
  "0x59c6995e998f97a5a0044966f0945389dc9e86dae88c7a8412f4603b6b78690d",
  "0x5de4111afa1a4b94908f83103eb1f1706367c2e68ca870fc3fb9a804cdab365a"
]);

const VERIPAY_RELAY_ABI = [
  "function authorizationNonce(uint256 invoiceId) view returns (bytes32)",
  "function getInvoice(uint256 invoiceId) view returns (tuple(uint256 id, bytes32 handleHash, address payee, address payer, uint256 amount, uint64 createdAt, uint64 expiresAt, uint64 escrowReleaseAt, uint64 escrowReleaseWindow, bool useEscrow, uint8 status, string memo))",
  "function payInvoiceWithAuthorization(uint256 invoiceId, address expectedPayee, address payer, uint256 validAfter, uint256 validBefore, bytes32 nonce, uint8 v, bytes32 r, bytes32 s) external"
];

const MIME = {
  ".html": "text/html; charset=utf-8",
  ".js": "application/javascript; charset=utf-8",
  ".css": "text/css; charset=utf-8",
  ".json": "application/json; charset=utf-8",
  ".svg": "image/svg+xml",
  ".png": "image/png"
};

// Sliding-window rate limit: max 10 relays / minute per IP
const ipBuckets = new Map();
function allowIp(ip) {
  const now = Date.now();
  const prev = (ipBuckets.get(ip) || []).filter((ts) => now - ts < 60_000);
  if (prev.length >= 10) return false;
  prev.push(now);
  ipBuckets.set(ip, prev);
  return true;
}

function getDeployConfig() {
  let manifest = {};
  if (fs.existsSync(DEPLOY_FILE)) {
    try {
      manifest = JSON.parse(fs.readFileSync(DEPLOY_FILE, "utf8"));
    } catch {
      manifest = {};
    }
  }
  const veripayAddress = process.env.VERIPAY_ADDRESS || manifest.veripayAddress || "";
  const deployBlock = Number(process.env.DEPLOY_BLOCK || manifest.deployBlock || 0);
  const keyClean = RELAYER_PK.trim().toLowerCase();
  const isAnvilKey = Boolean(keyClean && ANVIL_DEFAULT_KEYS.has(keyClean));
  let relayerAddress = "";
  if (RELAYER_PK && !isAnvilKey) {
    try {
      relayerAddress = new ethers.Wallet(RELAYER_PK).address;
    } catch {
      relayerAddress = "";
    }
  }
  return {
    chainId: AEVUM_CHAIN_ID,
    rpc: AEVUM_RPC,
    tusd8Address: manifest.tokenAddress || TUSD8_ADDRESS,
    veripayAddress,
    deployBlock,
    relayerAddress,
    relayerConfigured: Boolean(relayerAddress)
  };
}

function sendJson(res, status, data) {
  res.writeHead(status, {
    "Content-Type": "application/json; charset=utf-8",
    "Access-Control-Allow-Origin": "*",
    "Access-Control-Allow-Headers": "Content-Type",
    "Access-Control-Allow-Methods": "GET,POST,OPTIONS"
  });
  res.end(JSON.stringify(data));
}

function readBody(req) {
  return new Promise((resolve, reject) => {
    let raw = "";
    req.on("data", (c) => {
      raw += c;
      if (raw.length > 100_000) reject(new Error("Payload too large"));
    });
    req.on("end", () => {
      try {
        resolve(raw ? JSON.parse(raw) : {});
      } catch (e) {
        reject(e);
      }
    });
    req.on("error", reject);
  });
}

const server = http.createServer(async (req, res) => {
  const url = new URL(req.url || "/", `http://127.0.0.1:${PORT}`);

  if (req.method === "OPTIONS") {
    res.writeHead(204, {
      "Access-Control-Allow-Origin": "*",
      "Access-Control-Allow-Headers": "Content-Type",
      "Access-Control-Allow-Methods": "GET,POST,OPTIONS"
    });
    return res.end();
  }

  if (url.pathname === "/api/health" && req.method === "GET") {
    const cfg = getDeployConfig();
    return sendJson(res, 200, {
      ok: true,
      chainId: cfg.chainId,
      rpc: cfg.rpc,
      relayerConfigured: cfg.relayerConfigured
    });
  }

  if (url.pathname === "/api/config" && req.method === "GET") {
    return sendJson(res, 200, { ok: true, ...getDeployConfig() });
  }

  if (url.pathname === "/api/relay" && req.method === "POST") {
    const clientIp = req.headers["x-forwarded-for"] || req.socket.remoteAddress || "local";
    if (!allowIp(String(clientIp))) {
      return sendJson(res, 429, { ok: false, error: "Rate limit exceeded (max 10 relays/min)." });
    }

    try {
      const cfg = getDeployConfig();
      const body = await readBody(req);
      const contractAddr = body.contractAddress || cfg.veripayAddress;
      if (!ethers.isAddress(contractAddr)) {
        return sendJson(res, 400, { ok: false, error: "Invalid contractAddress" });
      }
      if (!RELAYER_PK) {
        return sendJson(res, 503, {
          ok: false,
          error: "Server RELAYER_PRIVATE_KEY not configured (Sandbox or direct wallet mode available)."
        });
      }
      if (ANVIL_DEFAULT_KEYS.has(RELAYER_PK.trim().toLowerCase())) {
        return sendJson(res, 500, {
          ok: false,
          error: "Security guardrail: refused Anvil default private key on Aevum Testnet (44005)."
        });
      }

      const { invoiceId, expectedPayee, payer, validAfter, validBefore, nonce, v, r, s } = body;
      const provider = new ethers.JsonRpcProvider(AEVUM_RPC, AEVUM_CHAIN_ID);
      const wallet = new ethers.Wallet(RELAYER_PK, provider);
      const contract = new ethers.Contract(contractAddr, VERIPAY_RELAY_ABI, wallet);

      // 1. Verify on-chain invoice is OPEN and nonce matches authorizationNonce(invoiceId)
      const inv = await contract.getInvoice(BigInt(invoiceId));
      if (Number(inv.status) !== 0) {
        return sendJson(res, 409, { ok: false, error: "Invoice is no longer OPEN." });
      }
      const expectedNonce = await contract.authorizationNonce(BigInt(invoiceId));
      if (String(nonce).toLowerCase() !== String(expectedNonce).toLowerCase()) {
        return sendJson(res, 400, { ok: false, error: "Invalid invoice-bound authorization nonce." });
      }

      // 2. Pre-flight staticCall simulation to prevent gas griefing on bad signatures
      await contract.payInvoiceWithAuthorization.staticCall(
        BigInt(invoiceId),
        expectedPayee,
        payer,
        BigInt(validAfter),
        BigInt(validBefore),
        nonce,
        Number(v),
        r,
        s
      );

      // 3. Broadcast transaction
      const tx = await contract.payInvoiceWithAuthorization(
        BigInt(invoiceId),
        expectedPayee,
        payer,
        BigInt(validAfter),
        BigInt(validBefore),
        nonce,
        Number(v),
        r,
        s
      );
      const receipt = await tx.wait(1);
      return sendJson(res, 200, {
        ok: true,
        txHash: tx.hash,
        blockNumber: receipt?.blockNumber ?? null,
        explorerUrl: `https://explorer-test.qday.info/tx/${tx.hash}`
      });
    } catch (err) {
      return sendJson(res, 500, { ok: false, error: err?.shortMessage || err?.message || String(err) });
    }
  }

  const relPath = url.pathname === "/" ? "index.html" : url.pathname.replace(/^\/+/, "");
  let target = path.join(DIST_DIR, relPath);
  if (!target.startsWith(DIST_DIR) || !fs.existsSync(target) || fs.statSync(target).isDirectory()) {
    target = path.join(DIST_DIR, "index.html");
  }
  if (!fs.existsSync(target)) {
    return sendJson(res, 404, { ok: false, error: "Frontend not built yet. Run npm run build." });
  }
  const ext = path.extname(target);
  res.writeHead(200, { "Content-Type": MIME[ext] || "application/octet-stream" });
  fs.createReadStream(target).pipe(res);
});

server.listen(PORT, "127.0.0.1", () => {
  console.log(`AevumVeriPay server listening on http://127.0.0.1:${PORT}`);
});
