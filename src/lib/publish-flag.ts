/**
 * Share to web is not ready yet: everything about it stays hidden unless a
 * build sets VITE_PUBLISH=1. While developing, and in the interface tests,
 * setting `window.__publishBeta = true` turns it on too (read each time, so it
 * needs no reload). A released build ignores that. The same rule as sync's
 * (sync/flag.ts).
 *
 * ThoughtCraft: published pages live on Thought Desk's server under a
 * Thought Desk account, so this stays off with the other cloud features.
 */
import { CLOUD_FEATURES } from './features';

export function publishAvailable(): boolean {
  if (!CLOUD_FEATURES) return false;
  if (import.meta.env.VITE_PUBLISH === '1') return true;
  return import.meta.env.DEV && (window as unknown as { __publishBeta?: boolean }).__publishBeta === true;
}
