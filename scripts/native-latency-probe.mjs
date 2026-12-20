/** Windows, real WGC → codec → QUIC → Tauri Channel → WebCodecs → Canvas.
 * Prerequisites: cargo build -p rd-agent -p rd-controller -p clarity-bench;
 * pnpm -C apps/rd-controller dev. No installer or existing user config is used.
 * CDP attaches only to the child WebView2's dedicated temporary profile.
 */
import { spawn } from 'node:child_process';
import { createWriteStream, createReadStream } from 'node:fs';
import { createHash } from 'node:crypto';
import { mkdir, mkdtemp, writeFile } from 'node:fs/promises';
import { createRequire } from 'node:module';
import { createServer } from 'node:net';
import { dirname, join, resolve } from 'node:path';
import { fileURLToPath } from 'node:url';
import { createInterface } from 'node:readline';
import { summarizeSourcePaint } from './lib/source-paint-trace.mjs';
import { parseSourceOptions, sourceExtentValid, parseOpticalReadback, parseInlineLimit, sourceReadyMatchesConfiguration, parseAgentBinary, parseProbeCodec } from './lib/latency-source-options.mjs';
import { controllerReadyForMeasurement } from './lib/latency-controller-state.mjs';

if (process.platform !== 'win32') throw new Error('This WGC/WebView2 probe requires Windows.');
const root = resolve(dirname(fileURLToPath(import.meta.url)), '..');
const outputBase = join(root, 'target', 'local-qa'); await mkdir(outputBase, { recursive: true });
const output = await mkdtemp(join(outputBase, 'native-latency-'));
const agentBinary=parseAgentBinary(process.argv.slice(2),root);
const agentHash=createHash('sha256');
for await(const chunk of createReadStream(agentBinary)) agentHash.update(chunk);
await writeFile(join(output,'agent-binary.json'),JSON.stringify({path:agentBinary,sha256:agentHash.digest('hex'),
  scope:'exact agent executable selected for this run; controller and source use existing target/debug binaries'},null,2));
const requested = Number(process.argv[2] ?? 300);
const sourceOptions = parseSourceOptions(process.argv.slice(2));
const opticalReadback = parseOpticalReadback(process.argv.slice(2));
const ipcInlineLimit = parseInlineLimit(process.argv.slice(2));
const traceSource = process.argv.includes('--trace-source');
const traceChannel = process.argv.includes('--trace-channel');
const requestedCodec=parseProbeCodec(process.argv.slice(2));
const sourcePaintRecords = []; let sourcePaintParseErrors = 0; let sourcePaintDropped = 0;
let sourceConfiguration; let sourceConfigurationCount = 0;
let sourceReadiness; let sourceReadinessCount = 0;
if (!Number.isInteger(requested) || requested < 30 || requested > 1200) throw new Error('Sample count must be 30..1200');
if (process.argv.includes('--gate') && requested < 300) throw new Error('Acceptance requires at least 300 unique optical samples');
const require = createRequire(join(root, 'apps/rd-controller/package.json'));
const puppeteer = require('puppeteer-core');
const children = []; const logStreams = [];
function child(name, exe, args, env = {}) {
  const proc = spawn(name==='agent'?agentBinary:join(root, 'target/debug', exe), args, { cwd: root, env: { ...process.env, RD_TEST_SILENT_NOTIFY: '1', RD_VDISPLAY: '0', ...env }, windowsHide: name !== 'source', stdio: ['ignore', 'pipe', 'pipe'] });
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
let browser; let page; let finalResult; let ownedSourcePid;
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
    RD_EXPERIMENT_FRAME_INLINE_BYTES: String(ipcInlineLimit),
    RD_TEST_CONFIG_DIR: configRoot,
    RD_TRACE_FRAME_IPC: '1',
    WEBVIEW2_USER_DATA_FOLDER: join(output, 'webview'),
    WEBVIEW2_ADDITIONAL_BROWSER_ARGUMENTS: `--remote-debugging-port=${port}`,
  });
  let frameIpcConfiguration = null; let frameIpcConfigurationCount = 0; let frameIpcParseErrors = 0;
  const controllerLines = createInterface({ input: controller.stdout });
  controllerLines.on('line', line => {
    if (!line.startsWith('RD_FRAME_IPC_CONFIG=')) return;
    try { frameIpcConfiguration = JSON.parse(line.slice('RD_FRAME_IPC_CONFIG='.length)); frameIpcConfigurationCount++; }
    catch { frameIpcParseErrors++; }
  });
  await eventually(async () => { if (controller.exitCode !== null) throw new Error(`Controller exited ${controller.exitCode}`); return fetch(`http://127.0.0.1:${port}/json/version`).then(response => response.ok); });
  browser = await puppeteer.connect({ browserURL: `http://127.0.0.1:${port}`, protocolTimeout: 90_000 });
  page = await eventually(async () => (await browser.pages()).find(page => page.url().startsWith('http://127.0.0.1:1420')));
  await page.waitForFunction(() => Boolean(window.__TAURI_INTERNALS__), { timeout: 15_000 });
  if (frameIpcParseErrors || frameIpcConfigurationCount > 1 || (ipcInlineLimit > 0
    && (frameIpcConfiguration?.mode !== 'experimental-inline' || frameIpcConfiguration.inlineLimitBytes !== ipcInlineLimit)))
    throw new Error('Requested experimental IPC was not confirmed by native debug controller; rebuild it');
  const testwin = child('source', 'clarity-bench.exe', ['testwin', '--mode', 'clock', '--size', sourceOptions.size,
    ...(sourceOptions.mode !== 'gdi' ? [{ layered: '--layered-clock', gpu: '--gpu-clock', cached: '--cached-clock' }[sourceOptions.mode], '--source-fps', String(sourceOptions.fps)] : []),
    ...(traceSource ? ['--trace-paint'] : [])]);
  ownedSourcePid = testwin.pid;
  {
    const sourceLines = createInterface({ input: testwin.stdout });
    sourceLines.on('line', line => {
      if (line.startsWith('RD_SOURCE_READY=')) {
        try { sourceReadiness = JSON.parse(line.slice('RD_SOURCE_READY='.length)); sourceReadinessCount++; }
        catch { sourcePaintParseErrors++; }
        return;
      }
      if (line.startsWith('RD_SOURCE_CONFIG=')) {
        try { sourceConfiguration = JSON.parse(line.slice('RD_SOURCE_CONFIG='.length)); sourceConfigurationCount++; }
        catch { sourcePaintParseErrors++; }
        return;
      }
      if (!traceSource) return;
      if (!line.startsWith('RD_SOURCE_PAINT=')) return;
      try {
        const record = JSON.parse(line.slice('RD_SOURCE_PAINT='.length));
        if (sourcePaintRecords.length < 4096) sourcePaintRecords.push(record);
        else sourcePaintDropped++;
      } catch { sourcePaintParseErrors++; }
    });
  }
  await eventually(() => { if (testwin.exitCode !== null) throw new Error('Source exited; rebuild clarity-bench');
    return sourceConfiguration && sourceReadiness; });
  if (sourceReadinessCount !== 1 || !sourceReadyMatchesConfiguration(sourceReadiness, sourceConfiguration))
    throw new Error('Source activation readiness missing or inconsistent; rebuild clarity-bench');
  if (sourceConfigurationCount !== 1 || sourceConfiguration.sourceMode !== sourceOptions.mode
    || sourceConfiguration.targetFps !== sourceOptions.fps
    || sourceConfiguration.width !== sourceOptions.width || sourceConfiguration.height !== sourceOptions.height
    || sourceConfiguration.timerKind !== (sourceOptions.mode !== 'gdi' ? 'high-resolution-waitable' : 'legacy-wm-timer-16ms')) {
    throw new Error(`Native source configuration differs from request: ${JSON.stringify(sourceConfiguration)}`);
  }
  const focusPreparation = await page.evaluate(async () => {
    const invoke = window.__TAURI_INTERNALS__.invoke;
    const before = { nativeVisible: await invoke('plugin:window|is_visible', { label: 'main' }),
      nativeMinimized: await invoke('plugin:window|is_minimized', { label: 'main' }),
      nativeFocused: await invoke('plugin:window|is_focused', { label: 'main' }),
      documentVisibility: document.visibilityState, documentHasFocus: document.hasFocus() };
    const error = await invoke('plugin:window|set_focus', { label: 'main' }).then(() => null, error => String(error));
    return { before, error };
  });
  const readOsControllerState = async (name, expectedPid = controller.pid) => {
    const inspector = child(name, 'clarity-bench.exe', ['window-state', String(expectedPid)]);
    let stdout = ''; inspector.stdout.on('data', data => { stdout += data.toString(); });
    await new Promise((resolve, reject) => { inspector.once('error', reject); inspector.once('close', resolve); });
    const line = stdout.split(/\r?\n/).find(line => line.startsWith('RD_CONTROLLER_STATE='));
    if (inspector.exitCode !== 0 || !line) throw new Error('Native controller state inspector failed');
    const state = JSON.parse(line.slice('RD_CONTROLLER_STATE='.length));
    if (state.expectedProcessId !== expectedPid) throw new Error('Window state belongs to a different process');
    return state;
  };
  const osControllerBefore = await readOsControllerState('controller-state-before');
  console.log(JSON.stringify({ output, agentPid: agent.pid, controllerPid: controller.pid, sourcePid: testwin.pid, samplesRequested: requested }));
  finalResult = await page.evaluate(async ({ address, sourcePid, requested, sourceFps, focusPreparation, expectedWidth, expectedHeight, opticalReadback, traceChannel, requestedCodec }) => {
    const devices = await import('/src/api/devices.ts');
    const windows = await import('/src/api/windows.ts');
    const session = await import('/src/api/session.ts');
    const { H264Decoder, codecStringFor } = await import('/src/video/decoder.ts');
    const { dispatchFrame } = await import('/src/session/WindowGroupView.tsx');
    const { readLatencyCode } = await import('/src/video/latencyCode.ts');
    const { installChannelTrace, summarizeChannelTrace } = traceChannel ? await import('/src/video/channelTrace.ts') : {};
    const { call, isTauriRuntime } = await import('/src/api/bridge.ts');
    if (!isTauriRuntime()) throw new Error('Native Tauri bridge missing; refusing mock evidence');
    const readControllerState = async () => ({
      nativeVisible: await call('plugin:window|is_visible', { label: 'main' }),
      nativeMinimized: await call('plugin:window|is_minimized', { label: 'main' }),
      nativeFocused: await call('plugin:window|is_focused', { label: 'main' }),
      documentVisibility: document.visibilityState, documentHasFocus: document.hasFocus(),
      screenWidth: screen.width, screenHeight: screen.height, dpr: devicePixelRatio,
    });
    const start = performance.now();
    await devices.initializeDecodeCaps(); // Wait for the app's single startup probe before overriding QA caps.
    if(requestedCodec!=='h264') {
      const detected=await devices.probeDecodeCaps();
      if(!detected[requestedCodec]) throw new Error(`Requested ${requestedCodec} decoder is not supported: ${JSON.stringify(detected)}`);
    }
    await devices.setDecodeCaps({ h264Baseline420: true, h264High444: false,
      hevc:requestedCodec==='hevc',av1:requestedCodec==='av1' });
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
    canvas.dataset.rdLatencySource = 'true';
    const stage = document.createElement('section');
    stage.dataset.sourceWindowId = source.id; stage.dataset.sourcePid = String(sourcePid); stage.dataset.deviceId = device.id;
    stage.style.cssText = 'position:fixed;inset:0;background:#111;z-index:99999;display:grid;place-items:center';
    stage.append(canvas); document.body.append(stage);
    const controllerBefore = await readControllerState();
    const context = canvas.getContext('2d', { alpha: false, desynchronized: true });
    if (!context) throw new Error('No Canvas context');
    // A distinct diagnostic mode. Never set willReadFrequently on the production render canvas.
    const roi = document.createElement('canvas'); roi.width = 200; roi.height = 120;
    const opticalEnabled = opticalReadback !== 'off';
    const usesRoi = opticalReadback === 'roi' || opticalReadback === 'roi-gpu';
    const roiContext = usesRoi ? roi.getContext('2d', { alpha: false, willReadFrequently: opticalReadback === 'roi' }) : null;
    if (usesRoi && !roiContext) throw new Error('No ROI readback context');
    const readbackRecords = []; let readbackDropped = 0;
    let channelTrace = null;
    const samples = []; const seenCodes = new Set(); let decoder; let latestStats; let warmup = 0; let rejected = 0; let duplicate = 0;
    const clockBefore = Date.now() - (performance.timeOrigin + performance.now());
    let resolveDone, rejectDone;
    const done = new Promise((resolve, reject) => { resolveDone = resolve; rejectDone = reject; });
    const timer = setTimeout(() => rejectDone(new Error(`Only ${samples.length}/${requested} ${opticalEnabled ? 'valid optical samples' : 'Canvas submits (optical OFF)'}; rejected=${rejected}; canvas=${canvas.width}x${canvas.height}; diagnostics=${JSON.stringify(decoder?.diagnostics())}`)), 60_000);
    const makeDecoder = codec => new H264Decoder(canvas, stats => { latestStats = stats; }, codec, () => { void session.requestKeyframe(device.id, source.id); }, ack => {
      void session.reportFrameAck(device.id, source.id, ack.lastRenderedSeq, ack.decodeQueue, ack.decodeMs, ack.renderMs).catch(rejectDone);
    }, timing => {
      try {
        if (samples.length >= requested) return;
        if (canvas.width !== expectedWidth || canvas.height !== expectedHeight) {
          rejectDone(new Error(`Actual decoded size ${canvas.width}x${canvas.height} differs from source ${expectedWidth}x${expectedHeight} (frameCoded=${timing.frameCodedWidth ?? '?'}x${timing.frameCodedHeight ?? '?'}, frameDisplay=${timing.frameDisplayWidth ?? '?'}x${timing.frameDisplayHeight ?? '?'}, sps=${timing.spsWidth ?? '?'}x${timing.spsHeight ?? '?'})`));
          return;
        }
        const drawnAt = timing.drawnUnixMs; // drawImage completed, before optical readback
        let code = null;
        if (opticalEnabled) {
          const readbackStart = performance.now();
          if (roiContext) roiContext.drawImage(canvas, 0, canvas.height - 120, 200, 120, 0, 0, 200, 120);
          code = readLatencyCode(roiContext ?? context);
          if (readbackRecords.length < 16384) readbackRecords.push({ renderedSeq: timing.header.seq,
            elapsedMs: performance.now() - readbackStart, validCode: code !== null });
          else readbackDropped++;
          if (!code) { rejected++; return; }
          const key = `${code.unixMs}:${code.frame}`; if (seenCodes.has(key)) { duplicate++; return; } seenCodes.add(key);
        }
        const latencyMs = code ? drawnAt - code.unixMs : null;
        if (latencyMs !== null && (latencyMs < -3 || latencyMs > 10_000)) { rejectDone(new Error(`Invalid same-host clock delta ${latencyMs}`)); return; }
        if (warmup++ < 10) return;
        const senderMs = Number(timing.header.ptsUs) / 1000;
        const nativeMs = timing.header.nativeReceivedUnixUs === undefined ? null : Number(timing.header.nativeReceivedUnixUs) / 1000;
        samples.push({ sourceUnixMs: code?.unixMs ?? null, sourceFrame: code?.frame ?? null, renderedSeq: timing.header.seq, senderPtsUs: String(timing.header.ptsUs), drawnUnixMs: timing.drawnUnixMs, latencyMs,
          receivedUnixMs: timing.receivedUnixMs, nativeReceivedUnixMs: nativeMs,
          sourceToSenderMs: code ? senderMs - code.unixMs : null,
          senderToNativeMs: nativeMs === null ? null : nativeMs - senderMs,
          nativeToWebViewMs: nativeMs === null ? null : timing.receivedUnixMs - nativeMs,
          webViewToDrawMs: timing.drawnUnixMs - timing.receivedUnixMs });
        if (samples.length >= requested) resolveDone();
      } catch (error) { rejectDone(error); }
    });
    const expectedCodec={h264:'H264_420',hevc:'HEVC_444',av1:'AV1'}[requestedCodec];
    decoder = makeDecoder(codecStringFor(expectedCodec));
    const surfaces = new Map([[source.id, { decoder, tile: null }]]);
    let ack;
    try {
      channelTrace = traceChannel ? installChannelTrace(window, window.__TAURI_INTERNALS__.callbacks, source.id) : null;
      const onFrame = frame => dispatchFrame(surfaces, frame);
      // Same production command, arguments and SDK Channel; tracing binds only this newly owned Channel.
      ack = channelTrace ? await call('open_window', { deviceId: device.id, windowId: source.id, fit: 'NATIVE', maxFps: 144,
        viewOnly: true, onFrame: channelTrace.createChannel(onFrame) })
        : await session.openWindow(device.id, source.id, 'NATIVE', 144, true, onFrame);
      if (ack.codec !== expectedCodec) throw new Error(`Expected ${expectedCodec}, negotiated ${ack.codec}`);
      await done;
      const trace = await call('frame_trace', { deviceId: device.id, windowId: source.id, action: 'stop', maxSamples: null });
      const bySeq = new Map(trace.samples.map(sample => [sample.seq, sample]));
      for (const sample of samples) {
        const frame = bySeq.get(sample.renderedSeq);
        sample.trace = frame ?? null;
        sample.captureClockValid = Boolean(opticalEnabled && frame && frame.compositorUnixUs !== null && frame.callbackUnixUs !== null && !frame.reusedCapture && frame.calibrationErrorUs <= 1000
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
      const controllerAfter = await readControllerState();
      if (Math.abs(clockAfter - clockBefore) > 3) throw new Error('Host wall clock changed during measurement');
      const values = samples.map(sample => sample.latencyMs).filter(value => typeof value === 'number').sort((a, b) => a - b);
      const percentile = p => values.length ? values[Math.round((values.length - 1) * p)] : null;
      const stageSummary = field => {
        const values = samples.map(sample => sample[field]).filter(value => typeof value === 'number' && Number.isFinite(value)).sort((a,b) => a-b);
        if (values.length !== samples.length) return { samples: values.length, p50: null, p95: null, p99: null };
        const at = p => values[Math.round((values.length - 1) * p)];
        return { samples: values.length, p50: at(.5), p95: at(.95), p99: at(.99) };
      };
      const readbackTimes = readbackRecords.map(record => record.elapsedMs).sort((a,b) => a-b);
      const readbackAt = p => readbackTimes.length ? readbackTimes[Math.round((readbackTimes.length-1)*p)] : null;
      if (samples.some(sample => sample.nativeToWebViewMs === null)) throw new Error('Native timing trailer missing; rebuild the debug controller');
      return {
        sourceWindowId: source.id,
        channelTrace: channelTrace ? summarizeChannelTrace(channelTrace.snapshot(), samples, source.id) : null,
        opticalObserver: { mode: opticalReadback, scope: opticalEnabled ? 'CPU time for optional ROI copy plus optical getImageData and CRC; after the measured Canvas-submit endpoint' : 'No optical observation during measurement; native-to-Canvas diagnostic only',
          affectsFollowingFrames: opticalEnabled, renderContextAttributes: context.getContextAttributes(),
          readbackContextAttributes: opticalEnabled ? (roiContext ?? context).getContextAttributes() : null,
          samples: readbackRecords.length, dropped: readbackDropped,
          elapsedMs: { p50: readbackAt(.5), p95: readbackAt(.95), p99: readbackAt(.99), max: readbackTimes.at(-1) ?? null }, records: readbackRecords },
        decodedExtent: [[8,8],[canvas.width-8,8],[8,canvas.height-8],[canvas.width-8,canvas.height-8]]
          .map(([x,y]) => ({x,y,rgb:Array.from(context.getImageData(x,y,1,1).data).slice(0,3)})),
        decodedPng: canvas.toDataURL('image/png'),
        controllerEnvironment: { beforeFocusRequest: focusPreparation.before, before: controllerBefore,
          after: controllerAfter, focusRequestError: focusPreparation.error },
        decodedWhitePatch: Array.from(context.getImageData(Math.floor(canvas.width / 2), canvas.height - 150, 1, 1).data).slice(0,3),
        scope: opticalEnabled ? 'same-host-source-GDI-marker-to-controller-Canvas-submit' : 'native-IPC-to-controller-Canvas-submit-NO-optical-source-latency', stages: ['GDI source paint', 'WGC', 'encoder', 'QUIC', 'Tauri raw Channel', 'WebCodecs', 'Canvas drawImage'],
        sampling: opticalEnabled ? 'first appearance of each unique optical code, observed on every successful draw; independent of throttled FrameAck' : 'every successful Canvas-submit; no source timecode or unique-source-content claim',
        excluded: ['monitor scan-out', 'cross-host clock synchronization', '4K/144Hz acceptance'],
        nativeBridge: true, requestedCodec, decoderCodecString:codecStringFor(expectedCodec), requestedFps: 144, width: canvas.width, height: canvas.height, codec: ack.codec,
        uniqueOpticalSamples: opticalEnabled ? samples.length : 0, renderedSamples: samples.length, rejectedCodes: rejected, duplicateCodes: duplicate, warmupSamples: Math.min(warmup, 10),
        observedUniqueCodeHz: opticalEnabled ? (samples.length - 1) * 1000 / (samples.at(-1).sourceUnixMs - samples[0].sourceUnixMs) : null,
        sourceTimerTargetHz: sourceFps, elapsedMs: performance.now() - start, clockBeforeMs: clockBefore, clockAfterMs: clockAfter,
        latencyMs: { p50: percentile(.5), p95: percentile(.95), p99: percentile(.99) },
        acceptance: { baselineP95LimitMs: 25, baselinePassed: opticalEnabled && samples.length >= 300 && percentile(.95) <= 25 && samples.every(sample => sample.captureClockValid) },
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
    } finally { channelTrace?.stop(); clearTimeout(timer); decoder.close(); }
  }, { address, sourcePid: testwin.pid, requested, sourceFps: sourceConfiguration.targetFps,
    expectedWidth: sourceConfiguration.width, expectedHeight: sourceConfiguration.height, focusPreparation, opticalReadback, traceChannel, requestedCodec });
  finalResult.sourceConfiguration = sourceConfiguration;
  finalResult.sourceReadiness = sourceReadiness;
  finalResult.frameIpcConfiguration = frameIpcConfiguration;
  if (traceChannel && !finalResult.channelTrace?.callbackCoverageComplete) {
    await writeFile(join(output, 'partial.json'), JSON.stringify(finalResult, null, 2));
    throw new Error('Owned Channel callback tracing incomplete or ambiguous; see partial.json');
  }
  await writeFile(join(output, 'decoded.png'), Buffer.from(finalResult.decodedPng.split(',')[1], 'base64'));
  delete finalResult.decodedPng; finalResult.decodedImage = 'decoded.png';
  const extentValid = sourceExtentValid(finalResult.decodedExtent, sourceConfiguration.width, sourceConfiguration.height);
  finalResult.acceptance.sourceExtentValid = extentValid;
  if (!extentValid) {
    await writeFile(join(output, 'partial.json'), JSON.stringify(finalResult, null, 2));
    throw new Error('Decoded source extent sentinel missing; refusing requested-resolution evidence');
  }
  const environment = finalResult.controllerEnvironment;
  environment.osBefore = osControllerBefore;
  environment.osAfter = await readOsControllerState('controller-state-after');
  const environmentValid = environment.focusRequestError === null
    && controllerReadyForMeasurement(environment.before, environment.osBefore, controller.pid)
    && controllerReadyForMeasurement(environment.after, environment.osAfter, controller.pid);
  finalResult.acceptance.controllerEnvironmentValid = environmentValid;
  if (!environmentValid) {
    // Only known fixture PIDs; never export another application's identity or title.
    environment.ownedForegroundChecksAfterInvalid = {
      source: await readOsControllerState('source-state-after-invalid', testwin.pid),
      agent: await readOsControllerState('agent-state-after-invalid', agent.pid),
    };
  }
  finalResult.acceptance.baselinePassed = finalResult.acceptance.baselinePassed && environmentValid;
  if (finalResult.width !== sourceConfiguration.width || finalResult.height !== sourceConfiguration.height) {
    await writeFile(join(output, 'partial.json'), JSON.stringify(finalResult, null, 2));
    throw new Error('Actual decoded size differs from the native source; refusing requested-resolution evidence');
  }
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
  if (summary.channelTrace) summary.channelTrace = { ...summary.channelTrace,
    joined: `[${summary.channelTrace.joined.length} records in result.json]`, records: `[${summary.channelTrace.recorded} records in result.json]` };
  summary.opticalObserver = { ...finalResult.opticalObserver, records: `[${finalResult.opticalObserver.records.length} records in result.json]` };
  if (summary.sourcePaintTrace) summary.sourcePaintTrace = {
    ...summary.sourcePaintTrace, records: `[${summary.sourcePaintTrace.recorded} records in result.json]`,
  };
  console.log(JSON.stringify(summary, null, 2));
  // Capture only this owned test window; all source pixels are generated fixtures.
  await page.screenshot({ path: join(output, 'controller.png') });
} catch (error) {
  await writeFile(join(output, 'error.txt'), String(error.stack ?? error));
  if (page && ownedSourcePid) {
    try {
      const failure = await page.evaluate(async expectedPid => {
        const canvas = document.querySelector('canvas[data-rd-latency-source="true"]');
        if (!canvas) return null;
        const stage = canvas.parentElement;
        if (Number(stage.dataset.sourcePid) !== expectedPid) throw new Error('Failure canvas is not the owned source');
        const windows = await window.__TAURI_INTERNALS__.invoke('list_windows', { deviceId: stage.dataset.deviceId });
        const source = windows.find(window => window.pid === expectedPid && window.id === stage.dataset.sourceWindowId);
        return { canvasWidth: canvas.width, canvasHeight: canvas.height, sourceWindowId: stage.dataset.sourceWindowId,
          source: source ? { id: source.id, pid: source.pid, w: source.w, h: source.h, minimized: source.minimized } : null };
      }, ownedSourcePid);
      await writeFile(join(output, 'failure.json'), JSON.stringify({ sourceConfiguration, failure }, null, 2));
      await page.screenshot({ path: join(output, 'failed-controller.png') });
      if (failure?.source) {
        const reference = child('failed-source-capture', 'clarity-bench.exe', ['capture', `hwnd:${failure.sourceWindowId}`, join(output, 'failed-source.png')]);
        await eventually(() => reference.exitCode !== null, 15_000);
      }
    } catch (inspectionError) { await writeFile(join(output, 'failure-inspection-error.txt'), String(inspectionError)); }
  }
  console.error(`Native probe failed; evidence: ${output}\n${error.stack}`); process.exitCode = 1;
} finally {
  if (page) await page.evaluate(() => window.__TAURI_INTERNALS__.invoke('quit_app')).catch(() => undefined);
  if (browser) await browser.disconnect().catch(() => undefined);
  for (const proc of [...children].reverse()) { if (proc.exitCode === null) proc.kill(); }
  for (const log of logStreams) log.end();
}
