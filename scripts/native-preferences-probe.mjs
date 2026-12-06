/** Windows native WebView2 UI -> real preference store -> abrupt process exit.
 * Prerequisites: cargo build -p rd-controller; pnpm -C apps/rd-controller dev.
 * Every process uses an isolated app config and a NEW owned WebView profile.
 * No user browser, desktop input, existing settings or remote device is used.
 */
import { spawn } from 'node:child_process';
import { createWriteStream } from 'node:fs';
import { mkdir, mkdtemp, readFile, writeFile } from 'node:fs/promises';
import { createRequire } from 'node:module';
import { createServer } from 'node:net';
import { dirname, join, resolve } from 'node:path';
import { fileURLToPath } from 'node:url';

if (process.platform !== 'win32') throw new Error('This owned WebView2 harness requires Windows');
const root = resolve(dirname(fileURLToPath(import.meta.url)), '..');
const base = join(root, 'target/local-qa'); await mkdir(base, { recursive: true });
const output = await mkdtemp(join(base, 'native-preferences-'));
const config = join(output, 'controller-data'); await mkdir(join(config, 'app'), { recursive: true });
await writeFile(join(config, 'app/agent.toml'), 'listen_port = 0\nlisten_addrs = ["127.0.0.1"]\nallow_lan = false\n[virtual_display]\nenabled = false\n');
const modeFile = join(config, 'app/advanced-mode.json');
const require = createRequire(join(root, 'apps/rd-controller/package.json')); const puppeteer = require('puppeteer-core');
const processes = []; const logs = []; let browser; const keepAlive = setInterval(() => {}, 1000);
const evidence = { nativeBridge: true, scope: 'Windows native controller UI and atomic mode persistence', freshWebViewProfileEachRestart: true, steps: [], excluded: ['remote desktop', 'macOS/iOS runtime', 'performance acceptance'] };
const delay = ms => new Promise(resolve => setTimeout(resolve, ms));
async function eventually(fn, timeout = 45_000) {
  const deadline = Date.now() + timeout; let error;
  while (Date.now() < deadline) { try { const value = await fn(); if (value) return value; } catch (e) { error = e; } await delay(100); }
  throw new Error(`Timed out: ${error?.message ?? 'condition not met'}`);
}
const assert = (condition, message) => { if (!condition) throw new Error(message); };
async function launch(index) {
  const listener = createServer(); await new Promise(resolve => listener.listen(0, '127.0.0.1', resolve));
  const port = listener.address().port; await new Promise(resolve => listener.close(resolve));
  const proc = spawn(join(root, 'target/debug/rd-controller.exe'), [], { cwd: root, windowsHide: true, stdio: ['ignore', 'pipe', 'pipe'], env: {
    ...process.env, RD_TEST_CONFIG_DIR: config, RD_TEST_SILENT_NOTIFY: '1', RD_VDISPLAY: '0',
    WEBVIEW2_USER_DATA_FOLDER: join(output, `webview-${index}`), WEBVIEW2_ADDITIONAL_BROWSER_ARGUMENTS: `--remote-debugging-port=${port}`,
  } });
  proc.on('error', error => console.error(error.message)); processes.push(proc);
  const log = createWriteStream(join(output, `controller-${index}.log`)); logs.push({ proc, log });
  proc.stdout.pipe(log, { end: false }); proc.stderr.pipe(log, { end: false });
  console.log(JSON.stringify({ output, index, nativePid: proc.pid }));
  await eventually(async () => { assert(proc.exitCode === null, `Controller exited ${proc.exitCode}`); return (await fetch(`http://127.0.0.1:${port}/json/version`)).ok; });
  browser = await puppeteer.connect({ browserURL: `http://127.0.0.1:${port}`, defaultViewport: null, protocolTimeout: 45_000 });
  const page = await eventually(async () => (await browser.pages()).find(page => page.url().startsWith('http://127.0.0.1:1420')));
  await page.waitForFunction(() => !!window.__TAURI_INTERNALS__ && document.getElementById('root')?.innerText.includes('控制远程桌面'));
  assert(!await page.$('[role="alert"]'), 'Startup reported a preference/initialization error');
  return { proc, page };
}
async function killOwned(proc) {
  if (browser) { await browser.disconnect(); browser = null; }
  if (proc.exitCode === null) proc.kill();
  await eventually(() => proc.exitCode !== null || proc.signalCode !== null, 10_000);
}
try {
  assert((await fetch('http://127.0.0.1:1420')).ok, 'Vite not ready');
  const source = await (await fetch('http://127.0.0.1:1420/src/ui/advancedMode.ts')).text();
  assert(source.includes('rd.advancedMode') && source.includes('get_advanced_mode'), 'Port 1420 is not serving this controller frontend');
  let current = await launch(0);
  assert(await current.page.evaluate(() => localStorage.getItem('rd.advancedMode')) === '0', 'Fresh native mode was not simple');
  for (const [index, enabled] of [true, false].entries()) {
    await current.page.click(`button[aria-label="${enabled ? '切换到高级模式' : '切换到简洁模式'}"]`);
    await current.page.waitForSelector(`button[aria-label="${enabled ? '切换到简洁模式' : '切换到高级模式'}"][aria-busy="false"]`);
    const acknowledged = Date.now();
    await killOwned(current.proc);
    const stoppedAfterAckMs = Date.now() - acknowledged;
    assert(stoppedAfterAckMs < 1000, 'Immediate process termination exceeded one second');
    const whileStopped = JSON.parse(await readFile(modeFile, 'utf8'));
    assert(whileStopped === enabled, 'Native file did not contain the acknowledged mode while the app was dead');
    current = await launch(index + 1);
    const restored = await current.page.evaluate(() => window.__TAURI_INTERNALS__.invoke('get_advanced_mode'));
    const mirrored = await current.page.evaluate(() => localStorage.getItem('rd.advancedMode'));
    assert(restored === enabled && mirrored === (enabled ? '1' : '0'), 'Fresh WebView profile did not restore the native preference');
    evidence.steps.push({ enabled, nativeFileWhileStopped: whileStopped, restoredNative: restored, restoredMirror: mirrored, stoppedAfterAckMs });
  }
  await current.page.screenshot({ path: join(output, 'controller.png') });
  evidence.passed = true; await writeFile(join(output, 'result.json'), JSON.stringify(evidence, null, 2)); console.log(JSON.stringify(evidence, null, 2));
} catch (error) {
  await writeFile(join(output, 'partial.json'), JSON.stringify(evidence, null, 2)); await writeFile(join(output, 'error.txt'), String(error.stack ?? error)); console.error(error); process.exitCode = 1;
} finally {
  if (browser) await browser.disconnect().catch(() => undefined);
  for (const proc of processes) if (proc.exitCode === null && proc.signalCode === null) proc.kill();
  for (const { proc, log } of logs) { proc.stdout.unpipe(log); proc.stderr.unpipe(log); log.end(); }
  clearInterval(keepAlive);
}
