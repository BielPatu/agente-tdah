import { isAlarmAvailable, setNativeAlarm, showNativeAlarms } from 'atente-alarm';

import type { Weekday } from './schedule-model';
import { toMinutes } from './time';

export { isAlarmAvailable };

/** java.util.Calendar numbering, which the Clock app uses: 1 = Sunday … 7 = Saturday. */
const CALENDAR_DAY: Record<Weekday, number> = { sun: 1, mon: 2, tue: 3, wed: 4, thu: 5, fri: 6, sat: 7 };

/**
 * Creates an alarm in the phone's Clock app at `time` ("HH:MM"), labeled "Atente · label".
 * With weekdays it repeats on them (all seven = every day); without, it rings once, the next
 * time the clock reaches that time. Returns an error message, or null when it worked.
 */
export function createAlarm(time: string, label: string, weekdays?: Weekday[]): string | null {
  const minutes = toMinutes(time);
  if (minutes === null) return 'Escolha um horário válido para o despertador.';
  try {
    setNativeAlarm({
      hour: Math.floor(minutes / 60),
      minute: minutes % 60,
      message: `Atente · ${label}`.slice(0, 60),
      days: weekdays?.length ? weekdays.map((day) => CALENDAR_DAY[day]).sort() : undefined,
    });
    return null;
  } catch (error) {
    console.warn('[alarm] could not create', error);
    return error instanceof Error && error.message
      ? error.message
      : 'Não foi possível criar o despertador.';
  }
}

/** When a one-time alarm at `time` rings: "hoje" if that time is still ahead, else "amanhã". */
export function nextRingDay(time: string, now = new Date()): 'hoje' | 'amanhã' | null {
  const minutes = toMinutes(time);
  if (minutes === null) return null;
  return minutes > now.getHours() * 60 + now.getMinutes() ? 'hoje' : 'amanhã';
}

/** Opens the Clock app's alarm list. Returns an error message, or null when it opened. */
export function openClockAlarms(): string | null {
  try {
    showNativeAlarms();
    return null;
  } catch (error) {
    console.warn('[alarm] could not open the Clock app', error);
    return 'Não foi possível abrir o Relógio. Abra o app de relógio do celular para apagar o alarme.';
  }
}
