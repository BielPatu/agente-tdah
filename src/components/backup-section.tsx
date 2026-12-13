'use no memo';
// Theme colors (☀️ / 🌙) are read while rendering: React Compiler memoization would keep the old ones.

import { useState } from 'react';
import { ActivityIndicator, Pressable, Text, View } from 'react-native';

import { ActionButton, colors, themedStyles } from '@/components/mvp-ui';
import { backupErrorMessage, useBackup, type FoundBackup } from '@/lib/backup';

export function backupDateLabel(iso: string) {
  const date = new Date(iso);
  const time = date.toLocaleTimeString('pt-BR', { hour: '2-digit', minute: '2-digit' });
  const isToday = date.toDateString() === new Date().toDateString();
  return isToday
    ? `hoje às ${time}`
    : `${date.toLocaleDateString('pt-BR', { day: 'numeric', month: 'short', year: 'numeric' })} às ${time}`;
}

type Confirm = { kind: 'existing'; file: FoundBackup } | { kind: 'restore'; file?: FoundBackup } | { kind: 'off' };

/**
 * "Backup no Google Drive": turn on, back up now, restore and turn off. Used inside the
 * permissions box (Perfil) and on the last screen of the first-run setup.
 */
export function BackupSection() {
  const backup = useBackup();
  const [confirm, setConfirm] = useState<Confirm | null>(null);
  const [message, setMessage] = useState<{ ok: boolean; text: string } | null>(null);

  if (!backup.canUse) {
    return <Text style={styles.body}>Entre com sua conta Google para usar o backup.</Text>;
  }

  async function run(work: () => Promise<void>, done?: string) {
    setMessage(null);
    try {
      await work();
      setConfirm(null);
      if (done) setMessage({ ok: true, text: done });
    } catch (e) {
      console.warn('[backup] failed', e);
      setMessage({ ok: false, text: backupErrorMessage(e) });
    }
  }

  async function turnOn() {
    setMessage(null);
    try {
      const existing = await backup.findBackup();
      // A copy from another phone (or from before): ask before replacing it.
      if (existing) setConfirm({ kind: 'existing', file: existing });
      else await run(backup.turnOn, 'Backup ligado. Cópia salva no seu Google Drive.');
    } catch (e) {
      setMessage({ ok: false, text: backupErrorMessage(e) });
    }
  }

  async function startRestore() {
    setMessage(null);
    try {
      const existing = await backup.findBackup();
      if (existing) setConfirm({ kind: 'restore', file: existing });
      else setMessage({ ok: false, text: 'Nenhum backup encontrado no seu Google Drive.' });
    } catch (e) {
      setMessage({ ok: false, text: backupErrorMessage(e) });
    }
  }

  return (
    <View style={styles.box}>
      <Text style={styles.body}>
        Uma cópia de tudo (grade, atividades, rotina e histórico) fica numa pasta oculta do seu
        Google Drive, que só o Atente acessa. Entrando com o mesmo e-mail em qualquer celular, tudo volta.
      </Text>

      {backup.isEnabled ? (
        <View style={styles.statusRow}>
          {backup.isBusy ? <ActivityIndicator color={colors.primary} /> : null}
          <Text style={styles.status}>
            {backup.isBusy
              ? 'Falando com o Google Drive…'
              : backup.lastBackupAt
                ? `✓ Último backup: ${backupDateLabel(backup.lastBackupAt)}`
                : 'Ainda não fez backup.'}
          </Text>
        </View>
      ) : null}
      {backup.error ? (
        <Text accessibilityRole="alert" style={styles.error}>
          Último backup automático falhou: {backup.error}
        </Text>
      ) : null}

      {confirm?.kind === 'existing' ? (
        <View style={styles.confirmBox}>
          <Text style={styles.confirmText}>
            Já existe um backup desta conta, de {backupDateLabel(confirm.file.modifiedTime)}. O que fazer?
          </Text>
          <ActionButton
            label="Restaurar esse backup"
            disabled={backup.isBusy}
            onPress={() => run(() => backup.restore(confirm.file))}
          />
          <Text style={styles.small}>Substitui o que está neste celular pelo que está no backup.</Text>
          <ActionButton
            label="Substituir pelo deste celular"
            variant="secondary"
            disabled={backup.isBusy}
            onPress={() => run(backup.turnOn, 'Backup ligado. Cópia salva no seu Google Drive.')}
          />
          <ActionButton label="Cancelar" variant="quiet" onPress={() => setConfirm(null)} />
        </View>
      ) : confirm?.kind === 'restore' && confirm.file ? (
        <View style={styles.confirmBox}>
          <Text style={styles.confirmText}>
            Restaurar o backup de {backupDateLabel(confirm.file.modifiedTime)}? O que está neste celular
            agora é substituído.
          </Text>
          <ActionButton
            label="Restaurar"
            disabled={backup.isBusy}
            onPress={() => run(() => backup.restore(confirm.file!))}
          />
          <ActionButton label="Cancelar" variant="quiet" onPress={() => setConfirm(null)} />
        </View>
      ) : confirm?.kind === 'off' ? (
        <View style={styles.confirmBox}>
          <Text style={styles.confirmText}>Desligar o backup? Novas mudanças deixam de ir para o Drive.</Text>
          <ActionButton
            label="Desligar e manter a cópia"
            variant="secondary"
            disabled={backup.isBusy}
            onPress={() => run(() => backup.turnOff(false), 'Backup desligado. A última cópia continua no Drive.')}
          />
          <Pressable
            accessibilityRole="button"
            disabled={backup.isBusy}
            onPress={() => run(() => backup.turnOff(true), 'Backup desligado e cópia apagada do Drive.')}
            style={({ pressed }) => [styles.dangerButton, pressed ? styles.pressed : null]}>
            <Text style={styles.dangerText}>Desligar e apagar a cópia</Text>
          </Pressable>
          <ActionButton label="Cancelar" variant="quiet" onPress={() => setConfirm(null)} />
        </View>
      ) : backup.isEnabled ? (
        <>
          <ActionButton
            label="Fazer backup agora"
            variant="secondary"
            disabled={backup.isBusy}
            onPress={() => run(backup.backupNow, 'Backup feito.')}
          />
          <ActionButton
            label="Restaurar do Google Drive"
            variant="secondary"
            disabled={backup.isBusy}
            onPress={startRestore}
          />
          <ActionButton label="Desligar backup" variant="quiet" onPress={() => setConfirm({ kind: 'off' })} />
        </>
      ) : (
        <ActionButton
          label={backup.isBusy ? 'Conectando…' : 'Ativar backup'}
          disabled={backup.isBusy}
          onPress={turnOn}
        />
      )}

      {message ? (
        <Text accessibilityLiveRegion="polite" style={message.ok ? styles.ok : styles.error}>
          {message.text}
        </Text>
      ) : null}
    </View>
  );
}

/**
 * "Já usou o Atente antes?": on the first screen of the setup, brings the data back from the
 * Google Drive backup of this account.
 */
export function RestoreOffer() {
  const backup = useBackup();
  const [found, setFound] = useState<FoundBackup | null | undefined>(undefined);
  const [error, setError] = useState('');

  if (!backup.canUse) return null;

  async function look() {
    setError('');
    try {
      setFound(await backup.findBackup());
    } catch (e) {
      setError(backupErrorMessage(e));
    }
  }

  async function restore(file: FoundBackup) {
    setError('');
    try {
      // The app reloads with the restored data and goes straight to Hoje.
      await backup.restore(file);
    } catch (e) {
      setError(backupErrorMessage(e));
    }
  }

  return (
    <View style={styles.offer}>
      <Text style={styles.offerTitle}>☁️ Já usou o Atente antes?</Text>
      {found ? (
        <>
          <Text style={styles.body}>
            Encontramos um backup de {backupDateLabel(found.modifiedTime)}. Restaurar traz sua grade,
            atividades, rotina e histórico.
          </Text>
          <ActionButton
            label={backup.isBusy ? 'Restaurando…' : 'Restaurar meus dados'}
            disabled={backup.isBusy}
            onPress={() => restore(found)}
          />
        </>
      ) : found === null ? (
        <Text style={styles.body}>Nenhum backup encontrado nesta conta. Vamos configurar do zero.</Text>
      ) : (
        <>
          <Text style={styles.body}>Se você ativou o backup no Google Drive, dá para trazer tudo de volta.</Text>
          <ActionButton
            label={backup.isBusy ? 'Procurando…' : 'Procurar meu backup'}
            variant="secondary"
            disabled={backup.isBusy}
            onPress={look}
          />
        </>
      )}
      {error ? (
        <Text accessibilityRole="alert" style={styles.error}>
          {error}
        </Text>
      ) : null}
    </View>
  );
}

const styles = themedStyles(() => ({
  box: {
    gap: 10,
  },
  body: {
    color: colors.muted,
    fontSize: 14,
    lineHeight: 20,
  },
  small: {
    color: colors.muted,
    fontSize: 13,
    lineHeight: 18,
    textAlign: 'center',
  },
  statusRow: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 8,
  },
  status: {
    flexShrink: 1,
    color: colors.ink,
    fontSize: 14,
    fontWeight: '600',
  },
  confirmBox: {
    gap: 10,
    padding: 12,
    borderRadius: 12,
    backgroundColor: colors.primarySoft,
  },
  confirmText: {
    color: colors.ink,
    fontSize: 14,
    lineHeight: 20,
    fontWeight: '600',
  },
  dangerButton: {
    minHeight: 48,
    alignItems: 'center',
    justifyContent: 'center',
    borderRadius: 14,
    backgroundColor: colors.danger,
  },
  dangerText: {
    color: colors.surface,
    fontSize: 15,
    fontWeight: '700',
  },
  pressed: {
    opacity: 0.75,
  },
  ok: {
    color: colors.success,
    fontSize: 14,
    fontWeight: '600',
  },
  error: {
    color: colors.danger,
    fontSize: 14,
    lineHeight: 20,
  },
  offer: {
    gap: 10,
    padding: 18,
    borderRadius: 20,
    borderWidth: 1,
    borderColor: colors.infoBorder,
    backgroundColor: colors.primarySoft,
  },
  offerTitle: {
    color: colors.ink,
    fontSize: 16,
    fontWeight: '700',
  },
}));
