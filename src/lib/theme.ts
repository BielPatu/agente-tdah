import * as SecureStore from 'expo-secure-store';
import { useSyncExternalStore } from 'react';
import { Platform } from 'react-native';

export type ThemeMode = 'light' | 'dark';

/** Kept on the device (not in the database): it isn't personal data and survives sign-out. */
const STORAGE_KEY = 'atente.theme';

function readSaved(): ThemeMode {
  if (Platform.OS === 'web') return 'light';
  try {
    return SecureStore.getItem(STORAGE_KEY) === 'dark' ? 'dark' : 'light';
  } catch {
    return 'light';
  }
}

let mode: ThemeMode = readSaved();
const listeners = new Set<() => void>();

export function getThemeMode() {
  return mode;
}

/** Switches light ↔ dark and remembers it until the student switches again. */
export function setThemeMode(next: ThemeMode) {
  if (next === mode) return;
  mode = next;
  if (Platform.OS !== 'web') {
    try {
      SecureStore.setItem(STORAGE_KEY, next);
    } catch (error) {
      console.warn('[theme] could not save', error);
    }
  }
  listeners.forEach((listener) => listener());
}

function subscribe(listener: () => void) {
  listeners.add(listener);
  return () => {
    listeners.delete(listener);
  };
}

/**
 * The current mode. Every screen calls it, so a switch re-renders it with the other palette
 * (`colors` and the styles read the mode when used).
 */
export function useThemeMode() {
  return useSyncExternalStore(subscribe, getThemeMode, getThemeMode);
}
