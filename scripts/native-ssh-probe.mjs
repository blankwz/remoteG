/** Owned native WebView2 -> real SSH/password helper -> loopback fixture.
 * Deliberately verifies installer failure propagation (fixture exit 73), NOT a
 * real Linux install. Also verifies native relay address/token persistence.
 * Prerequisites: cargo build -p rd-controller; Vite1420; isolated Paramiko venv.
 */
import { spawn } from 'node:child_process';
import { createWriteStream } from 'node:fs';
import { mkdir, mkdtemp, readFile, writeFile } from 'node:fs/promises';
import { createRequire } from 'node:module';
import { createServer } from 'node:net';
import { dirname, join, resolve } from 'node:path';
import { fileURLToPath } from 'node:url';
const root = resolve(dirname(fileURLToPath(import.meta.url)), '..');
if (process.platform !== 'win32') throw new Error('Owned WebView2 probe requires Windows');
const base = join(root, 'target/local-qa'); await mkdir(base, { recursive: true });
const output = await mkdtemp(join(base, 'native-ssh-')); console.log(JSON.stringify({ output }));
const children = []; const logs = []; let browser; let page; let fixturePid;
const wait = ms => new Promise(resolve => setTimeout(resolve, ms));
async function eventually(fn, timeout = 30_000) {
  const deadline = Date.now() + timeout; let error;
  while (Date.now() < deadline) { try { const value = await fn(); if (value) return value; } catch (e) { error = e; } await wait(150); }
  throw new Error(`Timed out: ${error?.message ?? 'not ready'}`);
}
function child(executable, args, name, env = {}) {
  const proc = spawn(executable, args, { cwd: root, env: { ...process.env, ...env }, windowsHide: true, stdio: ['ignore', 'pipe', 'pipe'] });
  proc.on('error', error => console.error(`${name}: ${error.message}`));
  const log = createWriteStream(join(output, `${name}.log`)); logs.push(log);
  proc.stdout.pipe(log, { end: false }); proc.stderr.pipe(log, { end: false }); children.push(proc); return proc;
}
try {
  await fetch('http://127.0.0.1:1420').then(r => { if (!r.ok) throw new Error('Vite not ready'); });
  const fixtureDir = join(output, 'fixture');
  const fixture = child(join(base, 'ssh-fixture-venv/Scripts/python.exe'), [join(root, 'scripts/ssh-fixture.py'), fixtureDir], 'fixture');
  const server = await eventually(async () => { if (fixture.exitCode !== null) throw new Error('Fixture exited'); return JSON.parse(await readFile(join(fixtureDir, 'server.json'), 'utf8')); });
  fixturePid = server.pid; // Windows venv python.exe can be a launcher process.
  const socket = createServer(); await new Promise(resolve => socket.listen(0, '127.0.0.1', resolve));
  const port = socket.address().port; await new Promise(resolve => socket.close(resolve));
  const config = join(output, 'controller-data'); await mkdir(join(config, 'app'), { recursive: true });
  await writeFile(join(config, 'app/agent.toml'), 'listen_port = 0\nlisten_addrs = ["127.0.0.1"]\nallow_lan = false\n[virtual_display]\nenabled = false\n');
  const controller = child(join(root, 'target/debug/rd-controller.exe'), [], 'controller', {
    RD_TEST_CONFIG_DIR: config, RD_TEST_SILENT_NOTIFY: '1', RD_VDISPLAY: '0',
    WEBVIEW2_USER_DATA_FOLDER: join(output, 'webview'), WEBVIEW2_ADDITIONAL_BROWSER_ARGUMENTS: `--remote-debugging-port=${port}`,
  });
  await eventually(async () => { if (controller.exitCode !== null) throw new Error('Controller exited'); return fetch(`http://127.0.0.1:${port}/json/version`).then(r => r.ok); });
  const require = createRequire(join(root, 'apps/rd-controller/package.json'));
  browser = await require('puppeteer-core').connect({ browserURL: `http://127.0.0.1:${port}`, protocolTimeout: 90_000 });
  page = await eventually(async () => (await browser.pages()).find(page => page.url().startsWith('http://127.0.0.1:1420')));
  await page.waitForFunction(() => Boolean(window.__TAURI_INTERNALS__));
  const result = await page.evaluate(async server => {
    const { call, isTauriRuntime } = await import('/src/api/bridge.ts');
    if (!isTauriRuntime()) throw new Error('Refusing mock evidence');
    const inspection = await call('inspect_ssh_host', { host: server.host, port: server.port });
    if (inspection.status !== 'new' || inspection.selected.publicKey !== server.publicKey) throw new Error('Unexpected host identity');
    const deployment = await call('deploy_relay_ssh', { req: { host: server.host, port: server.port, user: 'fixture', authMode: 'password', password: "fixture-only p@ss'汉字$42", keyPath: '', hostKey: inspection.selected, relayPort: 21118, mode: 'udp', domain: '' } });
    if (deployment.ok || !deployment.summary.includes('73') || !deployment.log.includes('deliberately did not execute')) throw new Error('Installer failure was not propagated');
    const keyed = await call('deploy_relay_ssh', { req: { host: server.host, port: server.port, user: 'fixture', authMode: 'key', keyPath: server.clientKeyPath, hostKey: inspection.selected, relayPort: 21118, mode: 'udp', domain: '' } });
    if (keyed.ok || !keyed.summary.includes('73')) throw new Error(`Native prepared-key route failed: ${keyed.summary}`);
    const expected = { relay: '127.0.0.1:21119', relaySecret: 'fixture-only-relay-token' };
    await call('set_relay_addr', expected);
    if (await call('get_relay_addr') !== expected.relay) throw new Error('Relay address not saved');
    return { nativeBridge: true, hostStatus: inspection.status, fingerprint: inspection.selected.fingerprint,
      installerExit73Propagated: true, nativePreparedKeyRoutePassed: true, deploymentLog: deployment.log, keyDeploymentLog: keyed.log, relayAddr: expected.relay,
      excluded: ['Linux installation', 'systemd/firewall', 'VPS/public-network acceptance', 'macOS/mobile'] };
  }, { ...server, clientKeyPath: join(fixtureDir, 'client.pem') });
  const configText = await readFile(join(config, 'app/agent.toml'), 'utf8');
  if (!configText.includes('relay_secret = "fixture-only-relay-token"')) throw new Error('Relay token not persisted');
  if (configText.includes('fixture-only p@ss')) throw new Error('SSH password persisted');
  const events = (await readFile(join(fixtureDir, 'events.jsonl'), 'utf8')).trim().split(/\r?\n/).map(line => JSON.parse(line));
  if (!events.some(event => event.kind === 'upload' && event.type === 'installer' && event.bytes > 10000)) throw new Error('Installer not streamed over SSH');
  if (!events.some(event => event.kind === 'key-auth' && event.accepted)) throw new Error('Native key route did not authenticate');
  await page.evaluate(async () => { const { call } = await import('/src/api/bridge.ts'); await call('set_relay_addr', { relay: '127.0.0.1:21119' }); });
  if (!(await readFile(join(config, 'app/agent.toml'), 'utf8')).includes('relay_secret = "fixture-only-relay-token"')) throw new Error('Same-address edit removed token');
  await page.evaluate(async () => { const { call } = await import('/src/api/bridge.ts'); await call('set_relay_addr', { relay: '127.0.0.1:21120' }); });
  if ((await readFile(join(config, 'app/agent.toml'), 'utf8')).includes('relay_secret')) throw new Error('Credential followed another relay');
  result.sameAddressPreservesToken = true; result.differentAddressClearsToken = true;
  result.fixtureEvents = events; result.relayTokenPersisted = true; result.sshPasswordNotPersisted = true;
  await writeFile(join(output, 'result.json'), JSON.stringify(result, null, 2));
  console.log(JSON.stringify(result, null, 2));
} catch (error) {
  await writeFile(join(output, 'error.txt'), error.stack ?? String(error)); console.error(error); process.exitCode = 1;
} finally {
  if (page) await page.evaluate(() => window.__TAURI_INTERNALS__.invoke('quit_app')).catch(() => {});
  if (browser) await browser.disconnect().catch(() => {});
  if (fixturePid) { try { process.kill(fixturePid); } catch {} }
  for (const proc of children.reverse()) if (proc.exitCode === null) proc.kill();
  for (const log of logs) log.end();
}
