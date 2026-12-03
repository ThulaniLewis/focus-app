// The tablet's home screen on the kitchen wall, built to Dash D (docs/design/v3/DashD.dc.html): a big
// clock, weather with high and low, "Day ends", the Now card, Next in order, Focus's bubble and the
// spaces as pastel tiles, four across. Outlined, never filled; rose only for Start, the mic and the tab.
// It's a shared screen: nothing from Just for me, Money or sleep ever appears here.
import { useKeepAwake } from 'expo-keep-awake';
import { router } from 'expo-router';
import React, { useEffect, useState } from 'react';
import { Pressable, ScrollView, Text, View } from 'react-native';
import { useSafeAreaInsets } from 'react-native-safe-area-context';
import { featureOn } from '../lib/features';
import { useWeather } from './WeatherCard';
import { useNow, useStore } from '../lib/store';
import { isPrivateSpace } from '../lib/sync';
import { font, useColors, type Colors } from '../theme';
import { addMin, agendaFor, dayKey, elapsedSec, fmtElapsed, fmtTime, roomNameOf } from '../lib/time';
import type { Space, State } from '../lib/types';
import { pastelOf, wantsPastel } from '../lib/spaceColors';
import { spaceLine, todayModel } from '../lib/todayModel';
import { openIn } from '../lib/views';
import { FocusBubble } from './TodayTiles';
import { topPicks } from './Focus';
import { Icon } from './Icon';
import { openRoundStop, openStopFlow } from './Session';
import { timerLeft, useTimers } from '../lib/timers';
import { avoidFirst } from '../lib/roomMode';
import { savHomeOn, waitingFor, waitPicks } from '../lib/comeUp';
import { openAvoidSheet } from './Avoid';

import { useDash } from './dashPalette';
export { useDash };

const DAYS = ['Sunday', 'Monday', 'Tuesday', 'Wednesday', 'Thursday', 'Friday', 'Saturday'];
const MONTHS = ['January', 'February', 'March', 'April', 'May', 'June', 'July', 'August', 'September', 'October', 'November', 'December'];

/** Night: from 22:00 to 06:30 the Dash dims right down to the clock and tomorrow's first thing. */
const isNight = (d: Date) => d.getHours() >= 22 || d.getHours() * 60 + d.getMinutes() < 6 * 60 + 30;

export function L({ children, size, color: colorIn, display, weight, style, lines }: { children: React.ReactNode; size: number; color?: string; display?: boolean; weight?: 'strong'; style?: object; lines?: number }) {
  const D = useDash();
  const color = colorIn ?? D.ink;
  return (
    <Text
      numberOfLines={lines}
      style={[
        { color, fontSize: size, lineHeight: Math.round(size * 1.18), fontFamily: display ? font.display : weight ? font.bodyStrong : font.body },
        style,
      ]}
    >
      {children}
    </Text>
  );
}

export function Tile({ children, tone = 'plain', onPress, label }: { children: React.ReactNode; tone?: 'plain' | 'primary'; onPress?: () => void; label?: string }) {
  const D = useDash();
  const body = (
    <View
      style={{
        flex: 1,
        backgroundColor: tone === 'primary' ? D.primary : 'transparent',
        borderWidth: tone === 'primary' ? 0 : 1,
        borderColor: D.line,
        borderRadius: 24,
        paddingVertical: 24,
        paddingHorizontal: 28,
        gap: 10,
      }}
    >
      {children}
    </View>
  );
  return onPress ? (
    <Pressable onPress={onPress} accessibilityRole="button" accessibilityLabel={label} style={{ flex: 1 }}>
      {body}
    </Pressable>
  ) : (
    <View style={{ flex: 1 }}>{body}</View>
  );
}

export function BigButton({ label, onPress, ghost, onPrimary }: { label: string; onPress: () => void; ghost?: boolean; onPrimary?: boolean }) {
  const D = useDash();
  return (
    <Pressable
      onPress={onPress}
      accessibilityRole="button"
      style={{
        minHeight: 56,
        paddingHorizontal: 28,
        borderRadius: 999,
        alignItems: 'center',
        justifyContent: 'center',
        backgroundColor: onPrimary ? (ghost ? 'transparent' : D.onPrimary) : ghost ? 'transparent' : D.primary,
        borderWidth: ghost ? 1 : 0,
        borderColor: onPrimary ? D.onPrimary : D.ghost,
      }}
    >
      <L size={22} weight="strong" color={onPrimary ? (ghost ? D.onPrimary : D.primary) : ghost ? D.ink : D.onPrimary}>{label}</L>
    </Pressable>
  );
}

function RailButton({ icon, label, active, onPress }: { icon: string; label: string; active?: boolean; onPress: () => void }) {
  const D = useDash();
  return (
    <Pressable
      onPress={onPress}
      accessibilityRole="button"
      accessibilityLabel={label}
      accessibilityState={{ selected: !!active }}
      style={{ width: 96, minHeight: 72, alignItems: 'center', justifyContent: 'center', gap: 4 }}
    >
      <Icon name={icon} size={28} color={active ? D.primary : D.muted} />
      <L size={15} weight={active ? 'strong' : undefined} color={active ? D.primary : D.muted}>{label}</L>
    </Pressable>
  );
}

export type DashTab = 'today' | 'spaces' | 'home' | 'shop' | 'kitchen' | 'sav' | 'room' | 'settings';

/** Samsung's taskbar along the bottom ("Tablet Dash, fixed": kept clear, 72 high). Android reports it as an inset when it's pinned. */
const TASKBAR_CLEAR = 72;
const MIC = 72;

/** How much of the bottom of the screen the Dash keeps clear for the taskbar. */
export function useBottomClear() {
  const insets = useSafeAreaInsets();
  return Math.max(insets.bottom, TASKBAR_CLEAR);
}

/** The tablet's frame: a rail of big buttons down the left, the screen on the right, the mic floating above the taskbar. */
export function DashShell({ active, children }: { active: DashTab; children: React.ReactNode }) {
  const D = useDash();
  const { state } = useStore();
  const clear = useBottomClear();
  const shopping = state.spaces.find((s) => s.kind === 'shopping');
  const home = state.spaces.find((s) => s.kind === 'home');
  return (
    <View style={{ flex: 1, backgroundColor: D.bg, flexDirection: 'row' }}>
      <View style={{ width: 112, backgroundColor: D.rail, borderRightWidth: 1, borderRightColor: D.line, alignItems: 'center', gap: 8, paddingTop: 20, paddingBottom: clear + 12 }}>
        <RailButton icon="home" label="Today" active={active === 'today'} onPress={() => router.navigate('/')} />
        <RailButton icon="grid" label="Spaces" active={active === 'spaces'} onPress={() => router.navigate('/spaces')} />
        <RailButton icon="key" label="Home" active={active === 'home'} onPress={() => home && router.navigate(`/space/${home.id}`)} />
        <RailButton icon="shopping-cart" label="Shop" active={active === 'shop'} onPress={() => shopping && router.navigate(`/space/${shopping.id}`)} />
        <RailButton icon="clock" label="Kitchen" active={active === 'kitchen'} onPress={() => router.navigate('/kitchen')} />
        <RailButton icon="moon" label="Bedtime" active={active === 'sav'} onPress={() => router.navigate('/bedtime')} />
        <View style={{ flex: 1 }} />
        <RailButton icon="settings" label="Settings" active={active === 'settings'} onPress={() => router.navigate('/tablet-settings')} />
      </View>
      <View style={{ flex: 1, paddingBottom: clear }}>
        {children}
        <Pressable
          onPress={() => router.navigate('/dump')}
          accessibilityRole="button"
          accessibilityLabel="Talk to Focus"
          style={{ position: 'absolute', bottom: clear + 8, alignSelf: 'center', width: MIC, height: MIC, borderRadius: MIC / 2, backgroundColor: D.primary, alignItems: 'center', justifyContent: 'center' }}
        >
          <Icon name="mic" size={34} color={D.onPrimary} />
        </Pressable>
      </View>
    </View>
  );
}

/** What the Dash shows, worked out from the state. Private spaces are left out everywhere. */
export function dashModel(state: State, now: Date) {
  const day = dayKey(now);
  const shared = (spaceId?: string) => !isPrivateSpace(spaceId, state.spaces);
  const agenda = agendaFor(state, day).filter((a) => !a.done && shared(a.task.spaceId));

  const round = state.settings.round;
  const running = state.tasks.find((t) => t.timer?.startedAt && !t.done && shared(t.spaceId));
  const pick = topPicks(state, day, now, 8).find((p) => p.task.kind !== 'event' && shared(p.task.spaceId));

  const leave = agenda.find((a) => a.leaveAt && a.leaveAt.getTime() >= now.getTime() - 60000);
  const upcoming = agenda.filter((a) => a.at.getTime() >= now.getTime());
  const next = upcoming[0];
  const then = upcoming[1];

  const shopping = state.spaces.find((s) => s.kind === 'shopping');
  const toBuy = shopping ? state.tasks.filter((t) => t.spaceId === shopping.id && !t.done) : [];

  const tomorrow = dayKey(addMin(now, 24 * 60));
  const firstTomorrow = agendaFor(state, tomorrow).filter((a) => !a.done && shared(a.task.spaceId))[0];
  // The morning that's coming next: after midnight (before 06:30) that's today's, not tomorrow's.
  const beforeMorning = now.getHours() * 60 + now.getMinutes() < 6 * 60 + 30;
  const firstMorning = beforeMorning
    ? agendaFor(state, day).find((a) => !a.done && shared(a.task.spaceId) && a.at.getTime() >= now.getTime())
    : firstTomorrow;

  return { round, running, pick, leave, next, then, shopping, toBuy, firstTomorrow, firstMorning, morningIsToday: beforeMorning };
}

export function TabletDash() {
  const D = useDash();
  const c = useColors();
  useKeepAwake(); // stays on while the Dash is showing (it lives on the charger)
  const store = useStore();
  const { state, startTimer, toggleDone, waitingNotNow } = store;
  const { timers } = useTimers();
  const now = useNow(1000);
  const [wokeAt, setWokeAt] = useState<number | null>(null);
  const [showPick, setShowPick] = useState(false);
  const weather = useWeather(state.settings.weatherPlace, featureOn(state.settings, 'weather'));
  const day = dayKey(now);
  const m = dashModel(state, now);
  const roomName = (s?: string) => roomNameOf(state.settings.rooms, s);

  // Night mode wakes for two minutes when tapped.
  const awake = wokeAt !== null && now.getTime() - wokeAt < 2 * 60000;
  useEffect(() => {
    if (!isNight(now)) setWokeAt(null);
  }, [now.getHours()]);

  if (isNight(now) && !awake) {
    const f = m.firstMorning;
    return (
      <Pressable onPress={() => setWokeAt(Date.now())} accessibilityLabel="Wake Focus" style={{ flex: 1, backgroundColor: D.nightBg, alignItems: 'center', justifyContent: 'center', gap: 40 }}>
        <L size={160} display color={D.nightClock}>{fmtTime(now)}</L>
        {f ? (
          <View style={{ flexDirection: 'row', gap: 24 }}>
            <View style={{ borderWidth: 1, borderColor: D.nightText, borderRadius: 24, paddingVertical: 20, paddingHorizontal: 28, gap: 4, minWidth: 300 }}>
              <L size={16} color={D.nightText}>{m.morningIsToday ? 'This morning, first thing' : 'Tomorrow, first thing'}</L>
              <L size={28} display color={D.nightText}>{`${fmtTime(f.at)} ${f.task.title}`}</L>
            </View>
            {f.leaveAt ? (
              <View style={{ borderWidth: 1, borderColor: D.nightText, borderRadius: 24, paddingVertical: 20, paddingHorizontal: 28, gap: 4, minWidth: 300 }}>
                <L size={16} color={D.nightText}>Leave by</L>
                <L size={28} display color={D.nightText}>{fmtTime(f.leaveAt)}</L>
              </View>
            ) : null}
          </View>
        ) : null}
        <L size={18} color={D.nightText}>Tap anywhere to wake Focus</L>
      </Pressable>
    );
  }

  // The tablet is a shared screen: anything from a phone-only space is left out before the model sees it.
  const sharedState = { ...state, tasks: state.tasks.filter((t) => !isPrivateSpace(t.spaceId, state.spaces)) };
  const tm = todayModel(sharedState, now);
  const waiting = waitingFor(state, now);
  const waitList = waiting ? waitPicks(state, now, waiting) : [];
  const minsToLeave = m.leave?.leaveAt ? Math.round((m.leave.leaveAt.getTime() - now.getTime()) / 60000) : null;
  const w = weather?.kind === 'ok' ? weather.weather : null;
  const weatherLine = w ? `${w.temp}°, ${w.summary}` : weather?.kind === 'error' ? 'No weather right now' : null;
  const spaces = state.spaces.filter((sp) => wantsPastel(sp));

  return (
    <DashShell active="today">
      <View style={{ flex: 1, flexDirection: 'row', paddingTop: 28, paddingHorizontal: 36, gap: 32 }}>
        {/* Left: the clock, the weather, Now and Next. */}
        <ScrollView style={{ width: 400, flexGrow: 0 }} contentContainerStyle={{ gap: 18, paddingBottom: 24 }}>
          <View>
            <L size={88} display style={{ lineHeight: 92, letterSpacing: -2 }}>{fmtTime(now)}</L>
            <L size={18} color={D.muted}>{`${DAYS[now.getDay()]} ${now.getDate()} ${MONTHS[now.getMonth()]}`}</L>
          </View>
          <View style={{ gap: 6 }}>
            {weatherLine ? (
              <View style={{ flexDirection: 'row', alignItems: 'center', gap: 10 }}>
                <Icon name={w?.rainFrom ? 'cloud-rain' : 'cloud'} size={22} color={D.muted} />
                <L size={16} color={D.muted}>{w ? `${weatherLine} · high ${w.high}°, low ${w.low}°` : weatherLine}</L>
              </View>
            ) : null}
            <View style={{ flexDirection: 'row', alignItems: 'center', gap: 10 }}>
              <Icon name="moon" size={22} color={D.muted} />
              <L size={16} color={D.muted}>{`Day ends ${state.settings.dayEnd}`}</L>
            </View>
            {m.leave?.leaveAt ? (
              <View style={{ flexDirection: 'row', alignItems: 'center', gap: 10 }}>
                <Icon name="navigation" size={22} color={D.ink} />
                <L size={16} weight="strong">{`Leave by ${fmtTime(m.leave.leaveAt)}${minsToLeave !== null && minsToLeave >= 1 && minsToLeave < 90 ? `, in ${minsToLeave} min` : minsToLeave !== null && minsToLeave < 1 ? ', now' : ''} · ${m.leave.task.title}`}</L>
              </View>
            ) : null}
          </View>

          {/* Now */}
          <View style={{ borderWidth: 1, borderColor: D.line, borderRadius: 24, padding: 22, gap: 10 }}>
            <L size={14} color={D.muted}>{waiting ? `While you wait · ${waiting.title} ${fmtTime(waiting.until)}` : 'Now'}</L>
            {m.round ? (
              <>
                <L size={30} display lines={2}>{`In the ${(roomName(m.round.room) ?? m.round.room).toLowerCase()}`}</L>
                <L size={16} color={D.muted}>{fmtElapsed(elapsedSec(m.round, now))}</L>
                <BigButton label="Stop" onPress={() => openRoundStop(day)} />
              </>
            ) : m.running ? (
              <>
                <L size={30} display lines={2}>{m.running.title}</L>
                <L size={16} color={D.muted}>{`${fmtElapsed(elapsedSec(m.running.timer, now))}${m.running.estimateMin ? ` of about ${m.running.estimateMin} min` : ''}`}</L>
                <BigButton label="Stop" onPress={() => openStopFlow(m.running!.id, day)} />
              </>
            ) : waiting ? (
              <>
                {waitList.length ? (
                  waitList.map((t) => (
                    <Pressable key={t.id} onPress={() => startTimer(t.id)} accessibilityRole="button" accessibilityLabel={`Start ${t.title}`} style={{ flexDirection: 'row', alignItems: 'center', gap: 12, minHeight: 48 }}>
                      <Icon name="play-circle" size={26} color={D.primary} />
                      <L size={20} lines={1} style={{ flex: 1 }}>{t.title}</L>
                      {t.estimateMin ? <L size={15} color={D.muted}>{`${t.estimateMin} min`}</L> : null}
                    </Pressable>
                  ))
                ) : (
                  <L size={20} color={D.muted}>Nothing small left. Sit down for a minute.</L>
                )}
                <BigButton ghost label="Not now" onPress={() => waitingNotNow(waiting.key)} />
              </>
            ) : m.pick && m.pick.task.room && avoidFirst(state.settings, m.pick.task.room, now) && !showPick ? (
              // Skipped or avoided three days running: a smaller way in first.
              <>
                <L size={26} display lines={2}>{`The ${(roomName(m.pick.task.room) ?? m.pick.task.room).toLowerCase()} has been hard to start lately`}</L>
                <L size={16} color={D.muted}>{"That's fine. Want a smaller way in?"}</L>
                <BigButton label="A smaller way in" onPress={() => openAvoidSheet(store, m.pick!.task.room!)} />
                <BigButton ghost label="Show the job" onPress={() => setShowPick(true)} />
              </>
            ) : m.pick ? (
              <>
                <L size={30} display lines={2}>{m.pick.task.title}</L>
                <L size={16} color={D.muted}>{[roomName(m.pick.task.room), m.pick.task.estimateMin ? `about ${m.pick.task.estimateMin} minutes` : null].filter(Boolean).join(', ') || ' '}</L>
                <BigButton label="Start" onPress={() => startTimer(m.pick!.task.id)} />
                <Pressable onPress={() => toggleDone(m.pick!.task.id, day)} accessibilityRole="button" style={{ alignSelf: 'center', minHeight: 44, justifyContent: 'center' }}>
                  <L size={15} color={D.muted}>Already done</L>
                </Pressable>
              </>
            ) : (
              <>
                <L size={30} display>All clear</L>
                <L size={16} color={D.muted}>Nothing waiting. Tap the mic if something comes up.</L>
              </>
            )}
          </View>

          {/* Next, in order */}
          <View>
            <L size={14} color={D.muted} style={{ marginBottom: 4 }}>Next, in order</L>
            {tm.next.length ? (
              tm.next.slice(0, 4).map((l, i) => (
                <View key={l.id} style={{ flexDirection: 'row', alignItems: 'center', gap: 12, minHeight: 52, borderTopWidth: i ? 1 : 0, borderTopColor: D.line }}>
                  <View style={{ width: 10, height: 10, borderRadius: 5, backgroundColor: dotInk(l.spaceId, state.spaces, c) }} />
                  <L size={17} lines={1} style={{ flex: 1 }}>{l.when ? `${l.title}, ${l.when}` : l.title}</L>
                </View>
              ))
            ) : (
              <L size={17} color={D.muted}>Nothing after this.</L>
            )}
          </View>
        </ScrollView>

        {/* Right: what's going on, Focus's bubble, then every shared space. */}
        <ScrollView style={{ flex: 1 }} contentContainerStyle={{ gap: 18, paddingBottom: MIC + 32 }}>
          <View style={{ flexDirection: 'row', flexWrap: 'wrap', justifyContent: 'flex-end', gap: 10 }}>
            {timers.slice(0, 3).map((t) => {
              const up = t.endsAt <= now.getTime();
              return (
                <Pressable
                  key={t.id}
                  onPress={() => router.navigate('/kitchen')}
                  accessibilityLabel={`${t.label}, ${timerLeft(t, now.getTime())}. Open timers`}
                  style={{ flexDirection: 'row', alignItems: 'center', gap: 8, borderWidth: 1, borderColor: up ? D.primary : D.line, backgroundColor: up ? D.primary : 'transparent', borderRadius: 999, paddingVertical: 8, paddingHorizontal: 16 }}
                >
                  <Icon name="clock" size={18} color={up ? D.onPrimary : D.ink} />
                  <L size={17} weight="strong" color={up ? D.onPrimary : D.ink}>{`${t.label}  ${timerLeft(t, now.getTime())}`}</L>
                </Pressable>
              );
            })}
            {savHomeOn(state.settings, day) ? (
              <View style={{ borderWidth: 1, borderColor: D.line, borderRadius: 999, paddingVertical: 8, paddingHorizontal: 16 }}>
                <L size={15}>Home with you today</L>
              </View>
            ) : null}
            <Pressable
              onPress={() => router.navigate('/comeup')}
              accessibilityRole="button"
              style={{ flexDirection: 'row', alignItems: 'center', gap: 8, borderWidth: 1, borderColor: D.ghost, borderRadius: 999, paddingVertical: 8, paddingHorizontal: 16 }}
            >
              <Icon name="plus" size={16} color={D.ink} />
              <L size={15}>{"Something's come up"}</L>
            </Pressable>
            <View style={{ flexDirection: 'row', alignItems: 'center', gap: 6, paddingVertical: 8, paddingHorizontal: 4 }}>
              <Icon name="users" size={15} color={D.muted} />
              <L size={14} color={D.muted}>Shared screen</L>
            </View>
          </View>

          <FocusBubble text={tm.focusLine} />

          <View style={{ flexDirection: 'row', flexWrap: 'wrap', gap: 14 }}>
            {spaces.map((sp) => <DashSpaceTile key={sp.id} sp={sp} now={now} />)}
          </View>
        </ScrollView>
      </View>
    </DashShell>
  );
}

const dotInk = (spaceId: string | undefined, spaces: Space[], c: Colors) => {
  const sp = spaces.find((x) => x.id === spaceId);
  return sp && wantsPastel(sp) ? pastelOf(sp, c).ink : c.inkMuted;
};

/** A space on the Dash: the pastel circle, the name and what's next in it. Four across. */
export function DashSpaceTile({ sp, now }: { sp: Space; now: Date }) {
  const D = useDash();
  const c = useColors();
  const { state } = useStore();
  const p = pastelOf(sp, c);
  const line = spaceLine(state, sp.id, now, openIn(state, sp));
  return (
    <Pressable
      onPress={() => router.navigate(`/space/${sp.id}`)}
      accessibilityRole="button"
      accessibilityLabel={`${sp.name}, ${line}`}
      style={({ pressed }) => ({ width: '23%', flexGrow: 1, minHeight: 120, borderWidth: 1, borderColor: D.line, borderRadius: 20, paddingVertical: 12, paddingHorizontal: 14, justifyContent: 'space-between', gap: 8, opacity: pressed ? 0.8 : 1 })}
    >
      <View style={{ width: 36, height: 36, borderRadius: 18, backgroundColor: p.bg, alignItems: 'center', justifyContent: 'center' }}>
        <Icon name={sp.icon ?? 'folder'} size={20} color={p.ink} />
      </View>
      <View>
        <L size={16} weight="strong" lines={1}>{sp.name}</L>
        <L size={13} color={D.muted} lines={1}>{line}</L>
      </View>
    </Pressable>
  );
}
