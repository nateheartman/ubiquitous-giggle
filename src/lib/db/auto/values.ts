/** Starting values for the automation builder's pickers. */

import { options } from '../schema';
import { builtins } from '../../builtins.svelte';
import { LIST_TYPES } from '../automation';
import type { ActionValue, Property } from '../../types';

/** A sensible first value for a property an action will set. */
export function firstValue(p: Property | undefined, triggerDb: string | null): ActionValue {
  if (!p) return { mode: 'clear' };
  switch (p.type) {
    case 'checkbox':
      return { mode: 'value', value: true };
    case 'date':
      return { mode: 'today' };
    case 'number':
      return { mode: 'add', by: 1 };
    case 'select':
    case 'status': {
      const o = p.type === 'status' ? (options(p).find((x) => x.group === 'done') ?? options(p)[0]) : options(p)[0];
      return o ? { mode: 'value', value: o.id } : { mode: 'clear' };
    }
    case 'area':
      return builtins.liveAreas()[0] ? { mode: 'value', value: builtins.liveAreas()[0].id } : { mode: 'clear' };
  }
  if (p.type === 'relation') return { mode: 'include', ids: triggerDb && p.config.database === triggerDb ? ['@trigger'] : [] };
  if (LIST_TYPES.has(p.type)) return { mode: 'include', ids: p.type === 'multiSelect' && options(p)[0] ? [options(p)[0].id] : [] };
  return { mode: 'text', text: '' };
}
