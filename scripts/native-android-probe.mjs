/** Real ARM64 Tauri APK / owned Android emulator → Windows fixture agent.
 * Requires scripts/android-build-debug.ps1, installed APK, booted rd_goal_qa AVD,
 * and pnpm -C apps/rd-controller dev. Never attaches to a user's browser/phone.
 * Production TS adapters/decoder are loaded from Vite into the native WebView;
 * this is an integration probe, not embedded UI/gesture or performance acceptance.
 */
import { spawn, execFileSync } from 'node:child_process';
import { createWriteStream } from 'node:fs';
import { mkdir, mkdtemp, writeFile, readFile } from 'node:fs/promises';
import { createRequire } from 'node:module';
import { dirname, join, resolve } from 'node:path';
import { fileURLToPath } from 'node:url';
import { createInterface } from 'node:readline';
import { randomBytes, createHash } from 'node:crypto';

const root = resolve(dirname(fileURLToPath(import.meta.url)), '..');
const adb = process.env.RD_QA_ADB ?? join(root, 'target/local-qa/android-sdk/platform-tools/adb.exe');
const serial = 'emulator-5580'; const appId = 'com.rd.controller'; const port = 9327;
function android(...args) { return execFileSync(adb, ['-s', serial, ...args], { encoding: 'utf8', windowsHide: true, timeout: 30_000 }).trim(); }
if (!android('emu', 'avd', 'name').split(/\r?\n/).some(line => line.trim() === 'rd_goal_qa')) throw new Error('Refusing any device except the owned rd_goal_qa emulator');
const base = join(root, 'target/local-qa'); await mkdir(base, { recursive: true });
const output = await mkdtemp(join(base, 'native-android-')); const children = []; const streams = [];
const require = createRequire(join(root, 'apps/rd-controller/package.json')); const puppeteer = require('puppeteer-core');
const delay = ms => new Promise(resolve => setTimeout(resolve, ms));
async function eventually(fn, timeout = 30_000) {
  const deadline = Date.now() + timeout; let last;
  while (Date.now() < deadline) { try { const value = await fn(); if (value) return value; } catch (error) { last = error; } await delay(200); }
  throw new Error(`Timed out: ${last?.message ?? 'condition not met'}`);
}
function child(name, exe, args) {
  const proc = spawn(join(root, 'target/debug', exe), args, { cwd: root, env: { ...process.env, RD_TEST_SILENT_NOTIFY: '1', RD_VDISPLAY: '0' }, windowsHide: name !== 'source', stdio: ['ignore', 'pipe', 'pipe'] });
  const log = createWriteStream(join(output, `${name}.log`)); streams.push(log); children.push(proc);
  proc.stdout.pipe(log, { end: false }); proc.stderr.pipe(log, { end: false });
  proc.on('error', error => console.error(`${name}: ${error.message}`)); return proc;
}
let browser; let page;
try {
  const version = android('shell', 'getprop', 'ro.build.version.release');
  const api = android('shell', 'getprop', 'ro.build.version.sdk');
  const abi = android('shell', 'getprop', 'ro.product.cpu.abilist');
  const sandbox = android('shell', 'run-as', appId, 'pwd');
  const identityHash = android('shell', 'run-as', appId, 'sha256sum', 'identity/identity.bin').split(/\s/)[0];
  // A previous interrupted debugger can leave live WebCodecs decoders behind.
  // Cold-start only this owned app; preserve its sandbox and pairing records.
  android('shell', 'am', 'force-stop', appId);
  android('shell', 'am', 'start', '-W', '-n', `${appId}/.MainActivity`);
  const pid = android('shell', 'pidof', appId);
  if (!/^\d+$/.test(pid)) throw new Error('APK must already be running');
  android('forward', `tcp:${port}`, `localabstract:webview_devtools_remote_${pid}`);
  android('reverse', 'tcp:1420', 'tcp:1420');
  await eventually(async () => (await fetch(`http://127.0.0.1:${port}/json/version`)).ok);
  browser = await puppeteer.connect({ browserURL: `http://127.0.0.1:${port}`, defaultViewport: null, protocolTimeout: 90_000 });
  page = await eventually(async () => (await browser.pages()).find(page => page.url().startsWith('http://tauri.localhost')));
  await page.waitForFunction(() => Boolean(window.__TAURI_INTERNALS__) && document.readyState === 'complete', { timeout: 30_000 });
  await page.waitForFunction(() => document.getElementById('root')?.innerText.includes('控制远程桌面'), { timeout: 30_000 });
  const cdp = await page.createCDPSession(); await cdp.send('Emulation.clearDeviceMetricsOverride'); await cdp.detach();
  await page.evaluate(() => document.querySelectorAll('#android-native-probe').forEach(node => node.remove()));
  page.on('console', message => { if (message.type() === 'error') console.error(`WebView: ${message.text()}`); });
  const payload = randomBytes(256 * 1024 + 137); const hash = bytes => createHash('sha256').update(bytes).digest('hex');
  const fileName = 'android-中文-往返.bin'; await writeFile(join(output, fileName), payload);
  const returned = join(output, 'returned'); await mkdir(returned);
  const agentDir = join(output, 'agent'); await mkdir(agentDir);
  // Deliberately modest fixture rate for ARM translation; never a throughput gate.
  await writeFile(join(agentDir, 'agent.toml'), 'max_fps = 5\nstart_kbps = 8000\nrefine_enabled = false\nconfirm_connection = false\n[virtual_display]\nenabled = false\n');
  const agent = child('agent', 'rd-agent.exe', ['run', '--no-tray', '--listen', '127.0.0.1:0', '--print-port', '--config-dir', agentDir, '--test-pair-code', '123456']);
  let address; const lines = createInterface({ input: agent.stdout });
  lines.on('line', line => { if (line.startsWith('RD_LISTEN=')) address = line.slice(10).trim(); });
  await eventually(() => address);
  const source = child('source', 'clarity-bench.exe', ['testwin', '--mode', 'clock', '--size', '800x600']);
  console.log(JSON.stringify({ output, agentPid: agent.pid, sourcePid: source.pid, androidApi: api, nativeAbi: 'arm64-v8a' }));
  const result = await page.evaluate(async ({ address, sourcePid, remoteDir, fileName, returnDir, sandbox, nonce }) => {
    const origin = 'http://127.0.0.1:1420';
    // Standard Vite React preamble: the frame router currently lives in a TSX module.
    const refresh = (await import(`${origin}/@react-refresh`)).default;
    refresh.injectIntoGlobalHook(window); window.$RefreshReg$ = () => {}; window.$RefreshSig$ = () => type => type;
    window.__vite_plugin_react_preamble_installed__ = true;
    const devices = await import(`${origin}/src/api/devices.ts`);
    const windows = await import(`${origin}/src/api/windows.ts`);
    const session = await import(`${origin}/src/api/session.ts`);
    const files = await import(`${origin}/src/api/files.ts`);
    const input = await import(`${origin}/src/api/input.ts`);
    const term = await import(`${origin}/src/api/term.ts`);
    const { H264Decoder, codecStringFor } = await import(`${origin}/src/video/decoder.ts`);
    const { dispatchFrame } = await import(`${origin}/src/session/WindowGroupView.tsx`);
    const { readLatencyCode } = await import(`${origin}/src/video/latencyCode.ts`);
    const { call, isTauriRuntime } = await import(`${origin}/src/api/bridge.ts`);
    if (!isTauriRuntime()) throw new Error('Refusing mock bridge');
    const networkAccess = await call('network_access', { action: 'check' });
    await devices.setDecodeCaps({ h264Baseline420: true, h264High444: false, hevc: false, av1: false });
    const device = await devices.pairDevice(address, '123456', 'owned Android integration fixture');
    window.__androidProbeDevice = device.id;
    await devices.connectDevice(device.id);
    let source;
    for (let tries = 0; tries < 50 && !source; tries++) {
      source = (await windows.listWindows(device.id)).find(window => window.pid === sourcePid);
      if (!source) await new Promise(resolve => setTimeout(resolve, 200));
    }
    if (!source) throw new Error('Owned source window not enumerated');
    const canvas = document.createElement('canvas'); canvas.style.cssText = 'max-width:100%;height:auto';
    const stage = document.createElement('section'); stage.id = 'android-native-probe';
    stage.style.cssText = 'position:fixed;inset:0;z-index:99999;display:grid;place-items:center;background:#111';
    stage.append(canvas); document.body.append(stage);
    const context = canvas.getContext('2d', { alpha: false }); if (!context) throw new Error('No Canvas');
    // MFT may pad the encoded surface. The marker belongs to the enumerated
    // client rectangle at the top-left, not the padded codec canvas bottom.
    const opticalCanvas = document.createElement('canvas'); opticalCanvas.width = source.w; opticalCanvas.height = source.h;
    const optical = opticalCanvas.getContext('2d', { willReadFrequently: true }); if (!optical) throw new Error('No optical Canvas');
    const codes = new Set(); let rendered = 0; let stats; let decoder;
    let resolveFrames, rejectFrames;
    const done = new Promise((resolve, reject) => { resolveFrames = resolve; rejectFrames = reject; });
    const timer = setTimeout(() => rejectFrames(new Error(`Only ${codes.size} optical codes; rendered=${rendered}; decoder=${JSON.stringify(decoder?.diagnostics())}`)), 60_000);
    decoder = new H264Decoder(canvas, value => { stats = value; }, codecStringFor('H264_420'),
      () => { void session.requestKeyframe(device.id, source.id); },
      ack => { void session.reportFrameAck(device.id, source.id, ack.lastRenderedSeq, ack.decodeQueue, ack.decodeMs, ack.renderMs).catch(rejectFrames); },
      () => { rendered++; optical.drawImage(canvas, 0, 0); const code = readLatencyCode(optical); if (code) codes.add(`${code.unixMs}:${code.frame}`); if (codes.size >= 30) resolveFrames(); });
    const surfaces = new Map([[source.id, { decoder, tile: null }]]);
    let opened = false; let completed = false;
    const cleanup = async () => { clearTimeout(timer); decoder.close(); if (opened) await session.closeWindow(device.id, source.id); };
    try {
      const ack = await session.openWindow(device.id, source.id, 'NATIVE', 5, false, frame => dispatchFrame(surfaces, frame)); opened = true;
      if (ack.codec !== 'H264_420') throw new Error(`Unexpected codec ${ack.codec}`);
      await done;
      const white = Array.from(optical.getImageData(Math.floor(source.w / 2), source.h - 150, 1, 1).data).slice(0, 3);
      // These commands target only the enumerated fixture HWND, never the desktop.
      await input.mouseButton(device.id, source.id, 100, 200, 0, true);
      await input.mouseButton(device.id, source.id, 100, 200, 0, false);
      let clicked = false;
      for (let tries = 0; tries < 30 && !clicked; tries++) {
        const target = (await windows.listWindows(device.id)).find(window => window.pid === sourcePid);
        clicked = Boolean(target && /clicks=1 last=100,200/.test(target.title));
        if (!clicked) await new Promise(resolve => setTimeout(resolve, 100));
      }
      if (!clicked) throw new Error('Input did not reach the owned source window');
      const localDir = `${sandbox}/files/${nonce}`; await files.makeDirectory('local', device.id, localDir);
      const progress = [];
      const pulled = await files.filePull(device.id, `${remoteDir}\\${fileName}`, localDir, event => progress.push(event));
      await files.fileSend(device.id, [pulled], event => progress.push(event), returnDir);
      let terminalText = ''; const terminalDecoder = new TextDecoder();
      const terminal = await term.openTerminal(device.id, 'cmd.exe', 80, 24, null, data => { terminalText += terminalDecoder.decode(data, { stream: true }); });
      // Split the marker in the command so a local echo alone cannot pass.
      await term.termInput(device.id, terminal.streamId, Array.from(new TextEncoder().encode(`echo ANDROID_${nonce.slice(0, 8)}%COMSPEC:~-7,3%\r`)));
      const marker = `ANDROID_${nonce.slice(0, 8)}cmd`;
      for (let tries = 0; tries < 50 && !terminalText.includes(marker); tries++) await new Promise(resolve => setTimeout(resolve, 100));
      await term.termInput(device.id, terminal.streamId, Array.from(new TextEncoder().encode('exit\r')));
      if (!terminalText.includes(marker)) throw new Error('Real remote PTY output marker missing');
      completed = true; window.__androidProbeCleanup = cleanup;
      return { nativeBridge: true, secureContext: isSecureContext, videoDecoder: typeof VideoDecoder,
        viewport: { width: innerWidth, height: innerHeight, dpr: devicePixelRatio }, networkAccess,
        deviceId: device.id, sourceWindowId: source.id, codec: ack.codec, width: canvas.width, height: canvas.height, opticalRegion: { x: 0, y: 0, width: source.w, height: source.h },
        requestedFps: 5, renderedFrames: rendered, uniqueOpticalCodes: codes.size, decodedWhitePatch: white, decoder: decoder.diagnostics(), stats,
        windowRelativeInput: clicked, fileProgressDone: progress.filter(event => event.phase === 'done').length,
        pulledPath: pulled, terminalMarker: marker, terminalVerified: true,
        scope: 'native ARM64 APK networking/IPC + production WebCodecs/Canvas/input/file/PTY modules',
        excluded: ['embedded UI gesture acceptance', 'Android 17 permission deny/grant', 'physical phone', 'first desktop <30s', '4K/144Hz or latency acceptance'] };
    } finally { clearTimeout(timer); if (!completed) await cleanup(); }
  }, { address: address.replace('127.0.0.1:', '10.0.2.2:'), sourcePid: source.pid, remoteDir: output, fileName, returnDir: returned, sandbox, nonce: randomBytes(12).toString('hex') });
  const returnedBytes = await readFile(join(returned, fileName));
  if (!payload.equals(returnedBytes)) throw new Error('Android bidirectional file content mismatch');
  await writeFile(join(output, 'session-result.json'), JSON.stringify({ ...result, file: { bytes: payload.length, sha256: hash(payload), returnedSha256: hash(returnedBytes), exactMatch: true } }, null, 2));
  // Do not export the decoder canvas here. PNG capture runs were accompanied
  // by ADB/CDP disconnections; a separate ADB screenshot showed a SystemUI ANR.
  // Root cause is unresolved. CRC readback on every draw is the video evidence;
  // UI stability/performance acceptance remains separate. Do not save black
  // debugger PNGs as if they were successful UI evidence.
  await page.evaluate(async () => {
    await window.__androidProbeCleanup(); delete window.__androidProbeCleanup;
    const devices = await import('http://127.0.0.1:1420/src/api/devices.ts');
    await devices.disconnectDevice(window.__androidProbeDevice);
    document.getElementById('android-native-probe')?.remove();
  });
  await browser.disconnect(); browser = null;
  android('shell', 'am', 'force-stop', appId);
  android('shell', 'am', 'start', '-W', '-n', `${appId}/.MainActivity`);
  const afterHash = android('shell', 'run-as', appId, 'sha256sum', 'identity/identity.bin').split(/\s/)[0];
  if (identityHash !== afterHash) throw new Error('Native identity changed after app restart');
  const afterPid = android('shell', 'pidof', appId); android('forward', `tcp:${port}`, `localabstract:webview_devtools_remote_${afterPid}`);
  await eventually(async () => (await fetch(`http://127.0.0.1:${port}/json/version`)).ok);
  browser = await puppeteer.connect({ browserURL: `http://127.0.0.1:${port}`, defaultViewport: null, protocolTimeout: 90_000 });
  page = await eventually(async () => (await browser.pages()).find(page => page.url().startsWith('http://tauri.localhost')));
  await page.waitForFunction(() => Boolean(window.__TAURI_INTERNALS__), { timeout: 15_000 });
  const persisted = await page.evaluate(async id => (await window.__TAURI_INTERNALS__.invoke('list_devices')).some(device => device.id === id), result.deviceId);
  if (!persisted) throw new Error('Paired device did not persist after restart');
  await page.waitForFunction(() => document.getElementById('root')?.innerText.includes('控制远程桌面'), { timeout: 30_000 });
  const evidence = { ...result, android: { version, api: Number(api), supportedAbi: abi, apkAbi: 'arm64-v8a', translatedOnX86Emulator: true },
    file: { bytes: payload.length, sha256: hash(payload), returnedSha256: hash(returnedBytes), exactMatch: true },
    persistence: { identityFileHashBefore: identityHash, identityFileHashAfter: afterHash, sameIdentity: true, pairedDevicePersisted: persisted } };
  await writeFile(join(output, 'result.json'), JSON.stringify(evidence, null, 2)); console.log(JSON.stringify(evidence, null, 2));
} catch (error) {
  await writeFile(join(output, 'error.txt'), String(error.stack ?? error)); console.error(`Android probe failed: ${output}\n${error.stack}`); process.exitCode = 1;
} finally {
  if (browser) await browser.disconnect().catch(() => undefined);
  for (const proc of [...children].reverse()) if (proc.exitCode === null) proc.kill();
  for (const log of streams) log.end();
  for (const args of [['reverse', '--remove', 'tcp:1420'], ['forward', '--remove', `tcp:${port}`]]) {
    try { android(...args); } catch (error) { console.error(`Owned ADB mapping cleanup: ${error.message}`); }
  }
}
