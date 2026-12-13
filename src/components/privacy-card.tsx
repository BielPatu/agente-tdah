import { Link } from 'expo-router';
import { useSQLiteContext } from 'expo-sqlite';
import { useState } from 'react';
import { Pressable, StyleSheet, Text, View } from 'react-native';

import { ActionButton, Card, colors } from '@/components/mvp-ui';
import { useAuth } from '@/lib/auth';
import { backupErrorMessage, useBackup } from '@/lib/backup';
import { HISTORY_RETENTION_DAYS } from '@/lib/behavior';
import { usePrivacy } from '@/lib/privacy';
import { shareDataExport, useUserData } from '@/lib/user-data';

const DANGER = '#C2453A';

function formatDate(iso: string) {
  return new Date(iso).toLocaleDateString('pt-BR', { day: 'numeric', month: 'short', year: 'numeric' });
}

/** The student's LGPD rights in one place: read the texts, export everything, erase everything. */
export function PrivacyCard() {
  const db = useSQLiteContext();
  const { user } = useAuth();
  const { consent } = usePrivacy();
  const { eraseAll } = useUserData();
  const backup = useBackup();
  const [confirmErase, setConfirmErase] = useState(false);
  const [busy, setBusy] = useState<'export' | 'erase' | null>(null);
  const [message, setMessage] = useState('');

  async function handleExport() {
    setBusy('export');
    setMessage('');
    try {
      await shareDataExport(db, user);
    } catch (e) {
      console.error('[privacy] export failed', e);
      setMessage('Não foi possível exportar agora. Tente de novo.');
    } finally {
      setBusy(null);
    }
  }

  async function handleErase() {
    setBusy('erase');
    setMessage('');
    try {
      // The copy in Google Drive goes too: "apagar tudo" means everywhere.
      if (backup.isEnabled) await backup.deleteCopy();
    } catch (e) {
      console.error('[privacy] failed to delete the Drive backup', e);
      setMessage(`Não foi possível apagar a cópia no Google Drive: ${backupErrorMessage(e)}`);
      setBusy(null);
      return;
    }
    try {
      // The app reloads into the consent screen right after this.
      await eraseAll();
    } catch (e) {
      console.error('[privacy] erase failed', e);
      setMessage('Não foi possível apagar agora. Tente de novo.');
      setBusy(null);
    }
  }

  return (
    <Card>
      <Text style={styles.title}>Privacidade e dados</Text>
      <Text style={styles.text}>
        Tudo fica neste aparelho, criptografado
        {backup.isEnabled ? ', com uma cópia de backup no seu Google Drive' : ''}. O histórico do “Meu board” é guardado por{' '}
        {HISTORY_RETENTION_DAYS} dias.
        {consent ? ` Consentimento dado em ${formatDate(consent.acceptedAt)}.` : ''}
      </Text>

      <View style={styles.links}>
        <Link href="/privacy" style={styles.link}>
          Política de privacidade
        </Link>
        <Link href="/terms" style={styles.link}>
          Termos de uso
        </Link>
      </View>

      <ActionButton
        label={busy === 'export' ? 'Preparando…' : 'Exportar meus dados'}
        variant="secondary"
        disabled={busy !== null}
        onPress={handleExport}
      />

      {confirmErase ? (
        <View style={styles.confirmBox}>
          <Text style={styles.confirmText}>
            Apagar tudo deste aparelho (grade, atividades, rotina e histórico)
            {backup.isEnabled ? ' e o backup do seu Google Drive' : ''} e revogar seu consentimento? Não
            dá para desfazer. Eventos já enviados ao Google Agenda continuam na sua
            conta Google.
          </Text>
          <View style={styles.confirmActions}>
            <View style={styles.flex}>
              <ActionButton label="Cancelar" variant="secondary" onPress={() => setConfirmErase(false)} />
            </View>
            <Pressable
              accessibilityRole="button"
              disabled={busy !== null}
              onPress={handleErase}
              style={({ pressed }) => [styles.dangerButton, pressed || busy ? styles.pressed : null]}>
              <Text style={styles.dangerButtonText}>{busy === 'erase' ? 'Apagando…' : 'Apagar tudo'}</Text>
            </Pressable>
          </View>
        </View>
      ) : (
        <Pressable accessibilityRole="button" onPress={() => setConfirmErase(true)} style={styles.linkButton}>
          <Text style={styles.dangerLink}>Apagar meus dados e revogar consentimento</Text>
        </Pressable>
      )}

      {message ? (
        <Text accessibilityRole="alert" style={styles.error}>
          {message}
        </Text>
      ) : null}
    </Card>
  );
}

const styles = StyleSheet.create({
  title: {
    color: colors.ink,
    fontSize: 17,
    fontWeight: '700',
  },
  text: {
    color: colors.muted,
    fontSize: 14,
    lineHeight: 20,
  },
  links: {
    flexDirection: 'row',
    flexWrap: 'wrap',
    gap: 16,
  },
  link: {
    color: colors.primary,
    fontSize: 15,
    fontWeight: '700',
    paddingVertical: 6,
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
  flex: {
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
  dangerLink: {
    color: DANGER,
    fontSize: 15,
    fontWeight: '700',
    textAlign: 'center',
  },
  error: {
    color: DANGER,
    fontSize: 14,
  },
});
