import Constants from 'expo-constants';
import { Image } from 'expo-image';
import { useSQLiteContext } from 'expo-sqlite';
import { useState } from 'react';
import { ActivityIndicator, Pressable, StyleSheet, Text, TextInput, View } from 'react-native';

import { CalendarSyncCard } from '@/components/calendar-sync-card';
import { ActionButton, Card, colors, PageHeader, Screen } from '@/components/mvp-ui';
import { MyBoard } from '@/components/my-board';
import { PlanCard } from '@/components/plan-card';
import { PrivacyCard } from '@/components/privacy-card';
import { useActivities } from '@/lib/activities';
import { useAuth, type AuthSession } from '@/lib/auth';
import { useCalendarSync } from '@/lib/calendar-sync';
import { clearPersonalData } from '@/lib/db';
import { CALENDAR_SCOPE, grantedScopes } from '@/lib/google';
import { MAX_NAME_LENGTH, useProfile } from '@/lib/profile';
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
  const db = useSQLiteContext();
  const { events } = useSchedule();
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
      if (kind === 'disconnect') await disableCalendarSync();
      // Everything personal leaves with the account (LGPD): the next person on this phone
      // starts clean. The data providers reload from the empty database once the user changes.
      await clearPersonalData(db);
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

      <IdentityCard email={user.email} isDemo={user.isDemo ?? false} />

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

      <MyBoard />

      <PlanCard />

      <PrivacyCard />

      <Card>
        <Text style={styles.sectionTitle}>Sair</Text>
        <Text style={styles.secondaryText}>
          Ao sair, todos os seus dados (grade, atividades, rotina e histórico) são apagados deste aparelho.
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
        Atente {Constants.expoConfig?.version ?? ''} · seus dados ficam criptografados neste aparelho
      </Text>
    </Screen>
  );
}

function IdentityCard({ email, isDemo }: { email: string; isDemo: boolean }) {
  const { user } = useAuth();
  const profile = useProfile();
  const [isEditingName, setIsEditingName] = useState(false);
  const [draftName, setDraftName] = useState('');
  const [isBusy, setIsBusy] = useState(false);
  const [message, setMessage] = useState('');

  function startEditingName() {
    setDraftName(profile.displayName);
    setMessage('');
    setIsEditingName(true);
  }

  async function saveName() {
    setIsBusy(true);
    try {
      await profile.setDisplayName(draftName);
      setIsEditingName(false);
    } catch (e) {
      console.error('[profile] failed to save name', e);
      setMessage('Não foi possível salvar o nome. Tente de novo.');
    } finally {
      setIsBusy(false);
    }
  }

  async function changePhoto() {
    setIsBusy(true);
    setMessage('');
    try {
      await profile.pickPhoto();
    } catch (e) {
      console.error('[profile] failed to change photo', e);
      setMessage('Não foi possível usar essa foto. Tente outra.');
    } finally {
      setIsBusy(false);
    }
  }

  async function resetPhoto() {
    setIsBusy(true);
    setMessage('');
    try {
      await profile.resetPhoto();
    } catch (e) {
      console.error('[profile] failed to reset photo', e);
      setMessage('Não foi possível remover a foto. Tente de novo.');
    } finally {
      setIsBusy(false);
    }
  }

  const googleName = user?.name ?? '';

  return (
    <Card>
      <View style={styles.identityRow}>
        <Pressable
          accessibilityRole="button"
          accessibilityLabel="Alterar foto do perfil"
          disabled={isBusy}
          onPress={changePhoto}
          style={({ pressed }) => (pressed ? styles.pressed : null)}>
          <Avatar name={profile.displayName} photo={profile.photo} />
          <View style={styles.avatarBadge}>
            {isBusy && !isEditingName ? (
              <ActivityIndicator size="small" color={colors.surface} />
            ) : (
              <Text style={styles.avatarBadgeText}>✎</Text>
            )}
          </View>
        </Pressable>
        <View style={styles.identityText}>
          {isEditingName ? null : (
            <Pressable
              accessibilityRole="button"
              accessibilityLabel={`Nome: ${profile.displayName}. Toque para alterar`}
              onPress={startEditingName}>
              <Text style={styles.name}>{profile.displayName}</Text>
              <Text style={styles.editLink}>Alterar nome</Text>
            </Pressable>
          )}
          <Text style={styles.secondaryText}>{email}</Text>
          <Text style={[styles.badge, isDemo ? styles.badgeDemo : styles.badgeGoogle]}>
            {isDemo ? 'Conta de teste (sem Google)' : 'Conta Google'}
          </Text>
        </View>
      </View>

      {isEditingName ? (
        <View style={styles.editBox}>
          <Text style={styles.infoLabel}>Como quer ser chamado(a)?</Text>
          <TextInput
            accessibilityLabel="Seu nome"
            autoFocus
            autoCapitalize="words"
            maxLength={MAX_NAME_LENGTH}
            placeholder={googleName || 'Seu nome'}
            placeholderTextColor="#8A9AA4"
            returnKeyType="done"
            value={draftName}
            onChangeText={setDraftName}
            onSubmitEditing={saveName}
            style={styles.nameInput}
          />
          <Text style={styles.hint}>
            Aparece na saudação da tela inicial.
            {googleName ? ` Deixe em branco para usar “${googleName}”.` : ''}
          </Text>
          <View style={styles.confirmActions}>
            <View style={styles.confirmAction}>
              <ActionButton label="Cancelar" variant="secondary" onPress={() => setIsEditingName(false)} />
            </View>
            <View style={styles.confirmAction}>
              <ActionButton label={isBusy ? 'Salvando…' : 'Salvar'} disabled={isBusy} onPress={saveName} />
            </View>
          </View>
        </View>
      ) : null}

      {profile.overrides.photo && !isEditingName ? (
        <Pressable accessibilityRole="button" disabled={isBusy} onPress={resetPhoto} style={styles.inlineLink}>
          <Text style={styles.editLink}>
            {user?.photo ? 'Voltar para a foto do Google' : 'Remover foto'}
          </Text>
        </Pressable>
      ) : null}

      {message ? (
        <Text accessibilityRole="alert" style={styles.errorText}>
          {message}
        </Text>
      ) : null}
    </Card>
  );
}

function Avatar({ name, photo }: { name: string; photo: string | undefined }) {
  const [failedPhoto, setFailedPhoto] = useState<string | null>(null);
  if (photo && failedPhoto !== photo) {
    return (
      <Image
        source={photo}
        style={styles.avatar}
        contentFit="cover"
        accessibilityLabel={`Foto de ${name}`}
        onError={() => setFailedPhoto(photo)}
      />
    );
  }
  return (
    <View style={[styles.avatar, styles.avatarFallback]} accessibilityLabel={`Iniciais de ${name}`}>
      <Text style={styles.avatarInitials}>{initials(name)}</Text>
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
  identityRow: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 16,
  },
  avatarBadge: {
    position: 'absolute',
    right: -2,
    bottom: -2,
    width: 28,
    height: 28,
    borderRadius: 14,
    alignItems: 'center',
    justifyContent: 'center',
    backgroundColor: colors.primary,
    borderWidth: 2,
    borderColor: colors.surface,
  },
  avatarBadgeText: {
    color: colors.surface,
    fontSize: 13,
    fontWeight: '800',
  },
  editLink: {
    color: colors.primary,
    fontSize: 14,
    fontWeight: '700',
  },
  inlineLink: {
    alignSelf: 'flex-start',
    paddingVertical: 4,
  },
  editBox: {
    gap: 8,
  },
  nameInput: {
    minHeight: 48,
    borderWidth: 1,
    borderColor: colors.border,
    borderRadius: 14,
    paddingHorizontal: 14,
    color: colors.ink,
    fontSize: 16,
    backgroundColor: colors.surface,
  },
  hint: {
    color: colors.muted,
    fontSize: 13,
    lineHeight: 18,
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
