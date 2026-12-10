import { useSQLiteContext } from 'expo-sqlite';
import { createContext, use, useEffect, useState, type PropsWithChildren } from 'react';

import { LEGAL_VERSION } from './legal';

const SETTINGS_KEY = 'privacy_consent';

/** What the student agreed to, and when. Kept on the device as proof of consent. */
export type PrivacyConsent = {
  version: string;
  acceptedAt: string;
  /** Specific consent for routine/focus/behavior data, which may reveal health (LGPD art. 11, I). */
  sensitiveData: true;
};

type PrivacyContextValue = {
  isLoaded: boolean;
  consent: PrivacyConsent | null;
  /** Consent given for the current policy version. */
  hasConsent: boolean;
  accept: () => Promise<void>;
};

const PrivacyContext = createContext<PrivacyContextValue | null>(null);

export function PrivacyProvider({ children }: PropsWithChildren) {
  const db = useSQLiteContext();
  const [isLoaded, setIsLoaded] = useState(false);
  const [consent, setConsent] = useState<PrivacyConsent | null>(null);

  useEffect(() => {
    let cancelled = false;
    db.getFirstAsync<{ value: string }>('SELECT value FROM app_settings WHERE key = ?', [SETTINGS_KEY])
      .then((row) => {
        if (!cancelled && row) setConsent(JSON.parse(row.value) as PrivacyConsent);
      })
      .catch((error) => console.error('[privacy] failed to load consent', error))
      .finally(() => {
        if (!cancelled) setIsLoaded(true);
      });
    return () => {
      cancelled = true;
    };
  }, [db]);

  async function accept() {
    const next: PrivacyConsent = {
      version: LEGAL_VERSION,
      acceptedAt: new Date().toISOString(),
      sensitiveData: true,
    };
    await db.runAsync('INSERT OR REPLACE INTO app_settings (key, value) VALUES (?, ?)', [
      SETTINGS_KEY,
      JSON.stringify(next),
    ]);
    setConsent(next);
  }

  return (
    <PrivacyContext
      value={{ isLoaded, consent, hasConsent: consent?.version === LEGAL_VERSION, accept }}>
      {children}
    </PrivacyContext>
  );
}

export function usePrivacy() {
  const context = use(PrivacyContext);
  if (!context) throw new Error('usePrivacy must be used inside <PrivacyProvider>.');
  return context;
}
