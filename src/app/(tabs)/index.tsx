// Today, built to Today v3 (docs/design/v3/TodayV3.dc.html): a dashboard of fixed size, outlined
// tiles. Important (hard deadlines and fixed times only), Now with its Start button, Next, Focus's
// bubble, Tomorrow, This week and Shopping. Tap a tile to open it to full width. The data comes from
// lib/todayModel.ts; the old Today's other cards follow below the tiles.
import { router, useFocusEffect } from 'expo-router';
import React, { useCallback, useEffect, useState } from 'react';
import { View } from 'react-native';
import { AccountCard } from '../../components/Account';
import { openPlanSheet } from '../../components/Focus';
import { WaitingCard } from '../../components/Waiting';
import { SleepCard } from '../../components/SleepCard';
import { PlacesCard, usePlacesOn } from '../../components/PlacesCard';
import { featureOn } from '../../lib/features';
import { PunctualityCards } from '../../components/Punctuality';
import { savHomeOn } from '../../lib/comeUp';
import { PermissionCard } from '../../components/Plan';
import { Button, Card, Screen, T } from '../../components/ui';
import { clearLastCrash, readLastCrash } from '../../lib/crash';
import { calendarAllowed, checkDiary, type DiaryCheck, useDiary } from '../../lib/calendar';
import { allDayEvents } from '../../lib/dumpContext';
import { GrabListCards } from '../../components/GrabListCard';
import { AwayLine } from '../../components/AwayLine';
import { LiveTripCards } from '../../components/LiveTripCard';
import { useLocationHealth } from '../../lib/locHealth';
import { useAwayPaused } from '../../lib/useAway';
import { useNow, useStore } from '../../lib/store';
import { space, type, useColors } from '../../theme';
import { dayKey, fmtTime, wakeFor } from '../../lib/time';
import { useWeather } from '../../components/WeatherCard';
import { useDashMode } from '../../lib/device';
import { TabletDash } from '../../components/TabletDash';
import { DAY_SHORT, MONTH_SHORT, savSaturday } from '../../lib/views';
import { useGeo } from '../../lib/geoStore';
import { whereLine } from '../../lib/geo';
import { todayModel } from '../../lib/todayModel';
import { openRoundStop, openStopFlow } from '../../components/Session';
import { AlertStrip, FocusAvatar, LongLines, MainButton, OutlinePill, PlayButton, ShortLines, Tile, TileLabel } from '../../components/TodayTiles';

/** On the tablet's wall mount (landscape), Today is the Dash. Everywhere else, the dashboard. */
export default function Today() {
  return useDashMode() ? <TabletDash /> : <TodayDash />;
}

type Alert = { key: string; text: string; action?: string; onPress: () => void };

function TodayDash() {
  const { state, user, updateSettings, startTimer, setDayPlan } = useStore();
  const c = useColors();
  const now = useNow(30000);
  const today = dayKey(now);
  const tomorrowDate = new Date(now);
  tomorrowDate.setDate(now.getDate() + 1);
  const tomorrow = dayKey(tomorrowDate);
  const [open, setOpen] = useState<string | null>(null);
  const tile = (k: string) => ({ open: open === k, onToggle: () => setOpen(open === k ? null : k) });

  const [refresh, setRefresh] = useState(0);
  useFocusEffect(useCallback(() => setRefresh((r) => r + 1), []));
  const { events: phoneEvents, allowed } = useDiary(state.settings.readCalendar, 7, refresh);
  const events = [...phoneEvents, ...allDayEvents(state.tasks)];
  const [diary, setDiary] = useState<DiaryCheck | null>(null);
  const [crash, setCrash] = useState<{ at: string; text: string } | null>(null);
  useEffect(() => {
    readLastCrash().then(setCrash);
  }, []);
  useEffect(() => {
    if (state.settings.readCalendar) checkDiary().then(setDiary).catch(() => {});
  }, [refresh, state.settings.readCalendar]);

  const geo = useGeo();
  const placesOn = usePlacesOn();
  const place = placesOn && geo.presence.placeId ? geo.places.find((p) => p.id === geo.presence.placeId) : undefined;
  const paused = useAwayPaused();
  const m = todayModel(state, now, { diary: phoneEvents, where: place ? (place.type === 'home' ? 'Home' : place.name) : null, paused });
  const spaces = state.spaces;
  const shopSpace = spaces.find((s) => s.kind === 'shopping');

  const weatherView = useWeather(state.settings.weatherPlace, featureOn(state.settings, 'weather'));
  const weather = weatherView?.kind === 'ok' ? `${weatherView.weather.temp}°, ${weatherView.weather.summary.toLowerCase()}` : null;
  const where = placesOn ? whereLine(geo, now) : null;
  const subline = [weather, where].filter(Boolean).join(' · ');

  // Alerts: slim one line strips ending in "Fix".
  const health = useLocationHealth();
  const alerts: Alert[] = [];
  if (!health.ok) alerts.push({ key: 'loc', text: health.line, onPress: () => router.navigate('/location-fix') });
  if (state.settings.readCalendar && allowed === false)
    alerts.push({ key: 'cal', text: "Diary isn't allowed", onPress: () => calendarAllowed(true).then(() => setRefresh((r) => r + 1)) });
  if (state.settings.readCalendar && diary?.allowed && !diary.outlook)
    alerts.push({ key: 'outlook', text: 'Outlook diary not on this phone', onPress: () => setOpen('outlook') });

  const savAway = savSaturday(events, today, state.settings)?.away;
  const wakeTomorrow = wakeFor(state, tomorrow);
  const evening = now.getHours() >= 16;
  const n = m.now;
  const round = state.settings.round;

  return (
    <Screen clock={false}>
      {/* Header: the clock, the date, the weather and where she is. */}
      <View style={{ gap: 10, marginTop: -space[2] }}>
        <View style={{ flexDirection: 'row', justifyContent: 'space-between', alignItems: 'flex-end' }}>
          <T v="display" style={{ fontSize: 40, lineHeight: 44 }} accessibilityRole="header" accessibilityLabel={`Time ${fmtTime(now)}`}>{fmtTime(now)}</T>
          <View style={{ alignItems: 'flex-end', flexShrink: 1, paddingLeft: space[3] }}>
            <T v="body" style={{ fontSize: 14, lineHeight: 20 }}>{`${DAY_SHORT[now.getDay()]} ${now.getDate()} ${MONTH_SHORT[now.getMonth()]}`}</T>
            {subline ? <T v="body" muted style={{ fontSize: 14, lineHeight: 20, textAlign: 'right' }} numberOfLines={1}>{subline}</T> : null}
          </View>
        </View>
        <View style={{ flexDirection: 'row', justifyContent: 'space-between', alignItems: 'center', gap: space[2], minHeight: 36 }}>
          <View style={{ flex: 1 }}>{alerts[0] ? <AlertStrip text={alerts[0].text} action={alerts[0].action} onPress={alerts[0].onPress} /> : null}</View>
          <OutlinePill label="Something's come up" icon="plus" onPress={() => router.navigate('/comeup')} />
        </View>
        {alerts.slice(1).map((a) => <AlertStrip key={a.key} text={a.text} action={a.action} onPress={a.onPress} />)}
        {open === 'outlook' && diary ? (
          <T v="body" muted>
            {diary.calendars.length ? `Focus can see ${diary.calendars.slice(0, 3).map((x) => x.title).join(', ')}, but not your Hotmail one. ` : 'Focus can see no calendars on this phone. '}
            In the Outlook app: tap your picture, then the gear, then your Hotmail account, and turn on Sync calendars.
          </T>
        ) : null}
      </View>

      <AwayLine />

      {/* The tiles. */}
      <View style={{ gap: 10 }}>
        <Tile height={104} tone="important" label={`Important, ${m.important.length}`} {...tile('imp')} openBody={<LongLines lines={m.important} spaces={spaces} />}>
          <TileLabel icon="bell" count={m.important.length}>Important</TileLabel>
          {open === 'imp' ? null : m.important.length ? <ShortLines lines={m.important} spaces={spaces} max={2} /> : <T v="body" muted style={{ fontSize: 14 }}>Nothing fixed today.</T>}
        </Tile>

        <Tile
          height={178}
          label={n ? `Now: ${n.task.title}` : 'Now'}
          {...tile('now')}
          openBody={n ? (
            <>
              <T v="body" muted style={{ fontSize: 14, lineHeight: 20 }}>{n.sub}</T>
              {n.jobs.length ? <LongLines lines={n.jobs} spaces={spaces} /> : null}
            </>
          ) : undefined}
          footer={
            round ? (
              <MainButton label="Stop" icon="square" onPress={() => openRoundStop(today)} />
            ) : n?.running ? (
              <MainButton label="Stop" icon="square" onPress={() => openStopFlow(n.task.id, today)} />
            ) : n ? (
              <MainButton label="Start" icon="play" onPress={() => startTimer(n.task.id)} />
            ) : undefined
          }
        >
          <TileLabel dotSpace={n?.task.spaceId ?? ''} spaces={spaces}>{n?.label ?? 'Now'}</TileLabel>
          {n ? (
            <>
              <T v="heading" style={{ fontSize: 22, lineHeight: 28 }} numberOfLines={1}>{n.task.title}</T>
              {open === 'now' ? null : <T v="body" muted style={{ fontSize: 14, lineHeight: 20 }} numberOfLines={1}>{n.sub}</T>}
            </>
          ) : (
            <T v="body" muted>Nothing to do right now. Tap the mic if something comes to mind.</T>
          )}
        </Tile>

        <Pair
          open={open}
          a={{
            k: 'next',
            el: (
              <Tile height={132} label="Next" {...tile('next')} openBody={<LongLines lines={m.next} spaces={spaces} right={(l) => <PlayButton label={`Start ${l.title}`} onPress={() => l.taskId && startTimer(l.taskId)} />} />}>
                <TileLabel>Next</TileLabel>
                {open === 'next' ? null : m.next.length ? <ShortLines lines={m.next} spaces={spaces} max={3} /> : <T v="body" muted style={{ fontSize: 14 }}>Nothing after this.</T>}
              </Tile>
            ),
          }}
          b={{
            k: 'focus',
            el: (
              <Tile
                height={132}
                tone="focus"
                label="Focus says"
                {...tile('focus')}
                openBody={
                  <>
                    <T v="body" style={{ fontSize: 15, lineHeight: 22 }}>{m.focusLine}</T>
                    <OutlinePill label="Change the plan" onPress={() => openPlanSheet(state, today, setDayPlan, 'today')} />
                  </>
                }
              >
                <TileLabel avatar>Focus</TileLabel>
                {open === 'focus' ? null : <T v="body" style={{ fontSize: 14, lineHeight: 20 }} numberOfLines={3}>{m.focusLine}</T>}
              </Tile>
            ),
          }}
        />

        <Pair
          open={open}
          a={{
            k: 'tom',
            el: (
              <Tile height={112} label={`Tomorrow, ${m.tomorrow.title}`} {...tile('tom')} openBody={m.tomorrow.items.length ? <LongLines lines={m.tomorrow.items} spaces={spaces} /> : undefined}>
                <TileLabel>Tomorrow</TileLabel>
                <T v="bodyStrong" numberOfLines={1}>{m.tomorrow.title}</T>
                {open === 'tom' ? null : <T v="label" muted numberOfLines={1} style={{ fontFamily: type.body.fontFamily }}>{m.tomorrow.sub}</T>}
              </Tile>
            ),
          }}
          b={{
            k: 'week',
            el: (
              <Tile height={112} label="This week" {...tile('week')} openBody={<LongLines lines={m.week} spaces={spaces} />}>
                <TileLabel>This week</TileLabel>
                {open === 'week' ? null : m.week.length ? <ShortLines lines={m.week} spaces={spaces} max={2} /> : <T v="body" muted style={{ fontSize: 14 }}>Nothing fixed yet.</T>}
              </Tile>
            ),
          }}
        />

        <Tile
          height={100}
          label={`Shopping, ${m.shopping.n} items`}
          {...tile('shop')}
          openBody={
            <>
              <LongLines lines={m.shopping.items.slice(0, 8)} spaces={spaces} />
              {m.shopping.n > 8 ? <T v="body" muted>{`${m.shopping.n - 8} more`}</T> : null}
              <OutlinePill label="Open the list" onPress={() => router.navigate('/shop/all')} />
            </>
          }
        >
          <TileLabel dotSpace={shopSpace?.id ?? ''} spaces={spaces}>Shopping</TileLabel>
          <T v="bodyStrong">{`${m.shopping.n} ${m.shopping.n === 1 ? 'item' : 'items'}`}</T>
          {open === 'shop' ? null : <T v="label" muted numberOfLines={1} style={{ fontFamily: type.body.fontFamily }}>{m.shopping.sub}</T>}
        </Tile>
      </View>

      {/* Everything else Today had, below the tiles until Stage 2 restyles it. */}
      <LiveTripCards />
      <GrabListCards />

      {!user && (
        <View style={{ gap: space[2] }}>
          <T v="heading">Sign in once so Focus can sort your dumps</T>
          <AccountCard />
        </View>
      )}

      {crash && (
        <Card tone="nudge">
          <T v="bodyStrong" color={c.nudgeInk}>Focus closed on you last time</T>
          <T v="caption" color={c.nudgeInk} selectable>{crash.text}</T>
          <T v="caption" color={c.nudgeInk}>Screenshot this for Claude, then tap Got it.</T>
          <Button kind="soft" label="Got it" onPress={() => { clearLastCrash(); setCrash(null); }} />
        </Card>
      )}

      {savHomeOn(state.settings, today) && (
        <Card>
          <T v="bodyStrong">Home with you today</T>
          <T v="body" muted>House jobs wait for the nap ({state.settings.savNap.start} to {state.settings.savNap.end}) or the evening. Nothing that means going out.</T>
        </Card>
      )}

      {featureOn(state.settings, 'sleep') && <SleepCard />}
      <WaitingCard />
      {featureOn(state.settings, 'punctuality') && <PunctualityCards />}
      <PermissionCard />
      <PlacesCard />

      {!state.settings.setupSeen && (
        <View style={{ flexDirection: 'row', gap: 10, alignItems: 'flex-start' }}>
          <FocusAvatar />
          <View style={{ flex: 1, gap: space[2] }}>
            <T v="body">{"Tap a tile to see all of it. Start begins the timer; stop it when you're done and Focus learns how long things really take."}</T>
            <OutlinePill label="Got it" onPress={() => updateSettings({ setupSeen: true })} />
          </View>
        </View>
      )}

      {savAway && (
        <Card>
          <T v="bodyStrong">{"A day that's yours"}</T>
          <T v="body" muted>Have a look at Week for ideas.</T>
        </Card>
      )}

      {evening && wakeTomorrow && (
        <Card>
          <T v="label" muted>Tomorrow</T>
          <T v="heading">Up by {fmtTime(wakeTomorrow.wake)}</T>
          <T v="body" muted>
            {wakeTomorrow.because.leaveAt
              ? `To leave at ${fmtTime(wakeTomorrow.because.leaveAt)} for ${wakeTomorrow.because.task.title} at ${fmtTime(wakeTomorrow.because.at)}.`
              : `${wakeTomorrow.because.task.title} at ${fmtTime(wakeTomorrow.because.at)}.`}{' '}
            Allows {state.settings.readyMin} min to get ready.
          </T>
        </Card>
      )}
    </Screen>
  );
}

/** Two half tiles side by side. An open one takes the full width, and its partner moves below. */
function Pair({ open, a, b }: { open: string | null; a: { k: string; el: React.ReactNode }; b: { k: string; el: React.ReactNode } }) {
  if (open === a.k || open === b.k) {
    const [big, small] = open === a.k ? [a, b] : [b, a];
    return (
      <View style={{ gap: 10 }}>
        {big.el}
        <View style={{ width: '48.6%' }}>{small.el}</View>
      </View>
    );
  }
  return (
    <View style={{ flexDirection: 'row', gap: 10 }}>
      <View style={{ flex: 1 }}>{a.el}</View>
      <View style={{ flex: 1 }}>{b.el}</View>
    </View>
  );
}
