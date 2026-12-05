/** Windows, real WGC → codec → QUIC → Tauri Channel → WebCodecs → Canvas.
 * Prerequisites: cargo build -p rd-agent -p rd-controller -p clarity-bench;
 * pnpm -C apps/rd-controller dev. No installer or existing user config is used.
 * CDP attaches only to the child WebView2's dedicated temporary profile.
 */
import { spawn } from 'node:child_process';
import { createWriteStream } from 'node:fs';
import { mkdir, mkdtemp, writeFile } from 'node:fs/promises';
import { createRequire } from 'node:module';
import { createServer } from 'node:net';
import { dirname, join, resolve } from 'node:path';
import { fileURLToPath } from 'node:url';
import { createInterface } from 'node:readline';
import { summarizeSourcePaint } from './lib/source-paint-trace.mjs';

if (process.platform !== 'win32') throw new Error('This WGC/WebView2 probe requires Windows.');
const root = resolve(dirname(fileURLToPath(import.meta.url)), '..');
const outputBase = join(root, 'target', 'local-qa'); await mkdir(outputBase, { recursive: true });
const output = await mkdtemp(join(outputBase, 'native-latency-'));
const requested = Number(process.argv[2] ?? 300);
const traceSource = process.argv.includes('--trace-source');
const sourcePaintRecords = []; let sourcePaintParseErrors = 0; let sourcePaintDropped = 0;
if (!Number.isInteger(requested) || requested < 30 || requested > 1200) throw new Error('Sample count must be 30..1200');
if (process.argv.includes('--gate') && requested < 300) throw new Error('Acceptance requires at least 300 unique optical samples');
const require = createRequire(join(root, 'apps/rd-controller/package.json'));
const puppeteer = require('puppeteer-core');
const children = []; const logStreams = [];
function child(name, exe, args, env = {}) {
  const proc = spawn(join(root, 'target/debug', exe), args, { cwd: root, env: { ...process.env, RD_TEST_SILENT_NOTIFY: '1', RD_VDISPLAY: '0', ...env }, windowsHide: name !== 'source', stdio: ['ignore', 'pipe', 'pipe'] });
  proc.on('error', error => console.error(`${name}: ${error.message}`));
  const log = createWriteStream(join(output, `${name}.log`)); logStreams.push(log);
  proc.stdout.pipe(log, { end: false }); proc.stderr.pipe(log, { end: false });
  children.push(proc); return proc;
}
const wait = ms => new Promise(resolve => setTimeout(resolve, ms));
async function eventually(fn, timeout = 30_000) {
  const deadline = Date.now() + timeout; let last;
  while (Date.now() < deadline) { try { const value = await fn(); if (value) return value; } catch (error) { last = error; } await wait(200); }
  throw new Error(`Timed out: ${last?.message ?? 'condition not met'}`);
}
const server = createServer(); await new Promise(resolve => server.listen(0, '127.0.0.1', resolve));
const port = server.address().port; await new Promise(resolve => server.close(resolve));
let browser; let page; let finalResult;
try {
  await fetch('http://127.0.0.1:1420/').then(response => { if (!response.ok) throw new Error('Vite not ready'); });
  const agentDir = join(output, 'agent'); await mkdir(agentDir);
  await writeFile(join(agentDir, 'agent.toml'), 'max_fps = 144\nstart_kbps = 80000\nrefine_enabled = false\nconfirm_connection = false\n[virtual_display]\nenabled = false\n');
  const agent = child('agent', 'rd-agent.exe', ['run', '--no-tray', '--listen', '127.0.0.1:0', '--print-port', '--config-dir', agentDir, '--test-pair-code', '123456']);
  const lines = createInterface({ input: agent.stdout }); let address;
  lines.on('line', line => { if (line.startsWith('RD_LISTEN=')) address = line.slice(10).trim(); });
  await eventually(() => { if (agent.exitCode !== null) throw new Error('Agent exited'); return address; });
  const configRoot = join(output, 'controller-data'); await mkdir(join(configRoot, 'app'), { recursive: true });
  await writeFile(join(configRoot, 'app/agent.toml'), 'listen_port = 0\nlisten_addrs = ["127.0.0.1"]\nallow_lan = false\n[virtual_display]\nenabled = false\n');
  const controller = child('controller', 'rd-controller.exe', [], {
    RD_TEST_CONFIG_DIR: configRoot,
    RD_TRACE_FRAME_IPC: '1',
    WEBVIEW2_USER_DATA_FOLDER: join(output, 'webview'),
    WEBVIEW2_ADDITIONAL_BROWSER_ARGUMENTS: `--remote-debugging-port=${port}`,
  });
  await eventually(async () => { if (controller.exitCode !== null) throw new Error(`Controller exited ${controller.exitCode}`); return fetch(`http://127.0.0.1:${port}/json/version`).then(response => response.ok); });
  browser = await puppeteer.connect({ browserURL: `http://127.0.0.1:${port}`, protocolTimeout: 90_000 });
  page = await eventually(async () => (await browser.pages()).find(page => page.url().startsWith('http://127.0.0.1:1420')));
  await page.waitForFunction(() => Boolean(window.__TAURI_INTERNALS__), { timeout: 15_000 });
  const testwin = child('source', 'clarity-bench.exe', ['testwin', '--mode', 'clock', '--size', '800x600', ...(traceSource ? ['--trace-paint'] : [])]);
  if (traceSource) {
    const sourceLines = createInterface({ input: testwin.stdout });
    sourceLines.on('line', line => {
      if (!line.startsWith('RD_SOURCE_PAINT=')) return;
      try {
        const record = JSON.parse(line.slice('RD_SOURCE_PAINT='.length));
        if (sourcePaintRecords.length < 4096) sourcePaintRecords.push(record);
        else sourcePaintDropped++;
      } catch { sourcePaintParseErrors++; }
    });
  }
  console.log(JSON.stringify({ output, agentPid: agent.pid, controllerPid: controller.pid, sourcePid: testwin.pid, samplesRequested: requested }));
  finalResult = await page.evaluate(async ({ address, sourcePid, requested }) => {
    const devices = await import('/src/api/devices.ts');
    const windows = await import('/src/api/windows.ts');
    const session = await import('/src/api/session.ts');
    const { H264Decoder, codecStringFor } = await import('/src/video/decoder.ts');
    const { dispatchFrame } = await import('/src/session/WindowGroupView.tsx');
    const { readLatencyCode } = await import('/src/video/latencyCode.ts');
    const { call, isTauriRuntime } = await import('/src/api/bridge.ts');
    if (!isTauriRuntime()) throw new Error('Native Tauri bridge missing; refusing mock evidence');
    const start = performance.now();
    await devices.setDecodeCaps({ h264Baseline420: true, h264High444: false, hevc: false, av1: false });
    const device = await devices.pairDevice(address, '123456', 'isolated optical probe');
    await devices.connectDevice(device.id);
    let source; let observed = [];
    const deadline = performance.now() + 10_000;
    while (!source && performance.now() < deadline) {
      observed = await windows.listWindows(device.id);
      source = observed.find(window => window.pid === sourcePid);
      if (!source) await new Promise(resolve => setTimeout(resolve, 200));
    }
    if (!source) throw new Error(`Owned source window pid ${sourcePid} was not enumerated; windows=${JSON.stringify(observed.map(window => ({ pid: window.pid, process: window.process, sourceTitle: window.title.includes('clarity') ? window.title : '<other>' })))}`);
    await call('frame_trace', { deviceId: device.id, windowId: source.id, action: 'start', maxSamples: 4096 });
    const canvas = document.createElement('canvas'); canvas.style.cssText = 'max-width:100%;height:auto';
    const stage = document.createElement('section');
    stage.style.cssText = 'position:fixed;inset:0;background:#111;z-index:99999;display:grid;place-items:center';
    stage.append(canvas); document.body.append(stage);
    const context = canvas.getContext('2d', { alpha: false, desynchronized: true });
    if (!context) throw new Error('No Canvas context');
    const samples = []; const seenCodes = new Set(); let decoder; let latestStats; let warmup = 0; let rejected = 0; let duplicate = 0;
    const clockBefore = Date.now() - (performance.timeOrigin + performance.now());
    let resolveDone, rejectDone;
    const done = new Promise((resolve, reject) => { resolveDone = resolve; rejectDone = reject; });
    const timer = setTimeout(() => rejectDone(new Error(`Only ${samples.length}/${requested} valid optical samples; rejected=${rejected}; diagnostics=${JSON.stringify(decoder?.diagnostics())}`)), 60_000);
    const makeDecoder = codec => new H264Decoder(canvas, stats => { latestStats = stats; }, codec, () => { void session.requestKeyframe(device.id, source.id); }, ack => {
      void session.reportFrameAck(device.id, source.id, ack.lastRenderedSeq, ack.decodeQueue, ack.decodeMs, ack.renderMs).catch(rejectDone);
    }, timing => {
      try {
        if (samples.length >= requested) return;
        const drawnAt = timing.drawnUnixMs; // drawImage completed, before optical readback
        const code = readLatencyCode(context);
        if (!code) { rejected++; return; }
        const key = `${code.unixMs}:${code.frame}`; if (seenCodes.has(key)) { duplicate++; return; } seenCodes.add(key);
        const latencyMs = drawnAt - code.unixMs;
        if (latencyMs < -3 || latencyMs > 10_000) { rejectDone(new Error(`Invalid same-host clock delta ${latencyMs}`)); return; }
        if (warmup++ < 10) return;
        const senderMs = Number(timing.header.ptsUs) / 1000;
        const nativeMs = timing.header.nativeReceivedUnixUs === undefined ? null : Number(timing.header.nativeReceivedUnixUs) / 1000;
        samples.push({ sourceUnixMs: code.unixMs, sourceFrame: code.frame, renderedSeq: timing.header.seq, senderPtsUs: String(timing.header.ptsUs), drawnUnixMs: timing.drawnUnixMs, latencyMs,
          sourceToSenderMs: senderMs - code.unixMs,
          senderToNativeMs: nativeMs === null ? null : nativeMs - senderMs,
          nativeToWebViewMs: nativeMs === null ? null : timing.receivedUnixMs - nativeMs,
          webViewToDrawMs: timing.drawnUnixMs - timing.receivedUnixMs });
        if (samples.length >= requested) resolveDone();
      } catch (error) { rejectDone(error); }
    });
    decoder = makeDecoder(codecStringFor('H264_420'));
    const surfaces = new Map([[source.id, { decoder, tile: null }]]);
    let ack;
    try {
      ack = await session.openWindow(device.id, source.id, 'NATIVE', 144, true, frame => dispatchFrame(surfaces, frame));
      if (ack.codec !== 'H264_420') throw new Error(`Expected forced H264_420, negotiated ${ack.codec}`);
      await done;
      const trace = await call('frame_trace', { deviceId: device.id, windowId: source.id, action: 'stop', maxSamples: null });
      const bySeq = new Map(trace.samples.map(sample => [sample.seq, sample]));
      for (const sample of samples) {
        const frame = bySeq.get(sample.renderedSeq);
        sample.trace = frame ?? null;
        sample.captureClockValid = Boolean(frame && frame.compositorUnixUs !== null && frame.callbackUnixUs !== null && !frame.reusedCapture && frame.calibrationErrorUs <= 1000
          && String(frame.ptsUs) === sample.senderPtsUs
          && frame.callbackUnixUs / 1000 >= sample.sourceUnixMs - 3);
        if (frame) {
          if (frame.captureReadyUnixUs !== null) sample.captureQueueMs = (frame.encodeStartUnixUs - frame.captureReadyUnixUs) / 1000;
          sample.encodeCallMs = (frame.encodeEndUnixUs - frame.encodeStartUnixUs) / 1000;
          if (frame.callbackUnixUs !== null && frame.captureReadyUnixUs !== null) sample.captureReadbackMs = (frame.captureReadyUnixUs - frame.callbackUnixUs) / 1000;
        }
        if (!sample.captureClockValid) continue;
        sample.sourceToCompositorPhaseMs = frame.compositorUnixUs / 1000 - sample.sourceUnixMs;
        sample.compositorPhaseToCallbackMs = (frame.callbackUnixUs - frame.compositorUnixUs) / 1000;
        sample.compositorPhaseToDrawMs = sample.drawnUnixMs - frame.compositorUnixUs / 1000;
        sample.callbackToDrawMs = sample.drawnUnixMs - frame.callbackUnixUs / 1000;
        sample.sourceToCallbackMs = frame.callbackUnixUs / 1000 - sample.sourceUnixMs;
      }
      const clockAfter = Date.now() - (performance.timeOrigin + performance.now());
      if (Math.abs(clockAfter - clockBefore) > 3) throw new Error('Host wall clock changed during measurement');
      const values = samples.map(sample => sample.latencyMs).sort((a, b) => a - b);
      const percentile = p => values[Math.round((values.length - 1) * p)];
      const stageSummary = field => {
        const values = samples.map(sample => sample[field]).filter(value => typeof value === 'number' && Number.isFinite(value)).sort((a,b) => a-b);
        if (values.length !== samples.length) return { samples: values.length, p50: null, p95: null, p99: null };
        const at = p => values[Math.round((values.length - 1) * p)];
        return { samples: values.length, p50: at(.5), p95: at(.95), p99: at(.99) };
      };
      if (samples.some(sample => sample.nativeToWebViewMs === null)) throw new Error('Native timing trailer missing; rebuild the debug controller');
      return {
        sourceWindowId: source.id,
        decodedWhitePatch: Array.from(context.getImageData(Math.floor(canvas.width / 2), canvas.height - 150, 1, 1).data).slice(0,3),
        scope: 'same-host-source-GDI-marker-to-controller-Canvas-submit', stages: ['GDI source paint', 'WGC', 'encoder', 'QUIC', 'Tauri raw Channel', 'WebCodecs', 'Canvas drawImage'],
        sampling: 'first appearance of each unique optical code, observed on every successful draw; independent of throttled FrameAck',
        excluded: ['monitor scan-out', 'cross-host clock synchronization', '4K/144Hz acceptance'],
        nativeBridge: true, requestedFps: 144, width: canvas.width, height: canvas.height, codec: ack.codec,
        uniqueOpticalSamples: samples.length, rejectedCodes: rejected, duplicateCodes: duplicate, warmupSamples: Math.min(warmup, 10),
        observedUniqueCodeHz: (samples.length - 1) * 1000 / (samples.at(-1).sourceUnixMs - samples[0].sourceUnixMs),
        sourceTimerTargetHz: 60, elapsedMs: performance.now() - start, clockBeforeMs: clockBefore, clockAfterMs: clockAfter,
        latencyMs: { p50: percentile(.5), p95: percentile(.95), p99: percentile(.99) },
        acceptance: { baselineP95LimitMs: 25, baselinePassed: samples.length >= 300 && percentile(.95) <= 25 && samples.every(sample => sample.captureClockValid) },
        stageLatencyMs: Object.fromEntries(['sourceToSenderMs','senderToNativeMs','nativeToWebViewMs','webViewToDrawMs','captureReadbackMs','captureQueueMs','encodeCallMs','callbackToDrawMs','sourceToCallbackMs'].map(field => [field, stageSummary(field)])),
        compositorPhaseMs: {
          interpretation: 'WGC SystemRelativeTime projected from QPC. Observed ahead of callback on this host; signed phase offsets, NOT elapsed stage latency or an acceptance gate.',
          ...Object.fromEntries(['sourceToCompositorPhaseMs','compositorPhaseToCallbackMs','compositorPhaseToDrawMs'].map(field => [field, stageSummary(field)])),
        },
        captureTrace: { samples: trace.samples.length, overwritten: trace.overwritten, unmatched: trace.unmatched,
          calibrated: samples.filter(sample => sample.captureClockValid).length,
          firstUncalibrated: samples.find(sample => !sample.captureClockValid) ?? null },
        decoder: decoder.diagnostics(), latestStats, samples,
      };
    } finally { clearTimeout(timer); decoder.close(); }
  }, { address, sourcePid: testwin.pid, requested });
  if (traceSource) {
    finalResult.sourcePaintTrace = summarizeSourcePaint(sourcePaintRecords, finalResult.samples,
      { parseErrors: sourcePaintParseErrors, dropped: sourcePaintDropped });
    if (!finalResult.sourcePaintTrace.complete) {
      await writeFile(join(output, 'partial.json'), JSON.stringify(finalResult, null, 2));
      throw new Error('Source paint trace incomplete or ambiguous; see partial.json');
    }
  }
  await writeFile(join(output, 'result.json'), JSON.stringify(finalResult, null, 2));
  const capture = child('source-capture', 'clarity-bench.exe', ['capture', `hwnd:${finalResult.sourceWindowId}`, join(output, 'source.png')]);
  let captureOutput = ''; capture.stdout.on('data', data => { captureOutput += data.toString(); });
  await eventually(() => capture.exitCode !== null ? { code: capture.exitCode } : null, 15_000);
  const sampleLine = captureOutput.split(/\r?\n/).find(line => line.startsWith('RD_CAPTURE_SAMPLE='));
  finalResult.sourceCapture = capture.exitCode === 0 && sampleLine ? JSON.parse(sampleLine.slice('RD_CAPTURE_SAMPLE='.length)) : { error: 'Independent raw WGC reference failed; see source-capture.log' };
  await writeFile(join(output, 'result.json'), JSON.stringify(finalResult, null, 2));
  if (process.argv.includes('--gate') && !finalResult.acceptance.baselinePassed) process.exitCode = 2;
  const summary = { ...finalResult, samples: `[${finalResult.samples.length} records in result.json]` };
  if (summary.sourcePaintTrace) summary.sourcePaintTrace = {
    ...summary.sourcePaintTrace, records: `[${summary.sourcePaintTrace.recorded} records in result.json]`,
  };
  console.log(JSON.stringify(summary, null, 2));
  // Capture only this owned test window; all source pixels are generated fixtures.
  await page.screenshot({ path: join(output, 'controller.png') });
} catch (error) {
  await writeFile(join(output, 'error.txt'), String(error.stack ?? error));
  console.error(`Native probe failed; evidence: ${output}\n${error.stack}`); process.exitCode = 1;
} finally {
  if (page) await page.evaluate(() => window.__TAURI_INTERNALS__.invoke('quit_app')).catch(() => undefined);
  if (browser) await browser.disconnect().catch(() => undefined);
  for (const proc of [...children].reverse()) { if (proc.exitCode === null) proc.kill(); }
  for (const log of logStreams) log.end();
}
