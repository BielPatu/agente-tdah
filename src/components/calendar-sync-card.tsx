import { useState } from 'react';
import { ActivityIndicator, StyleSheet, Text, View } from 'react-native';

import { ActionButton, Card, colors } from '@/components/mvp-ui';
import { useAuth } from '@/lib/auth';
import { useCalendarSync } from '@/lib/calendar-sync';

function lastSyncLabel(iso: string) {
  const date = new Date(iso);
  const time = date.toLocaleTimeString('pt-BR', { hour: '2-digit', minute: '2-digit' });
  const isToday = date.toDateString() === new Date().toDateString();
  return isToday
    ? `hoje às ${time}`
    : `${date.toLocaleDateString('pt-BR', { day: 'numeric', month: 'short' })} às ${time}`;
}

/** Turns the one-way Google Calendar sync on and off and shows how it is going. */
export function CalendarSyncCard() {
  const { user } = useAuth();
  const { canSync, isEnabled, isSyncing, lastSyncedAt, error, enable, disable, syncNow } =
    useCalendarSync();
  const [isEnabling, setIsEnabling] = useState(false);

  async function handleEnable() {
    setIsEnabling(true);
    try {
      await enable();
    } finally {
      setIsEnabling(false);
    }
  }

  return (
    <Card style={isEnabled && !error ? styles.okCard : null}>
      <View style={styles.copy}>
        <Text style={styles.title}>
          {isEnabled ? '✓ Google Agenda sincronizada' : 'Google Agenda'}
        </Text>
        <Text style={styles.body}>
          {isEnabled
            ? 'Suas aulas e prazos vão para a agenda “Atente” no seu Google Agenda. Mudanças feitas aqui são enviadas sozinhas.'
            : 'Coloque suas aulas e prazos numa agenda “Atente” no Google Agenda, para ver tudo junto com seus outros compromissos. O Atente não lê nem altera suas outras agendas.'}
        </Text>
      </View>

      {!canSync ? (
        <Text style={styles.body}>
          {user?.isDemo
            ? 'Entre com sua conta Google para usar a sincronização.'
            : 'Disponível só no app instalado (build de desenvolvimento), não no Expo Go nem na web.'}
        </Text>
      ) : isEnabled ? (
        <>
          <View style={styles.statusRow}>
            {isSyncing ? <ActivityIndicator color={colors.primary} /> : null}
            <Text style={styles.body}>
              {isSyncing
                ? 'Sincronizando…'
                : lastSyncedAt
                  ? `Última sincronização: ${lastSyncLabel(lastSyncedAt)}`
                  : 'Ainda não sincronizou.'}
            </Text>
          </View>
          <ActionButton
            label="Sincronizar agora"
            variant="secondary"
            onPress={syncNow}
            disabled={isSyncing}
          />
          <ActionButton label="Parar de sincronizar" variant="quiet" onPress={disable} />
        </>
      ) : (
        <ActionButton
          label={isEnabling ? 'Conectando…' : 'Sincronizar com Google Agenda'}
          onPress={handleEnable}
          disabled={isEnabling}
        />
      )}

      {error ? (
        <Text accessibilityRole="alert" style={styles.error}>
          {error}
        </Text>
      ) : null}
    </Card>
  );
}

const styles = StyleSheet.create({
  okCard: {
    backgroundColor: '#EAFBEF',
    borderColor: colors.mint,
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
    flexShrink: 1,
  },
  statusRow: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 8,
  },
  error: {
    color: '#C2453A',
    fontSize: 14,
  },
});
