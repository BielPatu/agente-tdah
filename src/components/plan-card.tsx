'use no memo';
// Theme colors (☀️ / 🌙) are read while rendering: React Compiler memoization would keep the old ones.

import { useSQLiteContext } from 'expo-sqlite';
import { useEffect, useState } from 'react';
import { Pressable, Text, View } from 'react-native';

import { ActionButton, brand, Card, colors, themedStyles } from '@/components/mvp-ui';
import { CURRENT_PLAN, FREE_PLAN, PLUS_PLAN, type PlanFeature } from '@/lib/plans';

/** Set when the student asks to hear about Atente Plus; kept on this device. */
const INTEREST_KEY = 'plus_interest';
/** Show a few features first so the list doesn't overwhelm. */
const PREVIEW_COUNT = 4;

/** "Seu plano": the current (free) plan and a preview of the upcoming paid plan. */
export function PlanCard() {
  const db = useSQLiteContext();
  const [isInterested, setIsInterested] = useState(false);
  const [showAll, setShowAll] = useState(false);

  useEffect(() => {
    let cancelled = false;
    db.getFirstAsync<{ value: string }>('SELECT value FROM app_settings WHERE key = ?', [INTEREST_KEY])
      .then((row) => {
        if (!cancelled && row) setIsInterested(true);
      })
      .catch((e) => console.error('[plan] failed to load interest', e));
    return () => {
      cancelled = true;
    };
  }, [db]);

  async function registerInterest() {
    setIsInterested(true);
    try {
      await db.runAsync('INSERT OR REPLACE INTO app_settings (key, value) VALUES (?, ?)', [
        INTEREST_KEY,
        new Date().toISOString(),
      ]);
    } catch (e) {
      console.error('[plan] failed to save interest', e);
    }
  }

  const isPlus = CURRENT_PLAN === 'plus';
  const current = isPlus ? PLUS_PLAN : FREE_PLAN;
  const plusFeatures = showAll ? PLUS_PLAN.features : PLUS_PLAN.features.slice(0, PREVIEW_COUNT);
  const hiddenCount = PLUS_PLAN.features.length - PREVIEW_COUNT;

  return (
    <>
      <Card>
        <View style={styles.headerRow}>
          <Text style={styles.sectionTitle}>Seu plano</Text>
          <Text style={[styles.badge, isPlus ? styles.badgePlus : styles.badgeFree]}>
            {current.name}
          </Text>
        </View>
        <Text style={styles.secondaryText}>{current.tagline}</Text>
        <View style={styles.includedList}>
          {current.features.map((feature) => (
            <Text key={feature.title} style={styles.includedItem}>
              ✓ {feature.title}
            </Text>
          ))}
        </View>
      </Card>

      {!isPlus ? (
        <Card style={styles.plusCard}>
          <View style={styles.headerRow}>
            <Text style={styles.plusTitle}>{PLUS_PLAN.name}</Text>
            <Text style={[styles.badge, styles.badgeSoon]}>Em breve</Text>
          </View>
          <Text style={styles.plusTagline}>{PLUS_PLAN.tagline}</Text>

          <View style={styles.features}>
            {plusFeatures.map((feature) => (
              <FeatureRow key={feature.title} feature={feature} />
            ))}
          </View>

          {hiddenCount > 0 ? (
            <Pressable
              accessibilityRole="button"
              onPress={() => setShowAll((value) => !value)}
              style={styles.toggle}>
              <Text style={styles.toggleText}>
                {showAll ? 'Mostrar menos' : `Ver todos os recursos (+${hiddenCount})`}
              </Text>
            </Pressable>
          ) : null}

          {isInterested ? (
            <View style={styles.interestBox}>
              <Text style={styles.interestTitle}>✓ Você está na lista</Text>
              <Text style={styles.plusBody}>
                Vamos avisar aqui no app quando o {PLUS_PLAN.name} chegar. Nada é cobrado sem você
                escolher.
              </Text>
            </View>
          ) : (
            <ActionButton label="Quero ser avisado(a)" onPress={registerInterest} />
          )}
        </Card>
      ) : null}
    </>
  );
}

function FeatureRow({ feature }: { feature: PlanFeature }) {
  return (
    <View style={styles.featureRow}>
      <View style={styles.featureIcon}>
        <Text style={styles.featureEmoji}>{feature.icon}</Text>
      </View>
      <View style={styles.featureText}>
        <Text style={styles.featureTitle}>{feature.title}</Text>
        <Text style={styles.plusBody}>{feature.description}</Text>
      </View>
    </View>
  );
}

/**
 * The Plus card is always the brand's dark navy, in both modes: its colors come from `brand`
 * (fixed), not from the theme, so the text stays readable.
 */
const ON_NAVY = '#FFFFFF';

const styles = themedStyles(() => ({
  headerRow: {
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'space-between',
    gap: 12,
  },
  sectionTitle: {
    color: colors.ink,
    fontSize: 17,
    fontWeight: '700',
  },
  secondaryText: {
    color: colors.muted,
    fontSize: 14,
    lineHeight: 20,
  },
  badge: {
    overflow: 'hidden',
    borderRadius: 20,
    paddingHorizontal: 10,
    paddingVertical: 4,
    fontSize: 12,
    fontWeight: '700',
  },
  badgeFree: {
    color: colors.primary,
    backgroundColor: colors.primarySoft,
  },
  badgePlus: {
    color: brand.navy,
    backgroundColor: brand.mint,
  },
  badgeSoon: {
    color: brand.navy,
    backgroundColor: brand.mint,
  },
  includedList: {
    gap: 6,
  },
  includedItem: {
    color: colors.ink,
    fontSize: 14,
    fontWeight: '600',
  },
  plusCard: {
    backgroundColor: brand.navy,
    borderColor: brand.navySoft,
  },
  plusTitle: {
    color: ON_NAVY,
    fontSize: 19,
    fontWeight: '700',
  },
  plusTagline: {
    color: brand.sky,
    fontSize: 15,
    lineHeight: 21,
    fontWeight: '600',
  },
  plusBody: {
    color: brand.silver,
    fontSize: 13,
    lineHeight: 19,
  },
  features: {
    gap: 12,
  },
  featureRow: {
    flexDirection: 'row',
    gap: 12,
  },
  featureIcon: {
    width: 38,
    height: 38,
    borderRadius: 12,
    alignItems: 'center',
    justifyContent: 'center',
    backgroundColor: brand.navySoft,
  },
  featureEmoji: {
    fontSize: 19,
  },
  featureText: {
    flex: 1,
    gap: 2,
  },
  featureTitle: {
    color: ON_NAVY,
    fontSize: 15,
    fontWeight: '700',
  },
  toggle: {
    alignSelf: 'flex-start',
    paddingVertical: 6,
  },
  toggleText: {
    color: brand.mint,
    fontSize: 14,
    fontWeight: '700',
  },
  interestBox: {
    gap: 4,
    padding: 12,
    borderRadius: 14,
    backgroundColor: brand.navySoft,
  },
  interestTitle: {
    color: brand.mint,
    fontSize: 15,
    fontWeight: '700',
  },
}));
