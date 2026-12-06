/** Exercise the exact Node relay source embedded by SSH Docker deployment.
 * Proves WebSocket forwarding and session cleanup, not TLS/Docker/QUIC accept.
 */
import assert from 'node:assert/strict';
import { spawn } from 'node:child_process';
import { createServer } from 'node:net';
import { createHash } from 'node:crypto';
import { fileURLToPath } from 'node:url';
const reservation = createServer(); await new Promise(resolve => reservation.listen(0, '127.0.0.1', resolve));
const port = reservation.address().port; await new Promise(resolve => reservation.close(resolve));
const child = spawn(process.execPath, [fileURLToPath(new URL('../switchboard/deploy/rd-relay/node/relay.mjs', import.meta.url)), String(port)], { windowsHide: true, stdio: 'ignore' });
const sockets = [];
const wait = ms => new Promise(resolve => setTimeout(resolve, ms));
async function eventually(fn) {
  const deadline = Date.now() + 10_000;
  while (Date.now() < deadline) { try { const value = await fn(); if (value) return value; } catch {} await wait(25); }
  throw new Error('Node relay probe timed out');
}
function connect(path) {
  const ws = new WebSocket(`ws://127.0.0.1:${port}${path}`); sockets.push(ws); ws.binaryType = 'arraybuffer';
  const messages = []; ws.addEventListener('message', event => messages.push(event.data));
  return { ws, messages };
}
const health = () => fetch(`http://127.0.0.1:${port}/healthz`).then(r => r.json());
try {
  assert.equal((await eventually(health)).edition, 'node');
  const tag = '0102030405060708';
  const agent = connect(`/agent?th=${tag}`); await eventually(() => agent.messages.length);
  assert.equal(JSON.parse(agent.messages.shift()).t, 'registered');
  const client = connect(`/c/${tag}`); await eventually(() => client.ws.readyState === WebSocket.OPEN);
  const verified = [];
  for (const size of [8, 125, 126, 65535, 65536, 1_000_000]) {
    const payload = Buffer.from(Array.from({ length: size }, (_, i) => i % 251));
    for (const [sender, receiver] of [[client, agent], [agent, client]]) {
      sender.ws.send(payload); await eventually(() => receiver.messages.length);
      assert.deepEqual(Buffer.from(receiver.messages.shift()), payload);
    }
    verified.push({ bytesEachDirection: size, sha256: createHash('sha256').update(payload).digest('hex') });
  }
  assert.equal((await health()).agents, 1);
  for (const ws of sockets) ws.close();
  await eventually(async () => (await health()).agents === 0);
  console.log(JSON.stringify({ ok: true, realWebSocketForwarding: true, bothDirections: true, verified, sessionsReclaimed: true,
    excluded: ['Docker engine', 'Caddy TLS certificate', 'real VPS firewall', 'QUIC session acceptance'] }, null, 2));
} finally { for (const ws of sockets) ws.close(); child.kill(); }
