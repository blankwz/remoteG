const fields = ['sceneUs', 'markerToBlitUs', 'bitBltUs', 'markerToEndPaintUs', 'paintUs'];
const key = record => `${record.sourceUnixMs}:${record.sourceFrame}`;
function valid(record) {
  return record && Number.isSafeInteger(record.sourceUnixMs) && record.sourceUnixMs > 0
    && Number.isInteger(record.sourceFrame) && record.sourceFrame >= 0 && record.sourceFrame <= 65535
    && fields.every(field => Number.isSafeInteger(record[field]) && record[field] >= 0)
    && record.sceneUs + 2 >= record.markerToBlitUs
    && record.paintUs + 2 >= record.markerToEndPaintUs
    && record.paintUs + 2 >= record.sceneUs + record.bitBltUs
    && record.markerToEndPaintUs + 2 >= record.markerToBlitUs + record.bitBltUs;
}

/** Join by BOTH visible marker timestamp and 16-bit frame, never arrival order.
 * CPU GDI API timings do not measure GPU completion or DWM presentation.
 */
export function summarizeSourcePaint(records, opticalSamples, { parseErrors = 0, dropped = 0 } = {}) {
  const byMarker = new Map(); let invalid = 0;
  for (const record of records) {
    if (!valid(record)) { invalid++; continue; }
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
  return {
    scope: 'source CPU paint APIs; no GPU completion, DWM presentation or scan-out measurement',
    complete: opticalSamples.length > 0 && matched.length === opticalSamples.length
      && invalid === 0 && parseErrors === 0 && dropped === 0,
    recorded: records.length, matched: matched.length, unmatched, ambiguous, invalid, parseErrors, dropped,
    summaryUs, records,
  };
}
