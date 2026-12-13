'use no memo';
// Theme colors (☀️ / 🌙) are read while rendering: React Compiler memoization would keep the old ones.

import { Link } from 'expo-router';
import { useState, type ReactNode } from 'react';
import { Pressable, Text, View } from 'react-native';

import { ActionButton, Card, colors, PageHeader, Screen, themedStyles } from '@/components/mvp-ui';
import { useAuth } from '@/lib/auth';
import { usePrivacy } from '@/lib/privacy';
import { useThemeMode } from '@/lib/theme';

const WHAT_WE_KEEP = [
  { icon: '📚', text: 'Sua grade de aulas, atividades e prazos.' },
  { icon: '🌙', text: 'Sua rotina: sono, refeições e blocos de foco.' },
  { icon: '📊', text: 'O que você marca como feito ou pulado, para o “Meu board”.' },
];

/**
 * Shown after sign-in, before anything personal is collected. Asks for the general agreement
 * and, separately and highlighted, for the sensitive-data consent (LGPD art. 11, I).
 */
export default function ConsentScreen() {
  // ☀️ / 🌙: drawn again with the other colors.
  useThemeMode();
  const { accept } = usePrivacy();
  const { signOut } = useAuth();
  const [agreedTerms, setAgreedTerms] = useState(false);
  const [agreedSensitive, setAgreedSensitive] = useState(false);
  const [isSaving, setIsSaving] = useState(false);
  const [error, setError] = useState('');

  async function handleAccept() {
    setIsSaving(true);
    setError('');
    try {
      await accept();
    } catch (e) {
      console.error('[consent] failed to save', e);
      setError('Não foi possível salvar agora. Tente de novo.');
      setIsSaving(false);
    }
  }

  return (
    <Screen>
      <PageHeader
        eyebrow="ANTES DE COMEÇAR"
        title="Seus dados"
        subtitle="O Atente guarda tudo neste aparelho, criptografado. Nada vai para servidores nossos."
      />

      <Card>
        <Text style={styles.sectionTitle}>O que o Atente guarda</Text>
        {WHAT_WE_KEEP.map((item) => (
          <View key={item.text} style={styles.row}>
            <Text style={styles.icon}>{item.icon}</Text>
            <Text style={styles.text}>{item.text}</Text>
          </View>
        ))}
        <Text style={styles.note}>
          O Google Agenda, o backup no Google Drive e a leitura com IA são opcionais e só são usados
          se você ativar.
          Você pode exportar ou apagar tudo a qualquer momento no Perfil.
        </Text>
      </Card>

      <Checkbox checked={agreedTerms} onToggle={() => setAgreedTerms((v) => !v)}>
        <Text style={styles.text}>
          Li e concordo com os{' '}
          <Link href="/terms" style={styles.link}>
            Termos de uso
          </Link>{' '}
          e a{' '}
          <Link href="/privacy" style={styles.link}>
            Política de privacidade
          </Link>
          .
        </Text>
      </Checkbox>

      <View style={styles.sensitiveBox}>
        <Text style={styles.sensitiveTitle}>Consentimento para dados sensíveis</Text>
        <Checkbox checked={agreedSensitive} onToggle={() => setAgreedSensitive((v) => !v)}>
          <Text style={styles.text}>
            Autorizo o Atente a tratar, neste aparelho, dados sobre meu sono, foco, rotina e entregas
            para organizar meu dia e mostrar meus indicadores. Sei que esses dados podem revelar
            aspectos da minha saúde e que posso revogar este consentimento quando quiser.
          </Text>
        </Checkbox>
      </View>

      {error ? (
        <Text accessibilityRole="alert" style={styles.error}>
          {error}
        </Text>
      ) : null}

      <ActionButton
        label={isSaving ? 'Salvando…' : 'Concordar e continuar'}
        disabled={!agreedTerms || !agreedSensitive || isSaving}
        onPress={handleAccept}
      />
      <ActionButton label="Não concordo, sair" variant="quiet" onPress={() => void signOut()} />
    </Screen>
  );
}

function Checkbox({
  checked,
  onToggle,
  children,
}: {
  checked: boolean;
  onToggle: () => void;
  children: ReactNode;
}) {
  return (
    <Pressable
      accessibilityRole="checkbox"
      accessibilityState={{ checked }}
      onPress={onToggle}
      style={styles.checkRow}>
      <View style={[styles.box, checked ? styles.boxChecked : null]}>
        {checked ? <Text style={styles.check}>✓</Text> : null}
      </View>
      <View style={styles.checkText}>{children}</View>
    </Pressable>
  );
}

const styles = themedStyles(() => ({
  sectionTitle: {
    color: colors.ink,
    fontSize: 17,
    fontWeight: '700',
  },
  row: {
    flexDirection: 'row',
    gap: 10,
    alignItems: 'flex-start',
  },
  icon: {
    fontSize: 18,
  },
  text: {
    flex: 1,
    color: colors.ink,
    fontSize: 15,
    lineHeight: 22,
  },
  note: {
    color: colors.muted,
    fontSize: 14,
    lineHeight: 20,
  },
  link: {
    color: colors.primary,
    fontWeight: '700',
    textDecorationLine: 'underline',
  },
  sensitiveBox: {
    gap: 10,
    padding: 16,
    borderRadius: 16,
    borderWidth: 1,
    borderColor: colors.accent,
    backgroundColor: colors.accentSoft,
  },
  sensitiveTitle: {
    color: colors.ink,
    fontSize: 16,
    fontWeight: '700',
  },
  checkRow: {
    flexDirection: 'row',
    gap: 12,
    alignItems: 'flex-start',
  },
  box: {
    width: 26,
    height: 26,
    marginTop: 1,
    alignItems: 'center',
    justifyContent: 'center',
    borderRadius: 7,
    borderWidth: 2,
    borderColor: colors.primary,
    backgroundColor: colors.surface,
  },
  boxChecked: {
    backgroundColor: colors.primary,
  },
  check: {
    color: colors.surface,
    fontSize: 16,
    fontWeight: '700',
  },
  checkText: {
    flex: 1,
  },
  error: {
    color: colors.danger,
    fontSize: 14,
  },
}));
