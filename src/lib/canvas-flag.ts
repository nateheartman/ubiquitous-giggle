/**
 * ThoughtCraft ships Canvas: every built app has it (upstream keeps it behind
 * VITE_CANVAS=1). While developing, and in the interface tests, it stays off
 * unless `window.__canvasBeta = true` (read each time, so it needs no reload),
 * so the tests can see the app both with and without it. The same rule as
 * publish's (publish-flag.ts), which stays off.
 */
export function canvasAvailable(): boolean {
  if (import.meta.env.PROD || import.meta.env.VITE_CANVAS === '1') return true;
  return import.meta.env.DEV && (window as unknown as { __canvasBeta?: boolean }).__canvasBeta === true;
}
