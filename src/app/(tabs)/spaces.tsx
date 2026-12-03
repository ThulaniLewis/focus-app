import { isTabletDevice, useDashMode } from '../../lib/device';
import { DashSpaces } from '../../components/DashSpace';
import { router } from 'expo-router';
import React, { useState } from 'react';
import { Alert, Pressable, StyleSheet, TextInput, View } from 'react-native';
import { Icon } from '../../components/Icon';
import { Button, Card, IconButton, Screen, T } from '../../components/ui';
import { useNow, useStore } from '../../lib/store';
import { PASTELS, pastelOf, wantsPastel } from '../../lib/spaceColors';
import { fmtTime } from '../../lib/time';
import { spaceLine } from '../../lib/todayModel';
import { font, radius, space, useColors } from '../../theme';
import type { Space } from '../../lib/types';
import { openIn } from '../../lib/views';

// Built to Spaces D (docs/design/v3/SpacesD.dc.html): every space a tile with its own pastel, two
// columns; phone-only spaces as sunken rows with a lock (never on the tablet). Outlined, never filled.
export default function Spaces() {
  const { state } = useStore();
  const [editing, setEditing] = useState(false);
  const dash = useDashMode();
  const now = useNow(60000);
  if (dash) return <DashSpaces />;
  const tablet = isTabletDevice();
  const shared = state.spaces.filter((sp) => wantsPastel(sp));
  const phoneOnly = tablet ? [] : state.spaces.filter((sp) => !wantsPastel(sp));
  return (
    <Screen clock={false}>
      <View style={{ flexDirection: 'row', alignItems: 'center', gap: space[2], marginTop: -space[2] }}>
        <T v="title" style={{ flex: 1 }} accessibilityRole="header">Spaces</T>
        <T v="body" muted style={{ fontSize: 14 }}>{fmtTime(now)}</T>
        <IconButton name={editing ? 'check' : 'edit-2'} label={editing ? 'Done editing spaces' : 'Edit spaces'} tone="quiet" onPress={() => setEditing(!editing)} />
        <IconButton name="settings" label="Settings" tone="quiet" onPress={() => router.navigate('/settings')} />
      </View>
      {editing ? (
        <>
          <T v="body" muted>Rename, recolour, add or remove spaces. Nothing is lost if you rename one.</T>
          {state.spaces.filter((sp) => !tablet || sp.privacy === 'everywhere').map((sp) => <EditRow key={sp.id} sp={sp} />)}
          <AddSpace />
        </>
      ) : (
        <>
          <View style={{ flexDirection: 'row', flexWrap: 'wrap', gap: 10 }}>
            {shared.map((sp) => <SpaceTile key={sp.id} sp={sp} now={now} />)}
          </View>
          {phoneOnly.length ? (
            <View style={{ gap: 6 }}>
              <T v="label" muted style={{ fontFamily: font.body }}>Phone only</T>
              <View style={{ flexDirection: 'row', flexWrap: 'wrap', gap: 10 }}>
                {phoneOnly.map((sp) => <PhoneRow key={sp.id} sp={sp} />)}
              </View>
            </View>
          ) : null}
        </>
      )}
    </Screen>
  );
}

/** A phone-only space: a sunken row with a lock, not a pastel tile. */
function PhoneRow({ sp }: { sp: Space }) {
  const c = useColors();
  return (
    <Pressable
      onPress={() => router.navigate(`/space/${sp.id}`)}
      accessibilityRole="button"
      accessibilityLabel={`${sp.name}, phone only`}
      style={({ pressed }) => ({ flexGrow: 1, flexBasis: '45%', flexDirection: 'row', alignItems: 'center', gap: 10, height: 52, paddingHorizontal: 14, borderRadius: 16, backgroundColor: c.surfaceSunken, opacity: pressed ? 0.8 : 1 })}
    >
      <Icon name="lock" size={18} color={c.inkMuted} />
      <T v="body" style={{ fontSize: 15, flex: 1 }} numberOfLines={1}>{sp.name}</T>
    </Pressable>
  );
}

function SpaceTile({ sp, now }: { sp: Space; now: Date }) {
  const { state } = useStore();
  const c = useColors();
  const p = pastelOf(sp, c);
  const line = spaceLine(state, sp.id, now, openIn(state, sp));
  return (
    <Pressable
      onPress={() => router.navigate(`/space/${sp.id}`)}
      accessibilityRole="button"
      accessibilityLabel={`${sp.name}. ${line}`}
      style={({ pressed }) => ({
        flexBasis: '47%',
        flexGrow: 1,
        minHeight: 108,
        borderWidth: 1,
        borderColor: c.line,
        borderRadius: radius.tile,
        paddingVertical: space[3],
        paddingHorizontal: 14,
        justifyContent: 'space-between',
        gap: space[2],
        backgroundColor: c.surface,
        opacity: pressed ? 0.8 : 1,
      })}
    >
      <View style={{ width: 36, height: 36, borderRadius: 18, backgroundColor: p.bg, alignItems: 'center', justifyContent: 'center' }}>
        <Icon name={sp.icon} size={18} color={p.ink} />
      </View>
      <View>
        <T v="bodyStrong" style={{ lineHeight: 22 }} numberOfLines={1}>{sp.name}</T>
        <T v="label" muted numberOfLines={1} style={{ fontFamily: font.body }}>{line}</T>
      </View>
    </Pressable>
  );
}

/** Pick a space's pastel: eight dots, the chosen one ringed. */
function ColourPicker({ sp }: { sp: Space }) {
  const { updateSpace } = useStore();
  const c = useColors();
  return (
    <View style={{ flexDirection: 'row', flexWrap: 'wrap', gap: space[2] }} accessibilityLabel={`Colour for ${sp.name}`}>
      {PASTELS.map((p) => {
        const on = sp.color === p;
        const col = pastelOf({ color: p }, c);
        return (
          <Pressable
            key={p}
            onPress={() => updateSpace(sp.id, { color: p })}
            accessibilityRole="radio"
            accessibilityState={{ checked: on }}
            accessibilityLabel={p}
            hitSlop={4}
            style={{ width: 36, height: 36, borderRadius: 18, backgroundColor: col.bg, borderWidth: on ? 2 : 1, borderColor: on ? col.ink : c.line, alignItems: 'center', justifyContent: 'center' }}
          >
            {on ? <Icon name="check" size={16} color={col.ink} /> : null}
          </Pressable>
        );
      })}
    </View>
  );
}

function EditRow({ sp }: { sp: Space }) {
  const { state, updateSpace, deleteSpace } = useStore();
  const c = useColors();
  const [name, setName] = useState(sp.name);
  const open = openIn(state, sp).length;
  const commit = () => name.trim() && name.trim() !== sp.name && updateSpace(sp.id, { name: name.trim() });
  const del = () =>
    Alert.alert(`Remove ${sp.name}?`, open ? `${open} open thing${open === 1 ? '' : 's'} in here will move to "No space" so nothing is lost.` : 'It is empty.', [
      { text: 'Keep', style: 'cancel' },
      { text: 'Remove', style: 'destructive', onPress: () => deleteSpace(sp.id) },
    ]);
  return (
    <Card style={{ gap: space[3] }}>
      <View style={{ flexDirection: 'row', alignItems: 'center', gap: space[2] }}>
        <Icon name={sp.icon} color={c.primary} />
        <TextInput
          value={name}
          onChangeText={setName}
          onBlur={commit}
          onSubmitEditing={commit}
          accessibilityLabel={`Name for ${sp.name}`}
          style={{ flex: 1, fontFamily: font.bodyStrong, fontSize: 17, color: c.ink, backgroundColor: c.surfaceSunken, borderRadius: radius.sm, paddingHorizontal: space[3], minHeight: 46 }}
        />
        {sp.kind === 'general' ? <IconButton name="trash-2" label={`Remove ${sp.name}`} tone="quiet" onPress={del} /> : null}
      </View>
      {wantsPastel(sp) ? <ColourPicker sp={sp} /> : null}
      {sp.kind === 'private' ? (
        <T v="caption" muted>Always phone only. Never shown on a tablet or read aloud.</T>
      ) : (
        <Pressable
          onPress={() => updateSpace(sp.id, { privacy: sp.privacy === 'phone' ? 'everywhere' : 'phone' })}
          style={{ flexDirection: 'row', alignItems: 'center', gap: space[2], minHeight: 40 }}
          accessibilityRole="switch"
          accessibilityState={{ checked: sp.privacy === 'phone' }}
        >
          <Icon name={sp.privacy === 'phone' ? 'lock' : 'unlock'} size={18} color={sp.privacy === 'phone' ? c.primary : c.inkMuted} />
          <T v="label" muted style={{ flex: 1 }}>
            {sp.privacy === 'phone' ? 'Phone only. Tap to show on tablets too' : 'Shows on tablets too. Tap to keep on phone only'}
          </T>
        </Pressable>
      )}
    </Card>
  );
}

function AddSpace() {
  const { addSpace } = useStore();
  const c = useColors();
  const [name, setName] = useState('');
  const add = () => {
    if (!name.trim()) return;
    addSpace(name);
    setName('');
  };
  return (
    <Card tone="soft" style={{ gap: space[3] }}>
      <T v="bodyStrong">New space</T>
      <TextInput
        value={name}
        onChangeText={setName}
        onSubmitEditing={add}
        placeholder="e.g. Work, Allotment, Garden"
        placeholderTextColor={c.inkMuted}
        style={{ fontFamily: font.body, fontSize: 17, color: c.ink, backgroundColor: c.surface, borderRadius: radius.sm, paddingHorizontal: space[3], minHeight: 48, borderWidth: StyleSheet.hairlineWidth, borderColor: c.line }}
      />
      <Button label="Add space" onPress={add} disabled={!name.trim()} />
    </Card>
  );
}
