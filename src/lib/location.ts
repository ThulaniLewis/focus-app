// Location always on, phone only. Two ways in, because Android geofences can be slow or miss:
//   1. geofences round each place (Android tells Focus on entering and leaving), and
//   2. low power background positions (every 5 minutes or so, with a small "Focus is noticing home
//      and out" notification, which Android needs to keep it running).
// Both feed the same where-am-I logic (geo.ts), which waits for a change to hold before believing it.
// Positions are used to decide, then dropped. Only arrivals and departures are kept, on this phone.
//
// The tasks are defined at the top of this file, which _layout.tsx imports, so Android can run them with
// Focus closed.
import AsyncStorage from '@react-native-async-storage/async-storage';
import * as Location from 'expo-location';
import * as Notifications from 'expo-notifications';
import * as TaskManager from 'expo-task-manager';
import { AppState, Platform } from 'react-native';
import { FocusAlarm } from '../../modules/focus-alarm';
import { colors } from '../theme';
import { type BuyItem, countLookup, type Fix, type FenceEvent, type GeoData, type GeoLogEntry, type GeoPlace, mergeShoppingItems, type NoticeOpen, observe, placeActions, type PlaceNotice, shoppingBody, shoppingGroups, shoppingItems, shoppingSpaceId, STALE_MS, stillCheck, warnAt } from './geo';
import { FAST_EVERY_MS, nextTrack, SLOW_EVERY_MS, type TrackChange, trackLine } from './trackMode';
import { linkedDue } from './placeLinks';
import { does } from './placeTypes';
import { dayKey } from './time';
import { loadGeo, markAwayAsk, updateGeo } from './geoStore';
import { awayAskAt, awayAskLine } from './awayMode';
import { applyLive, dueCheck, type LiveNotice, type TravelMode, tripsToday } from './liveTraffic';
import { migrate, STATE_KEY } from './migrate';
import { CHANNEL, LOUD_CHANNEL, PLACE_WARN_PREFIX, syncNotifications } from './notify';
import { configured, supabase } from './supabase';
import { lastHealth, recordTrace, traceActions, traceHealth, traceObservation } from './locTrace';

export const FENCE_TASK = 'focus-places-fence';
export const UPDATES_TASK = 'focus-places-updates';

const supported = Platform.OS === 'android' || Platform.OS === 'ios';
const UPDATES_VERSION_KEY = 'focus.places.updatesVersion';
// 3: positions are handed over as they come (no 5 minute batching), and the rate can go fast.
const UPDATES_VERSION = '3';
/** Set when the rate was switched in the background, where the foreground service can't be named. */
const SERVICE_OFF_KEY = 'focus.places.serviceOff';

const SERVICE: Location.LocationTaskOptions['foregroundService'] = {
  notificationTitle: 'Focus is noticing home and out',
  notificationBody: 'Only arrivals and departures are kept, on this phone.',
  notificationColor: colors.light.primary,
  killServiceOnDestroy: false,
};

/**
 * Low power: every 5 minutes at "balanced" (Wi-Fi and cell). Fast: every minute at high accuracy (GPS),
 * after leaving somewhere (trackMode.ts). distanceInterval 0, so a position still comes when she's sat
 * still (live traffic needs it). No deferring: each position is handed over straight away, so an
 * arrival isn't held back for up to 5 minutes. Android only lets the foreground service be named while
 * Focus is open, so a switch in the background leaves it out and Focus adds it back on next open.
 */
export function updateOptions(mode: 'fast' | 'slow', withService: boolean): Location.LocationTaskOptions {
  return {
    accuracy: mode === 'fast' ? Location.Accuracy.High : Location.Accuracy.Balanced,
    timeInterval: mode === 'fast' ? FAST_EVERY_MS : SLOW_EVERY_MS,
    distanceInterval: 0,
    deferredUpdatesInterval: 0,
    ...(withService ? { foregroundService: SERVICE } : {}),
  };
}

/** Ask Android for the new rate. Never throws; the trace says what happened. */
async function switchRate(c: TrackChange) {
  const active = AppState.currentState === 'active';
  let problem = '';
  try {
    if (!(await Location.hasStartedLocationUpdatesAsync(UPDATES_TASK))) problem = 'tracking not running, nothing to switch';
    else {
      await Location.startLocationUpdatesAsync(UPDATES_TASK, updateOptions(c.to, active));
      if (!active) await AsyncStorage.setItem(SERVICE_OFF_KEY, '1');
    }
  } catch (e: any) {
    problem = `couldn't switch: ${String(e?.message ?? e).slice(0, 100)}`;
  }
  await recordTrace([{ at: new Date().toISOString(), src: 'background', did: trackLine(c), ...(problem ? { why: 'tracking-off' as const, detail: problem } : {}) }]);
}

/** One observation in: move the state on, then do whatever the places' types ask for. */
export async function handleObservation(obs: Fix | FenceEvent): Promise<GeoLogEntry[]> {
  let events: GeoLogEntry[] = [];
  let lookUp: { lat: number; lon: number } | null = null;
  let before: GeoData | null = null;
  let change: TrackChange | undefined;
  const data = await updateGeo((d) => {
    before = d;
    const r = observe(d, obs);
    events = r.events;
    let next = r.data;
    if (obs.source !== 'geofence') {
      const s = stillCheck(r.data, obs);
      if (s.lookUp) lookUp = { lat: obs.lat, lon: obs.lon };
      const still = s.still ?? null;
      if (still !== (r.data.still ?? null)) next = { ...r.data, still };
    }
    const t = nextTrack(d.track, { events: r.events, fix: obs.source === 'geofence' ? undefined : obs, here: next.presence.placeId, places: next.places }, new Date());
    change = t.change;
    return JSON.stringify(t.track) === JSON.stringify(d.track) ? next : { ...next, track: t.track };
  });
  if (before) await recordTrace([traceObservation(before, obs, data, events)]);
  if (change) await switchRate(change);
  if (events.length) await act(events, data).catch(() => {});
  if (lookUp) await lookForSupermarket(lookUp).catch(() => {});
  await liveCheck(events.some((e) => e.event === 'leave')).catch(() => {});
  return events;
}

/** Ask Google for the live time between two points. Only the points are sent, rounded to about 10 m. */
async function liveRoute(from: GeoPlace, to: GeoPlace, mode: TravelMode): Promise<{ min: number; usualMin: number } | null> {
  if (!configured) return null;
  const res: any = await Promise.race([
    supabase.functions.invoke('focus-places', { body: { action: 'route', from: { lat: from.lat, lon: from.lon }, to: { lat: to.lat, lon: to.lon }, mode } }),
    new Promise((r) => setTimeout(() => r(null), 10000)),
  ]).catch(() => null);
  const r = res?.data?.route;
  return r && Number.isFinite(r.min) && Number.isFinite(r.usualMin) ? { min: r.min, usualMin: r.usualMin } : null;
}

/**
 * Live traffic (brief 1b Fix 3): about 60, 30 and 15 minutes before each trip's leave-by, and once
 * when she leaves somewhere. If the leave-by moves by more than 5 minutes, one message with the
 * reason, and the nudges are planned again. Google down: the usual times stand, and Settings says so.
 */
async function liveCheck(justLeft: boolean) {
  const geo = await loadGeo();
  if (!geo.places.some((p) => p.trips)) return;
  const state = await phoneState();
  const now = new Date();
  let changed = false;
  for (const t of tripsToday(state, geo.places, geo.presence.placeId, now)) {
    const prev = (geo.live ?? []).find((r) => r.key === t.key);
    const check = dueCheck(t, prev, now, justLeft);
    if (!check) continue;
    const google = await liveRoute(t.origin, t.dest, state.settings.travelMode ?? 'drive');
    let notice: LiveNotice | null = null;
    await updateGeo((d) => {
      const before = (d.live ?? []).find((r) => r.key === t.key);
      const r = applyLive(state, t, before, check, google, now);
      notice = r.notice;
      return { ...d, live: [...(d.live ?? []).filter((x) => x.key !== t.key), r.rec], liveStatus: { at: now.toISOString(), ok: !!google } };
    });
    if (notice) {
      changed = true;
      await showLive(notice);
    }
  }
  if (changed) syncNotifications(state);
}

async function showLive(n: LiveNotice) {
  if (n.alarm && FocusAlarm?.showPlacePopup) {
    const ok = await FocusAlarm.showPlacePopup(n.id, n.title, n.body, 'focus://live').catch(() => false);
    if (ok) return;
  }
  await Notifications.scheduleNotificationAsync({
    identifier: n.id,
    content: { title: n.title, body: n.body, data: { open: 'live' }, threadIdentifier: 'live' },
    trigger: Platform.OS === 'android' ? { channelId: n.alarm ? LOUD_CHANNEL : CHANNEL } : null,
  });
}

/** The list on this phone, topped up from the server if it can be reached quickly. */
const phoneState = async () => migrate(JSON.parse((await AsyncStorage.getItem(STATE_KEY)) ?? 'null'));

/**
 * Everything still to buy, from every space (brief 5): the Shopping space plus anything marked to buy
 * elsewhere. Topped up from the server (things added on the tablet) if it answers within 5 seconds.
 */
async function shoppingNow(): Promise<{ items: BuyItem[]; groups: { name: string; n: number }[] }> {
  const state = await phoneState();
  const spaceId = shoppingSpaceId(state);
  const local = shoppingItems(state);
  let remote: (BuyItem & { done: boolean; deleted?: boolean })[] | null = null;
  if (configured) {
    try {
      const base = supabase.from('focus_items').select('id, data, deleted').eq('kind', 'task');
      const query = spaceId ? base.or(`data->>kind.eq.buy,data->>spaceId.eq.${spaceId}`) : base.eq('data->>kind', 'buy');
      const timeout = new Promise<null>((r) => setTimeout(() => r(null), 5000));
      const res: any = await Promise.race([query, timeout]);
      if (res && !res.error && Array.isArray(res.data))
        remote = res.data.map((row: any) => ({
          id: String(row.id).slice(2),
          title: String(row.data?.title ?? ''),
          spaceId: typeof row.data?.spaceId === 'string' ? row.data.spaceId : undefined,
          done: !!row.data?.done,
          deleted: !!row.deleted || !row.data,
        }));
    } catch {
      remote = null; // offline: the phone's own list will do
    }
  }
  const items = mergeShoppingItems(local, remote);
  return { items, groups: shoppingGroups(items, state.spaces) };
}

/**
 * What an arrival or departure sets off: work out the notices, save what they mark as shown, show them
 * and log it all to the trace. With `test` (the dev report's button) nothing is saved, once-per-visit
 * is ignored and no away question is asked: only the notifications are real.
 */
async function act(events: GeoLogEntry[], data: GeoData, opts: { test?: boolean } = {}): Promise<PlaceNotice[]> {
  // Only fetch the shopping list when arriving somewhere that offers it.
  const needsList = events.some((e) => e.event === 'arrive' && does(data.places.find((p) => p.id === e.placeId) ?? { type: 'other' }, 'offer-shopping-list'));
  const { items, groups } = needsList ? await shoppingNow() : { items: [] as BuyItem[], groups: [] };
  const titles = items.map((i) => i.title);
  // Linked tasks: only read the tasks when something happened at a place with links.
  const now = new Date();
  const hasLinks = events.some((e) => data.links.some((l) => l.placeId === e.placeId));
  const due = hasLinks ? linkedDue(await phoneState(), data.links, dayKey(now)) : {};
  let notices: PlaceNotice[] = [];
  let awayEnded = false;
  let after = data;
  if (opts.test) {
    const r = placeActions(data, events, titles, now, due, { shoppingGroups: groups, test: true });
    notices = r.notices;
    after = r.data;
  } else {
    after = await updateGeo((d) => {
      const r = placeActions(d, events, titles, now, due, { shoppingGroups: groups });
      notices = r.notices;
      awayEnded = !!d.away && !d.away.endedAt && !!r.data.away?.endedAt;
      return r.data;
    });
  }
  for (const n of notices) await show(n);
  await recordTrace(traceActions(after, events, notices, { shopping: items.length, notificationsOk: await notificationsOk(), now }));
  if (opts.test) return notices;
  await awayQuestion(events, after, now).catch(() => {});
  // Home again: the home jobs pick up from now, so the nudges are planned afresh.
  if (awayEnded) syncNotifications(await phoneState());
  return notices;
}

/**
 * The dev report's test button: "Pretend I've arrived at …". Runs the real arrival path (list, cards,
 * notifications) for that place now, without changing where Focus thinks she is.
 */
export async function pretendArrive(placeId: string): Promise<string> {
  const data = await loadGeo();
  const place = data.places.find((p) => p.id === placeId);
  if (!place) return 'That place has gone.';
  const at = new Date().toISOString();
  await recordTrace([{ at, src: 'test', placeId, did: `Test button: pretend arrival at {${placeId}}` }]);
  const notices = await act([{ at, placeId, placeName: place.name, event: 'arrive', source: 'app-open' }], data, { test: true });
  if (!notices.length) return 'Nothing to show there now. The trace says why.';
  return `Sent: ${notices.map((n) => n.title).join(' · ')}${(await notificationsOk()) ? '' : ' (but notifications are blocked or silent)'}`;
}

const AWAY_ASK_PREFIX = 'away-ask-';

/**
 * Away mode's one question: arriving at a family (or other) place schedules "Looks like you're staying
 * at X tonight?" for 30 minutes into her evening; leaving before then takes it back. Once a day.
 */
async function awayQuestion(events: GeoLogEntry[], data: GeoData, now: Date) {
  for (const e of events) {
    if (now.getTime() - new Date(e.at).getTime() > STALE_MS) continue;
    const key = `${e.placeId}|${dayKey(new Date(e.at))}`;
    if (e.event === 'leave' && data.awayAsk === key) {
      await Notifications.cancelScheduledNotificationAsync(`${AWAY_ASK_PREFIX}${key}`).catch(() => {});
      await markAwayAsk(null);
      continue;
    }
    if (e.event !== 'arrive' || data.awayAsk?.endsWith(`|${dayKey(new Date(e.at))}`)) continue;
    const place = data.places.find((p) => p.id === e.placeId);
    if (!place) continue;
    const at = awayAskAt(await phoneState(), place, new Date(e.at), data.away);
    if (!at || at.getTime() <= now.getTime()) continue;
    const line = awayAskLine(place.name);
    await Notifications.scheduleNotificationAsync({
      identifier: `${AWAY_ASK_PREFIX}${key}`,
      content: { title: line.title, body: line.body, data: { open: 'away', placeId: place.id }, threadIdentifier: 'places' },
      trigger: { type: Notifications.SchedulableTriggerInputTypes.DATE, date: at, ...(Platform.OS === 'android' ? { channelId: CHANNEL } : {}) },
    });
    await markAwayAsk(key);
  }
}

function linkFor(open: NoticeOpen): string | null {
  switch (open.to) {
    case 'shopping':
      return 'focus://shop/all';
    case 'work':
      return `focus://work/${open.placeId}`;
    case 'grab':
      return `focus://grab/${open.listId}${open.left ? '?left=1' : ''}`;
    case 'away':
      return `focus://away/${open.placeId}`;
    default:
      return `focus://place-reminder/${open.placeId}`;
  }
}

function dataFor(open: NoticeOpen): Record<string, string> {
  switch (open.to) {
    case 'shopping':
      return { open: 'shopping' };
    case 'grab':
      return { open: 'grab', listId: open.listId, ...(open.left ? { left: '1' } : {}) };
    case 'away':
      return { open: 'away', placeId: open.placeId };
    default:
      return { open: open.to === 'work' ? 'work' : 'place-reminder', placeId: open.placeId };
  }
}

async function show(n: PlaceNotice) {
  const link = linkFor(n.open);
  if (n.kind === 'full-screen' && FocusAlarm?.showPlacePopup && link) {
    const ok = await FocusAlarm.showPlacePopup(n.id, n.title, n.body, link).catch(() => false);
    if (ok) return;
  }
  await Notifications.scheduleNotificationAsync({
    identifier: n.id,
    content: { title: n.title, body: n.body, data: dataFor(n.open), threadIdentifier: 'places' },
    trigger: Platform.OS === 'android' ? { channelId: CHANNEL } : null,
  });
}

/**
 * Will Android actually show a place notification? Notifications allowed, and the Focus channel not
 * blocked or turned down to silent. For the location trace and the health line.
 */
export async function notificationsOk(): Promise<boolean> {
  try {
    const p = await Notifications.getPermissionsAsync();
    if (!p.granted) return false;
    if (Platform.OS !== 'android') return true;
    const ch = await Notifications.getNotificationChannelAsync(CHANNEL);
    // eslint-disable-next-line import/namespace -- AndroidImportance is a real export; the lint resolver misses it (as in notify.ts)
    return !ch || ch.importance >= Notifications.AndroidImportance.DEFAULT;
  } catch {
    return true; // can't tell: don't claim a problem
  }
}

/** "Any supermarket": she's stood still somewhere new. One Google look-up; ask only if it's a supermarket and the list has things on it. */
async function lookForSupermarket(at: { lat: number; lon: number }) {
  const { items, groups } = await shoppingNow();
  if (!items.length || !configured) return;
  await updateGeo((d) => countLookup(d, new Date()));
  const res: any = await Promise.race([
    supabase.functions.invoke('focus-places', { body: { action: 'nearby-shop', lat: at.lat, lon: at.lon } }),
    new Promise((r) => setTimeout(() => r(null), 10000)),
  ]).catch(() => null);
  const shop = res?.data?.shop;
  if (!shop || typeof shop.name !== 'string') return;
  const n = items.length;
  await recordTrace([{ at: new Date().toISOString(), src: 'background', did: `Any supermarket: Google says this is ${shop.name}, asked about the list (${n})` }]);
  await show({ kind: 'full-screen', id: `shop-${Date.now()}`, title: `You're at ${shop.name}. Want your shopping list?`, body: shoppingBody(n, groups), open: { to: 'shopping' } });
}

const SHORT_DAY = ['Sunday', 'Monday', 'Tuesday', 'Wednesday', 'Thursday', 'Friday', 'Saturday'];

/**
 * The day-before warnings for "once" reminders about a day: at 18:00 the day before, if it hasn't been
 * done by then, so she can phone or message instead. Re-made whenever reminders change.
 */
export async function syncReminderWarnings(data: GeoData): Promise<void> {
  if (!supported) return;
  try {
    const all = await Notifications.getAllScheduledNotificationsAsync();
    await Promise.all(all.filter((n) => n.identifier.startsWith(PLACE_WARN_PREFIX)).map((n) => Notifications.cancelScheduledNotificationAsync(n.identifier)));
    const now = Date.now();
    for (const r of data.reminders) {
      const place = data.places.find((p) => p.id === r.placeId);
      const at = warnAt(r);
      if (!place || !at || at.getTime() <= now || !r.byDay) continue;
      const [y, m, d] = r.byDay.split('-').map(Number);
      const day = SHORT_DAY[new Date(y, m - 1, d).getDay()];
      await Notifications.scheduleNotificationAsync({
        identifier: `${PLACE_WARN_PREFIX}${r.id}`,
        content: {
          title: `Still to do, for ${day}: ${r.text.replace(/\.$/, '')}`,
          body: `If you won't be at ${place.name} before then, phone or message them instead. Focus can draft it.`,
          data: { open: 'place-reminder', placeId: place.id, warn: r.id },
          threadIdentifier: 'places',
        },
        trigger: { type: Notifications.SchedulableTriggerInputTypes.DATE, date: at, ...(Platform.OS === 'android' ? { channelId: CHANNEL } : {}) },
      });
    }
  } catch {
    // Notifications not allowed: the place's screen still shows the reminder.
  }
}

if (supported) {
  TaskManager.defineTask(FENCE_TASK, async ({ data, error }) => {
    if (error || !data) return;
    const { eventType, region } = data as { eventType: Location.GeofencingEventType; region: Location.LocationRegion };
    if (!region?.identifier) return;
    await handleObservation({ at: new Date(), source: 'geofence', placeId: region.identifier, inside: eventType === Location.GeofencingEventType.Enter });
  });

  TaskManager.defineTask(UPDATES_TASK, async ({ data, error }) => {
    if (error || !data) return;
    const locations = [...((data as { locations?: Location.LocationObject[] }).locations ?? [])].sort((a, b) => a.timestamp - b.timestamp);
    for (const l of locations)
      await handleObservation({ at: new Date(l.timestamp), lat: l.coords.latitude, lon: l.coords.longitude, accuracyM: l.coords.accuracy, source: 'background' });
  });
}

export type LocationStatus = {
  /** "While using the app" allowed. */
  foreground: boolean;
  /** "Allow all the time" allowed. */
  background: boolean;
  /** Both ways in are running. */
  running: boolean;
};

export async function locationStatus(): Promise<LocationStatus> {
  if (!supported) return { foreground: false, background: false, running: false };
  try {
    const [fg, bg] = await Promise.all([Location.getForegroundPermissionsAsync(), Location.getBackgroundPermissionsAsync()]);
    const [fence, updates] = await Promise.all([Location.hasStartedGeofencingAsync(FENCE_TASK), Location.hasStartedLocationUpdatesAsync(UPDATES_TASK)]);
    return { foreground: fg.granted, background: bg.granted, running: fence && updates };
  } catch {
    return { foreground: false, background: false, running: false };
  }
}

const regionsFor = (places: GeoPlace[]): Location.LocationRegion[] =>
  places.map((p) => ({ identifier: p.id, latitude: p.lat, longitude: p.lon, radius: p.radiusM, notifyOnEnter: true, notifyOnExit: true }));

async function stopAll() {
  await Location.stopGeofencingAsync(FENCE_TASK).catch(() => {});
  if (await Location.hasStartedLocationUpdatesAsync(UPDATES_TASK).catch(() => false)) await Location.stopLocationUpdatesAsync(UPDATES_TASK).catch(() => {});
}

/**
 * Start (or refresh) both ways in, or stop them: on when the feature is on, this is the phone, there's
 * at least one place, and "Allow all the time" is on. Safe to call often.
 */
export async function syncTracking(opts: { on: boolean; places: GeoPlace[] }): Promise<LocationStatus> {
  if (!supported) return { foreground: false, background: false, running: false };
  try {
    if (!opts.on || !opts.places.length) {
      await stopAll();
      return await locationStatus();
    }
    const bg = await Location.getBackgroundPermissionsAsync();
    if (!bg.granted) return await locationStatus();
    await Location.startGeofencingAsync(FENCE_TASK, regionsFor(opts.places)); // replaces the old circles
    // The update options changed (every 5 minutes even when still): restart once to pick them up.
    // Start, or update in place: after an update to the options, or when a switch in the background
    // had to leave the foreground service out (Focus is open now, so it can be named again).
    const ver = await AsyncStorage.getItem(UPDATES_VERSION_KEY).catch(() => null);
    const serviceOff = await AsyncStorage.getItem(SERVICE_OFF_KEY).catch(() => null);
    const mode = (await loadGeo()).track?.mode ?? 'slow';
    if (ver !== UPDATES_VERSION || serviceOff || !(await Location.hasStartedLocationUpdatesAsync(UPDATES_TASK)))
      await Location.startLocationUpdatesAsync(UPDATES_TASK, updateOptions(mode, true));
    await AsyncStorage.setItem(UPDATES_VERSION_KEY, UPDATES_VERSION).catch(() => {});
    await AsyncStorage.removeItem(SERVICE_OFF_KEY).catch(() => {});
  } catch {
    // Permission changed underneath, or Expo Go: the status says what's running.
  }
  return locationStatus();
}

/** As Focus opens: one fresh look, so the state is right even if Android missed something. */
export async function checkNow(): Promise<void> {
  if (!supported) return;
  const geo = await loadGeo();
  if (!geo.places.length) return;
  const status = await locationStatus();
  await recordTrace([traceHealth(await lastHealth(), { ...status, notificationsOk: await notificationsOk() }, new Date())]);
  const fg = await Location.getForegroundPermissionsAsync().catch(() => null);
  if (!fg?.granted) return;
  const timeout = new Promise<null>((r) => setTimeout(() => r(null), 15000));
  const l = await Promise.race([Location.getCurrentPositionAsync({ accuracy: Location.Accuracy.Balanced }).catch(() => null), timeout]);
  if (!l) return;
  await handleObservation({ at: new Date(l.timestamp), lat: l.coords.latitude, lon: l.coords.longitude, accuracyM: l.coords.accuracy, source: 'app-open' });
}

/** Where she is standing now, for "Use where I am now" on a place. Never saved anywhere else. */
/** Roughly where the phone is, to put nearby addresses first. Never asks for permission, never waits for GPS. */
export async function roughlyHere(): Promise<{ lat: number; lon: number } | null> {
  if (!supported) return null;
  const fg = await Location.getForegroundPermissionsAsync().catch(() => null);
  if (!fg?.granted) return null;
  const l = await Location.getLastKnownPositionAsync({ maxAge: 30 * 60 * 1000 }).catch(() => null);
  return l ? { lat: l.coords.latitude, lon: l.coords.longitude } : null;
}

export async function hereNow(): Promise<{ lat: number; lon: number; accuracyM: number | null } | null> {
  if (!supported) return null;
  const fg = await Location.requestForegroundPermissionsAsync().catch(() => null);
  if (!fg?.granted) return null;
  const l = await Location.getCurrentPositionAsync({ accuracy: Location.Accuracy.High }).catch(() => null);
  return l ? { lat: l.coords.latitude, lon: l.coords.longitude, accuracyM: l.coords.accuracy } : null;
}
