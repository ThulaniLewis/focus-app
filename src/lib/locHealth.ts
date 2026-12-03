// The phone's location health for Today's "Location stopped. Fix" strip (brief 5 Stage 1). The rule
// itself is plain and tested (locationHealth in locTrace.ts); this hook feeds it.
import { useEffect, useState } from 'react';
import { AppState } from 'react-native';
import { featureOn } from './features';
import { useDeviceRole } from './device';
import { useGeo } from './geoStore';
import { lastBackgroundFix, loadTrace, type LocHealth, locationHealth } from './locTrace';
import { locationStatus, notificationsOk } from './location';
import { useStore } from './store';

/** Checked as Today opens and each time Focus comes to the front. */
export function useLocationHealth(): LocHealth & { recheck: () => void } {
  const role = useDeviceRole();
  const { state } = useStore();
  const geo = useGeo();
  const wanted = role === 'phone' && featureOn(state.settings, 'places') && geo.places.length > 0;
  const [health, setHealth] = useState<LocHealth>({ ok: true });
  const [tick, setTick] = useState(0);
  useEffect(() => {
    let live = true;
    const run = async () => {
      if (!wanted) {
        if (live) setHealth({ ok: true });
        return;
      }
      const [status, notes, trace] = await Promise.all([locationStatus(), notificationsOk(), loadTrace()]);
      if (live) setHealth(locationHealth({ wanted, ...status, notificationsOk: notes, lastFixAt: lastBackgroundFix(trace), now: new Date() }));
    };
    run().catch(() => {});
    const sub = AppState.addEventListener('change', (s) => {
      if (s === 'active') run().catch(() => {});
    });
    return () => {
      live = false;
      sub.remove();
    };
  }, [wanted, tick]);
  return { ...health, recheck: () => setTick((n) => n + 1) };
}
