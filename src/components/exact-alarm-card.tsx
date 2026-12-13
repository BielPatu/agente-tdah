'use no memo';
// Theme colors (☀️ / 🌙) are read while rendering: React Compiler memoization would keep the old ones.

import { useEffect, useState } from 'react';
import { AppState, Text, View } from 'react-native';

import { ActionButton, Card, colors, themedStyles } from '@/components/mvp-ui';
import { getExactAlarmStatus, requestExactAlarm, type ExactAlarmStatus } from '@/lib/notifications';

/**
 * Android only: shows whether reminders fire at the exact minute and lets the user
 * allow it ("Alarmes e lembretes"). Renders nothing on iOS/web.
 */
export function ExactAlarmCard({ embedded = false }: { embedded?: boolean }) {
  const [status, setStatus] = useState<ExactAlarmStatus | null>(null);
  const [error, setError] = useState('');

  useEffect(() => {
    let cancelled = false;
    const refresh = () =>
      getExactAlarmStatus().then((next) => {
        if (!cancelled) setStatus(next);
      });
    refresh();
    // Coming back from Android settings: read the permission again.
    const subscription = AppState.addEventListener('change', (state) => {
      if (state === 'active') refresh();
    });
    return () => {
      cancelled = true;
      subscription.remove();
    };
  }, []);

  if (!status) return null;
  // Inside the permissions box (Perfil): no card of its own.
  const Wrapper = embedded ? View : Card;

  async function allow() {
    setError('');
    try {
      setStatus(await requestExactAlarm());
    } catch (e) {
      console.warn('[notifications] exact alarm request failed', e);
      setError('Não foi possível abrir a configuração. Tente pelo app Configurações do Android.');
    }
  }

  if (status.granted) {
    return (
      <Wrapper style={embedded ? styles.embedded : styles.okCard}>
        {embedded ? null : <Text style={styles.title}>✓ Lembretes no horário exato</Text>}
        <Text style={styles.body}>Os avisos chegam no minuto certo, mesmo com a tela desligada.</Text>
      </Wrapper>
    );
  }

  return (
    <Wrapper style={embedded ? styles.embedded : styles.warnCard}>
      <View style={styles.copy}>
        {embedded ? null : <Text style={styles.title}>Lembretes podem atrasar</Text>}
        <Text style={styles.body}>
          O Android só envia no minuto exato com a permissão “Alarmes e lembretes”. Sem ela, os
          avisos de 30 e 15 minutos podem chegar atrasados.
        </Text>
      </View>
      {status.canAskAgain ? (
        <ActionButton label="Permitir horário exato" onPress={allow} />
      ) : (
        <Text style={styles.body}>
          Este build não permite pedir esse acesso (é o caso do Expo Go). No app instalado
          (development build) este botão aparece.
        </Text>
      )}
      {error ? (
        <Text accessibilityRole="alert" style={styles.error}>
          {error}
        </Text>
      ) : null}
    </Wrapper>
  );
}

const styles = themedStyles(() => ({
  embedded: {
    gap: 12,
  },
  okCard: {
    backgroundColor: colors.successSoft,
    borderColor: colors.mint,
  },
  warnCard: {
    backgroundColor: colors.accentSoft,
    borderColor: colors.coral,
  },
  copy: {
    gap: 5,
  },
  title: {
    color: colors.ink,
    fontSize: 16,
    fontWeight: '700',
  },
  body: {
    color: colors.muted,
    fontSize: 14,
    lineHeight: 20,
  },
  error: {
    color: colors.danger,
    fontSize: 14,
  },
}));
