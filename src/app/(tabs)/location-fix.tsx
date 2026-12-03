// Getting location going again (brief 5 Stage 1), from Today's "Location stopped. Fix". The Samsung
// settings that stop it, one at a time, each opening the right page; ticks itself off on coming back.
import Constants from 'expo-constants';
import { useFocusEffect } from 'expo-router';
import React, { useCallback, useEffect, useState } from 'react';
import { AppState, Linking, StyleSheet, View } from 'react-native';
import { Icon } from '../../components/Icon';
import { Button, Card, Header, Screen, T } from '../../components/ui';
import { useGeo } from '../../lib/geoStore';
import { useLocationHealth } from '../../lib/locHealth';
import { notificationsOk, syncTracking } from '../../lib/location';
import { checkAll, PERMISSIONS, type PermissionId } from '../../lib/permissions';
import { space, useColors } from '../../theme';

const fixOf = (id: PermissionId) => PERMISSIONS.find((p) => p.id === id)!.fix;

const openNotificationSettings = async () => {
  const pkg = Constants.expoConfig?.android?.package;
  try {
    if (!pkg) throw new Error('no package');
    await Linking.sendIntent('android.settings.APP_NOTIFICATION_SETTINGS', [{ key: 'android.provider.extra.APP_PACKAGE', value: pkg }]);
  } catch {
    await Linking.openSettings();
  }
};

const openPhoneSettings = async () => {
  try {
    await Linking.sendIntent('android.settings.SETTINGS');
  } catch {
    await Linking.openSettings();
  }
};

type Step = { key: string; name: string; how: string; on: boolean | null; button: string; fix: () => Promise<void> };

export default function LocationFix() {
  const c = useColors();
  const geo = useGeo();
  const health = useLocationHealth();
  const [on, setOn] = useState<Partial<Record<PermissionId, boolean | null>>>({});
  const [notes, setNotes] = useState<boolean | null>(null);
  const [restarted, setRestarted] = useState<string | null>(null);
  const { recheck } = health;
  const refresh = useCallback(() => {
    checkAll().then(setOn).catch(() => {});
    notificationsOk().then(setNotes).catch(() => {});
    recheck();
    // recheck changes every render; refreshing on focus and on coming back is enough.
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, []);
  useFocusEffect(refresh);
  useEffect(() => {
    const sub = AppState.addEventListener('change', (s) => {
      if (s === 'active') refresh();
    });
    return () => sub.remove();
  }, [refresh]);

  const steps: Step[] = [
    { key: 'always', name: 'Location: Allow all the time', how: 'Tap Location, then Allow all the time.', on: on['location-always'] ?? null, button: 'Open location setting', fix: fixOf('location-always') },
    { key: 'battery', name: 'Battery: Unrestricted', how: 'Tap Battery, then Unrestricted.', on: on.battery ?? null, button: 'Open Focus settings', fix: fixOf('battery') },
    {
      key: 'sleeping',
      name: 'Never sleeping apps',
      how: 'In Settings, tap Battery, then Background usage limits, then Never sleeping apps. Tap +, tick Focus, then Add.',
      on: null,
      button: 'Open Settings',
      fix: openPhoneSettings,
    },
    { key: 'notes', name: 'Focus notifications on, with sound', how: 'Turn on notifications, and make sure Focus time alerts are not set to silent.', on: notes, button: 'Open notification settings', fix: openNotificationSettings },
  ];

  const restart = async () => {
    const s = await syncTracking({ on: true, places: geo.places });
    setRestarted(s.running ? 'Location is running again.' : 'Still not running. Check the steps above, then try again.');
    refresh();
  };

  return (
    <Screen>
      <Header title="Get location going" fallback="/" />
      <T v="body">{health.ok ? 'Location is working.' : health.detail}</T>
      <T v="body" muted>Samsung phones stop apps in the background to save battery. These settings keep Focus noticing when you arrive.</T>
      <Card>
        {steps.map((s, i) => (
          <View key={s.key} style={{ gap: space[2], paddingVertical: space[3], borderBottomWidth: i === steps.length - 1 ? 0 : StyleSheet.hairlineWidth, borderBottomColor: c.line }}>
            <View style={{ flexDirection: 'row', alignItems: 'center', gap: space[3] }}>
              <Icon name={s.on ? 'check-circle' : s.on === false ? 'circle' : 'help-circle'} size={22} color={s.on ? c.primary : c.inkMuted} />
              <T v="bodyStrong" style={{ flex: 1 }}>{s.name}</T>
            </View>
            <T v="body" muted>{s.how}</T>
            {s.on ? null : <Button kind="soft" small label={s.button} onPress={() => s.fix().catch(() => {}).finally(refresh)} />}
          </View>
        ))}
      </Card>
      <Button label="Restart location" onPress={() => restart().catch(() => {})} />
      {restarted ? <T v="body" muted>{restarted}</T> : null}
    </Screen>
  );
}
