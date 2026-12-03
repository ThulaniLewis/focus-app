// Every space has its own pastel (brief 5 Stage 2): stored on the space, changeable, and a new space
// takes the next one not in use. Nothing here knows her spaces: the home and shopping kinds start on
// rose and sage, everything else takes the next free pastel in order, so the colours follow her data.
import type { Colors } from '../theme/index';
import type { Space } from './types';

export const PASTELS = ['rose', 'sage', 'sky', 'butter', 'mint', 'peach', 'sand', 'lilac'] as const;
export type Pastel = (typeof PASTELS)[number];

/** Kinds with a natural colour of their own. */
const BY_KIND: Partial<Record<Space['kind'], Pastel>> = { home: 'rose', shopping: 'sage' };
/** The order the others take them in. */
const NEXT: Pastel[] = ['sky', 'butter', 'mint', 'peach', 'sand', 'lilac', 'rose', 'sage'];

export const isPastel = (v: unknown): v is Pastel => typeof v === 'string' && (PASTELS as readonly string[]).includes(v);

/** Phone-only and private spaces show as sunken rows with a lock, so they don't take a pastel. */
export const wantsPastel = (s: Pick<Space, 'kind' | 'privacy'>) => s.kind !== 'private' && s.privacy !== 'phone';

/** The next pastel no space is using (the first in order if all eight are taken). */
export function nextPastel(spaces: Pick<Space, 'color'>[], kind?: Space['kind']): Pastel {
  const used = new Set(spaces.map((s) => s.color).filter(isPastel));
  const own = kind ? BY_KIND[kind] : undefined;
  if (own && !used.has(own)) return own;
  return NEXT.find((p) => !used.has(p)) ?? NEXT[spaces.length % NEXT.length];
}

/** Give every space that wants one a pastel, keeping the ones already chosen. Pure. */
export function withPastels(spaces: Space[]): Space[] {
  if (spaces.every((s) => !wantsPastel(s) || isPastel(s.color))) return spaces;
  // Kinds with their own colour first, so home and shopping get theirs before the rest take them.
  const out = spaces.map((s) => (isPastel(s.color) ? s : { ...s, color: undefined }));
  for (const pass of [true, false])
    for (let i = 0; i < out.length; i++) {
      const s = out[i];
      if (!wantsPastel(s) || isPastel(s.color) || !!BY_KIND[s.kind] !== pass) continue;
      out[i] = { ...s, color: nextPastel(out, s.kind) };
    }
  return out;
}

/** The pastel and its ink for a space, from the theme. Spaces without one use sand. */
export function pastelOf(space: Pick<Space, 'color'> | undefined, c: Colors): { bg: string; ink: string } {
  const p: Pastel = isPastel(space?.color) ? space!.color! : 'sand';
  const cap = p.charAt(0).toUpperCase() + p.slice(1);
  return { bg: (c as any)[`space${cap}`], ink: (c as any)[`space${cap}Ink`] };
}
