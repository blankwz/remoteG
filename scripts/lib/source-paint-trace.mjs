const fields = ['sceneUs', 'markerToPresentUs', 'presentApiUs', 'markerToPaintEndUs', 'paintUs'];
const key = record => `${record.sourceUnixMs}:${record.sourceFrame}`;
function normalize(record) {
  if (!record || typeof record !== 'object') return null;
  return { ...record, presentationApi: record.presentationApi ?? 'BitBlt',
    markerToPresentUs: Object.hasOwn(record, 'markerToPresentUs') ? record.markerToPresentUs : record.markerToBlitUs,
    presentApiUs: Object.hasOwn(record, 'presentApiUs') ? record.presentApiUs : record.bitBltUs,
    markerToPaintEndUs: Object.hasOwn(record, 'markerToPaintEndUs') ? record.markerToPaintEndUs : record.markerToEndPaintUs };
}
function validNormalized(record) {
  return record && Number.isSafeInteger(record.sourceUnixMs) && record.sourceUnixMs > 0
    && ['BitBlt', 'UpdateLayeredWindow', 'DXGI Present(0)', 'DXGI Present(1)'].includes(record.presentationApi)
    && Number.isInteger(record.sourceFrame) && record.sourceFrame >= 0 && record.sourceFrame <= 65535
    && fields.every(field => Number.isSafeInteger(record[field]) && record[field] >= 0)
    && record.sceneUs + 2 >= record.markerToPresentUs
    && record.paintUs + 2 >= record.markerToPaintEndUs
    && record.paintUs + 2 >= record.sceneUs + record.presentApiUs
    && record.markerToPaintEndUs + 2 >= record.markerToPresentUs + record.presentApiUs;
}

/** Join by BOTH visible marker timestamp and 16-bit frame, never arrival order.
 * CPU GDI/DXGI API timings do not measure GPU completion or DWM presentation.
 */
export function summarizeSourcePaint(records, opticalSamples, { parseErrors = 0, dropped = 0 } = {}) {
  const byMarker = new Map(); let invalid = 0;
  for (const raw of records) {
    const record = normalize(raw);
    if (!validNormalized(record)) { invalid++; continue; }
    const id = key(record); const bucket = byMarker.get(id) ?? [];
    bucket.push(record); byMarker.set(id, bucket);
  }
  const matched = []; const seenOptical = new Set(); let unmatched = 0; let ambiguous = 0;
  for (const sample of opticalSamples) {
    const id = key(sample);
    if (seenOptical.has(id)) { ambiguous++; continue; }
    seenOptical.add(id);
    const bucket = byMarker.get(id);
    if (!bucket?.length) { unmatched++; continue; }
    if (bucket.length !== 1) { ambiguous++; continue; }
    matched.push(bucket[0]);
  }
  const summaryUs = Object.fromEntries(fields.map(field => {
    const values = matched.map(record => record[field]).sort((a, b) => a - b);
    const at = p => values.length ? values[Math.round((values.length - 1) * p)] : null;
    return [field, { samples: values.length, p50: at(.5), p95: at(.95), p99: at(.99) }];
  }));
  const ordered = records.map(normalize).filter(validNormalized).sort((a, b) => a.sourceUnixMs - b.sourceUnixMs);
  const spanMs = ordered.length > 1 ? ordered.at(-1).sourceUnixMs - ordered[0].sourceUnixMs : 0;
  let advances = 0;
  for (let i = 1; i < ordered.length; i++) advances += (ordered[i].sourceFrame - ordered[i - 1].sourceFrame + 65536) % 65536;
  return {
    scope: 'source CPU paint APIs; no GPU completion, DWM presentation or scan-out measurement',
    schemaVersion: 2, presentationApis: [...new Set(matched.map(record => record.presentationApi))],
    complete: opticalSamples.length > 0 && matched.length === opticalSamples.length
      && invalid === 0 && parseErrors === 0 && dropped === 0,
    recorded: records.length, matched: matched.length, unmatched, ambiguous, invalid, parseErrors, dropped,
    sourceCadence: { samples: ordered.length, spanMs,
      paintApiHz: spanMs > 0 ? (ordered.length - 1) * 1000 / spanMs : null,
      frameAdvanceHz: spanMs > 0 ? advances * 1000 / spanMs : null,
      interpretation: 'CPU paint calls and source frame advances; neither is physical display refresh' },
    summaryUs, records,
  };
}
