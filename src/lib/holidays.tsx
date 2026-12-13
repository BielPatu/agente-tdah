import { useSQLiteContext } from 'expo-sqlite';
import { createContext, use, useEffect, useRef, useState, type PropsWithChildren } from 'react';

import { useAuth } from './auth';
import { addDays, toISODate } from './dates';
import { getGoogleAccessToken, isGoogleAvailable } from './google';

/** Countries offered in the Agenda (all covered by the holiday service). */
export const HOLIDAY_COUNTRIES: { code: string; name: string }[] = [
  { code: 'BR', name: 'Brasil' },
  { code: 'PT', name: 'Portugal' },
  { code: 'AR', name: 'Argentina' },
  { code: 'BO', name: 'Bolívia' },
  { code: 'CL', name: 'Chile' },
  { code: 'CO', name: 'Colômbia' },
  { code: 'EC', name: 'Equador' },
  { code: 'MX', name: 'México' },
  { code: 'PY', name: 'Paraguai' },
  { code: 'PE', name: 'Peru' },
  { code: 'UY', name: 'Uruguai' },
  { code: 'US', name: 'Estados Unidos' },
  { code: 'CA', name: 'Canadá' },
  { code: 'ES', name: 'Espanha' },
  { code: 'FR', name: 'França' },
  { code: 'DE', name: 'Alemanha' },
  { code: 'IT', name: 'Itália' },
  { code: 'GB', name: 'Reino Unido' },
  { code: 'JP', name: 'Japão' },
  { code: 'AU', name: 'Austrália' },
];

export function countryName(code: string) {
  return HOLIDAY_COUNTRIES.find((c) => c.code === code)?.name ?? code;
}

export type Holiday = { date: string; name: string };

/** country: null = automatic (Google account, then the phone's region). */
type HolidaySettings = { enabled: boolean; country: string | null; detected?: string };

const SETTINGS_KEY = 'holidays';
// Downloaded lists, per country and year. Only the country code and year leave the phone.
const CACHE_KEY = 'holidays_cache';
const DEFAULT_SETTINGS: HolidaySettings = { enabled: true, country: null };

type HolidaysContextValue = {
  enabled: boolean;
  /** The country in use. */
  country: string;
  isAutomatic: boolean;
  holidaysOn: (iso: string) => Holiday[];
  loadYear: (year: number) => void;
  setEnabled: (enabled: boolean) => Promise<void>;
  /** null goes back to automatic. */
  setCountry: (country: string | null) => Promise<void>;
};

const HolidaysContext = createContext<HolidaysContextValue | null>(null);

function regionOf(locale: string | undefined | null) {
  const match = locale?.match(/[-_]([A-Za-z]{2})(?:$|[-_])/);
  return match ? match[1].toUpperCase() : null;
}

function deviceRegion() {
  try {
    return regionOf(Intl.DateTimeFormat().resolvedOptions().locale);
  } catch {
    return null;
  }
}

/** The region of the Google account's language (e.g. "pt-BR" → BR), when it has one. */
async function googleRegion() {
  if (!isGoogleAvailable) return null;
  try {
    let token = await getGoogleAccessToken();
    let response = await fetch('https://www.googleapis.com/oauth2/v3/userinfo', {
      headers: { Authorization: `Bearer ${token}` },
    });
    if (response.status === 401) {
      token = await getGoogleAccessToken(token);
      response = await fetch('https://www.googleapis.com/oauth2/v3/userinfo', {
        headers: { Authorization: `Bearer ${token}` },
      });
    }
    if (!response.ok) return null;
    const info = (await response.json()) as { locale?: string };
    return regionOf(info.locale);
  } catch {
    return null;
  }
}

async function downloadHolidays(country: string, year: number): Promise<Holiday[]> {
  const response = await fetch(`https://date.nager.at/api/v3/PublicHolidays/${year}/${country}`);
  if (!response.ok) throw new Error(`holidays ${response.status}`);
  const list = (await response.json()) as { date: string; localName: string; global: boolean }[];
  // National ones only (not those of a single state or city).
  return list.filter((h) => h.global).map((h) => ({ date: h.date, name: h.localName }));
}

/** Easter Sunday (anonymous Gregorian algorithm). */
function easter(year: number) {
  const a = year % 19;
  const b = Math.floor(year / 100);
  const c = year % 100;
  const d = Math.floor(b / 4);
  const e = b % 4;
  const f = Math.floor((b + 8) / 25);
  const g = Math.floor((b - f + 1) / 3);
  const h = (19 * a + b - d - g + 15) % 30;
  const i = Math.floor(c / 4);
  const k = c % 4;
  const l = (32 + 2 * e + 2 * i - h - k) % 7;
  const m = Math.floor((a + 11 * h + 22 * l) / 451);
  const month = Math.floor((h + l - 7 * m + 114) / 31);
  const day = ((h + l - 7 * m + 114) % 31) + 1;
  return new Date(year, month - 1, day);
}

/** Brazil's national holidays, for when the list can't be downloaded. */
function brazilHolidays(year: number): Holiday[] {
  const easterDay = easter(year);
  const fixed = (mmdd: string, name: string) => ({ date: `${year}-${mmdd}`, name });
  const moving = (offset: number, name: string) => ({ date: toISODate(addDays(easterDay, offset)), name });
  return [
    fixed('01-01', 'Confraternização Universal'),
    moving(-48, 'Carnaval'),
    moving(-47, 'Carnaval'),
    moving(-2, 'Sexta-feira Santa'),
    fixed('04-21', 'Tiradentes'),
    fixed('05-01', 'Dia do Trabalhador'),
    moving(60, 'Corpus Christi'),
    fixed('09-07', 'Independência do Brasil'),
    fixed('10-12', 'Nossa Senhora Aparecida'),
    fixed('11-02', 'Finados'),
    fixed('11-15', 'Proclamação da República'),
    fixed('11-20', 'Dia Nacional de Zumbi e da Consciência Negra'),
    fixed('12-25', 'Natal'),
  ];
}

export function HolidaysProvider({ children }: PropsWithChildren) {
  const db = useSQLiteContext();
  const { user } = useAuth();
  const [settings, setSettings] = useState<HolidaySettings>(DEFAULT_SETTINGS);
  const [isLoaded, setIsLoaded] = useState(false);
  const [cache, setCache] = useState<Record<string, Holiday[]>>({});
  const latestCache = useRef(cache);
  const pending = useRef(new Set<string>());

  const country = settings.country ?? settings.detected ?? deviceRegion() ?? 'BR';

  useEffect(() => {
    let cancelled = false;
    Promise.all([
      db.getFirstAsync<{ value: string }>('SELECT value FROM app_settings WHERE key = ?', [SETTINGS_KEY]),
      db.getFirstAsync<{ value: string }>('SELECT value FROM app_settings WHERE key = ?', [CACHE_KEY]),
    ])
      .then(([settingsRow, cacheRow]) => {
        if (cancelled) return;
        if (settingsRow) setSettings({ ...DEFAULT_SETTINGS, ...(JSON.parse(settingsRow.value) as HolidaySettings) });
        if (cacheRow) {
          latestCache.current = JSON.parse(cacheRow.value) as Record<string, Holiday[]>;
          setCache(latestCache.current);
        }
        setIsLoaded(true);
      })
      .catch((error) => console.error('[holidays] failed to load', error));
    return () => {
      cancelled = true;
    };
  }, [db]);

  async function saveSettings(next: HolidaySettings) {
    setSettings(next);
    await db.runAsync('INSERT OR REPLACE INTO app_settings (key, value) VALUES (?, ?)', [
      SETTINGS_KEY,
      JSON.stringify(next),
    ]);
  }

  // Automatic country: asks the Google account once; the phone's region covers the meantime.
  useEffect(() => {
    if (!isLoaded || !user || settings.country || settings.detected) return;
    let cancelled = false;
    googleRegion().then((region) => {
      const detected = region ?? deviceRegion();
      if (!cancelled && detected) saveSettings({ ...settings, detected }).catch(() => null);
    });
    return () => {
      cancelled = true;
    };
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [isLoaded, user, settings.country, settings.detected]);

  function loadYear(year: number) {
    const key = `${country}-${year}`;
    if (!isLoaded || !settings.enabled || latestCache.current[key] || pending.current.has(key)) return;
    pending.current.add(key);
    downloadHolidays(country, year)
      .then(async (list) => {
        latestCache.current = { ...latestCache.current, [key]: list };
        setCache(latestCache.current);
        await db.runAsync('INSERT OR REPLACE INTO app_settings (key, value) VALUES (?, ?)', [
          CACHE_KEY,
          JSON.stringify(latestCache.current),
        ]);
      })
      .catch(() => null)
      .finally(() => pending.current.delete(key));
  }

  function holidaysOn(iso: string) {
    if (!settings.enabled) return [];
    const year = Number(iso.slice(0, 4));
    const list = cache[`${country}-${year}`] ?? (country === 'BR' ? brazilHolidays(year) : []);
    return list.filter((h) => h.date === iso);
  }

  return (
    <HolidaysContext
      value={{
        enabled: settings.enabled,
        country,
        isAutomatic: settings.country === null,
        holidaysOn,
        loadYear,
        setEnabled: (enabled) => saveSettings({ ...settings, enabled }),
        setCountry: (next) => saveSettings({ ...settings, country: next }),
      }}>
      {children}
    </HolidaysContext>
  );
}

export function useHolidays() {
  const context = use(HolidaysContext);
  if (!context) throw new Error('useHolidays must be used inside <HolidaysProvider>');
  return context;
}
