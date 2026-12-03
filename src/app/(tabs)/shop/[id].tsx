// The shopping list at the shop (brief 5 Stage 1): everything to buy from every space, grouped by
// space, the Shopping space first. Opens from the arrival card. Ticks stay visible till she leaves the
// screen, so a mis-tap can be undone. Restyled in Stage 2.
import { router } from 'expo-router';
import React, { useState } from 'react';
import { StyleSheet, View } from 'react-native';
import { Button, Check, Header, Screen, T } from '../../../components/ui';
import { isToBuy, shoppingSpaceId } from '../../../lib/geo';
import { useStore } from '../../../lib/store';
import type { Task } from '../../../lib/types';
import { space, useColors } from '../../../theme';

export default function ShopList() {
  const { state, toggleDone } = useStore();
  const c = useColors();
  const shopId = shoppingSpaceId(state);
  // Ticked here: kept on screen, so a mis-tap can be undone.
  const [tickedHere, setTickedHere] = useState<Set<string>>(() => new Set());
  const items = state.tasks.filter((t) => isToBuy(t, shopId) && (!t.done || tickedHere.has(t.id)));
  const groups = new Map<string, Task[]>();
  for (const t of items) groups.set(t.spaceId ?? '', [...(groups.get(t.spaceId ?? '') ?? []), t]);
  const order = [...groups.keys()].sort((a, b) => (a === shopId ? -1 : b === shopId ? 1 : (groups.get(b)?.length ?? 0) - (groups.get(a)?.length ?? 0)));
  const left = items.filter((t) => !t.done).length;
  const nameOf = (id: string) => state.spaces.find((s) => s.id === id)?.name ?? 'Other';
  const tick = (t: Task) => {
    setTickedHere((s) => new Set(s).add(t.id));
    toggleDone(t.id);
  };

  return (
    <Screen>
      <Header title="Your shopping list" fallback="/" />
      <T v="body" muted>{left ? `${left} ${left === 1 ? 'thing' : 'things'} to get, from every space.` : 'All got. Nothing left to buy.'}</T>
      {order.map((sid) => (
        <View key={sid || 'none'} style={{ gap: space[1] }}>
          <T v="label" muted>{nameOf(sid)}</T>
          {groups.get(sid)!.map((t) => (
            <View key={t.id} style={[styles.row, { borderTopColor: c.line }]}>
              <Check on={t.done} onPress={() => tick(t)} label={t.title} />
              <T v="heading" muted={t.done} style={[{ flex: 1 }, t.done ? { textDecorationLine: 'line-through' } : null]}>{t.title}</T>
            </View>
          ))}
        </View>
      ))}
      <Button kind="soft" label="Done" onPress={() => (router.canGoBack() ? router.back() : router.navigate('/'))} />
    </Screen>
  );
}

const styles = StyleSheet.create({
  row: { flexDirection: 'row', gap: space[3], alignItems: 'center', minHeight: 56, borderTopWidth: StyleSheet.hairlineWidth },
});
