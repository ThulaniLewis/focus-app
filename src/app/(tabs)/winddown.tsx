// Wind down, built to the check-in mockup (docs/design/v3/CheckIn.dc.html): the week's check-ins as
// rings, Focus saying what's done, up to five quick questions from today with a tick or a cross,
// "Oh, I forgot…", and one Save button. A cross never marks anything missed.
import { router } from 'expo-router';
import React, { useState } from 'react';
import { Pressable, View } from 'react-native';
import { Icon } from '../../components/Icon';
import { FocusBubble } from '../../components/TodayTiles';
import { Button, Card, Screen, T } from '../../components/ui';
import { type Answer, checkInIntro, checkInQuestions, type CheckQ, toTick } from '../../lib/checkIn';
import { pastelOf, wantsPastel } from '../../lib/spaceColors';
import { useNow, useStore } from '../../lib/store';
import { radius, space, useColors } from '../../theme';
import { dayKey, fmtTime, isDoneOn, wakeFor } from '../../lib/time';
import { DAY_SHORT } from '../../lib/views';
import { awayCard } from '../../lib/awayMode';
import { useAway } from '../../lib/useAway';

const MONTH_SHORT = ['Jan', 'Feb', 'Mar', 'Apr', 'May', 'Jun', 'Jul', 'Aug', 'Sep', 'Oct', 'Nov', 'Dec'];
const FEELINGS = ['Good', 'Okay', 'Tired', 'Wired', 'Low'];

export default function WindDown() {
  const store = useStore();
  const { state, addCheckin, toggleDone, batch } = store;
  const c = useColors();
  const now = useNow(60000);
  const today = dayKey(now);
  const away = useAway();
  const saved = state.checkins.find((x) => x.day === today);
  const [answers, setAnswers] = useState<Record<string, Answer>>({});
  // The questions are fixed once the screen opens, so ticking one doesn't make the list jump.
  const [qs] = useState<CheckQ[]>(() => checkInQuestions(state, now));
  const all = { ...saved?.answers, ...answers };
  const answered = qs.filter((q) => all[q.id]).length;

  if (away) {
    // Away tonight: one short card. No room jobs, no questions about the house.
    const card = awayCard(state, away, now);
    return (
      <Screen clock={false}>
        <Card style={{ gap: space[3] }}>
          <T v="label" muted>Wind down · away</T>
          <T v="title">{card.title}</T>
          <T v="body">{card.body}</T>
          <Button label="Say something to add" onPress={() => router.navigate('/dump')} />
          <Button kind="soft" label="Done" onPress={() => router.navigate('/')} />
        </Card>
      </Screen>
    );
  }

  const tomorrow = new Date(now);
  tomorrow.setDate(now.getDate() + 1);
  const wake = wakeFor(state, dayKey(tomorrow));
  const intro = `${checkInIntro(state, now, qs.length)}${wake ? ` Up by ${fmtTime(wake.wake)} tomorrow.` : ''}`;

  const set = (id: string, a: Answer) => setAnswers((cur) => ({ ...cur, [id]: all[id] === a ? (undefined as any) : a }));
  const save = () => {
    const fresh = Object.fromEntries(Object.entries(answers).filter(([, v]) => v)) as Record<string, Answer>;
    batch('Saved check-in', () => {
      for (const id of toTick(qs, fresh)) {
        const t = state.tasks.find((x) => x.id === id);
        if (t && !isDoneOn(t, today)) toggleDone(id, today); // never un-ticks one ticked elsewhere
      }
      addCheckin(undefined, fresh);
    });
    setAnswers({});
    router.navigate('/');
  };

  return (
    <Screen
      clock={false}
      footer={
        qs.length ? (
          <>
            <T v="caption" muted style={{ textAlign: 'center' }}>{`${answered} of ${qs.length} answered · the rest can wait`}</T>
            <Pressable onPress={save} accessibilityRole="button" style={({ pressed }) => ({ height: 52, borderRadius: radius.pill, backgroundColor: c.primary, alignItems: 'center', justifyContent: 'center', opacity: pressed ? 0.85 : 1 })}>
              <T v="bodyStrong" color={c.onPrimary}>Save check-in</T>
            </Pressable>
          </>
        ) : undefined
      }
    >
      <View style={{ gap: 14, marginTop: -space[2] }}>
        <View>
          <T v="title" accessibilityRole="header">Wind down</T>
          <T v="caption" muted>{`${DAY_SHORT[now.getDay()]} ${now.getDate()} ${MONTH_SHORT[now.getMonth()]} · ${fmtTime(now)}`}</T>
        </View>
        <WeekRings today={today} answered={answered} total={qs.length} />
      </View>

      <FocusBubble text={intro} />

      {qs.length ? (
        <View style={{ gap: 10 }}>
          <T v="caption" muted>From today</T>
          {qs.map((q) => <Question key={q.id} q={q} answer={all[q.id]} onAnswer={(a) => set(q.id, a)} />)}
        </View>
      ) : null}

      <Pressable
        onPress={() => router.navigate('/dump')}
        accessibilityRole="button"
        style={({ pressed }) => ({ borderWidth: 1, borderStyle: 'dashed', borderColor: c.lineStrong, borderRadius: 18, paddingVertical: space[3], paddingHorizontal: 14, flexDirection: 'row', alignItems: 'center', gap: space[3], opacity: pressed ? 0.8 : 1 })}
      >
        <View style={{ width: 36, height: 36, borderRadius: 18, borderWidth: 1, borderColor: c.lineStrong, alignItems: 'center', justifyContent: 'center' }}>
          <Icon name="mic" size={18} color={c.ink} />
        </View>
        <View>
          <T v="body">Oh, I forgot…</T>
          <T v="caption" muted>Anything else from today</T>
        </View>
      </Pressable>

      <View style={{ gap: space[2] }}>
        <T v="caption" muted>How was today? It stays on this phone.</T>
        <View style={{ flexDirection: 'row', flexWrap: 'wrap', gap: space[2] }}>
          {FEELINGS.map((f) => {
            const on = saved?.feeling === f;
            return (
              <Pressable
                key={f}
                accessibilityRole="radio"
                accessibilityState={{ checked: on }}
                onPress={() => addCheckin(f)}
                style={{ minHeight: 44, paddingHorizontal: space[4], borderRadius: radius.pill, justifyContent: 'center', borderWidth: 1, borderColor: on ? c.ink : c.line, backgroundColor: on ? c.surfaceSunken : 'transparent' }}
              >
                <T v="body" style={{ fontSize: 15 }}>{f}</T>
              </Pressable>
            );
          })}
        </View>
      </View>
    </Screen>
  );
}

/** One question: the space's dot, the question and why, then a cross and a tick. Focus's reply shows once answered. */
function Question({ q, answer, onAnswer }: { q: CheckQ; answer?: Answer; onAnswer: (a: Answer) => void }) {
  const c = useColors();
  const { state } = useStore();
  const sp = state.spaces.find((s) => s.id === q.spaceId);
  const dot = sp && wantsPastel(sp) ? pastelOf(sp, c).ink : c.inkMuted;
  const btn = (kind: Answer) => {
    const on = answer === kind;
    const yes = kind === 'yes';
    return (
      <Pressable
        onPress={() => onAnswer(kind)}
        accessibilityRole="button"
        accessibilityLabel={yes ? 'Yes' : 'No'}
        accessibilityState={{ selected: on }}
        hitSlop={4}
        style={{
          width: 40,
          height: 40,
          borderRadius: 12,
          alignItems: 'center',
          justifyContent: 'center',
          borderWidth: 1,
          borderColor: on ? (yes ? c.spaceSageInk : c.ink) : c.line,
          backgroundColor: on ? (yes ? c.spaceSage : c.surfaceSunken) : 'transparent',
        }}
      >
        <Icon name={yes ? 'check' : 'x'} size={18} color={on ? (yes ? c.spaceSageInk : c.ink) : c.inkMuted} />
      </Pressable>
    );
  };
  return (
    <View style={{ borderWidth: 1, borderColor: answer ? c.line : c.lineStrong, borderRadius: 18, paddingVertical: space[3], paddingLeft: 14, paddingRight: space[3], gap: space[2] }}>
      <View style={{ flexDirection: 'row', alignItems: 'center', gap: space[3] }}>
        <View style={{ width: 10, height: 10, borderRadius: 5, backgroundColor: dot }} />
        <View style={{ flex: 1, minWidth: 0 }}>
          <T v="body" numberOfLines={1}>{q.title}</T>
          <T v="caption" muted numberOfLines={1}>{q.sub}</T>
        </View>
        {btn('no')}
        {btn('yes')}
      </View>
      {answer ? <T v="caption" muted style={{ marginLeft: 22 }}>{q.reply[answer]}</T> : null}
    </View>
  );
}

/** The last seven days: a sage tick for each evening with a check-in, today's ring counting answers. */
function WeekRings({ today, answered, total }: { today: string; answered: number; total: number }) {
  const c = useColors();
  const { state } = useStore();
  const base = new Date(`${today}T12:00:00`);
  const days = Array.from({ length: 7 }, (_, i) => {
    const d = new Date(base);
    d.setDate(base.getDate() - 6 + i);
    return d;
  });
  return (
    <View style={{ flexDirection: 'row', justifyContent: 'space-between' }}>
      {days.map((d) => {
        const key = dayKey(d);
        const isToday = key === today;
        const had = state.checkins.some((x) => x.day === key);
        const full = isToday ? total > 0 && answered >= total : had;
        return (
          <View key={key} style={{ alignItems: 'center', gap: 6, width: 40 }} accessible accessibilityLabel={`${DAY_SHORT[d.getDay()]}, ${full ? 'checked in' : isToday ? `${answered} of ${total}` : 'no check-in'}`}>
            <T v="caption" muted={!isToday} style={{ fontSize: 12, lineHeight: 16 }}>{DAY_SHORT[d.getDay()]}</T>
            {full ? (
              <View style={{ width: 30, height: 30, borderRadius: 15, backgroundColor: c.spaceSage, alignItems: 'center', justifyContent: 'center' }}>
                <Icon name="check" size={16} color={c.spaceSageInk} />
              </View>
            ) : (
              <View style={{ width: 30, height: 30, borderRadius: 15, borderWidth: isToday ? 2 : 1, borderStyle: isToday ? 'dashed' : 'solid', borderColor: isToday ? c.lineStrong : c.line, alignItems: 'center', justifyContent: 'center' }}>
                {isToday && total ? <T v="caption" muted style={{ fontSize: 11, lineHeight: 14 }}>{`${answered}/${total}`}</T> : null}
              </View>
            )}
          </View>
        );
      })}
    </View>
  );
}
