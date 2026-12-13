import { useSQLiteContext } from 'expo-sqlite';
import { createContext, use, useEffect, useState, type PropsWithChildren } from 'react';

/** The screens of the first-run setup, in order. The consent comes before, on its own screen. */
export const ONBOARDING_STEPS = ['welcome', 'profile', 'sleep', 'classes', 'routine', 'done'] as const;
export type OnboardingStep = (typeof ONBOARDING_STEPS)[number];

type OnboardingState = { done: boolean; step: OnboardingStep };

type OnboardingContextValue = {
  isLoaded: boolean;
  isDone: boolean;
  /** Where the student stopped: the wizard comes back to it if the app closes halfway. */
  step: OnboardingStep;
  goTo: (step: OnboardingStep) => void;
  finish: () => void;
};

const SETTINGS_KEY = 'onboarding';

/** Settings only a student who already used the app has: they don't get the wizard. */
const USED_APP_KEYS = ['routine', 'setup_complete', 'activities', 'profile'];

const OnboardingContext = createContext<OnboardingContextValue | null>(null);

export function OnboardingProvider({ children }: PropsWithChildren) {
  const db = useSQLiteContext();
  const [isLoaded, setIsLoaded] = useState(false);
  const [state, setState] = useState<OnboardingState>({ done: false, step: 'welcome' });

  function save(next: OnboardingState) {
    setState(next);
    db.runAsync('INSERT OR REPLACE INTO app_settings (key, value) VALUES (?, ?)', [
      SETTINGS_KEY,
      JSON.stringify(next),
    ]).catch((error) => console.error('[onboarding] failed to save', error));
  }

  useEffect(() => {
    let cancelled = false;
    (async () => {
      try {
        const row = await db.getFirstAsync<{ value: string }>(
          'SELECT value FROM app_settings WHERE key = ?',
          [SETTINGS_KEY],
        );
        if (cancelled) return;
        if (row) {
          const saved = JSON.parse(row.value) as Partial<OnboardingState>;
          const step = ONBOARDING_STEPS.includes(saved.step as OnboardingStep)
            ? (saved.step as OnboardingStep)
            : 'welcome';
          setState({ done: saved.done === true, step });
          return;
        }
        // No record yet: someone who used the app before the wizard existed skips it.
        const used = await db.getFirstAsync<{ found: number }>(
          `SELECT 1 AS found FROM app_settings WHERE key IN (${USED_APP_KEYS.map(() => '?').join(', ')})
           UNION SELECT 1 FROM class_events LIMIT 1`,
          USED_APP_KEYS,
        );
        if (cancelled) return;
        const next: OnboardingState = { done: Boolean(used), step: 'welcome' };
        setState(next);
        await db.runAsync('INSERT OR REPLACE INTO app_settings (key, value) VALUES (?, ?)', [
          SETTINGS_KEY,
          JSON.stringify(next),
        ]);
      } catch (error) {
        console.error('[onboarding] failed to load', error);
        // Never lock the student out of the app because of this.
        if (!cancelled) setState({ done: true, step: 'welcome' });
      } finally {
        if (!cancelled) setIsLoaded(true);
      }
    })();
    return () => {
      cancelled = true;
    };
  }, [db]);

  return (
    <OnboardingContext
      value={{
        isLoaded,
        isDone: state.done,
        step: state.step,
        goTo: (step) => save({ done: false, step }),
        finish: () => save({ done: true, step: 'welcome' }),
      }}>
      {children}
    </OnboardingContext>
  );
}

export function useOnboarding() {
  const context = use(OnboardingContext);
  if (!context) throw new Error('useOnboarding must be used inside <OnboardingProvider>.');
  return context;
}
