// Dev report: built to "Dev report and note for Claude" (docs/design/improvements/project/DevReport.dc.html).
import { router } from 'expo-router';
import * as Updates from 'expo-updates';
import React, { useEffect, useState } from 'react';
import { Pressable, Share, View } from 'react-native';
import { Icon } from '../../components/Icon';
import { Button, Card, Header, Screen, T } from '../../components/ui';
import { buildReport, weekSummary } from '../../lib/devlog';
import { isTabletDevice } from '../../lib/device';
import { useGeo } from '../../lib/geoStore';
import { loadTrace, type TraceEntry, traceLines } from '../../lib/locTrace';
import { pretendArrive } from '../../lib/location';
import { typeInfo } from '../../lib/placeTypes';
import { previousScreen } from '../../lib/screens';
import { useStore } from '../../lib/store';
import { isPrivateTask } from '../../lib/sync';
import type { Task } from '../../lib/types';
import { radius, space, type, useColors } from '../../theme';

function Stat({ label, value }: { label: string; value: string }) {
  const c = useColors();
  return (
    <View style={{ flex: 1, backgroundColor: c.surfaceSunken, borderRadius: radius.sm, paddingVertical: space[2], paddingHorizontal: space[3] }}>
      <T v="label" muted>{label}</T>
      <T v="title" style={{ fontSize: type.wallBody.fontSize, lineHeight: type.wallBody.lineHeight + space[1] }}>{value}</T>
    </View>
  );
}

/** Which build and update is running, so it's clear what's on the phone. */
function buildLine(): string {
  const update = Updates.isEmbeddedLaunch
    ? 'the one built in (no update downloaded yet)'
    : `${Updates.updateId?.slice(0, 8) ?? 'unknown'}${Updates.createdAt ? ` from ${Updates.createdAt.toISOString().slice(0, 10)}` : ''}`;
  return `Runtime ${Updates.runtimeVersion ?? 'unknown'}, channel ${Updates.channel ?? 'none'}, update ${update}.`;
}

export default function DevReport() {
  const { state } = useStore();
  const c = useColors();
  const geo = useGeo();
  const phone = !isTabletDevice();
  const [includePrivate, setIncludePrivate] = useState(false);
  const [trace, setTrace] = useState<TraceEntry[]>([]);
  const [tested, setTested] = useState<string | null>(null);
  useEffect(() => {
    if (phone) loadTrace().then(setTrace).catch(() => {});
  }, [phone]);
  const now = new Date();
  const nameOf = (id: string) => {
    const p = geo.places.find((x) => x.id === id);
    return !p ? 'a deleted place' : includePrivate ? p.name : typeInfo(p.type).label.toLowerCase();
  };
  const recent = phone ? traceLines(trace, nameOf, new Date(now.getTime() - 86400000)).slice(-6) : [];
  const week = weekSummary(state.devLog, now);
  const last = [...(state.devLog ?? [])].reverse().find((e) => e.kind === 'dictation');
  const hide = (t: { title: string; spaceId?: string }) => (!includePrivate && isPrivateTask(t as Task, state.spaces) ? 'private item' : t.title);
  const lastPrivate = last?.kind === 'dictation' && [...last.made, ...last.ticked, ...last.started].some((t) => isPrivateTask(t as Task, state.spaces));

  const download = () => {
    const report = buildReport(state, { includePrivate, now: new Date(), device: phone ? 'phone' : 'tablet', build: buildLine(), trace: phone ? { entries: trace, nameOf } : undefined });
    Share.share({ title: 'Focus dev report', message: report }).catch(() => {});
  };

  return (
    <Screen>
      <Header title="Dev report" fallback="/settings" />
      <Pressable
        accessibilityRole="button"
        accessibilityLabel="Note for Claude"
        onPress={() => router.navigate(`/note?from=${encodeURIComponent(previousScreen())}`)}
        style={({ pressed }) => ({ minHeight: 56, borderRadius: radius.sm, backgroundColor: c.primary, flexDirection: 'row', alignItems: 'center', justifyContent: 'center', gap: space[3], opacity: pressed ? 0.8 : 1 })}
      >
        <Icon name="mic" size={20} color={c.onPrimary} />
        <T v="bodyStrong" color={c.onPrimary}>Note for Claude</T>
      </Pressable>
      <T v="label" muted style={{ marginTop: -space[2] }}>{"Saves what you say, plus the screen you're on"}</T>

      <Card>
        <T v="bodyStrong">This week</T>
        <View style={{ flexDirection: 'row', gap: space[2] }}>
          <Stat label="Dictations" value={String(week.dictations)} />
          <Stat label="Tasks made" value={String(week.tasksMade)} />
        </View>
        <View style={{ flexDirection: 'row', gap: space[2] }}>
          <Stat label="Skipped or moved" value={String(week.skippedOrMoved)} />
          <Stat label="Claude cost" value={`$${week.costUsd.toFixed(2)}`} />
        </View>
        <T v="caption" muted>{`${week.calls} Claude call${week.calls === 1 ? '' : 's'} at list prices`}</T>
      </Card>

      <Card>
        <T v="bodyStrong">You said, Focus made</T>
        {last && last.kind === 'dictation' ? (
          <>
            <T v="body" muted style={{ backgroundColor: c.surfaceSunken, borderRadius: radius.sm, paddingVertical: space[2], paddingHorizontal: space[3] }}>
              {!includePrivate && lastPrivate ? 'private item' : `"${last.said}"`}
            </T>
            {last.ticked.length ? <T v="body">{`Ticked: ${last.ticked.map(hide).join(', ')}`}</T> : null}
            {last.started.length ? <T v="body">{`Started: ${last.started.map(hide).join(', ')}`}</T> : null}
            <T v="body">{last.made.length ? `Made: ${last.made.map(hide).join(', ')}` : 'Made: nothing new'}</T>
          </>
        ) : (
          <T v="body" muted>Nothing yet. Talk it through once and it shows here.</T>
        )}
      </Card>

      {phone ? (
        <Card>
          <T v="bodyStrong">Location trace</T>
          {recent.length ? recent.map((l, i) => <T key={i} v="caption">{l.slice(2)}</T>) : <T v="body" muted>Nothing logged yet. It fills up as you move about.</T>}
          <T v="caption" muted>Last day shown. The report has 3 days. Kept 14 days, on this phone only.</T>
        </Card>
      ) : null}

      {phone && geo.places.length ? (
        <Card>
          <T v="bodyStrong">{"Pretend I've arrived at…"}</T>
          <T v="caption" muted>{"Runs the real arrival for that place now: the list, the cards and the notification. Where Focus thinks you are doesn't change."}</T>
          <View style={{ flexDirection: 'row', flexWrap: 'wrap', gap: space[2] }}>
            {geo.places.map((p) => (
              <Button
                key={p.id}
                kind="soft"
                small
                label={p.name}
                onPress={() => {
                  setTested(`Trying ${p.name}…`);
                  pretendArrive(p.id)
                    .then((r) => {
                      setTested(r);
                      return loadTrace().then(setTrace);
                    })
                    .catch(() => setTested("Couldn't run the test."));
                }}
              />
            ))}
          </View>
          {tested ? <T v="body" muted>{tested}</T> : null}
        </Card>
      ) : null}

      <T v="caption" muted>{buildLine()}</T>

      <Pressable
        onPress={() => setIncludePrivate(!includePrivate)}
        accessibilityRole="switch"
        accessibilityState={{ checked: includePrivate }}
        accessibilityLabel="Include private items"
        style={{ minHeight: 52, flexDirection: 'row', alignItems: 'center', justifyContent: 'space-between', backgroundColor: c.surface, borderWidth: 1, borderColor: c.line, borderRadius: radius.md, paddingHorizontal: space[4] }}
      >
        <T v="body">Include private items</T>
        <View style={{ width: 24, height: 24, borderRadius: space[1] + 2, borderWidth: 2, borderColor: includePrivate ? c.primary : c.lineStrong, backgroundColor: includePrivate ? c.primary : 'transparent', alignItems: 'center', justifyContent: 'center' }}>
          {includePrivate ? <Icon name="check" size={16} color={c.onPrimary} /> : null}
        </View>
      </Pressable>

      <Button kind="outline" label="Download report" onPress={download} />
    </Screen>
  );
}
