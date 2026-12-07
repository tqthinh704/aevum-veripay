const fs = require("node:fs");
const path = require("node:path");
const { chromium } = require(path.join(__dirname, "..", "contracts", "node_modules", "playwright"));

const root = path.resolve(__dirname, "..");
const output = path.join(root, "artifacts", "local-e2e", "browser-video");
fs.mkdirSync(output, { recursive: true });

async function main() {
  const browser = await chromium.launch({ headless: true });
  const context = await browser.newContext({
    viewport: { width: 1280, height: 900 },
    recordVideo: { dir: output, size: { width: 1280, height: 900 } },
    deviceScaleFactor: 1,
  });
  const page = await context.newPage();
  const problems = [];
  page.on("pageerror", (error) => problems.push(error.message));
  try {
    await page.goto("http://127.0.0.1:8765/demo/local-proof.html", { waitUntil: "networkidle" });
    await page.waitForSelector('body[data-ready="true"]', { timeout: 15000 });
    await page.waitForTimeout(14000);
    await page.evaluate(() => window.scrollTo({ top: document.documentElement.scrollHeight, behavior: "smooth" }));
    await page.waitForTimeout(12000);
    await page.screenshot({ path: path.join(root, "artifacts", "local-e2e", "proof-screen.png") });
    if (problems.length) throw new Error(`Browser errors: ${problems.join("; ")}`);
  } finally {
    await context.close();
    await browser.close();
  }
}

main().catch((error) => { console.error(error.stack || error); process.exitCode = 1; });
