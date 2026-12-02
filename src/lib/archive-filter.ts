/**
 * The Archives table's filter: its columns as properties the filter panel
 * can offer (Name, Type, Area, Archived on and Location), and a test of the
 * table's items against a filter tree, run the way a database view runs its
 * own. Nothing here is saved: the filter lasts while the app is open.
 */
import { filterRows, type Ctx, type Plain } from './db/query';
import { kindOf } from './db/schema';
import type { DbRow, FilterGroup, Property, SelectOption } from './types';

/** The columns a filter can name, by property id. */
export type ArchiveColumn = 'name' | 'type' | 'area' | 'archivedOn' | 'location';

/** What the filter reads of one item: its type and Area as option ids, the day it was archived as "YYYY-MM-DD". */
export interface ArchiveFacts {
  name: string;
  type: string;
  area: string | null;
  archivedOn: string | null;
  location: string;
}

/** The columns as properties: Name and Location text, Type and Area choices, Archived on a date. */
export function archiveProps(labels: Record<ArchiveColumn, string>, types: SelectOption[], areas: SelectOption[]): Property[] {
  const prop = (id: ArchiveColumn, type: Property['type'], options?: SelectOption[]): Property => ({ id, name: labels[id], type, config: options ? { options } : {}, sortKey: id });
  return [prop('name', 'text'), prop('type', 'select', types), prop('area', 'select', areas), prop('archivedOn', 'date'), prop('location', 'text')];
}

/** The items that pass the filter (all of them while it has no complete rule). */
export function filterArchived<T extends { id: string }>(items: T[], tree: FilterGroup, props: Property[], facts: (item: T) => ArchiveFacts, today: string): T[] {
  const known = new Map(items.map((i) => [i.id, facts(i)]));
  const value = (row: DbRow, p: Property) => known.get(row.id)?.[p.id as ArchiveColumn] ?? null;
  const name = (p: Property, key: unknown) => p.config.options?.find((o) => o.id === key)?.name ?? '';
  const ctx: Ctx = {
    get: (row, p): Plain => {
      const v = value(row, p);
      return p.id === 'archivedOn' ? (v ? { start: v } : null) : v;
    },
    text: (row, p) => (p.config.options ? name(p, value(row, p)) : String(value(row, p) ?? '')),
    kind: (p) => kindOf(p),
    rank: (p, key) => p.config.options?.findIndex((o) => o.id === key) ?? -1,
    groups: (p) => (p.config.options ?? []).map((o) => ({ key: o.id, label: o.name })),
    label: (p, key) => name(p, key),
    today,
  };
  const rows = items.map((i): DbRow => ({ id: i.id, dbId: '', sortKey: '', number: 0, cells: {} }));
  const keep = new Set(filterRows(rows, tree, new Map(props.map((p) => [p.id, p])), ctx).map((r) => r.id));
  return items.filter((i) => keep.has(i.id));
}
