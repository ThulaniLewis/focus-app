# Queued for the next EAS build

Things that live in the native app, so an over-the-air update can't change them. Do them all in one go at the next `eas build --profile preview`.

## Brief 1 Stage A: location always on (needs this build to work at all)

- [x] **Version bumped to 0.8.0** in `app.json` (`runtimeVersion` follows it, policy appVersion). Builds on 0.7.0 won't get Stage A over the air.
- [x] **Android permissions** added: `ACCESS_FINE_LOCATION`, `ACCESS_COARSE_LOCATION`, `ACCESS_BACKGROUND_LOCATION`, `FOREGROUND_SERVICE`, `FOREGROUND_SERVICE_LOCATION` (plus the existing `USE_FULL_SCREEN_INTENT`, `POST_NOTIFICATIONS`). `expo-location` foreground service switched on.
- [x] **Native code** in `modules/focus-alarm`: `showPlacePopup` (the full screen "shopping list?" at the shop) and `batteryUnrestricted` (for the setup checklist).
- [x] **Supabase**: deployed the new `focus-places` Edge Function (25 Nov) (`supabase functions deploy focus-places`). It uses the existing `ALLOWED_EMAILS` secret; no new secrets.

## From Stage 0: dusty rose outside the JS

- [x] **App icon and adaptive icon.** Redrawn 3 Dec 2026 as the rose sunset (palette D) from the same shapes as `docs/design/logo/focus-icon.svg` (recoloured). The monochrome icon has no colour, so it is unchanged.
- [x] **Adaptive icon background.** `#F3E3E4` (primarySoft, the sky of the icon).
- [x] **Splash screen.** Backgrounds `#FAF8F4` / `#1D1C1A` (v3 bg light and dark) and the rose icon.
- [x] **App background.** `#FAF8F4`.
- [x] **Notification colour.** `#94566A` (primary).

## From Stage 1: decided to wait for the Stage 5 build

- [x] **"Exit to Samsung home"** on the tablet Settings screen: `expo-intent-launcher` added (Brief 5 Stage 2). `src/lib/samsungHome.ts` checks the native module is there first, so the same JavaScript is safe on older builds (the button just hides).

Changing native config means a new runtime. This build is 0.8.0 (already bumped for Stage A); any further native change before it is built rides along in the same version.
