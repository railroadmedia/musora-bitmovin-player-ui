// Flip to true locally when debugging end-screen animations/sound in Safari Web Inspector.
export const DEBUG_LOGGING = false;

export function debugLog(...args: unknown[]): void {
  if (DEBUG_LOGGING) {
    console.log(...args);
  }
}
