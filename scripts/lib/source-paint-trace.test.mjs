import assert from 'node:assert/strict';
import test from 'node:test';
import { summarizeSourcePaint } from './source-paint-trace.mjs';

const record = (sourceUnixMs, sourceFrame) => ({ sourceUnixMs, sourceFrame,
  sceneUs: 50, markerToBlitUs: 2, bitBltUs: 3, markerToEndPaintUs: 8, paintUs: 60 });

test('reordered records match timestamp and frame, including wrapped frame numbers', () => {
  const result = summarizeSourcePaint([record(2000, 0), record(1000, 65535)],
    [{ sourceUnixMs: 1000, sourceFrame: 65535 }, { sourceUnixMs: 2000, sourceFrame: 0 }]);
  assert.equal(result.complete, true); assert.equal(result.matched, 2);
  assert.equal(result.summaryUs.presentApiUs.p95, 3);
  assert.equal(result.sourceCadence.frameAdvanceHz, 1);
  assert.equal(result.sourceCadence.paintApiHz, 1);
});
test('whole-window submission has its own API name; legacy BitBlt traces still normalize', () => {
  const layered = { sourceUnixMs: 1000, sourceFrame: 1, sceneUs: 50, paintUs: 60,
    markerToPresentUs: 2, presentApiUs: 3, markerToPaintEndUs: 8, presentationApi: 'UpdateLayeredWindow' };
  const result = summarizeSourcePaint([layered], [{ sourceUnixMs: 1000, sourceFrame: 1 }]);
  assert.equal(result.complete, true); assert.deepEqual(result.presentationApis, ['UpdateLayeredWindow']);
  assert.equal(result.summaryUs.presentApiUs.p95, 3);
  assert.equal(summarizeSourcePaint([{ ...layered, presentApiUs: -1, bitBltUs: 3 }],
    [{ sourceUnixMs: 1000, sourceFrame: 1 }]).complete, false);
});
test('same frame at a different timestamp cannot supply missing paint evidence', () => {
  const result = summarizeSourcePaint([record(2000, 1)], [{ sourceUnixMs: 1000, sourceFrame: 1 }]);
  assert.equal(result.complete, false); assert.equal(result.unmatched, 1);
  assert.equal(result.summaryUs.paintUs.p95, null);
});

test('DXGI submission keeps CPU timing boundaries and rejects unknown APIs', () => {
  const gpu = { sourceUnixMs: 1000, sourceFrame: 7, sceneUs: 50, paintUs: 60,
    markerToPresentUs: 2, presentApiUs: 3, markerToPaintEndUs: 8, presentationApi: 'DXGI Present(0)' };
  const sample = [{ sourceUnixMs: 1000, sourceFrame: 7 }];
  const result = summarizeSourcePaint([gpu], sample);
  assert.equal(result.complete, true);
  assert.deepEqual(result.presentationApis, ['DXGI Present(0)']);
  const synchronized=summarizeSourcePaint([{...gpu,presentationApi:'DXGI Present(1)'}],sample);
  assert.equal(synchronized.complete,true);assert.deepEqual(synchronized.presentationApis,['DXGI Present(1)']);
  assert.equal(result.summaryUs.presentApiUs.p95, 3);
  assert.equal(summarizeSourcePaint([{...gpu,presentationApi:'unknown'}],sample).complete,false);
});
test('ambiguous records, malformed intervals and dropped or unparsed input fail completeness', () => {
  const sample = [{ sourceUnixMs: 1000, sourceFrame: 1 }];
  assert.equal(summarizeSourcePaint([record(1000, 1), record(1000, 1)], sample).ambiguous, 1);
  for (const patch of [{ paintUs: -1 }, { paintUs: 1 }, { markerToEndPaintUs: 0 }, { bitBltUs: Infinity },
    { markerToBlitUs: 100, markerToEndPaintUs: 108, paintUs: 120 }, { markerToEndPaintUs: 100 },
    { sourceFrame: 65536 }, { sourceUnixMs: '1000' }]) {
    const result = summarizeSourcePaint([{ ...record(1000, 1), ...patch }], sample);
    assert.equal(result.complete, false); assert.equal(result.invalid, 1);
  }
  for (const counts of [{ parseErrors: 1 }, { dropped: 1 }]) {
    assert.equal(summarizeSourcePaint([record(1000, 1)], sample, counts).complete, false);
  }
  assert.equal(summarizeSourcePaint([], []).complete, false);
  assert.equal(summarizeSourcePaint([record(1000, 1)], [...sample, ...sample]).complete, false);
});
