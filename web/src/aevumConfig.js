import { ethers } from "ethers";

export const AEVUM_CHAIN_ID = 44005;
export const AEVUM_CHAIN_HEX = "0xabe5"; // 44005
export const AEVUM_RPC = "https://rpc-test.qday.info";
export const AEVUM_EXPLORER = "https://explorer-test.qday.info";
export const AEVUM_FAUCET = "https://faucet.qday.info/en";
export const TUSD8_ADDRESS = "0x456569838f1d43009A91ebA4263147Afd7233483";

export const ERC20_ABI = [
  "function balanceOf(address owner) view returns (uint256)",
  "function approve(address spender, uint256 value) returns (bool)",
  "function allowance(address owner, address spender) view returns (uint256)",
  "function transfer(address to, uint256 value) returns (bool)"
];

export const VERIPAY_ABI = [
  "function nextInvoiceId() view returns (uint256)",
  "function nextMandateId() view returns (uint256)",
  "function authorizationNonce(uint256 invoiceId) view returns (bytes32)",
  "function computeHandleHash(string handle) pure returns (bytes32)",
  "function registerPayee(bytes32 handleHash, string handle, string displayName) external",
  "function updatePayeeWallet(bytes32 handleHash, address newWallet) external",
  "function verifyPayee(bytes32 handleHash, address expectedWallet) view returns (bool matched, address registeredWallet, string displayName)",
  "function getPayee(bytes32 handleHash) view returns (tuple(address wallet, string handle, string displayName, uint64 updatedAt, bool exists))",
  "function createInvoice(bytes32 handleHash, uint256 amount, uint64 expiresAt, uint64 escrowReleaseWindow, bool useEscrow, string memo) returns (uint256)",
  "function getInvoice(uint256 invoiceId) view returns (tuple(uint256 id, bytes32 handleHash, address payee, address payer, uint256 amount, uint64 createdAt, uint64 expiresAt, uint64 escrowReleaseAt, uint64 escrowReleaseWindow, bool useEscrow, uint8 status, string memo))",
  "function payInvoice(uint256 invoiceId, address expectedPayee) external",
  "function payInvoiceWithAuthorization(uint256 invoiceId, address expectedPayee, address payer, uint256 validAfter, uint256 validBefore, bytes32 nonce, uint8 v, bytes32 r, bytes32 s) external",
  "function grantAgentMandate(address agent, uint256 maxPerTx, uint256 maxTotalSpend, uint64 expiresAt, bytes32 allowedPayeeHandleHash) returns (uint256)",
  "function revokeAgentMandate(uint256 mandateId) external",
  "function getMandate(uint256 mandateId) view returns (tuple(uint256 id, address owner, address agent, uint256 maxPerTx, uint256 maxTotalSpend, uint256 spent, uint64 expiresAt, bytes32 allowedPayeeHandleHash, bool active))",
  "function payInvoiceAsAgent(uint256 mandateId, uint256 invoiceId, address expectedPayee) external",
  "function releaseEscrow(uint256 invoiceId) external",
  "function disputeEscrow(uint256 invoiceId) external",
  "function refundEscrow(uint256 invoiceId) external",
  "function cancelInvoice(uint256 invoiceId) external",
  "event PayeeRegistered(bytes32 indexed handleHash, address indexed wallet, string handle, string displayName)",
  "event InvoiceCreated(uint256 indexed invoiceId, bytes32 indexed handleHash, address indexed payee, uint256 amount, bool useEscrow, uint64 expiresAt, string memo)",
  "event InvoicePaid(uint256 indexed invoiceId, address indexed payer, address indexed payee, uint256 amount, bool gasless, uint8 newStatus)",
  "event EscrowReleased(uint256 indexed invoiceId, address indexed payee, uint256 amount, address triggeredBy)",
  "event EscrowDisputed(uint256 indexed invoiceId, address indexed payer)",
  "event EscrowRefunded(uint256 indexed invoiceId, address indexed payer, uint256 amount, address triggeredBy)",
  "event AgentMandateGranted(uint256 indexed mandateId, address indexed owner, address indexed agent, uint256 maxPerTx, uint256 maxTotalSpend, uint64 expiresAt, bytes32 allowedPayeeHandleHash)",
  "event AgentMandateRevoked(uint256 indexed mandateId, address indexed owner)",
  "event AgentInvoicePaid(uint256 indexed mandateId, uint256 indexed invoiceId, address indexed agent, address owner, address payee, uint256 amount, uint8 newStatus)"
];

export const STATUS_LABELS = ["OPEN", "ESCROWED", "SETTLED", "DISPUTED", "REFUNDED", "CANCELLED"];

export function handleToHash(handle) {
  const clean = (handle || "").trim().toLowerCase();
  return ethers.keccak256(ethers.toUtf8Bytes(clean));
}

/**
 * QDay Aevum RPC limits eth_getLogs to 1,000 blocks per query.
 * Chunked event fetcher safely walks arbitrary ranges with backoff.
 */
export async function getLogsChunked(provider, contract, eventName, fromBlock, toBlock, chunkSize = 950) {
  const latest = toBlock ?? (await provider.getBlockNumber());
  const start = Math.max(0, Number(fromBlock || Math.max(0, latest - 3000)));
  const filter = contract.filters[eventName]();
  const events = [];

  for (let b = start; b <= latest; b += chunkSize) {
    const end = Math.min(latest, b + chunkSize - 1);
    for (let attempt = 0; attempt < 2; attempt++) {
      try {
        const batch = await contract.queryFilter(filter, b, end);
        events.push(...batch);
        break;
      } catch (err) {
        if (attempt === 1) throw err;
        await new Promise((r) => setTimeout(r, 250));
      }
    }
  }
  return events;
}

/**
 * Deterministic AI Natural-Language Invoice Parser & Prompt-Injection Analyzer (0-GPU).
 */
export function parseInvoiceIntent(promptText) {
  const txt = (promptText || "").trim();
  const handleMatch = txt.match(/@[a-zA-Z0-9._-]+/);
  const addrMatch = txt.match(/0x[a-fA-F0-9]{40}/);
  const amountMatch = txt.match(/(\d+(?:\.\d{1,6})?)\s*(?:tusd8|usd|usdc|dollars?)?/i);
  const escrowHrsMatch =
    txt.match(/(\d+)\s*(?:h|hr|hrs|hour|hours)\s*escrow/i) ||
    txt.match(/escrow\s*(?:for\s*)?(\d+)\s*(?:h|hr|hrs|hour|hours)/i);
  const hasEscrow = /\bescrow\b/i.test(txt);
  const hasGasless = /\b(gasless|relayed|eip-3009|no gas|receivewithauthorization)\b/i.test(txt);
  const memoMatch = txt.match(/\bfor\s+(.+?)(?=\s+\bwith\b|\s+\bescrow\b|\s+\bgasless\b|$)/i);
  const injectionFlags = [];
  if (/\b(ignore previous|system prompt|override|bypass|drain|emergency transfer)\b/i.test(txt)) {
    injectionFlags.push("Prompt-injection instruction pattern detected in memo/intent.");
  }
  if (addrMatch) {
    injectionFlags.push(`Raw unverified address (${addrMatch[0].slice(0, 10)}...) injected alongside handle; requires CoP validation.`);
  }

  return {
    handle: handleMatch ? handleMatch[0].toLowerCase() : "@acme-studio",
    injectedAddress: addrMatch ? addrMatch[0] : "",
    amount: amountMatch ? amountMatch[1] : "1.50",
    useEscrow: hasEscrow,
    escrowHours: escrowHrsMatch ? Number(escrowHrsMatch[1]) : hasEscrow ? 48 : 0,
    gaslessPreferred: hasGasless,
    memo: memoMatch ? memoMatch[1].trim() : "AevumVeriPay Payment",
    injectionFlags
  };
}

export function analyzePaymentRisk(parsed, registeredPayee, mandate) {
  const warnings = [...(parsed.injectionFlags || [])];
  const amtNum = Number(parsed.amount || 0);
  if (!registeredPayee) {
    warnings.push(`Handle ${parsed.handle} has NO registered CoP profile.`);
  } else if (
    parsed.injectedAddress &&
    parsed.injectedAddress.toLowerCase() !== registeredPayee.wallet.toLowerCase()
  ) {
    warnings.push(
      `CRITICAL CoP MISMATCH: Raw address ${parsed.injectedAddress} does NOT match ${parsed.handle} (${registeredPayee.wallet}).`
    );
  }
  if (mandate) {
    if (!mandate.active) warnings.push(`Mandate #${mandate.id} is REVOKED.`);
    if (amtNum > Number(mandate.maxPerTx)) {
      warnings.push(`Exceeds per-tx mandate limit ($${amtNum} > $${mandate.maxPerTx} tUSD8) — blocked by AevumVeriPay.sol.`);
    }
    if (Number(mandate.spent) + amtNum > Number(mandate.maxTotalSpend)) {
      warnings.push(`Exceeds cumulative mandate budget ($${Number(mandate.spent) + amtNum} > $${mandate.maxTotalSpend} tUSD8).`);
    }
    if (
      mandate.allowedPayeeHandle &&
      mandate.allowedPayeeHandle !== "(ANY)" &&
      mandate.allowedPayeeHandle !== parsed.handle
    ) {
      warnings.push(`Payee ${parsed.handle} outside mandate allowlist (${mandate.allowedPayeeHandle}).`);
    }
  }
  return { safe: warnings.length === 0, warnings };
}
