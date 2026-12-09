import Constants from 'expo-constants';
import { Image } from 'expo-image';
import { useState } from 'react';
import { Pressable, StyleSheet, Text, View } from 'react-native';

import { CalendarSyncCard } from '@/components/calendar-sync-card';
import { ActionButton, Card, colors, PageHeader, Screen } from '@/components/mvp-ui';
import { PlanCard } from '@/components/plan-card';
import { useActivities } from '@/lib/activities';
import { useAuth, type AuthSession, type AuthUser } from '@/lib/auth';
import { useCalendarSync } from '@/lib/calendar-sync';
import { CALENDAR_SCOPE, grantedScopes } from '@/lib/google';
import { useRoutine } from '@/lib/routine';
import { useSchedule } from '@/lib/schedule';

const DANGER = '#C2453A';

function initials(name: string) {
  const parts = name.trim().split(/\s+/);
  return ((parts[0]?.[0] ?? '') + (parts.length > 1 ? parts[parts.length - 1][0] : '')).toUpperCase();
}

function sessionLabel(session: AuthSession) {
  const time = session.since.toLocaleTimeString('pt-BR', { hour: '2-digit', minute: '2-digit' });
  const isToday = session.since.toDateString() === new Date().toDateString();
  const when = isToday
    ? `hoje às ${time}`
    : `${session.since.toLocaleDateString('pt-BR', { day: 'numeric', month: 'short' })} às ${time}`;
  return session.restored ? `Retomada ao abrir o app, ${when}` : `Iniciada ${when}`;
}

export default function ProfileScreen() {
  const { user, session, signOut, disconnectGoogle } = useAuth();
  const { events, resetSetup } = useSchedule();
  const { activities } = useActivities();
  const { routine } = useRoutine();
  const { isEnabled: isCalendarSynced, disable: disableCalendarSync } = useCalendarSync();
  const [confirm, setConfirm] = useState<'signOut' | 'disconnect' | null>(null);
  const [isLeaving, setIsLeaving] = useState(false);
  const [message, setMessage] = useState('');

  if (!user) return null;

  const weeklyClasses = events.filter((event) => !event.date).length;
  const oneOffEvents = events.length - weeklyClasses;
  const openActivities = activities.filter((activity) => !activity.completed).length;
  const doneActivities = activities.length - openActivities;
  const hasCalendarAccess = grantedScopes().includes(CALENDAR_SCOPE);

  async function leave(kind: 'signOut' | 'disconnect') {
    setIsLeaving(true);
    setMessage('');
    try {
      // Same as before: the class schedule belongs to the account, so it leaves with it.
      await resetSetup();
      if (kind === 'disconnect') await disableCalendarSync();
    } catch (e) {
      console.error('[profile] failed to clear data before leaving', e);
      setMessage('Não foi possível sair agora. Tente de novo.');
      setIsLeaving(false);
      return;
    }
    await (kind === 'disconnect' ? disconnectGoogle() : signOut());
  }

  return (
    <Screen>
      <PageHeader eyebrow="SUA CONTA" title="Perfil" subtitle="Sua conta, sua sessão e o que o Atente guarda." />

      <Card style={styles.identityCard}>
        <Avatar user={user} />
        <View style={styles.identityText}>
          <Text style={styles.name}>{user.name}</Text>
          <Text style={styles.secondaryText}>{user.email}</Text>
          <Text style={[styles.badge, user.isDemo ? styles.badgeDemo : styles.badgeGoogle]}>
            {user.isDemo ? 'Conta de teste (sem Google)' : 'Conta Google'}
          </Text>
        </View>
      </Card>

      <Card>
        <Text style={styles.sectionTitle}>Sessão</Text>
        <InfoRow label="Entrou com" value={user.isDemo ? 'Modo de teste' : 'Google'} />
        {session ? <InfoRow label="Sessão" value={sessionLabel(session)} /> : null}
        <InfoRow
          label="Neste aparelho"
          value={user.isDemo ? 'Some ao fechar o app' : 'Fica conectada até você sair'}
        />
        {!user.isDemo ? (
          <InfoRow
            label="Permissões"
            value={
              hasCalendarAccess
                ? 'Nome, e-mail e foto · agenda “Atente”'
                : 'Nome, e-mail e foto'
            }
          />
        ) : null}
        {user.givenName || user.familyName ? (
          <InfoRow
            label="Nome no Google"
            value={[user.givenName, user.familyName].filter(Boolean).join(' · ')}
          />
        ) : null}
      </Card>

      <CalendarSyncCard />

      <Card>
        <Text style={styles.sectionTitle}>Seu Atente</Text>
        <View style={styles.stats}>
          <Stat value={weeklyClasses} label={weeklyClasses === 1 ? 'aula semanal' : 'aulas semanais'} />
          <Stat value={oneOffEvents} label={oneOffEvents === 1 ? 'evento avulso' : 'eventos avulsos'} />
          <Stat value={openActivities} label={openActivities === 1 ? 'atividade aberta' : 'atividades abertas'} />
          <Stat value={doneActivities} label={doneActivities === 1 ? 'concluída' : 'concluídas'} />
        </View>
        <InfoRow label="Lembretes da rotina" value={routine.muted ? 'Silenciados' : 'Ligados'} />
        <InfoRow label="Google Agenda" value={isCalendarSynced ? 'Sincronizando' : 'Desligada'} />
      </Card>

      <PlanCard />

      <Card>
        <Text style={styles.sectionTitle}>Sair</Text>
        <Text style={styles.secondaryText}>
          Ao sair, sua grade de aulas é apagada deste aparelho. Atividades e rotina continuam aqui.
        </Text>

        {confirm ? (
          <View style={styles.confirmBox}>
            <Text style={styles.confirmText}>
              {confirm === 'disconnect'
                ? 'Desconectar o Google? O Atente perde o acesso à sua conta e à agenda “Atente” (ela continua no seu Google Agenda, você pode apagá-la por lá).'
                : 'Sair da conta neste aparelho?'}
            </Text>
            <View style={styles.confirmActions}>
              <View style={styles.confirmAction}>
                <ActionButton label="Cancelar" variant="secondary" onPress={() => setConfirm(null)} />
              </View>
              <Pressable
                accessibilityRole="button"
                disabled={isLeaving}
                onPress={() => leave(confirm)}
                style={({ pressed }) => [styles.dangerButton, pressed || isLeaving ? styles.pressed : null]}>
                <Text style={styles.dangerButtonText}>{isLeaving ? 'Saindo…' : 'Confirmar'}</Text>
              </Pressable>
            </View>
          </View>
        ) : (
          <>
            <ActionButton label="Sair da conta" variant="secondary" onPress={() => setConfirm('signOut')} />
            {!user.isDemo ? (
              <Pressable
                accessibilityRole="button"
                onPress={() => setConfirm('disconnect')}
                style={styles.linkButton}>
                <Text style={styles.linkButtonText}>Desconectar Google e remover acesso</Text>
              </Pressable>
            ) : null}
          </>
        )}

        {message ? (
          <Text accessibilityRole="alert" style={styles.errorText}>
            {message}
          </Text>
        ) : null}
      </Card>

      <Text style={styles.footnote}>
        Atente {Constants.expoConfig?.version ?? ''} · seus dados ficam guardados neste aparelho
      </Text>
    </Screen>
  );
}

function Avatar({ user }: { user: AuthUser }) {
  const [failed, setFailed] = useState(false);
  if (user.photo && !failed) {
    return (
      <Image
        source={user.photo}
        style={styles.avatar}
        contentFit="cover"
        accessibilityLabel={`Foto de ${user.name}`}
        onError={() => setFailed(true)}
      />
    );
  }
  return (
    <View style={[styles.avatar, styles.avatarFallback]} accessibilityLabel={`Iniciais de ${user.name}`}>
      <Text style={styles.avatarInitials}>{initials(user.name)}</Text>
    </View>
  );
}

function InfoRow({ label, value }: { label: string; value: string }) {
  return (
    <View style={styles.infoRow}>
      <Text style={styles.infoLabel}>{label}</Text>
      <Text style={styles.infoValue}>{value}</Text>
    </View>
  );
}

function Stat({ value, label }: { value: number; label: string }) {
  return (
    <View style={styles.stat}>
      <Text style={styles.statValue}>{value}</Text>
      <Text style={styles.statLabel}>{label}</Text>
    </View>
  );
}

const styles = StyleSheet.create({
  identityCard: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 16,
  },
  avatar: {
    width: 72,
    height: 72,
    borderRadius: 36,
    backgroundColor: colors.primarySoft,
  },
  avatarFallback: {
    alignItems: 'center',
    justifyContent: 'center',
  },
  avatarInitials: {
    color: colors.primary,
    fontSize: 26,
    fontWeight: '800',
  },
  identityText: {
    flex: 1,
    gap: 3,
  },
  name: {
    color: colors.ink,
    fontSize: 20,
    fontWeight: '700',
  },
  badge: {
    alignSelf: 'flex-start',
    overflow: 'hidden',
    marginTop: 6,
    borderRadius: 20,
    paddingHorizontal: 10,
    paddingVertical: 4,
    fontSize: 12,
    fontWeight: '700',
  },
  badgeGoogle: {
    color: colors.primary,
    backgroundColor: colors.primarySoft,
  },
  badgeDemo: {
    color: colors.accent,
    backgroundColor: colors.accentSoft,
  },
  sectionTitle: {
    color: colors.ink,
    fontSize: 17,
    fontWeight: '700',
  },
  infoRow: {
    flexDirection: 'row',
    justifyContent: 'space-between',
    gap: 12,
    paddingVertical: 8,
    borderTopWidth: 1,
    borderTopColor: colors.border,
  },
  infoLabel: {
    color: colors.muted,
    fontSize: 14,
  },
  infoValue: {
    flex: 1,
    color: colors.ink,
    fontSize: 14,
    fontWeight: '600',
    textAlign: 'right',
  },
  stats: {
    flexDirection: 'row',
    flexWrap: 'wrap',
    gap: 8,
  },
  stat: {
    flexGrow: 1,
    flexBasis: '45%',
    padding: 12,
    gap: 2,
    borderRadius: 14,
    backgroundColor: colors.background,
  },
  statValue: {
    color: colors.ink,
    fontSize: 22,
    fontWeight: '800',
  },
  statLabel: {
    color: colors.muted,
    fontSize: 13,
  },
  secondaryText: {
    color: colors.muted,
    fontSize: 14,
    lineHeight: 20,
  },
  confirmBox: {
    gap: 10,
    padding: 12,
    borderRadius: 12,
    backgroundColor: '#FBEAE8',
  },
  confirmText: {
    color: colors.ink,
    fontSize: 14,
    lineHeight: 20,
    fontWeight: '600',
  },
  confirmActions: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 8,
  },
  confirmAction: {
    flex: 1,
  },
  dangerButton: {
    flex: 1,
    minHeight: 48,
    alignItems: 'center',
    justifyContent: 'center',
    borderRadius: 14,
    backgroundColor: DANGER,
  },
  dangerButtonText: {
    color: colors.surface,
    fontSize: 15,
    fontWeight: '700',
  },
  pressed: {
    opacity: 0.75,
  },
  linkButton: {
    alignSelf: 'center',
    paddingVertical: 8,
  },
  linkButtonText: {
    color: DANGER,
    fontSize: 15,
    fontWeight: '700',
  },
  errorText: {
    color: DANGER,
    fontSize: 14,
  },
  footnote: {
    color: colors.muted,
    fontSize: 12,
    textAlign: 'center',
  },
});
