import { ImageManipulator, SaveFormat } from 'expo-image-manipulator';
import * as ImagePicker from 'expo-image-picker';
import { useSQLiteContext } from 'expo-sqlite';
import { createContext, use, useEffect, useState, type PropsWithChildren } from 'react';

import { useAuth } from './auth';

/** What the student chose to show instead of the data that came from Google. */
export type ProfileOverrides = {
  /** Name used in the greeting and on the profile. */
  displayName?: string;
  /** Small JPEG as a data URI, so it lives in the (encrypted) database and not in the cache. */
  photo?: string;
};

type ProfileContextValue = {
  isLoaded: boolean;
  overrides: ProfileOverrides;
  /** Custom name, or the Google name. */
  displayName: string;
  /** First word of the custom name, or the Google given name. */
  firstName: string | undefined;
  /** Custom photo, or the Google photo. */
  photo: string | undefined;
  /** Empty/whitespace goes back to the Google name. */
  setDisplayName: (name: string) => Promise<void>;
  /** Opens the gallery with a square crop. Returns false when the student cancels. */
  pickPhoto: () => Promise<boolean>;
  /** Goes back to the Google photo (or the initials). */
  resetPhoto: () => Promise<void>;
};

const SETTINGS_KEY = 'profile';
const PHOTO_SIZE = 256;
export const MAX_NAME_LENGTH = 40;

const ProfileContext = createContext<ProfileContextValue | null>(null);

export function ProfileProvider({ children }: PropsWithChildren) {
  const db = useSQLiteContext();
  const { user } = useAuth();
  const [isLoaded, setIsLoaded] = useState(false);
  const [overrides, setOverrides] = useState<ProfileOverrides>({});

  useEffect(() => {
    let cancelled = false;
    db.getFirstAsync<{ value: string }>('SELECT value FROM app_settings WHERE key = ?', [SETTINGS_KEY])
      .then((row) => {
        if (!cancelled && row) setOverrides(JSON.parse(row.value) as ProfileOverrides);
      })
      .catch((error) => console.error('[profile] failed to load profile', error))
      .finally(() => {
        if (!cancelled) setIsLoaded(true);
      });
    return () => {
      cancelled = true;
    };
  }, [db]);

  async function save(next: ProfileOverrides) {
    await db.runAsync('INSERT OR REPLACE INTO app_settings (key, value) VALUES (?, ?)', [
      SETTINGS_KEY,
      JSON.stringify(next),
    ]);
    setOverrides(next);
  }

  async function setDisplayName(name: string) {
    const trimmed = name.trim().replace(/\s+/g, ' ').slice(0, MAX_NAME_LENGTH);
    await save({ ...overrides, displayName: trimmed || undefined });
  }

  async function pickPhoto() {
    const result = await ImagePicker.launchImageLibraryAsync({
      mediaTypes: ['images'],
      allowsEditing: true,
      aspect: [1, 1],
      shape: 'oval',
      quality: 1,
    });
    const asset = result.canceled ? null : result.assets[0];
    if (!asset) return false;

    // Center-crop to a square in case the platform ignored the aspect, then shrink.
    const side = Math.min(asset.width, asset.height);
    const ref = await ImageManipulator.manipulate(asset.uri)
      .crop({
        originX: Math.round((asset.width - side) / 2),
        originY: Math.round((asset.height - side) / 2),
        width: side,
        height: side,
      })
      .resize({ width: PHOTO_SIZE, height: PHOTO_SIZE })
      .renderAsync();
    const saved = await ref.saveAsync({ format: SaveFormat.JPEG, compress: 0.8, base64: true });
    if (!saved.base64) throw new Error('Não foi possível ler essa foto.');
    await save({ ...overrides, photo: `data:image/jpeg;base64,${saved.base64}` });
    return true;
  }

  async function resetPhoto() {
    await save({ ...overrides, photo: undefined });
  }

  const displayName = overrides.displayName ?? user?.name ?? '';
  const firstName = overrides.displayName
    ? overrides.displayName.split(' ')[0]
    : (user?.givenName ?? user?.name.split(' ')[0]);

  return (
    <ProfileContext
      value={{
        isLoaded,
        overrides,
        displayName,
        firstName,
        photo: overrides.photo ?? user?.photo ?? undefined,
        setDisplayName,
        pickPhoto,
        resetPhoto,
      }}>
      {children}
    </ProfileContext>
  );
}

export function useProfile() {
  const context = use(ProfileContext);
  if (!context) throw new Error('useProfile must be used inside <ProfileProvider>.');
  return context;
}
