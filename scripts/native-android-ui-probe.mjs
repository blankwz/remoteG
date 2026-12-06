/** Installed APK UI checks, without Vite, mock adapters or injected UI.
 * Only the owned rd_goal_qa emulator on emulator-5580 is accepted.
 * Requires installed/booted APK. Run after scripts/android-build-debug.ps1.
 * Screenshots use Android screencap; debugger PNG readback was unreliable.
 */
import { execFileSync } from 'node:child_process';
import { mkdir, mkdtemp, writeFile } from 'node:fs/promises';
import { createRequire } from 'node:module';
import { dirname, join, resolve } from 'node:path';
import { fileURLToPath } from 'node:url';

const root = resolve(dirname(fileURLToPath(import.meta.url)), '..');
const adb = process.env.RD_QA_ADB ?? join(root, 'target/local-qa/android-sdk/platform-tools/adb.exe');
const serial = 'emulator-5580'; const app = 'com.rd.controller'; const port = 9328;
const adbCall = args => execFileSync(adb, ['-s', serial, ...args], { windowsHide: true, timeout: 30_000, maxBuffer: 10_000_000 });
const android = (...args) => adbCall(args).toString('utf8').trim();
if (!android('emu', 'avd', 'name').split(/\r?\n/).some(line => line.trim() === 'rd_goal_qa')) throw new Error('Refusing a non-fixture device');
const base = join(root, 'target/local-qa'); await mkdir(base, { recursive: true });
const output = await mkdtemp(join(base, 'native-android-ui-')); console.log(JSON.stringify({ output }));
const require = createRequire(join(root, 'apps/rd-controller/package.json')); const puppeteer = require('puppeteer-core');
const delay = ms => new Promise(resolve => setTimeout(resolve, ms));
async function eventually(fn, timeout = 45_000) {
  const deadline = Date.now() + timeout; let last;
  while (Date.now() < deadline) { try { const value = await fn(); if (value) return value; } catch (e) { last = e; } await delay(200); }
  throw new Error(`Timed out: ${last?.message ?? 'condition not met'}`);
}
const assert = (value, message) => { if (!value) throw new Error(message); };
let browser; let page; const evidence = { scope: 'installed native ARM64 APK embedded UI', checks: {}, excluded: ['physical phone', 'Android17 permission dialog', 'first remote desktop <30s', '4K/144Hz', 'long stability acceptance'] };
// Puppeteer's protocol deadlines are unref'ed. Keep the harness alive until
// completion/timeout so a transient WebView socket cannot bypass finally.
const keepAlive = setInterval(() => {}, 1000);
const rotation = android('shell', 'settings', 'get', 'system', 'user_rotation');
const automatic = android('shell', 'settings', 'get', 'system', 'accelerometer_rotation');
async function attach() {
  const pid = android('shell', 'pidof', app); assert(/^\d+$/.test(pid), 'Native app is not running');
  android('forward', `tcp:${port}`, `localabstract:webview_devtools_remote_${pid}`);
  await eventually(async () => (await fetch(`http://127.0.0.1:${port}/json/version`)).ok);
  await eventually(async () => (await (await fetch(`http://127.0.0.1:${port}/json/list`)).json()).some(target => target.type === 'page' && target.url.startsWith('http://tauri.localhost')));
  browser = await puppeteer.connect({ browserURL: `http://127.0.0.1:${port}`, defaultViewport: null, protocolTimeout: 45_000 });
  page = await eventually(async () => (await browser.pages()).find(page => page.url().startsWith('http://tauri.localhost')));
  await page.waitForFunction(() => Boolean(window.__TAURI_INTERNALS__) && document.getElementById('root')?.innerText.includes('控制远程桌面'), { timeout: 45_000 });
}
async function checkpoint(name) {
  await writeFile(join(output, `${name}.png`), adbCall(['exec-out', 'screencap', '-p']));
  const remoteXml = `/data/local/tmp/rd-ui-${Date.now()}-${name}.xml`;
  let dumpExitCode = 0;
  try { android('shell', 'uiautomator', 'dump', '--compressed', remoteXml); }
  catch (error) {
    // This image sometimes kills instrumentation after writing its dump. The
    // unique path cannot be from an earlier run. Verify the fresh artifact
    // below instead of treating a receipt or an exit code alone as evidence.
    // A missing/incomplete file still fails; retain any abnormal process code.
    dumpExitCode = error.status ?? error.signal ?? 'unknown';
  }
  const xml = android('shell', 'cat', remoteXml); await writeFile(join(output, `${name}.xml`), xml);
  assert(xml.includes('<hierarchy') && xml.endsWith('</hierarchy>'), `Incomplete fresh UI hierarchy at ${name}`);
  assert(!/isn.t responding|无响应|没有响应/i.test(xml), `System/app ANR dialog visible at ${name}`);
  return { screenshot: `${name}.png`, anrDialog: false, dumpExitCode };
}
async function layout() {
  return page.evaluate(() => { const main = document.querySelector('main'); const input = document.querySelector('input[aria-label="快速连接地址"]');
    const insets = typeof window.RdSystemInsets?.snapshot === 'function' ? JSON.parse(window.RdSystemInsets.snapshot()) : null;
    const header = document.querySelector('header:has(button[aria-pressed])')?.getBoundingClientRect();
    const links = [...document.querySelectorAll('nav a, nav button[aria-haspopup="menu"]')].map(el => el.getBoundingClientRect());
    const dpr = devicePixelRatio;
    const safeAreaPassed = Boolean(insets && header && ['top','right','bottom','left'].every(edge => typeof insets[edge] === 'number')
      && header.top >= insets.top / dpr - .5 && header.left >= insets.left / dpr - .5
      && header.right <= innerWidth - insets.right / dpr + .5
      && links.every(rect => rect.bottom <= innerHeight - insets.bottom / dpr + .5));
    return { width: innerWidth, height: innerHeight, dpr: devicePixelRatio, mainWidth: main.clientWidth, scrollWidth: main.scrollWidth,
      systemInsetsPixels: insets, headerBounds: header ? {top:header.top,left:header.left,right:header.right,bottom:header.bottom} : null,
      safeAreaPassed,
      addressHeight: input?.getBoundingClientRect().height ?? null,
      addressWidth: input?.getBoundingClientRect().width ?? null,
      hostPanel: !!document.querySelector('aside[aria-label="你的桌面与本机被控"]'),
      labInNav: !!document.querySelector('nav a[href^="#/lab"]'), nav: document.querySelector('nav').innerText };
  });
}
try {
  android('shell', 'settings', 'put', 'system', 'accelerometer_rotation', '0');
  android('shell', 'settings', 'put', 'system', 'user_rotation', '0');
  const started = Date.now();
  android('shell', 'am', 'force-stop', app); android('shell', 'am', 'start', '-W', '-n', `${app}/.MainActivity`);
  await attach();
  evidence.nativeBridge = await page.evaluate(() => !!window.__TAURI_INTERNALS__ && location.origin === 'http://tauri.localhost');
  assert(evidence.nativeBridge, 'Refusing a demo page');
  evidence.coldAppUiReadyMs = Date.now() - started; // app UI, NOT first remote connection
  if (await page.$('button[aria-label="切换到简洁模式"]')) await page.click('button[aria-label="切换到简洁模式"]');
  const portrait = await layout();
  assert(portrait.width < portrait.height && Math.abs(portrait.addressHeight - 44) < .5 && portrait.scrollWidth <= portrait.mainWidth + 1 && !portrait.labInNav && !portrait.hostPanel && portrait.safeAreaPassed, `Portrait/default layout failed: ${JSON.stringify(portrait)}`);
  evidence.checks.portrait = { ...portrait, ...await checkpoint('portrait') };
  const identityBefore = android('shell', 'run-as', app, 'sha256sum', 'identity/identity.bin').split(/\s/)[0];
  const configDir = await page.evaluate(() => window.__TAURI_INTERNALS__.invoke('plugin:path|resolve_directory', {directory:13,path:null}));
  const canonicalConfig = android('shell', 'run-as', app, 'readlink', '-f', configDir);
  const sandbox = android('shell', 'run-as', app, 'pwd');
  assert(canonicalConfig === sandbox || canonicalConfig.startsWith(`${sandbox}/`), 'Refusing a config path outside the fixture sandbox');
  await page.click('button[aria-label="切换到高级模式"]');
  await page.waitForSelector('nav a[href^="#/lab"]');
  const acknowledgedAt = Date.now();
  const modeBefore = await page.evaluate(() => localStorage.getItem('rd.advancedMode'));
  await browser.disconnect(); browser = null;
  const stopIssuedAfterUiAckMs = Date.now() - acknowledgedAt;
  assert(stopIssuedAfterUiAckMs < 1000, 'Probe failed to issue immediate force-stop within 1 second');
  android('shell', 'am', 'force-stop', app);
  // Inspect the actual native file while the app is dead. Startup migration
  // cannot repair it and no extra read/flush delay preceded force-stop.
  const durableWhileStopped = JSON.parse(android('shell', 'run-as', app, 'cat', `${canonicalConfig}/advanced-mode.json`));
  android('shell', 'am', 'start', '-W', '-n', `${app}/.MainActivity`);
  await attach();
  const modeAfter = await page.evaluate(() => localStorage.getItem('rd.advancedMode'));
  const durableAfter = await page.evaluate(() => window.__TAURI_INTERNALS__.invoke('get_advanced_mode'));
  const modePersisted = modeAfter === '1' && durableWhileStopped === true && durableAfter === true && !!await page.$('nav a[href^="#/lab"]');
  const identityAfter = android('shell', 'run-as', app, 'sha256sum', 'identity/identity.bin').split(/\s/)[0];
  assert(identityBefore === identityAfter, 'Identity changed after native restart');
  evidence.checks.persistence = { advancedMode: modePersisted, modeBefore, modeAfter, durableWhileStopped, durableAfter, stopIssuedAfterUiAckMs, sameIdentity: true, identityBefore, identityAfter,
    restart: 'immediate am force-stop after the toggle; no storage flush delay' };
  // Preserve a failed persistence gate, but continue independent UI checks.
  if (!modePersisted) await page.click('button[aria-label="切换到高级模式"]');
  await page.click('nav a[aria-label="设置"]');
  await page.waitForSelector('input[aria-label="SSH 服务器地址"]');
  await page.click('button[aria-label="切换到简洁模式"]');
  await page.waitForFunction(() => !document.querySelector('input[aria-label="SSH 服务器地址"]'));
  evidence.checks.settingsModeSynchronized = true;
  const simpleAcknowledgedAt = Date.now();
  await browser.disconnect(); browser = null;
  const simpleStopIssuedMs = Date.now() - simpleAcknowledgedAt;
  assert(simpleStopIssuedMs < 1000, 'Probe failed to immediately stop after returning to simple mode');
  android('shell', 'am', 'force-stop', app);
  const simpleWhileStopped = JSON.parse(android('shell', 'run-as', app, 'cat', `${canonicalConfig}/advanced-mode.json`));
  android('shell', 'am', 'start', '-W', '-n', `${app}/.MainActivity`);
  await attach();
  const simpleAfter = await page.evaluate(() => window.__TAURI_INTERNALS__.invoke('get_advanced_mode'));
  const simplePersisted = simpleWhileStopped === false && simpleAfter === false && !!await page.$('button[aria-label="切换到高级模式"]') && !await page.$('nav a[href^="#/lab"]');
  evidence.checks.returnToSimple = { passed: simplePersisted, nativeWhileStopped: simpleWhileStopped, nativeAfterRestart: simpleAfter, stopIssuedAfterUiAckMs: simpleStopIssuedMs };
  await page.click('nav a[href="#/devices"]');
  await page.waitForSelector('input[aria-label="快速连接地址"]');
  await page.click('nav button[aria-haspopup="menu"]');
  const menu = await page.$eval('[role="menu"][aria-label="更多"]', el => { const r = el.getBoundingClientRect(); return { top: r.top, bottom: r.bottom, screenHeight: innerHeight }; });
  assert(menu.top >= 0 && menu.bottom <= menu.screenHeight, 'Mobile menu is offscreen');
  await page.click('[role="menuitem"]');
  await page.waitForSelector('section[role="dialog"][aria-label="更多工具"]');
  const tools = await page.$eval('section[role="dialog"][aria-label="更多工具"]', el => { const r = el.getBoundingClientRect(); return { left: r.left, right: r.right, top: r.top, bottom: r.bottom, screenWidth: innerWidth, screenHeight: innerHeight, links: [...el.querySelectorAll('a')].map(a => a.getAttribute('href')) }; });
  assert(tools.left >= 0 && tools.right <= tools.screenWidth && tools.top >= 0 && tools.bottom <= tools.screenHeight && tools.links.length === 5, 'Tools panel does not fit');
  evidence.checks.tools = { menu, ...tools, ...await checkpoint('tools') };
  await page.click('section[role="dialog"] a[href="#/files"]');
  await page.waitForSelector('select[aria-label="选择远端设备"]');
  const files = await layout(); assert(files.scrollWidth <= files.mainWidth + 1, 'File tool overflows');
  evidence.checks.fileToolEntry = { ...files, ...await checkpoint('files') };
  await page.click('nav a[href="#/devices"]');
  android('shell', 'settings', 'put', 'system', 'user_rotation', '1');
  await page.waitForFunction(() => innerWidth > innerHeight, { timeout: 30_000 });
  const landscape = await layout();
  assert(landscape.scrollWidth <= landscape.mainWidth + 1 && landscape.addressWidth > landscape.width / 2 && !landscape.hostPanel && landscape.safeAreaPassed, `Landscape layout/safe-area failed: ${JSON.stringify(landscape)}`);
  evidence.checks.landscape = { ...landscape, ...await checkpoint('landscape') };
  // Real native mobile commands must reject unsupported measurements. Fixed
  // placeholder numbers or a success receipt without frames cannot pass.
  const benchmarkRejections = await page.evaluate(async () => {
    const invoke = window.__TAURI_INTERNALS__.invoke;
    const profiles = await invoke('lab_list_profiles');
    const outcomes = [];
    for (const [command, args] of [
      ['lab_run_ab_bench', { profileA: profiles[0], profileB: profiles[1] ?? profiles[0] }],
      ['lab_benchmark_all_routes', { profiles: profiles.slice(0, 2) }],
      ['lab_start_sandbox', { onFrame: '__CHANNEL__:0' }],
    ]) {
      try { await invoke(command, args); outcomes.push({ command, rejected: false }); }
      catch (error) { outcomes.push({ command, rejected: true, message: String(error) }); }
    }
    return outcomes;
  });
  assert(benchmarkRejections.every(item => item.rejected && /尚未实现/.test(item.message)), 'Mobile returned a successful benchmark without measuring');
  await page.click('button[aria-label="切换到高级模式"]');
  await page.waitForSelector('button[aria-label="切换到简洁模式"][aria-busy="false"]');
  await page.evaluate(() => { location.hash = '#/lab'; });
  await page.waitForSelector('details');
  const guide = await page.evaluate(() => {
    const outer = [...document.querySelectorAll('details')].find(el => el.querySelector(':scope > summary')?.textContent === '连接方案：场景、来源与生效范围');
    if (!outer) return null;
    outer.open = true;
    const entries = [...outer.querySelectorAll('details')];
    const turn = entries.find(el => el.querySelector('summary')?.textContent === 'TURN / coturn');
    if (turn) { turn.open = true; turn.scrollIntoView({ block: 'center' }); }
    return { entries: entries.length, turnBoundary: turn?.textContent.includes('Allocate成功只说明TURN分配成功') ?? false };
  });
  assert(guide?.entries === 13 && guide.turnBoundary, 'Embedded APK does not contain the complete connection learning guide');
  evidence.checks.learning = { ...guide, benchmarkRejections, ...await checkpoint('learning') };
  await page.click('button[aria-label="切换到简洁模式"]');
  await page.waitForSelector('button[aria-label="切换到高级模式"][aria-busy="false"]');
  evidence.passed = modePersisted && simplePersisted;
  if (!evidence.passed) process.exitCode = 2;
  await writeFile(join(output, 'result.json'), JSON.stringify(evidence, null, 2)); console.log(JSON.stringify(evidence, null, 2));
} catch (error) {
  await writeFile(join(output, 'partial.json'), JSON.stringify(evidence, null, 2));
  await writeFile(join(output, 'error.txt'), String(error.stack ?? error)); console.error(error); process.exitCode = 1;
} finally {
  if (browser) await browser.disconnect().catch(() => undefined);
  for (const [name, value] of [['user_rotation', rotation], ['accelerometer_rotation', automatic]]) {
    try { if (value === 'null') android('shell', 'settings', 'delete', 'system', name); else android('shell', 'settings', 'put', 'system', name, value); } catch (error) { console.error(`Restore own emulator rotation: ${error.message}`); }
  }
  try { android('forward', '--remove', `tcp:${port}`); } catch (error) { console.error(`Owned CDP mapping cleanup: ${error.message}`); }
  clearInterval(keepAlive);
}
