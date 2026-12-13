'use no memo';
// Theme colors (☀️ / 🌙) are read while rendering: React Compiler memoization would keep the old ones.

import Constants from 'expo-constants';
import { Image } from 'expo-image';
import { useSQLiteContext } from 'expo-sqlite';
import { useState } from 'react';
import { ActivityIndicator, Pressable, Text, TextInput, View } from 'react-native';

import { ActionButton, Card, colors, PageHeader, Screen, themedStyles } from '@/components/mvp-ui';
import { MyBoard } from '@/components/my-board';
import { PermissionsCard } from '@/components/permissions-card';
import { PlanCard } from '@/components/plan-card';
import { PrivacyCard } from '@/components/privacy-card';
import { useAuth, type AuthSession } from '@/lib/auth';
import { backupErrorMessage, useBackup } from '@/lib/backup';
import { useCalendarSync } from '@/lib/calendar-sync';
import { clearPersonalData } from '@/lib/db';
import { MAX_NAME_LENGTH, useProfile } from '@/lib/profile';
import { useThemeMode } from '@/lib/theme';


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
  // ☀️ / 🌙: drawn again with the other colors.
  useThemeMode();
  const { user, session, signOut, disconnectGoogle } = useAuth();
  const db = useSQLiteContext();
  const { disable: disableCalendarSync } = useCalendarSync();
  const [confirm, setConfirm] = useState<'signOut' | 'disconnect' | null>(null);
  const [isLeaving, setIsLeaving] = useState(false);
  const [message, setMessage] = useState('');
  const backup = useBackup();
  // The last backup failed: the next "Confirmar" leaves without it.
  const [skipBackup, setSkipBackup] = useState(false);

  if (!user) return null;

  async function leave(kind: 'signOut' | 'disconnect') {
    setIsLeaving(true);
    setMessage('');
    // Last copy to Google Drive first, so the next sign-in brings back everything.
    if (backup.isEnabled && !skipBackup) {
      try {
        await backup.backupNow();
      } catch (e) {
        console.warn('[profile] last backup failed', e);
        setMessage(
          `Não foi possível fazer o último backup: ${backupErrorMessage(e)} Toque em Confirmar de novo para sair sem ele.`,
        );
        setSkipBackup(true);
        setIsLeaving(false);
        return;
      }
    }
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

      <MyBoard />

      <PlanCard />

      <PermissionsCard />

      <Card>
        <Text style={styles.sectionTitle}>Sessão</Text>
        <InfoRow label="Entrou com" value={user.isDemo ? 'Modo de teste' : 'Google'} />
        {session ? <InfoRow label="Sessão" value={sessionLabel(session)} /> : null}
        <InfoRow
          label="Neste aparelho"
          value={user.isDemo ? 'Some ao fechar o app' : 'Fica conectada até você sair'}
        />
      </Card>

      <PrivacyCard />

      <Card>
        <Text style={styles.sectionTitle}>Sair</Text>
        <Text style={styles.secondaryText}>
          {backup.isEnabled
            ? 'Ao sair, o Atente faz um último backup no seu Google Drive e apaga os dados deste aparelho. Entrando de novo com este e-mail, tudo volta.'
            : 'Ao sair, todos os seus dados (grade, atividades, rotina e histórico) são apagados deste aparelho. Para recuperá-los depois, ative o backup no Google Drive em Permissões.'}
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
                <ActionButton
                  label="Cancelar"
                  variant="secondary"
                  onPress={() => {
                    setConfirm(null);
                    setSkipBackup(false);
                    setMessage('');
                  }}
                />
              </View>
              <Pressable
                accessibilityRole="button"
                disabled={isLeaving}
                onPress={() => leave(confirm)}
                style={({ pressed }) => [styles.dangerButton, pressed || isLeaving ? styles.pressed : null]}>
                <Text style={styles.dangerButtonText}>
                  {isLeaving ? (backup.isBusy ? 'Fazendo backup…' : 'Saindo…') : 'Confirmar'}
                </Text>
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
            placeholderTextColor={colors.placeholder}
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

const styles = themedStyles(() => ({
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
    fontWeight: '700',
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
    fontWeight: '700',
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
  secondaryText: {
    color: colors.muted,
    fontSize: 14,
    lineHeight: 20,
  },
  confirmBox: {
    gap: 10,
    padding: 12,
    borderRadius: 12,
    backgroundColor: colors.dangerSoft,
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
    backgroundColor: colors.danger,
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
    color: colors.danger,
    fontSize: 15,
    fontWeight: '700',
  },
  errorText: {
    color: colors.danger,
    fontSize: 14,
  },
  footnote: {
    color: colors.muted,
    fontSize: 12,
    textAlign: 'center',
  },
}));
