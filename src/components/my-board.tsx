import { useFocusEffect } from 'expo-router';
import { useSQLiteContext } from 'expo-sqlite';
import { useCallback, useState } from 'react';
import { Pressable, StyleSheet, Text, View } from 'react-native';

import { Card, colors } from '@/components/mvp-ui';
import { useActivities } from '@/lib/activities';
import {
  isClosedDatabaseError,
  loadBehavior,
  type BehaviorEvent,
  type DayItemRecord,
} from '@/lib/behavior';
import { computeBoard, formatHours, type Insight, type Ratio } from '@/lib/board';
import { toISODate } from '@/lib/dates';
import { useRoutine } from '@/lib/routine';
import { useSchedule } from '@/lib/schedule';

const PERIODS = [7, 30] as const;
const GOOD = '#2E8540';
const WARNING = '#B7791F';

type History = { items: DayItemRecord[]; events: BehaviorEvent[] };

function pct(r: Ratio) {
  return r.pct === null ? '—' : `${Math.round(r.pct * 100)}%`;
}

function hours(value: number | null) {
  if (value === null) return '—';
  return value >= 48 ? `${Math.round(value / 24)} dias` : `${Math.round(value)}h`;
}

/**
 * "Meu board": the student's own behavior, from what the app recorded on this phone —
 * routine kept, deliveries, focus, meals and rest — plus a few plain-language insights.
 */
export function MyBoard() {
  const db = useSQLiteContext();
  const { events: schedule } = useSchedule();
  const { routine } = useRoutine();
  const { activities } = useActivities();
  const [period, setPeriod] = useState<(typeof PERIODS)[number]>(7);
  const [history, setHistory] = useState<History | null>(null);

  // Reload whenever the profile tab comes into view (the student may have just checked things off).
  useFocusEffect(
    useCallback(() => {
      let cancelled = false;
      const since = new Date();
      since.setDate(since.getDate() - 29);
      loadBehavior(db, toISODate(since))
        .then((loaded) => {
          if (!cancelled) setHistory(loaded);
        })
        .catch((error) => {
          if (!isClosedDatabaseError(error)) console.error('[board] failed to load', error);
        });
      return () => {
        cancelled = true;
      };
    }, [db]),
  );

  if (!history) return null;

  const board = computeBoard({
    ...history,
    activities,
    schedule,
    routine,
    now: new Date(),
    periodDays: period,
  });
  const maxFocus = Math.max(...board.focus.perDay.map((d) => d.minutes));
  const weekTotal = 7 * 24 * 60;

  return (
    <Card>
      <View style={styles.headerRow}>
        <Text accessibilityRole="header" style={styles.sectionTitle}>
          Meu board
        </Text>
        <View style={styles.periods} accessibilityRole="radiogroup">
          {PERIODS.map((days) => (
            <Pressable
              key={days}
              accessibilityRole="radio"
              accessibilityState={{ checked: period === days }}
              onPress={() => setPeriod(days)}
              style={[styles.periodChip, period === days ? styles.periodChipSelected : null]}>
              <Text style={[styles.periodText, period === days ? styles.periodTextSelected : null]}>
                {days} dias
              </Text>
            </Pressable>
          ))}
        </View>
      </View>
      <Text style={styles.muted}>Calculado só com o que você marcou no app. Fica no seu celular.</Text>

      {!board.hasHistory ? (
        <View style={styles.empty}>
          <Text style={styles.emptyTitle}>Ainda juntando dados</Text>
          <Text style={styles.muted}>
            Marque aulas, refeições e períodos de foco como feitos (ou oculte os que não rolaram) na
            tela Hoje, e conclua suas atividades. Em poucos dias seu board começa a mostrar padrões.
          </Text>
        </View>
      ) : (
        <>
          {/* Hero figure: the one number this board leads with. */}
          <View style={styles.hero} accessible accessibilityLabel={`Rotina cumprida: ${pct(board.adherence)}`}>
            <Text style={styles.heroValue}>{pct(board.adherence)}</Text>
            <Text style={styles.heroLabel}>da rotina cumprida</Text>
            <Text style={styles.muted}>
              {board.adherence.done} de {board.adherence.total} itens planejados marcados como feitos
            </Text>
          </View>

          {board.insights.length ? (
            <View style={styles.insights}>
              {board.insights.map((insight) => (
                <InsightRow key={insight.text} insight={insight} />
              ))}
            </View>
          ) : null}

          <Group title="Entregas">
            <View style={styles.tiles}>
              <Tile label="Concluídas" value={String(board.deliveries.completed)} />
              <Tile label="No prazo" value={pct(board.deliveries.onTime)} />
              <Tile label="Antecedência média" value={hours(board.deliveries.avgLeadHours)} />
              <Tile label="Prazos adiados" value={String(board.deliveries.postponed)} />
              <Tile label="Atrasadas agora" value={String(board.deliveries.overdueNow)} />
              <Tile label="Finalizadas após 23h" value={String(board.deliveries.lateNight)} />
            </View>
          </Group>

          <Group title="Foco">
            <Meter label="Períodos de foco feitos" ratio={board.focus.ratio} />
            <View style={styles.tiles}>
              <Tile label="Horas de foco feitas" value={formatHours(board.focus.minutesDone)} />
              <Tile label="Focos cancelados" value={String(board.focus.skipped)} />
              <Tile label="Dias com ajuste no plano" value={String(board.focus.planChanges)} />
            </View>
            <Text style={styles.chartTitle}>Foco feito nos últimos 7 dias</Text>
            <View style={styles.chart}>
              {board.focus.perDay.map((day) => {
                const height = maxFocus ? Math.max(2, (day.minutes / maxFocus) * 72) : 2;
                const isMax = maxFocus > 0 && day.minutes === maxFocus;
                return (
                  <View
                    key={day.day}
                    style={styles.barColumn}
                    accessible
                    accessibilityLabel={`${day.label}: ${formatHours(day.minutes)} de foco`}>
                    <Text style={styles.barValue}>{isMax ? formatHours(day.minutes) : ' '}</Text>
                    <View style={styles.barTrack}>
                      <View style={[styles.bar, { height }, day.minutes ? null : styles.barEmpty]} />
                    </View>
                    <Text style={styles.barLabel}>{day.label}</Text>
                  </View>
                );
              })}
            </View>
          </Group>

          <Group title="Aulas, refeições e descanso">
            <Meter
              label="Noites de sono cumpridas"
              ratio={board.rest.sleep}
              skipped={board.rest.sleep.skipped}
              skippedWord="não dormida"
            />
            <Meter label="Aulas e compromissos marcados" ratio={board.classes} skipped={board.classes.skipped} />
            {board.meals.map((meal) => (
              <Meter key={meal.kind} label={meal.label} ratio={meal.ratio} skipped={meal.skipped} skippedWord="pulado" />
            ))}
            <View style={styles.tiles}>
              <Tile label="Cochilos feitos" value={`${board.rest.napsDone}/${board.rest.napsPlanned}`} />
              <Tile label="Sono planejado por noite" value={formatHours(board.rest.sleepMinutesPerNight)} />
            </View>
          </Group>

          <Group title="Consistência">
            <View style={styles.tiles}>
              <Tile label="Dias ativos" value={`${board.activeDays}/${board.periodDays}`} />
              <Tile label="Sequência atual" value={`${board.streak} ${board.streak === 1 ? 'dia' : 'dias'}`} />
            </View>
          </Group>
        </>
      )}

      <Group title="Sua semana planejada">
        <Text style={styles.muted}>
          Próximos 7 dias, pela sua rotina e agenda. Tempo livre é o que sobra fora de sono, aulas,
          refeições e foco.
        </Text>
        {(
          [
            ['Tempo livre', board.week.free],
            ['Foco', board.week.focus],
            ['Aulas e compromissos', board.week.classes],
            ['Refeições', board.week.meals],
            ['Sono', board.week.sleep],
          ] as const
        ).map(([label, minutes]) => (
          <Meter
            key={label}
            label={label}
            value={formatHours(minutes)}
            ratio={{ done: minutes, total: weekTotal, pct: minutes / weekTotal }}
          />
        ))}
      </Group>
    </Card>
  );
}

function Group({ title, children }: { title: string; children: React.ReactNode }) {
  return (
    <View style={styles.group}>
      <Text style={styles.groupTitle}>{title}</Text>
      {children}
    </View>
  );
}

function Tile({ label, value }: { label: string; value: string }) {
  return (
    <View style={styles.tile} accessible accessibilityLabel={`${label}: ${value}`}>
      <Text style={styles.tileValue}>{value}</Text>
      <Text style={styles.tileLabel}>{label}</Text>
    </View>
  );
}

/** Single-hue meter: fill = share, track = lighter step of the same blue. */
function Meter({
  label,
  ratio,
  value,
  skipped,
  skippedWord = 'cancelado',
}: {
  label: string;
  ratio: Ratio;
  value?: string;
  skipped?: number;
  skippedWord?: string;
}) {
  const shown = value ?? pct(ratio);
  const detail =
    value === undefined && ratio.total
      ? `${ratio.done} de ${ratio.total}${skipped ? ` · ${skipped} ${skippedWord}${skipped === 1 ? '' : 's'}` : ''}`
      : null;
  return (
    <View style={styles.meter} accessible accessibilityLabel={`${label}: ${shown}${detail ? `, ${detail}` : ''}`}>
      <View style={styles.meterHeader}>
        <Text style={styles.meterLabel}>{label}</Text>
        <Text style={styles.meterValue}>{shown}</Text>
      </View>
      <View style={styles.meterTrack}>
        {ratio.pct ? <View style={[styles.meterFill, { width: `${Math.min(100, ratio.pct * 100)}%` }]} /> : null}
      </View>
      {detail ? <Text style={styles.meterDetail}>{detail}</Text> : null}
    </View>
  );
}

function InsightRow({ insight }: { insight: Insight }) {
  const meta = {
    good: { icon: '✓', label: 'Ponto forte', color: GOOD },
    warning: { icon: '!', label: 'Atenção', color: WARNING },
    info: { icon: 'i', label: 'Padrão', color: colors.primary },
  }[insight.tone];
  return (
    <View style={styles.insight} accessible accessibilityLabel={`${meta.label}: ${insight.text}`}>
      <View style={[styles.insightIcon, { borderColor: meta.color }]}>
        <Text style={[styles.insightIconText, { color: meta.color }]}>{meta.icon}</Text>
      </View>
      <View style={styles.insightCopy}>
        <Text style={[styles.insightLabel, { color: meta.color }]}>{meta.label}</Text>
        <Text style={styles.insightText}>{insight.text}</Text>
      </View>
    </View>
  );
}

const styles = StyleSheet.create({
  headerRow: {
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'space-between',
    gap: 8,
  },
  sectionTitle: {
    color: colors.ink,
    fontSize: 18,
    fontWeight: '700',
  },
  periods: {
    flexDirection: 'row',
    gap: 6,
  },
  periodChip: {
    minHeight: 36,
    justifyContent: 'center',
    paddingHorizontal: 12,
    borderRadius: 10,
    borderWidth: 1,
    borderColor: colors.border,
  },
  periodChipSelected: {
    backgroundColor: colors.primarySoft,
    borderColor: colors.primary,
  },
  periodText: {
    color: colors.muted,
    fontSize: 13,
    fontWeight: '600',
  },
  periodTextSelected: {
    color: colors.primary,
    fontWeight: '700',
  },
  muted: {
    color: colors.muted,
    fontSize: 13,
    lineHeight: 19,
  },
  empty: {
    gap: 6,
    padding: 14,
    borderRadius: 12,
    backgroundColor: colors.background,
  },
  emptyTitle: {
    color: colors.ink,
    fontSize: 15,
    fontWeight: '700',
  },
  hero: {
    gap: 2,
    paddingVertical: 8,
  },
  heroValue: {
    color: colors.ink,
    fontSize: 52,
    fontWeight: '700',
    lineHeight: 58,
  },
  heroLabel: {
    color: colors.ink,
    fontSize: 16,
    fontWeight: '600',
  },
  insights: {
    gap: 10,
  },
  insight: {
    flexDirection: 'row',
    gap: 10,
    alignItems: 'flex-start',
  },
  insightIcon: {
    width: 22,
    height: 22,
    borderRadius: 11,
    borderWidth: 2,
    alignItems: 'center',
    justifyContent: 'center',
    marginTop: 1,
  },
  insightIconText: {
    fontSize: 12,
    fontWeight: '800',
  },
  insightCopy: {
    flex: 1,
    gap: 1,
  },
  insightLabel: {
    fontSize: 12,
    fontWeight: '700',
    textTransform: 'uppercase',
    letterSpacing: 0.4,
  },
  insightText: {
    color: colors.ink,
    fontSize: 14,
    lineHeight: 20,
  },
  group: {
    gap: 10,
    paddingTop: 14,
    borderTopWidth: 1,
    borderTopColor: colors.border,
  },
  groupTitle: {
    color: colors.primary,
    fontSize: 13,
    fontWeight: '700',
    letterSpacing: 0.6,
    textTransform: 'uppercase',
  },
  tiles: {
    flexDirection: 'row',
    flexWrap: 'wrap',
    gap: 8,
  },
  tile: {
    flexGrow: 1,
    flexBasis: '30%',
    minWidth: 96,
    gap: 2,
    padding: 10,
    borderRadius: 12,
    backgroundColor: colors.background,
  },
  tileValue: {
    color: colors.ink,
    fontSize: 20,
    fontWeight: '700',
  },
  tileLabel: {
    color: colors.muted,
    fontSize: 12,
    lineHeight: 16,
  },
  meter: {
    gap: 4,
  },
  meterHeader: {
    flexDirection: 'row',
    justifyContent: 'space-between',
    gap: 8,
  },
  meterLabel: {
    flex: 1,
    color: colors.ink,
    fontSize: 14,
    fontWeight: '600',
  },
  meterValue: {
    color: colors.ink,
    fontSize: 14,
    fontWeight: '700',
  },
  meterTrack: {
    height: 8,
    borderRadius: 4,
    backgroundColor: colors.primarySoft,
    overflow: 'hidden',
  },
  meterFill: {
    height: 8,
    borderRadius: 4,
    backgroundColor: colors.primary,
  },
  meterDetail: {
    color: colors.muted,
    fontSize: 12,
  },
  chartTitle: {
    color: colors.ink,
    fontSize: 14,
    fontWeight: '600',
  },
  chart: {
    flexDirection: 'row',
    alignItems: 'flex-end',
    justifyContent: 'space-between',
    gap: 6,
  },
  barColumn: {
    flex: 1,
    alignItems: 'center',
    gap: 4,
  },
  barValue: {
    color: colors.ink,
    fontSize: 11,
    fontWeight: '700',
  },
  barTrack: {
    height: 72,
    width: '100%',
    maxWidth: 24,
    justifyContent: 'flex-end',
    borderBottomWidth: 1,
    borderBottomColor: colors.border,
  },
  bar: {
    width: '100%',
    borderTopLeftRadius: 4,
    borderTopRightRadius: 4,
    backgroundColor: colors.primary,
  },
  barEmpty: {
    backgroundColor: colors.border,
  },
  barLabel: {
    color: colors.muted,
    fontSize: 11,
  },
});
