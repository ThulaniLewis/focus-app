// Location trace (brief 5 Stage 0): every geofence event and background position, what Focus made of
// it, and when it didn't act, why. Phone only: its own AsyncStorage key, never synced, never on the
// tablet, never read aloud. No coordinates are kept, only which place matched and how far the nearest
// one was. It shows in the dev report so a missed arrival can be explained, not guessed at.
//
// The explaining is pure and tested; the storage at the bottom is a small serial queue, like geoStore.
import AsyncStorage from '@react-native-async-storage/async-storage';
import { distanceM, type Fix, type FenceEvent, type GeoData, type GeoLogEntry, HOLD_MS, MAX_ACCURACY_M, placeForFix, type PlaceNotice, type Source, STALE_MS } from './geo';
import { awayNow } from './grabLists';
import { does, typeInfo } from './placeTypes';

export type TraceWhy =
  /** The position was too vague to say anything. */
  | 'accuracy'
  /** Just outside the edge of the place she's at: no news either way. */
  | 'margin'
  /** A geofence exit for a place she wasn't at. */
  | 'fence-other'
  /** The very first look after setting up: sets where she is, no arrival. */
  | 'first-look'
  /** Same place as before (or still out). */
  | 'no-change'
  /** Not inside any saved place. */
  | 'no-place'
  /** A change seen but not held long enough yet. */
  | 'not-held'
  /** Found out too late to be worth a notification. */
  | 'stale'
  /** Arrived, but nothing is due at this place. */
  | 'nothing-here'
  /** A food shop, but the shopping list is empty. */
  | 'list-empty'
  /** The place does this, but it's switched off for this place. */
  | 'turned-off'
  /** Notifications are blocked, or the Focus channel is silent. */
  | 'notifications-blocked'
  /** Location tracking isn't running. */
  | 'tracking-off';

export const WHY_TEXT: Record<TraceWhy, string> = {
  accuracy: 'position too vague',
  margin: 'just outside the edge of the place, no news',
  'fence-other': "exit for a place she wasn't at",
  'first-look': 'first look, sets where she is',
  'no-change': 'no change',
  'no-place': 'not inside any saved place',
  'not-held': "change not held long enough",
  stale: 'found out too late to send',
  'nothing-here': 'nothing due at this place',
  'list-empty': 'shopping list empty',
  'turned-off': 'switched off for this place',
  'notifications-blocked': 'notifications blocked or silent',
  'tracking-off': 'tracking not running',
};

export type TraceEntry = {
  /** When it happened (the position's own time, or the event's). */
  at: string;
  src: Source | 'health' | 'test';
  fence?: 'enter' | 'exit';
  /** Accuracy in metres, for positions. */
  acc?: number | null;
  /** The place it matched: an id, null for none. Names are looked up when shown. */
  placeId?: string | null;
  /** The nearest place to a position, how far, and its circle. */
  near?: { placeId: string; m: number; radiusM: number };
  /** What Focus did, in plain words. Place ids in {curly braces} become names when shown. */
  did: string;
  why?: TraceWhy;
  detail?: string;
};

const ref = (id: string | null | undefined) => (id ? `{${id}}` : 'out');

/** The nearest saved place to a position, rounded to the metre. */
export function nearest(places: GeoData['places'], fix: Pick<Fix, 'lat' | 'lon'>): TraceEntry['near'] {
  let best: TraceEntry['near'];
  for (const p of places) {
    const m = Math.round(distanceM(p.lat, p.lon, fix.lat, fix.lon));
    if (!best || m < best.m) best = { placeId: p.id, m, radiusM: p.radiusM };
  }
  return best;
}

/** One observation, explained: what it matched and what moved, or why nothing did. Pure. */
export function traceObservation(before: GeoData, obs: Fix | FenceEvent, after: GeoData, events: GeoLogEntry[]): TraceEntry {
  const at = obs.at.toISOString();
  const was = before.presence.placeId;
  const base: TraceEntry =
    obs.source === 'geofence'
      ? { at, src: 'geofence', fence: obs.inside ? 'enter' : 'exit', placeId: obs.placeId, did: '' }
      : { at, src: obs.source, acc: obs.accuracyM == null ? null : Math.round(obs.accuracyM), near: nearest(before.places, obs), did: '' };

  if (obs.source !== 'geofence') {
    if (obs.accuracyM != null && obs.accuracyM > MAX_ACCURACY_M) return { ...base, placeId: undefined, did: 'Ignored', why: 'accuracy', detail: `±${Math.round(obs.accuracyM)} m, needs ${MAX_ACCURACY_M} m or better` };
    const seen = placeForFix(before.places, was, obs);
    base.placeId = seen ?? null;
    if (seen === undefined) return { ...base, did: `Still at ${ref(was)}`, why: 'margin' };
  } else if (!obs.inside && was !== obs.placeId && before.presence.pending?.placeId !== obs.placeId) {
    return { ...base, did: 'Ignored', why: 'fence-other' };
  }

  if (before.presence.since === null) return { ...base, did: `First look: ${ref(after.presence.placeId)}`, why: 'first-look' };
  if (events.length) {
    const did = events.map((e) => `${e.event === 'arrive' ? 'Arrived at' : 'Left'} ${ref(e.placeId)}`).join(', ');
    const held = Math.round((obs.at.getTime() - new Date(events[0].at).getTime()) / 1000);
    return { ...base, did, detail: held > 0 ? `first seen ${held}s earlier` : undefined };
  }
  const pending = after.presence.pending;
  if (pending) {
    const s = Math.round((obs.at.getTime() - new Date(pending.firstSeen).getTime()) / 1000);
    return { ...base, did: `Maybe ${pending.placeId ? `at ${ref(pending.placeId)}` : 'out'}, waiting`, why: 'not-held', detail: `seen for ${s}s of ${HOLD_MS / 1000}s` };
  }
  const flicker = before.presence.pending ? ", a change didn't hold" : '';
  if (!was && base.placeId === null) return { ...base, did: 'Still out', why: 'no-place', detail: flicker ? flicker.slice(2) : undefined };
  return { ...base, did: was ? `Still at ${ref(was)}` : 'Still out', why: 'no-change', detail: flicker ? flicker.slice(2) : undefined };
}

/** Which arrival or departure a notice belongs to: "arrive:<placeId>". Set by placeActions. */
export const eventKey = (e: Pick<GeoLogEntry, 'event' | 'placeId'>) => `${e.event}:${e.placeId}`;

/**
 * Each confirmed arrival or departure, and what it set off: the notices shown, or why there were none.
 * Pure. `shopping` is how many things were on the list when she arrived; notificationsOk is whether
 * Android will actually show them.
 */
export function traceActions(
  data: GeoData,
  events: GeoLogEntry[],
  notices: (PlaceNotice & { ev?: string })[],
  ctx: { shopping: number; notificationsOk: boolean; now: Date },
): TraceEntry[] {
  const out: TraceEntry[] = [];
  const away = awayNow(data.away) ? 'away mode is on' : undefined;
  for (const e of events) {
    const base: TraceEntry = { at: ctx.now.toISOString(), src: e.source, placeId: e.placeId, did: '' };
    const what = e.event === 'arrive' ? `Arrival at ${ref(e.placeId)}` : `Leaving ${ref(e.placeId)}`;
    if (ctx.now.getTime() - new Date(e.at).getTime() > STALE_MS) {
      out.push({ ...base, did: `${what}: nothing sent`, why: 'stale', detail: `seen ${Math.round((ctx.now.getTime() - new Date(e.at).getTime()) / 60000)} min after it happened` });
      continue;
    }
    const mine = notices.filter((n) => n.ev === eventKey(e));
    if (mine.length) {
      const shown = mine.map((n) => `"${n.title}"`).join(', ');
      out.push({ ...base, did: `${what}: ${ctx.notificationsOk ? 'showed' : 'tried to show'} ${shown}`, why: ctx.notificationsOk ? undefined : 'notifications-blocked', detail: away });
      continue;
    }
    const place = data.places.find((p) => p.id === e.placeId);
    let why: TraceWhy = 'nothing-here';
    if (place && e.event === 'arrive' && typeInfo(place.type).behaviours.includes('offer-shopping-list')) {
      why = !does(place, 'offer-shopping-list') ? 'turned-off' : ctx.shopping === 0 ? 'list-empty' : 'nothing-here';
    }
    out.push({ ...base, did: `${what}: nothing sent`, why, detail: away });
  }
  return out;
}

/** The phone's health as Focus opens. Logged only when it changes, so the trace isn't full of it. */
export function traceHealth(last: TraceEntry | undefined, h: { running: boolean; background: boolean; notificationsOk: boolean }, now: Date): TraceEntry | null {
  const bits: string[] = [];
  if (!h.background) bits.push('"Allow all the time" is off');
  else if (!h.running) bits.push('tracking not running');
  if (!h.notificationsOk) bits.push('notifications blocked or silent');
  const did = bits.length ? `Problem: ${bits.join(', ')}` : 'Tracking running, notifications on';
  if (last?.did === did) return null;
  return { at: now.toISOString(), src: 'health', did, why: !h.running || !h.background ? 'tracking-off' : !h.notificationsOk ? 'notifications-blocked' : undefined };
}

/** No background position for this long, while tracking says it's running: Android has put it to sleep. */
export const SLEEPING_MS = 30 * 60 * 1000;

export type LocHealth =
  | { ok: true }
  | { ok: false; problem: 'always-off' | 'stopped' | 'sleeping' | 'silent'; line: string; detail: string };

/** Is location actually working? For Today's "Location stopped. Fix" strip (brief 5 Stage 1). */
export function locationHealth(h: {
  /** Places on, on the phone, with at least one place. */
  wanted: boolean;
  background: boolean;
  running: boolean;
  notificationsOk: boolean;
  /** The last background position in the trace, if any. */
  lastFixAt: string | null;
  now: Date;
}): LocHealth {
  if (!h.wanted) return { ok: true };
  if (!h.background) return { ok: false, problem: 'always-off', line: 'Location stopped.', detail: '"Allow all the time" is off, so Focus can\'t notice where you are with the app closed.' };
  if (!h.running) return { ok: false, problem: 'stopped', line: 'Location stopped.', detail: "Focus's location tracking isn't running." };
  if (h.lastFixAt && h.now.getTime() - new Date(h.lastFixAt).getTime() > SLEEPING_MS) {
    const t = new Date(h.lastFixAt);
    return { ok: false, problem: 'sleeping', line: 'Location stopped.', detail: `No position since ${pad(t.getHours())}:${pad(t.getMinutes())}. The phone has probably put Focus to sleep.` };
  }
  if (!h.notificationsOk) return { ok: false, problem: 'silent', line: 'Place alerts are silent.', detail: 'Notifications for Focus are off or set to silent, so arrival cards would not show.' };
  return { ok: true };
}

/** The last real background position in the trace (not a rate switch or a look-up). */
export const lastBackgroundFix = (trace: TraceEntry[]): string | null => [...trace].reverse().find((t) => t.src === 'background' && t.acc !== undefined)?.at ?? null;

/** A gap in background positions longer than this is worth pointing out: tracking may have stopped. */
export const GAP_MS = 20 * 60 * 1000;

/** How a place shows in the report: its name, or only its type when private items are hidden. */
export type NameOf = (placeId: string) => string;

const pad = (n: number) => String(n).padStart(2, '0');
const stamp = (iso: string) => {
  const d = new Date(iso);
  return `${d.getFullYear()}-${pad(d.getMonth() + 1)}-${pad(d.getDate())} ${pad(d.getHours())}:${pad(d.getMinutes())}:${pad(d.getSeconds())}`;
};
const SRC: Record<TraceEntry['src'], string> = { geofence: 'geofence', background: 'background fix', 'app-open': 'fix as Focus opened', health: 'health', test: 'test button' };

/** The trace as report lines, oldest first, with gaps in background positions called out. */
export function traceLines(trace: TraceEntry[], nameOf: NameOf, since: Date): string[] {
  const names = (s: string) => s.replace(/\{([^}]+)\}/g, (_, id: string) => nameOf(id));
  const lines: string[] = [];
  let lastFix: string | null = null;
  for (const t of trace) {
    if (new Date(t.at).getTime() < since.getTime()) continue;
    if (t.src === 'background' && t.acc !== undefined) {
      if (lastFix && new Date(t.at).getTime() - new Date(lastFix).getTime() > GAP_MS)
        lines.push(`- ⚠ No background fixes from ${stamp(lastFix).slice(11, 16)} to ${stamp(t.at).slice(11, 16)}: tracking may have been paused`);
      lastFix = t.at;
    }
    const how = t.src === 'geofence' ? `geofence ${t.fence}${t.placeId ? ` ${nameOf(t.placeId)}` : ''}` : `${SRC[t.src]}${t.acc != null ? ` ±${t.acc} m` : ''}`;
    const near = t.near ? `, nearest ${nameOf(t.near.placeId)} ${t.near.m} m (circle ${t.near.radiusM} m)` : '';
    const why = t.why ? ` (${WHY_TEXT[t.why]}${t.detail ? `: ${t.detail}` : ''})` : t.detail ? ` (${t.detail})` : '';
    lines.push(`- ${stamp(t.at)} ${how}${near}. ${names(t.did)}${why}`);
  }
  return lines;
}

// ---------- Storage (phone only) ----------

export const TRACE_KEY = 'focus.places.trace.v1';
export const TRACE_MAX = 3000;
export const TRACE_KEEP_DAYS = 14;

/** Add entries, dropping the oldest past the cap or the keep window. Pure. */
export function appendTrace(trace: TraceEntry[], add: TraceEntry[], now: Date): TraceEntry[] {
  const cut = now.getTime() - TRACE_KEEP_DAYS * 86400000;
  const next = [...trace, ...add].filter((t) => new Date(t.at).getTime() >= cut);
  return next.length > TRACE_MAX ? next.slice(next.length - TRACE_MAX) : next;
}

let queue: Promise<unknown> = Promise.resolve();

export async function loadTrace(): Promise<TraceEntry[]> {
  try {
    const raw = JSON.parse((await AsyncStorage.getItem(TRACE_KEY)) ?? '[]');
    return Array.isArray(raw) ? raw.filter((t) => t && typeof t.at === 'string' && typeof t.did === 'string') : [];
  } catch {
    return [];
  }
}

/** Write entries to the trace, one write at a time. Never throws: the trace must never break tracking. */
export function recordTrace(add: (TraceEntry | null | undefined)[]): Promise<void> {
  const real = add.filter((t): t is TraceEntry => !!t);
  if (!real.length) return queue.then(() => {});
  const run = queue.then(async () => {
    const next = appendTrace(await loadTrace(), real, new Date());
    await AsyncStorage.setItem(TRACE_KEY, JSON.stringify(next));
  });
  queue = run.catch(() => {});
  return run.catch(() => {});
}

/** The last health line, so it's only logged when something changes. */
export async function lastHealth(): Promise<TraceEntry | undefined> {
  return [...(await loadTrace())].reverse().find((t) => t.src === 'health');
}
