// "Exit to Samsung home" on the tablet: opens Samsung's own home screen. Needs expo-intent-launcher's
// native module, which only builds from 3 Dec 2026 onwards have. Older builds get the over-the-air
// JavaScript too, so the module is looked up first and the button hides where it isn't there.
import { requireOptionalNativeModule } from 'expo';
import { Platform } from 'react-native';

const SAMSUNG_LAUNCHER = 'com.sec.android.app.launcher';

export const canExitToHome = () => Platform.OS === 'android' && !!requireOptionalNativeModule('ExpoIntentLauncher');

export async function exitToSamsungHome(): Promise<boolean> {
  if (!canExitToHome()) return false;
  // Required here, not at the top: importing it on a build without the module would crash.
  // eslint-disable-next-line @typescript-eslint/no-require-imports
  const IL = require('expo-intent-launcher') as typeof import('expo-intent-launcher');
  try {
    await IL.startActivityAsync('android.intent.action.MAIN', { category: 'android.intent.category.HOME', packageName: SAMSUNG_LAUNCHER });
    return true;
  } catch {
    // Not a Samsung, or its launcher is named differently: the phone's chooser for home apps.
    try {
      await IL.startActivityAsync('android.intent.action.MAIN', { category: 'android.intent.category.HOME' });
      return true;
    } catch {
      return false;
    }
  }
}
