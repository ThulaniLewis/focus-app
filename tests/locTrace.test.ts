// The location trace (brief 5 Stage 0): every position and geofence event explained, and why Focus
// didn't act when it didn't. Made-up places only.
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { EMPTY_GEO, type FenceEvent, type Fix, type GeoData, type GeoPlace, observe, placeActions } from '../src/lib/geo';
import { appendTrace, GAP_MS, TRACE_KEEP_DAYS, TRACE_MAX, type TraceEntry, traceActions, traceHealth, traceLines, traceObservation } from '../src/lib/locTrace';
import { buildReport } from '../src/lib/devlog';
import { DEFAULT_SETTINGS, DEFAULT_SPACES, type State } from '../src/lib/types';

const HOME: GeoPlace = { id: 'home', name: 'Home', type: 'home', lat: 51.43, lon: -0.05, radiusM: 175 };
const SHOP: GeoPlace = { id: 'shop', name: 'The corner shop', type: 'food-shop', lat: 51.4354, lon: -0.05, radiusM: 120 };
const north = (m: number) => ({ lat: HOME.lat + m / 111195, lon: HOME.lon });
const at = (hm: string) => new Date(`2026-12-02T${hm}:00`);
const fix = (hm: string, m: number, accuracyM = 80): Fix => ({ at: at(hm), ...north(m), accuracyM, source: 'background' });
const AT_HOME: GeoData = { ...EMPTY_GEO, places: [HOME, SHOP], presence: { placeId: 'home', since: at('08:00').toISOString(), pending: null } };
const OUT: GeoData = { ...AT_HOME, presence: { placeId: null, since: at('09:00').toISOString(), pending: null } };

function step(d: GeoData, o: Fix | FenceEvent) {
  const r = observe(d, o);
  return { data: r.data, events: r.events, t: traceObservation(d, o, r.data, r.events) };
}

test('a vague position is ignored, and says so', () => {
  const s = step(OUT, fix('10:00', 600, 400));
  assert.equal(s.t.why, 'accuracy');
  assert.equal(s.t.acc, 400);
});

test('out and not inside any place: says how far the nearest place is', () => {
  const s = step(OUT, fix('10:00', 400));
  assert.equal(s.t.why, 'no-place');
  assert.equal(s.t.near?.placeId, 'shop');
  assert.ok(s.t.near!.m > 150 && s.t.near!.m < 250, `nearest ${s.t.near?.m} m`);
  assert.equal(s.t.near?.radiusM, 120);
});

test('inside the shop but not held 2 minutes yet: waiting, with how long so far', () => {
  const a = step(OUT, fix('10:00', 600));
  assert.equal(a.t.why, 'not-held');
  assert.equal(a.t.placeId, 'shop');
  assert.match(a.t.detail!, /seen for 0s of 120s/);
  const b = step(a.data, fix('10:01', 600));
  assert.match(b.t.detail!, /seen for 60s of 120s/);
  const c = step(b.data, fix('10:02', 600));
  assert.equal(c.t.why, undefined);
  assert.equal(c.t.did, 'Arrived at {shop}');
});

test('a quick shop missed: in, then out before it held, shows as a change that did not hold', () => {
  const a = step(OUT, fix('10:00', 600));
  const b = step(a.data, fix('10:01', 300));
  assert.equal(b.t.why, 'no-place');
  assert.match(b.t.detail!, /didn't hold/);
});

test('a geofence exit for a place she was not at is ignored, with the reason', () => {
  const s = step(AT_HOME, { at: at('10:00'), source: 'geofence', placeId: 'shop', inside: false });
  assert.equal(s.t.why, 'fence-other');
  assert.equal(s.t.fence, 'exit');
});

test('arrival actions: the notice shown, or why there was none', () => {
  const arrive = step(step(OUT, fix('10:00', 600)).data, fix('10:02', 600));
  const now = at('10:02');
  const withList = placeActions(arrive.data, arrive.events, ['milk'], now);
  const shown = traceActions(withList.data, arrive.events, withList.notices, { shopping: 1, notificationsOk: true, now });
  assert.match(shown[0].did, /showed "Do you want to see your shopping list\?"/);
  assert.equal(shown[0].why, undefined);

  const empty = placeActions(arrive.data, arrive.events, [], now);
  assert.equal(traceActions(empty.data, arrive.events, empty.notices, { shopping: 0, notificationsOk: true, now })[0].why, 'list-empty');

  const blocked = traceActions(withList.data, arrive.events, withList.notices, { shopping: 1, notificationsOk: false, now });
  assert.equal(blocked[0].why, 'notifications-blocked');

  const off = { ...arrive.data, places: [HOME, { ...SHOP, off: ['offer-shopping-list' as const] }] };
  const r = placeActions(off, arrive.events, ['milk'], now);
  assert.equal(traceActions(r.data, arrive.events, r.notices, { shopping: 1, notificationsOk: true, now })[0].why, 'turned-off');

  const late = at('10:40');
  const l = placeActions(arrive.data, arrive.events, ['milk'], late);
  assert.equal(traceActions(l.data, arrive.events, l.notices, { shopping: 1, notificationsOk: true, now: late })[0].why, 'stale');
});

test('leaving home and arriving at the shop at once: each notice is put against the right event', () => {
  const ev = [
    { at: at('10:00').toISOString(), placeId: 'home', placeName: 'Home', event: 'leave' as const, source: 'background' as const },
    { at: at('10:00').toISOString(), placeId: 'shop', placeName: 'x', event: 'arrive' as const, source: 'background' as const },
  ];
  const r = placeActions(AT_HOME, ev, ['milk'], at('10:01'));
  const t = traceActions(r.data, ev, r.notices, { shopping: 1, notificationsOk: true, now: at('10:01') });
  assert.equal(t[0].why, 'nothing-here');
  assert.match(t[1].did, /showed/);
});

test('health is logged only when it changes', () => {
  const ok = traceHealth(undefined, { running: true, background: true, notificationsOk: true }, at('09:00'))!;
  assert.equal(ok.why, undefined);
  assert.equal(traceHealth(ok, { running: true, background: true, notificationsOk: true }, at('10:00')), null);
  const off = traceHealth(ok, { running: false, background: false, notificationsOk: true }, at('11:00'))!;
  assert.equal(off.why, 'tracking-off');
  assert.match(off.did, /Allow all the time/);
});

test('report lines: names or types, and gaps in background positions are called out', () => {
  const trace: TraceEntry[] = [
    { at: at('09:00').toISOString(), src: 'background', acc: 30, placeId: null, near: { placeId: 'shop', m: 200, radiusM: 120 }, did: 'Still out', why: 'no-place' },
    { at: at('09:05').toISOString(), src: 'background', acc: 30, placeId: 'shop', did: 'Arrived at {shop}' },
    { at: new Date(at('09:05').getTime() + GAP_MS + 60000).toISOString(), src: 'background', acc: 30, placeId: 'shop', did: 'Still at {shop}', why: 'no-change' },
  ];
  const named = traceLines(trace, (id) => (id === 'shop' ? 'The corner shop' : id), at('00:00'));
  assert.match(named[0], /nearest The corner shop 200 m \(circle 120 m\)\. Still out \(not inside any saved place\)/);
  assert.match(named[1], /Arrived at The corner shop/);
  assert.match(named[2], /No background fixes from 09:05 to 09:26/);
  const typed = traceLines(trace, () => 'food shop', at('00:00'));
  assert.ok(!typed.join('\n').includes('corner'));
});

test('the trace keeps 14 days and a few thousand entries at most', () => {
  const old: TraceEntry = { at: new Date(at('09:00').getTime() - (TRACE_KEEP_DAYS + 1) * 86400000).toISOString(), src: 'background', did: 'x' };
  const kept = appendTrace([old], [{ at: at('09:00').toISOString(), src: 'background', did: 'y' }], at('09:00'));
  assert.deepEqual(kept.map((t) => t.did), ['y']);
  const many = Array.from({ length: TRACE_MAX + 5 }, (_, i) => ({ at: at('09:00').toISOString(), src: 'background' as const, did: String(i) }));
  assert.equal(appendTrace([], many, at('09:00')).length, TRACE_MAX);
});

test('the dev report has the build line and, on the phone, the trace', () => {
  const state = { tasks: [], spaces: DEFAULT_SPACES, settings: DEFAULT_SETTINGS, devLog: [] } as unknown as State;
  const trace: TraceEntry[] = [{ at: at('09:00').toISOString(), src: 'geofence', fence: 'enter', placeId: 'shop', did: 'Maybe at {shop}, waiting', why: 'not-held', detail: 'seen for 0s of 120s' }];
  const r = buildReport(state, { includePrivate: false, now: at('12:00'), device: 'phone', build: 'Runtime 0.8.0', trace: { entries: trace, nameOf: () => 'food shop' } });
  assert.match(r, /Runtime 0\.8\.0/);
  assert.match(r, /## Location trace/);
  assert.match(r, /geofence enter food shop\. Maybe at food shop, waiting \(change not held long enough: seen for 0s of 120s\)/);
  const tablet = buildReport(state, { includePrivate: false, now: at('12:00'), device: 'tablet' });
  assert.ok(!tablet.includes('Location trace'));
});
