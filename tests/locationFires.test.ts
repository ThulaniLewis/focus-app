// Brief 5 Stage 1: location that actually fires. Made-up places, no real addresses.
import { test } from 'node:test';
import assert from 'node:assert/strict';
import {
  EMPTY_GEO,
  type Fix,
  type GeoData,
  type GeoLogEntry,
  type GeoPlace,
  mergeShoppingItems,
  observe,
  parseGeo,
  placeActions,
  REVISIT_MS,
  shoppingBody,
  shoppingGroups,
  shoppingItems,
} from '../src/lib/geo';
import { appendTrace, lastBackgroundFix, locationHealth, SLEEPING_MS, type TraceEntry, traceLines } from '../src/lib/locTrace';
import { circleFromDrag, MAX_CIRCLE_M, MIN_CIRCLE_M } from '../src/lib/mapTiles';
import { typeInfo } from '../src/lib/placeTypes';
import { FAST_MAX_MS, nextTrack, SETTLE_MS } from '../src/lib/trackMode';
import type { Space, Task } from '../src/lib/types';

const HOME: GeoPlace = { id: 'home', name: 'Home', type: 'home', lat: 51.43, lon: -0.05, radiusM: 175 };
const SHOP: GeoPlace = { id: 'shop', name: 'The corner shop', type: 'food-shop', lat: 51.4354, lon: -0.05, radiusM: 200 };
const GYM: GeoPlace = { id: 'gym', name: 'The gym', type: 'gym', lat: 51.42, lon: -0.05, radiusM: 120 };
const PLACES = [HOME, SHOP, GYM];
const north = (m: number) => ({ lat: HOME.lat + m / 111195, lon: HOME.lon });
const at = (hm: string) => new Date(`2026-12-03T${hm}:00`);
const fix = (hm: string, m: number, accuracyM: number): Fix => ({ at: at(hm), ...north(m), accuracyM, source: 'background' });
const OUT: GeoData = { ...EMPTY_GEO, places: PLACES, presence: { placeId: null, since: at('08:00').toISOString(), pending: null } };
const AT_HOME: GeoData = { ...OUT, presence: { placeId: 'home', since: at('08:00').toISOString(), pending: null } };

// ---------- Arriving at a food shop counts fast ----------

test('food shops: 200 m circle and quick arrival; home keeps the 2 minute wait', () => {
  assert.equal(typeInfo('food-shop').radiusM, 200);
  assert.equal(typeInfo('food-shop').quickArrive, true);
  assert.ok(!typeInfo('home').quickArrive);
});

test('a geofence enter at a food shop is an arrival straight away', () => {
  const r = observe(OUT, { at: at('10:00'), source: 'geofence', placeId: 'shop', inside: true });
  assert.deepEqual(r.events.map((e) => `${e.event}:${e.placeId}`), ['arrive:shop']);
});

test('one sharp position inside a food shop is an arrival straight away; a vague one waits', () => {
  assert.deepEqual(observe(OUT, fix('10:00', 600, 30)).events.map((e) => e.event), ['arrive']);
  const vague = observe(OUT, fix('10:00', 600, 80));
  assert.equal(vague.events.length, 0);
  assert.equal(vague.data.presence.pending?.placeId, 'shop');
});

test('straight from home to the shop: leaving home and arriving both count at once', () => {
  const r = observe(AT_HOME, { at: at('10:00'), source: 'geofence', placeId: 'shop', inside: true });
  assert.deepEqual(r.events.map((e) => `${e.event}:${e.placeId}`), ['leave:home', 'arrive:shop']);
});

test('home and other places still wait for the change to hold', () => {
  assert.equal(observe(OUT, fix('10:00', 0, 20)).events.length, 0);
  assert.equal(observe(OUT, { at: at('10:00'), source: 'geofence', placeId: 'gym', inside: true }).events.length, 0);
});

test('leaving the shop still has to hold, so the edge cannot flicker', () => {
  const atShop: GeoData = { ...OUT, presence: { placeId: 'shop', since: at('10:00').toISOString(), pending: null } };
  assert.equal(observe(atShop, fix('10:10', 1100, 20)).events.length, 0);
});

// ---------- One card per visit ----------

const arrive = (hm: string): GeoLogEntry => ({ at: at(hm).toISOString(), placeId: 'shop', placeName: SHOP.name, event: 'arrive', source: 'geofence' });

test('one card per visit: back within 45 minutes is the same visit', () => {
  const first = placeActions(OUT, [arrive('10:00')], ['milk'], at('10:00'));
  assert.equal(first.notices.length, 1);
  assert.equal(first.data.visits?.shop, at('10:00').toISOString());
  const again = placeActions(first.data, [arrive('10:20')], ['milk'], at('10:20'));
  assert.equal(again.notices.length, 0);
  const later = new Date(at('10:00').getTime() + REVISIT_MS + 60000);
  const next = placeActions(first.data, [{ ...arrive('10:00'), at: later.toISOString() }], ['milk'], later);
  assert.equal(next.notices.length, 1);
});

test('the test button ignores once-per-visit and changes nothing', () => {
  const first = placeActions(OUT, [arrive('10:00')], ['milk'], at('10:00'));
  const t = placeActions(first.data, [arrive('10:05')], ['milk'], at('10:05'), {}, { test: true });
  assert.equal(t.notices.length, 1);
  assert.equal(t.data.visits?.shop, at('10:00').toISOString());
});

// ---------- One shopping list from everywhere ----------

const SPACES: Space[] = [
  { id: 'shopping', name: 'Shopping', kind: 'shopping', privacy: 'everywhere', icon: 'shopping-cart' },
  { id: 'kit', name: 'Kitten', kind: 'general', privacy: 'everywhere', icon: 'heart' },
  { id: 'money', name: 'Money', kind: 'general', privacy: 'phone', icon: 'credit-card' },
  { id: 'home', name: 'Home', kind: 'home', privacy: 'everywhere', icon: 'home' },
] as Space[];
const task = (id: string, title: string, spaceId: string, kind: Task['kind'] = 'buy', done = false): Task => ({ id, title, spaceId, kind, done, createdAt: at('09:00').toISOString() });

test('things to buy from every space count, not just the Shopping space', () => {
  const tasks = [task('1', 'milk', 'shopping', 'task'), task('2', 'cat litter', 'kit'), task('3', 'bread', 'shopping'), task('4', 'stamps', 'money'), task('5', 'hoover', 'home', 'task'), task('6', 'eggs', 'shopping', 'buy', true)];
  const items = shoppingItems({ spaces: SPACES, tasks });
  assert.deepEqual(items.map((i) => i.title).sort(), ['bread', 'cat litter', 'milk', 'stamps']);
  const groups = shoppingGroups(items, SPACES);
  assert.deepEqual(groups, [{ name: 'Shopping', n: 2 }, { name: 'Kitten', n: 1 }, { name: 'other', n: 1 }]);
  assert.equal(shoppingBody(4, groups), '4 things: Shopping 2, Kitten 1, other 1.');
  assert.equal(shoppingBody(1, [{ name: 'Shopping', n: 1 }]), '1 thing on it.');
});

test('the arrival card groups the list', () => {
  const r = placeActions(OUT, [arrive('10:00')], ['milk', 'litter'], at('10:00'), {}, { shoppingGroups: [{ name: 'Shopping', n: 1 }, { name: 'Kitten', n: 1 }] });
  assert.equal(r.notices[0].body, '2 things: Shopping 1, Kitten 1.');
});

test('the server copy wins, and things keep their space', () => {
  const merged = mergeShoppingItems(
    [{ id: '1', title: 'milk', spaceId: 'shopping' }, { id: '2', title: 'litter', spaceId: 'kit' }],
    [{ id: '1', title: 'milk', done: true }, { id: '7', title: 'tuna', spaceId: 'kit', done: false }],
  );
  assert.deepEqual(merged, [{ id: '2', title: 'litter', spaceId: 'kit' }, { id: '7', title: 'tuna', spaceId: 'kit' }]);
});

// ---------- Bigger circles ----------

test('saved food shops on the old 120 m circle move to 200 m once; a size she chose stays', () => {
  const old = parseGeo({ places: [{ ...SHOP, radiusM: 120 }, { ...GYM }, { ...SHOP, id: 'shop2', radiusM: 150 }] });
  assert.deepEqual(old.places.map((p) => p.radiusM), [200, 120, 150]);
  assert.equal(old.v, 2);
  const chose = parseGeo({ v: 2, places: [{ ...SHOP, radiusM: 120 }] });
  assert.equal(chose.places[0].radiusM, 120);
});

test('dragging the circle handle: metres from pixels, kept in range, to 5 m', () => {
  assert.equal(circleFromDrag(200, 20, 2), 240);
  assert.equal(circleFromDrag(200, 3, 1), 205);
  assert.equal(circleFromDrag(200, -500, 2), MIN_CIRCLE_M);
  assert.equal(circleFromDrag(200, 5000, 2), MAX_CIRCLE_M);
});

// ---------- Leaving home speeds things up ----------

const leaveHome: GeoLogEntry = { at: at('10:00').toISOString(), placeId: 'home', placeName: 'Home', event: 'leave', source: 'background' };
const pos = (hm: string, m: number, accuracyM = 15) => ({ at: at(hm), ...north(m), accuracyM });

test('leaving home: fast positions until she has stood still for 10 minutes', () => {
  const a = nextTrack(undefined, { events: [leaveHome], here: null, places: PLACES }, at('10:00'));
  assert.equal(a.change?.to, 'fast');
  let t = a.track;
  t = nextTrack(t, { events: [], fix: pos('10:01', 900), here: null, places: PLACES }, at('10:01')).track;
  t = nextTrack(t, { events: [], fix: pos('10:02', 2000), here: null, places: PLACES }, at('10:02')).track;
  assert.equal(t.mode, 'fast');
  t = nextTrack(t, { events: [], fix: pos('10:08', 2020), here: null, places: PLACES }, at('10:08')).track;
  assert.equal(t.mode, 'fast');
  const settled = nextTrack(t, { events: [], fix: pos('10:12', 2010), here: null, places: PLACES }, at('10:12'));
  assert.equal(settled.change?.to, 'slow');
  assert.equal(settled.change?.why, 'settled');
  assert.ok(at('10:12').getTime() - at('10:02').getTime() >= SETTLE_MS);
});

test('getting home drops straight back to low power', () => {
  const fast = nextTrack(undefined, { events: [leaveHome], here: null, places: PLACES }, at('10:00')).track;
  const homeAgain: GeoLogEntry = { ...leaveHome, at: at('10:30').toISOString(), event: 'arrive' };
  assert.deepEqual(nextTrack(fast, { events: [homeAgain], here: 'home', places: PLACES }, at('10:30')).change, { to: 'slow', why: 'home' });
});

test('fast mode never runs more than 3 hours in one go', () => {
  const fast = nextTrack(undefined, { events: [leaveHome], here: null, places: PLACES }, at('10:00')).track;
  const late = new Date(at('10:00').getTime() + FAST_MAX_MS);
  assert.equal(nextTrack(fast, { events: [], fix: { ...pos('13:00', 5000), at: late }, here: null, places: PLACES }, late).change?.to, 'slow');
});

test('settled out, then moving well away: fast again; vague positions change nothing', () => {
  const slow = { mode: 'slow' as const, since: at('11:00').toISOString(), why: 'settled', anchor: { ...north(2000), since: at('11:00').toISOString() } };
  assert.equal(nextTrack(slow, { events: [], fix: pos('11:30', 2100), here: null, places: PLACES }, at('11:30')).change, undefined);
  assert.equal(nextTrack(slow, { events: [], fix: pos('11:30', 3000, 400), here: null, places: PLACES }, at('11:30')).change, undefined);
  assert.equal(nextTrack(slow, { events: [], fix: pos('11:30', 3000), here: null, places: PLACES }, at('11:30')).change?.why, 'moving again');
});

test('leaving the shop (not just home) switches fast mode on too', () => {
  const leaveShop: GeoLogEntry = { ...leaveHome, placeId: 'shop', placeName: SHOP.name };
  assert.deepEqual(nextTrack(undefined, { events: [leaveShop], here: null, places: PLACES }, at('10:00')).change, { to: 'fast', why: 'left shop' });
});

// ---------- Health check ----------

test('health: what stops location, in order', () => {
  const base = { wanted: true, background: true, running: true, notificationsOk: true, lastFixAt: at('09:55').toISOString(), now: at('10:00') };
  assert.deepEqual(locationHealth(base), { ok: true });
  assert.deepEqual(locationHealth({ ...base, wanted: false, background: false }), { ok: true });
  const off = locationHealth({ ...base, background: false });
  assert.ok(!off.ok && off.problem === 'always-off' && off.line === 'Location stopped.');
  const stopped = locationHealth({ ...base, running: false });
  assert.ok(!stopped.ok && stopped.problem === 'stopped');
  const asleep = locationHealth({ ...base, lastFixAt: new Date(at('10:00').getTime() - SLEEPING_MS - 60000).toISOString() });
  assert.ok(!asleep.ok && asleep.problem === 'sleeping' && /No position since 09:29/.test(asleep.detail));
  const silent = locationHealth({ ...base, notificationsOk: false });
  assert.ok(!silent.ok && silent.line === 'Place alerts are silent.');
  assert.deepEqual(locationHealth({ ...base, lastFixAt: null }), { ok: true });
});

test('the last real position ignores rate switches; gaps count real positions only', () => {
  const trace: TraceEntry[] = appendTrace(
    [],
    [
      { at: at('09:00').toISOString(), src: 'background', acc: 20, did: 'Still out', why: 'no-place' },
      { at: at('09:10').toISOString(), src: 'background', did: 'Fast positions on (every minute, high accuracy): left {home}' },
      { at: at('09:15').toISOString(), src: 'background', acc: 12, did: 'Still out', why: 'no-place' },
    ],
    at('09:20'),
  );
  assert.equal(lastBackgroundFix(trace), at('09:15').toISOString());
  assert.ok(!traceLines(trace, () => 'home', at('00:00')).some((l) => l.includes('No background fixes')));
  assert.match(traceLines(trace, () => 'home', at('00:00'))[1], /left home/);
});
