export function controllerReadyForMeasurement(state, osState, expectedProcessId) {
  return state?.nativeVisible === true && state.nativeMinimized === false
    && state.documentVisibility === 'visible'
    && Number.isSafeInteger(expectedProcessId) && expectedProcessId > 0
    && osState?.expectedProcessId === expectedProcessId
    && osState.foregroundBelongsToController === true && osState.nonMinimizedVisibleWindowCount > 0;
}
