import { requireOptionalNativeModule } from 'expo';
import { Platform } from 'react-native';

type AtenteAlarmNative = {
  setAlarm(options: {
    hour: number;
    minute: number;
    message: string;
    days: number[];
    skipUi: boolean;
  }): void;
  showAlarms(): void;
};

/** Null on iOS, web, Expo Go and native builds made before this module existed. */
const native = Platform.OS === 'android' ? requireOptionalNativeModule<AtenteAlarmNative>('AtenteAlarm') : null;

/** Whether this build can create alarms in the phone's Clock app. */
export const isAlarmAvailable = native !== null;

/**
 * Creates an alarm in the Clock app. `days` are java.util.Calendar days (1 = Sunday …
 * 7 = Saturday); none = it rings once, the next time the clock reaches that time.
 */
export function setNativeAlarm(options: { hour: number; minute: number; message: string; days?: number[] }) {
  if (!native) throw new Error('Despertador indisponível neste build. Gere um novo build nativo.');
  native.setAlarm({ ...options, days: options.days ?? [], skipUi: true });
}

/** Opens the Clock app's list of alarms (to delete or change one by hand). */
export function showNativeAlarms() {
  if (!native) throw new Error('Despertador indisponível neste build. Gere um novo build nativo.');
  native.showAlarms();
}
