// "Location stopped. Fix" on Today (brief 5 Stage 1): one slim line when the phone has stopped Focus
// noticing where she is, or its alerts are silent. Phone only. Nothing shows while all is well.
import { router } from 'expo-router';
import React from 'react';
import { Pressable, View } from 'react-native';
import { T } from './ui';
import { useLocationHealth } from '../lib/locHealth';
import { space, useColors } from '../theme';

export function LocationStrip() {
  const h = useLocationHealth();
  const c = useColors();
  if (h.ok) return null;
  return (
    <View style={{ flexDirection: 'row', alignItems: 'center', gap: space[2], minHeight: 44, paddingHorizontal: space[3], borderRadius: 12, backgroundColor: c.cautionSoft }}>
      <T v="body" color={c.cautionInk} style={{ flex: 1 }} numberOfLines={1}>{h.line}</T>
      <Pressable onPress={() => router.navigate('/location-fix')} accessibilityRole="button" accessibilityLabel={`${h.line} Fix`} hitSlop={10} style={{ paddingVertical: space[1], paddingHorizontal: space[2] }}>
        <T v="bodyStrong" color={c.cautionInk}>Fix</T>
      </Pressable>
    </View>
  );
}
