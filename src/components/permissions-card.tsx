'use no memo';
// Theme colors (☀️ / 🌙) are read while rendering: React Compiler memoization would keep the old ones.

import * as ImagePicker from 'expo-image-picker';
import { Children, isValidElement, useEffect, useState, type ReactNode } from 'react';
import { AppState, Linking, Platform, Pressable, Text, View } from 'react-native';

import { BackupSection } from '@/components/backup-section';
import { CalendarSyncCard } from '@/components/calendar-sync-card';
import { ExactAlarmCard } from '@/components/exact-alarm-card';
import { ActionButton, brand, Card, colors, themedStyles } from '@/components/mvp-ui';
import { isAlarmAvailable } from '@/lib/alarm';
import { useAuth } from '@/lib/auth';
import { useBackup } from '@/lib/backup';
import { useCalendarSync } from '@/lib/calendar-sync';
import { useClassroom } from '@/lib/classroom';
import { CALENDAR_SCOPE, GoogleError, grantedScopes } from '@/lib/google';
import { classroomErrorMessage } from '@/lib/google-classroom';
import {
  ensureNotificationPermission,
  getExactAlarmStatus,
  getNotificationStatus,
} from '@/lib/notifications';

type Status = { granted: boolean; canAskAgain: boolean } | null;

async function readCamera(): Promise<Status> {
  if (Platform.OS === 'web') return null;
  try {
    const status = await ImagePicker.getCameraPermissionsAsync();
    return { granted: status.granted, canAskAgain: status.canAskAgain };
  } catch {
    return null;
  }
}

/**
 * "Permissões" (Perfil): everything the app may use on the phone and in the Google account,
 * in one place. Each item shows whether it is allowed; tapping it shows the details and the
 * button for what isn't.
 */
export function PermissionsCard() {
  const { user } = useAuth();
  const classroom = useClassroom();
  const calendar = useCalendarSync();
  const backup = useBackup();
  const [notifications, setNotifications] = useState<Status>(null);
  const [exactAlarm, setExactAlarm] = useState<Status>(null);
  const [camera, setCamera] = useState<Status>(null);
  const [classroomError, setClassroomError] = useState('');
  const hasCalendarAccess = grantedScopes().includes(CALENDAR_SCOPE);

  useEffect(() => {
    let cancelled = false;
    const refresh = () => {
      getNotificationStatus().then((next) => {
        if (!cancelled) setNotifications(next);
      });
      getExactAlarmStatus().then((next) => {
        if (!cancelled) setExactAlarm(next);
      });
      readCamera().then((next) => {
        if (!cancelled) setCamera(next);
      });
    };
    refresh();
    // Coming back from Android settings: read the permissions again.
    const subscription = AppState.addEventListener('change', (state) => {
      if (state === 'active') refresh();
    });
    return () => {
      cancelled = true;
      subscription.remove();
    };
  }, []);

  async function allowNotifications() {
    await ensureNotificationPermission();
    setNotifications(await getNotificationStatus());
  }

  async function allowCamera() {
    await ImagePicker.requestCameraPermissionsAsync();
    setCamera(await readCamera());
  }

  async function connectClassroom() {
    setClassroomError('');
    try {
      await classroom.connect();
    } catch (e) {
      console.warn('[classroom] failed', e);
      setClassroomError(e instanceof GoogleError ? (e.cancelled ? '' : e.message) : classroomErrorMessage(e));
    }
  }

  const openSettings = { label: 'Abrir configurações', onPress: () => void Linking.openSettings() };

  return (
    <Card>
      <View style={styles.header}>
        <Text style={styles.cardTitle}>Permissões</Text>
        <Text style={styles.body}>O que o Atente pode usar no celular e na sua conta Google. Toque para ver.</Text>
      </View>

      <Sections>
        {notifications ? (
          <PermissionItem title="🔔 Notificações" granted={notifications.granted}>
            <Text style={styles.body}>
              {notifications.granted
                ? 'Avisos de aulas, prazos e da rotina.'
                : 'Sem elas, o Atente não consegue avisar de aulas, prazos e da rotina.'}
            </Text>
            {notifications.granted ? null : (
              <Action
                {...(notifications.canAskAgain
                  ? { label: 'Permitir notificações', onPress: allowNotifications }
                  : openSettings)}
              />
            )}
          </PermissionItem>
        ) : null}

        {exactAlarm ? (
          <PermissionItem title="⏰ Lembretes no horário exato" granted={exactAlarm.granted}>
            <ExactAlarmCard embedded />
          </PermissionItem>
        ) : null}

        {isAlarmAvailable ? (
          <PermissionItem title="⏰ Despertadores no Relógio" granted>
            <Text style={styles.body}>Criados só quando você toca em “Adicionar despertador”.</Text>
          </PermissionItem>
        ) : null}

        {camera ? (
          <PermissionItem title="📷 Câmera" granted={camera.granted}>
            <Text style={styles.body}>
              {camera.granted
                ? 'Para fotografar a grade de horários.'
                : 'Usada só para fotografar a grade. Prints e PDFs funcionam sem ela.'}
            </Text>
            {camera.granted ? null : (
              <Action
                {...(camera.canAskAgain ? { label: 'Permitir câmera', onPress: allowCamera } : openSettings)}
              />
            )}
          </PermissionItem>
        ) : null}

        {user && !user.isDemo ? (
          <PermissionItem title="👤 Conta Google" granted>
            <Text style={styles.body}>
              {hasCalendarAccess ? 'Nome, e-mail e foto · agenda “Atente”.' : 'Nome, e-mail e foto.'}
            </Text>
          </PermissionItem>
        ) : null}

        <PermissionItem title="📅 Google Agenda" granted={calendar.isEnabled && !calendar.error}>
          <CalendarSyncCard embedded />
        </PermissionItem>

        {backup.canUse ? (
          <PermissionItem title="☁️ Backup no Google Drive" granted={backup.isEnabled && !backup.error}>
            <BackupSection />
          </PermissionItem>
        ) : null}

        {classroom.isAvailable ? (
          <PermissionItem title="🏫 Google Classroom" granted={classroom.connected}>
            <Text style={styles.body}>
              {classroom.connected
                ? `Só leitura: turmas e atividades com prazo${
                    classroom.courses.length
                      ? ` (${classroom.courses.length} ${classroom.courses.length === 1 ? 'turma' : 'turmas'})`
                      : ''
                  }.`
                : 'Traz as atividades com prazo das suas turmas. Só leitura.'}
            </Text>
            {classroom.connected ? null : (
              <Action
                label={classroom.isBusy ? 'Conectando…' : 'Conectar Classroom'}
                disabled={classroom.isBusy}
                onPress={connectClassroom}
              />
            )}
            {classroomError ? (
              <Text accessibilityRole="alert" style={styles.error}>
                {classroomError}
              </Text>
            ) : null}
          </PermissionItem>
        ) : null}
      </Sections>
    </Card>
  );
}

/** The items with a thin line between them. */
function Sections({ children }: { children: ReactNode }) {
  const rows = Children.toArray(children).filter(isValidElement);
  return (
    <View>
      {rows.map((row, index) => (
        <View key={row.key ?? index} style={index > 0 ? styles.divider : null}>
          {row}
        </View>
      ))}
    </View>
  );
}

/** Closed: the name and "Permitido"/"Desligado". Open: the details and the button. */
function PermissionItem({
  title,
  granted,
  children,
}: {
  title: string;
  granted: boolean;
  children: ReactNode;
}) {
  const [isOpen, setIsOpen] = useState(false);
  return (
    <View>
      <Pressable
        accessibilityRole="button"
        accessibilityState={{ expanded: isOpen }}
        accessibilityLabel={`${title}: ${granted ? 'permitido' : 'desligado'}. ${isOpen ? 'Toque para recolher' : 'Toque para ver'}`}
        onPress={() => setIsOpen((open) => !open)}
        style={({ pressed }) => [styles.itemHeader, pressed ? styles.pressed : null]}>
        <Text style={styles.title} numberOfLines={1}>
          {title}
        </Text>
        <View style={styles.badge}>
          <View style={[styles.badgeDot, granted ? styles.badgeDotOn : styles.badgeDotOff]} />
          <Text style={styles.badgeText}>
            {granted ? 'Permitido' : 'Desligado'}
          </Text>
        </View>
        <Text style={styles.chevron}>{isOpen ? '⌃' : '⌄'}</Text>
      </Pressable>
      {isOpen ? <View style={styles.itemBody}>{children}</View> : null}
    </View>
  );
}

function Action(props: { label: string; onPress: () => void; disabled?: boolean }) {
  return <ActionButton variant="secondary" {...props} />;
}

const styles = themedStyles(() => ({
  header: {
    gap: 4,
  },
  cardTitle: {
    color: colors.ink,
    fontSize: 17,
    fontWeight: '700',
  },
  divider: {
    borderTopWidth: 1,
    borderTopColor: colors.border,
  },
  itemHeader: {
    minHeight: 52,
    flexDirection: 'row',
    alignItems: 'center',
    gap: 10,
    paddingVertical: 10,
  },
  itemBody: {
    gap: 10,
    paddingBottom: 14,
  },
  title: {
    flex: 1,
    color: colors.ink,
    fontSize: 15,
    fontWeight: '700',
  },
  chevron: {
    width: 18,
    color: colors.muted,
    fontSize: 16,
    fontWeight: '700',
    textAlign: 'center',
  },
  body: {
    color: colors.muted,
    fontSize: 14,
    lineHeight: 20,
  },
  /** A small dot and a quiet word: menta (#8CE999) when allowed, prata (#C1CCD2) when off. */
  badge: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 6,
  },
  badgeDot: {
    width: 8,
    height: 8,
    borderRadius: 4,
  },
  badgeDotOn: {
    backgroundColor: brand.mint,
  },
  badgeDotOff: {
    borderWidth: 1.5,
    borderColor: brand.silver,
  },
  badgeText: {
    color: colors.muted,
    fontSize: 12,
    fontWeight: '600',
  },


  pressed: {
    opacity: 0.7,
  },
  error: {
    color: colors.danger,
    fontSize: 14,
  },
}));
