/**
 * The side peek's rules, kept apart from Svelte so they can be tested:
 * what a click on a database row does, the order the peek steps through
 * rows in, and how wide the panel may be.
 */

export type RowAction = 'tab' | 'split' | 'page' | 'peek';

/** Where a row opens: modifiers first (a tab wins over split), then the view's setting (unset: peek). */
export function rowAction(mods: { shift: boolean; mod: boolean; alt: boolean }, openIn: 'peek' | 'page' | undefined): RowAction {
  if (mods.shift || mods.mod) return 'tab';
  if (mods.alt) return 'split';
  return openIn === 'page' ? 'page' : 'peek';
}

/** The row ids in the order a view shows them, leaving out collapsed groups. */
export function rowOrder(
  result: { rows: { id: string }[]; groups: { key: string; rows: { id: string }[] }[] | null },
  collapsed: string[] | undefined,
): string[] {
  if (!result.groups) return result.rows.map((r) => r.id);
  const hidden = new Set(collapsed ?? []);
  return result.groups.filter((g) => !hidden.has(g.key)).flatMap((g) => g.rows.map((r) => r.id));
}

/** The row before or after `id`, or null at either end. A row no longer shown steps to the first. */
export function stepIn(order: string[], id: string, dir: -1 | 1): string | null {
  const at = order.indexOf(id);
  if (at < 0) return dir === 1 ? (order[0] ?? null) : null;
  return order[at + dir] ?? null;
}

export const PEEK_MIN = 380;
export const PEEK_MAX_SHARE = 0.7;

/** Keeps the peek between 380px and 70% of the page area (never under 380). */
export function clampPeekWidth(px: number, areaWidth: number): number {
  return Math.min(Math.max(PEEK_MIN, areaWidth * PEEK_MAX_SHARE), Math.max(PEEK_MIN, px));
}
