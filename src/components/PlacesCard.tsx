// On the phone's Today: the small 'Home since 17:42' line, and Focus asking for home when no places
// are set up yet. Phone only, and only with Home or out switched on.
import { router } from 'expo-router';
import React from 'react';
import { View } from 'react-native';
import { useDeviceRole } from '../lib/device';
import { featureOn } from '../lib/features';
import { whereLine } from '../lib/geo';
import { useGeo } from '../lib/geoStore';
import { useNow, useStore } from '../lib/store';
import { useColors } from '../theme';
import { Icon } from './Icon';
import { FocusBubble } from './TodayTiles';
import { T } from './ui';

export function usePlacesOn() {
  const { state } = useStore();
  return useDeviceRole() === 'phone' && featureOn(state.settings, 'places');
}

export function WhereLine() {
  const geo = useGeo();
  const now = useNow(60000);
  const c = useColors();
  const line = whereLine(geo, now);
  if (!usePlacesOn() || !line) return null;
  return (
    <View style={{ flexDirection: 'row', alignItems: 'center', gap: 6 }} accessible accessibilityLabel={line}>
      <Icon name="map-pin" size={14} color={c.inkMuted} />
      <T v="caption" muted>{line}</T>
    </View>
  );
}

/** No places yet: Focus asks for home. (Location stopping is the slim strip at the top of Today.) */
export function PlacesCard() {
  const on = usePlacesOn();
  const geo = useGeo();
  if (!on || geo.places.length) return null;
  return (
    <FocusBubble
      text="Tell me where home is. Then I'll know when you're out, and bring your shopping list at your food shop."
      yes={{ label: 'Add home', onPress: () => router.navigate('/place/new') }}
    />
  );
}
