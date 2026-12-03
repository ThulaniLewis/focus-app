// Fast or low power positions (brief 5 Stage 1). Plain logic, tested.
//
// Low power (every 5 minutes, Wi-Fi and cell) is fine at home and once she's settled somewhere. But
// arriving somewhere is only noticed on the next position, so a quick shop can be over before Focus
// believes she's there. So: leaving a place (home included) switches to a position every minute at high
// accuracy, until she's stood still for 10 minutes, gets home, or 3 hours have passed. Moving off again
// from somewhere she'd settled switches it back on.
import { distanceM, type Fix, type GeoLogEntry, type GeoPlace, type TrackState } from './geo';

export const FAST_EVERY_MS = 60 * 1000;
export const SLOW_EVERY_MS = 5 * 60 * 1000;
/** Still this long, within SETTLE_M, counts as settled somewhere. */
export const SETTLE_MS = 10 * 60 * 1000;
export const SETTLE_M = 75;
/** Settled, then this far away: moving again. */
export const MOVING_M = 400;
/** Fast mode never runs longer than this in one go, so a missed "settled" can't drain the battery. */
export const FAST_MAX_MS = 3 * 60 * 60 * 1000;
/** Positions vaguer than this don't move the anchor. */
const ANCHOR_ACC_M = 100;

export type TrackChange = { to: 'fast' | 'slow'; why: string };

/**
 * The next tracking mode after an observation. `events` are the arrivals and departures it confirmed,
 * `here` where she is now (a place id, or null for out). Returns the new state, and a change when the
 * mode flips (the caller then asks Android for the new rate).
 */
export function nextTrack(
  track: TrackState | undefined,
  input: { events: GeoLogEntry[]; fix?: Pick<Fix, 'lat' | 'lon' | 'at' | 'accuracyM'>; here: string | null; places: Pick<GeoPlace, 'id' | 'type' | 'name'>[] },
  now: Date,
): { track: TrackState; change?: TrackChange } {
  const iso = now.toISOString();
  const cur: TrackState = track ?? { mode: 'slow', since: iso, why: 'start' };
  const isHome = (id: string | null) => !!id && input.places.some((p) => p.id === id && p.type === 'home');
  const flip = (to: 'fast' | 'slow', why: string, anchor?: TrackState['anchor']): { track: TrackState; change?: TrackChange } =>
    cur.mode === to ? { track: { ...cur, ...(anchor ? { anchor } : {}) } } : { track: { mode: to, since: iso, why, ...(anchor ? { anchor } : {}) }, change: { to, why } };

  if (input.events.some((e) => e.event === 'arrive' && isHome(e.placeId))) return flip('slow', 'home');
  const left = input.events.find((e) => e.event === 'leave');
  if (left && !input.events.some((e) => e.event === 'arrive' && isHome(e.placeId))) {
    // Leaving: fast from now, and forget where she was settled.
    const r = flip('fast', `left ${left.placeId}`);
    const { anchor: _drop, ...rest } = r.track;
    return { ...r, track: rest };
  }
  if (isHome(input.here)) return flip('slow', 'home');

  const fix = input.fix;
  const sharp = !!fix && (fix.accuracyM == null || fix.accuracyM <= ANCHOR_ACC_M);
  if (cur.mode === 'fast') {
    if (now.getTime() - new Date(cur.since).getTime() >= FAST_MAX_MS) return flip('slow', 'fast for 3 hours');
    if (!fix || !sharp) return { track: cur };
    const a = cur.anchor;
    if (a && distanceM(a.lat, a.lon, fix.lat, fix.lon) <= SETTLE_M) {
      if (fix.at.getTime() - new Date(a.since).getTime() >= SETTLE_MS) return flip('slow', 'settled');
      return { track: cur };
    }
    return { track: { ...cur, anchor: { lat: fix.lat, lon: fix.lon, since: fix.at.toISOString() } } };
  }

  // Low power, out: remember where she's settled; moving well away switches fast mode back on.
  if (!fix || !sharp) return { track: cur };
  const a = cur.anchor;
  if (!a) return { track: { ...cur, anchor: { lat: fix.lat, lon: fix.lon, since: fix.at.toISOString() } } };
  if (distanceM(a.lat, a.lon, fix.lat, fix.lon) > MOVING_M) return flip('fast', 'moving again');
  return { track: cur };
}

/** Plain words for the trace. A place shows as {id}, which the report turns into its name. */
export function trackLine(c: TrackChange): string {
  const why = c.why.startsWith('left ') ? `left {${c.why.slice(5)}}` : c.why;
  return c.to === 'fast' ? `Fast positions on (every minute, high accuracy): ${why}` : `Back to low power (every 5 minutes): ${why}`;
}
