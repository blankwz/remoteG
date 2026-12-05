import test from 'node:test';
import assert from 'node:assert/strict';
import { controllerReadyForMeasurement } from './latency-controller-state.mjs';
test('only observed visible, non-minimized, focused native windows qualify', () => {
  const ready = { nativeVisible: true, nativeMinimized: false, nativeFocused: true, documentVisibility: 'visible' };
  const os = { expectedProcessId: 100, foregroundBelongsToController: true, nonMinimizedVisibleWindowCount: 1 };
  assert.equal(controllerReadyForMeasurement(ready, os, 100), true);
  assert.equal(controllerReadyForMeasurement({ ...ready, nativeFocused: false }, os, 100), true);
  for (const patch of [{ nativeVisible: false }, { nativeMinimized: true },
    { documentVisibility: 'hidden' }, { nativeVisible: undefined }]) {
    assert.equal(controllerReadyForMeasurement({ ...ready, ...patch }, os, 100), false);
  }
  for (const patch of [{ expectedProcessId: 200 }, { foregroundBelongsToController: false },
    { nonMinimizedVisibleWindowCount: 0 }]) {
    assert.equal(controllerReadyForMeasurement(ready, { ...os, ...patch }, 100), false);
  }
  assert.equal(controllerReadyForMeasurement(null), false);
});
