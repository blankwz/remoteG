import test from 'node:test';
import assert from 'node:assert/strict';
import { parseSourceOptions, sourceExtentValid, parseOpticalReadback } from './latency-source-options.mjs';
test('optical ROI is explicit and does not silently replace the main-canvas baseline', () => {
  assert.equal(parseOpticalReadback([]), 'main');
  assert.equal(parseOpticalReadback(['--optical-readback','roi']), 'roi');
  assert.equal(parseOpticalReadback(['--optical-readback','roi-gpu']), 'roi-gpu');
  assert.equal(parseOpticalReadback(['--optical-readback','off']), 'off');
  for (const args of [['--optical-readback'], ['--optical-readback','unknown'],
    ['--optical-readback','off','--gate'], ['--optical-readback','off','--trace-source'],
    ['--optical-readback','main','--optical-readback','roi']]) assert.throws(() => parseOpticalReadback(args));
});
test('legacy defaults remain explicit; cached 4K/144 is only a request', () => {
  assert.deepEqual(parseSourceOptions([]), { mode: 'gdi', fps: 60, size: '800x600', width: 800, height: 600 });
  assert.deepEqual(parseSourceOptions(['--source-mode','cached','--source-fps','144','--source-size','3840x2160']),
    { mode: 'cached', fps: 144, size: '3840x2160', width: 3840, height: 2160 });
});
test('all four decoded corners must contain distinct extent sentinels', () => {
  const samples = [[8,8],[3832,8],[8,2152],[3832,2152]].map(([x,y]) => ({ x,y,rgb:[250,0,250] }));
  assert.equal(sourceExtentValid(samples,3840,2160),true);
  assert.equal(sourceExtentValid(samples.slice(0,3),3840,2160),false);
  assert.equal(sourceExtentValid(samples.map((s,i)=>i===3?{...s,rgb:[255,255,255]}:s),3840,2160),false);
  assert.equal(sourceExtentValid([samples[0],samples[0],samples[0],samples[0]],3840,2160),false);
});
test('rejects impossible cadence, missing/duplicate options and dimensions that cannot contain the marker', () => {
  for (const args of [ ['--source-fps','144'], ['--source-mode','cached','--source-fps','0'],
    ['--source-mode','cached','--source-fps','144.5'], ['--source-size','800x0'],
    ['--source-size','800x600junk'], ['--source-mode'], ['--source-mode','--trace-source'],
    ['--source-mode','cached','--source-mode','gdi'], ['--source-mode','unknown'] ]) {
    assert.throws(() => parseSourceOptions(args), undefined, JSON.stringify(args));
  }
});
