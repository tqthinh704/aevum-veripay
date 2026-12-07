const { spawn } = require("node:child_process");
const fs = require("node:fs");
const path = require("node:path");
const { setTimeout: delay } = require("node:timers/promises");
const root = path.resolve(__dirname, "..");
const ffmpeg = require(path.join(root, "contracts", "node_modules", "ffmpeg-static"));
const output = path.join(root, "artifacts", "local-e2e");
const server = spawn("python", ["-m", "http.server", "8765", "--bind", "127.0.0.1"], { cwd: root, stdio: "ignore", windowsHide: true });

async function run(file, args) {
  const child = spawn(file, args, { cwd: root, stdio: "inherit", windowsHide: true });
  const code = await new Promise((resolve, reject) => { child.once("error", reject); child.once("exit", (c, signal) => signal ? reject(new Error(`Process stopped by ${signal}`)) : resolve(c)); });
  if (code !== 0) throw new Error(`${path.basename(file)} exited ${code}`);
}

async function main() {
  try {
    let ready = false;
    for (let i = 0; i < 40; i++) { try { if ((await fetch("http://127.0.0.1:8765/demo/local-proof.html")).ok) { ready = true; break; } } catch {} await delay(200); }
    if (!ready) throw new Error("Local proof web server failed to start");
    await run(process.execPath, [path.join(__dirname, "capture_local_proof.cjs")]);
    const recordingDir = path.join(output, "browser-video");
    const videos = fs.readdirSync(recordingDir).filter((name) => name.endsWith(".webm"));
    if (!videos.length) throw new Error("Playwright produced no browser video");
    const source = path.join(recordingDir, videos.sort((a, b) => fs.statSync(path.join(recordingDir, b)).mtimeMs - fs.statSync(path.join(recordingDir, a)).mtimeMs)[0]);
    const destination = path.join(__dirname, "aevum-veripay-local-e2e.mp4");
    const subtitles = path.join(__dirname, "captions.en.srt");
    await run(ffmpeg, ["-y", "-i", source, "-i", subtitles, "-map", "0:v:0", "-map", "1:0", "-c:v", "libx264", "-preset", "veryfast", "-crf", "24", "-pix_fmt", "yuv420p", "-c:s", "mov_text", "-metadata:s:s:0", "language=eng", "-shortest", destination]);
    fs.copyFileSync(subtitles, path.join(__dirname, "aevum-veripay-local-e2e.en.srt"));
    console.log(`Video: ${destination} (${fs.statSync(destination).size} bytes)`);
  } finally { if (!server.killed) server.kill(); }
}
main().catch((error) => { console.error(error.stack || error); process.exitCode = 1; });
