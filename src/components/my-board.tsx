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
import { hasPart, useRoutine } from '@/lib/routine';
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
  const showSleep = hasPart(routine, 'sleep');
  const showMeals = hasPart(routine, 'meals');
  const showFocus = hasPart(routine, 'focus');
  const maxFocus = Math.max(...board.focus.perDay.map((d) => d.minutes));
  const weekTotal = 7 * 24 * 60;
  const mood = moodOf(board.adherence);
  const { deliveries } = board;

  return (
    <Card>
      <View style={styles.headerRow}>
        <View style={styles.headerCopy}>
          <Text accessibilityRole="header" style={styles.sectionTitle}>
            Meu board
          </Text>
          <Text style={styles.muted}>Seu ritmo, sem julgamentos. Fica só no seu celular.</Text>
        </View>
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

      {!board.hasHistory ? (
        <View style={styles.empty}>
          <Text style={styles.emptyEmoji}>🌱</Text>
          <Text style={styles.emptyTitle}>Seu board está nascendo</Text>
          <Text style={styles.emptyText}>Em poucos dias ele começa a mostrar seus padrões. Para isso:</Text>
          <Text style={styles.emptyStep}>✓  Marque como feito o que rolou na tela Hoje</Text>
          <Text style={styles.emptyStep}>✕  Libere o que não rolou (tudo bem!)</Text>
          <Text style={styles.emptyStep}>📚  Conclua suas atividades quando entregar</Text>
        </View>
      ) : (
        <>
          {/* Hero: the one number this board leads with, said kindly. */}
          <View
            style={[styles.hero, { backgroundColor: mood.soft }]}
            accessible
            accessibilityLabel={`Rotina cumprida: ${pct(board.adherence)}. ${mood.text}`}>
            <View style={styles.heroTop}>
              <Text style={[styles.heroValue, { color: mood.color }]}>{pct(board.adherence)}</Text>
              <Text style={styles.heroEmoji}>{mood.emoji}</Text>
            </View>
            <Text style={styles.heroLabel}>da sua rotina cumprida</Text>
            <Text style={styles.heroText}>{mood.text}</Text>
            <View style={styles.heroChips}>
              <Chip
                text={
                  board.streak
                    ? `🔥 ${board.streak} ${board.streak === 1 ? 'dia' : 'dias'} seguidos`
                    : '🔥 Comece uma sequência hoje'
                }
              />
              <Chip text={`📅 ${board.activeDays} de ${board.periodDays} dias ativos`} />
            </View>
          </View>

          {board.insights.length ? (
            <View style={styles.insights}>
              {board.insights.map((insight) => (
                <InsightRow key={insight.text} insight={insight} />
              ))}
            </View>
          ) : null}

          <Group
            icon="📚"
            title="Entregas"
            summary={
              deliveries.completed
                ? `${deliveries.completed} ${deliveries.completed === 1 ? 'concluída' : 'concluídas'} · ${pct(deliveries.onTime)} no prazo`
                : 'Nenhuma entrega concluída ainda'
            }>
            <View style={styles.tiles}>
              <Tile emoji="✅" label="Concluídas" value={String(deliveries.completed)} />
              <Tile emoji="⏰" label="No prazo" value={pct(deliveries.onTime)} />
              <Tile emoji="🏁" label="Entregue antes, em média" value={hours(deliveries.avgLeadHours)} />
            </View>
            <View style={styles.tiles}>
              <Tile emoji="↪️" label="Prazos adiados" value={String(deliveries.postponed)} soft />
              <Tile emoji="⚠️" label="Atrasadas agora" value={String(deliveries.overdueNow)} soft />
              <Tile emoji="🌙" label="Feitas depois das 23h" value={String(deliveries.lateNight)} soft />
            </View>
          </Group>

          {showFocus ? (
            <Group
              icon="🎯"
              title="Foco"
              summary={`${formatHours(board.focus.minutesDone)} de foco feito · ${pct(board.focus.ratio)} dos períodos`}>
              <Meter label="Períodos de foco feitos" ratio={board.focus.ratio} skipped={board.focus.skipped} />
              <Text style={styles.chartTitle}>Seus últimos 7 dias</Text>
              <View style={styles.chart}>
                {board.focus.perDay.map((day) => {
                  const height = maxFocus ? Math.max(4, (day.minutes / maxFocus) * 72) : 4;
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
              {board.focus.planChanges ? (
                <Text style={styles.muted}>
                  Você ajustou o plano em {board.focus.planChanges}{' '}
                  {board.focus.planChanges === 1 ? 'dia' : 'dias'}. Ajustar também é planejar. 😉
                </Text>
              ) : null}
            </Group>
          ) : null}

          <Group
            icon={showMeals ? '🍽️' : '🏫'}
            title={showSleep || showMeals ? 'Cuidando de você' : 'Aulas e compromissos'}
            summary={careSummary(board, showSleep, showMeals)}>
            <Meter label="🏫 Aulas e compromissos" ratio={board.classes} skipped={board.classes.skipped} />
            {showMeals
              ? board.meals.map((meal) => (
                  <Meter
                    key={meal.kind}
                    label={`${MEAL_EMOJI[meal.kind]} ${meal.label}`}
                    ratio={meal.ratio}
                    skipped={meal.skipped}
                    skippedWord="pulado"
                  />
                ))
              : null}
            {showSleep ? (
              <>
                <Meter
                  label="😴 Noites de sono"
                  ratio={board.rest.sleep}
                  skipped={board.rest.sleep.skipped}
                  skippedWord="não dormida"
                />
                <View style={styles.tiles}>
                  <Tile emoji="🛏️" label="Sono planejado por noite" value={formatHours(board.rest.sleepMinutesPerNight)} />
                  <Tile emoji="💤" label="Cochilos feitos" value={`${board.rest.napsDone}/${board.rest.napsPlanned}`} />
                </View>
              </>
            ) : null}
          </Group>
        </>
      )}

      <Group
        icon="🗓️"
        title="Sua próxima semana"
        summary={`${formatHours(board.week.free)} de tempo livre nos próximos 7 dias`}>
        <Text style={styles.muted}>
          Pela sua rotina e agenda. Tempo livre é o que sobra fora de sono, aulas, refeições, foco e
          do que você adicionou à rotina.
        </Text>
        <WeekBar
          total={weekTotal}
          parts={(
            [
              { key: 'free', label: '🌿 Tempo livre', minutes: board.week.free, shown: true },
              // Each item added to the routine on its own: "🏋️ Academia", "🧠 Terapia"…
              ...board.week.customItems.map((item, index) => ({
                key: `custom-${item.id}`,
                label: `${item.emoji || '📌'} ${item.name}`,
                minutes: item.minutes,
                shown: true,
                color: CUSTOM_COLORS[index % CUSTOM_COLORS.length],
              })),
              { key: 'focus', label: '🎯 Foco', minutes: board.week.focus, shown: showFocus },
              { key: 'classes', label: '🏫 Aulas e compromissos', minutes: board.week.classes, shown: true },
              { key: 'meals', label: '🍽️ Refeições', minutes: board.week.meals, shown: showMeals },
              { key: 'sleep', label: '😴 Sono', minutes: board.week.sleep, shown: showSleep },
            ] as { key: string; label: string; minutes: number; shown: boolean; color?: string }[]
          ).filter((part) => part.shown)}
        />
      </Group>
    </Card>
  );
}

const MEAL_EMOJI = { breakfast: '☀️', lunch: '🥗', dinner: '🍲' } as const;

/** A kind sentence for the routine share: never a scolding. */
function moodOf(adherence: Ratio) {
  const value = adherence.pct;
  if (value === null) {
    return { emoji: '🌱', text: 'Ainda sem itens para contar neste período.', color: colors.primary, soft: colors.primarySoft };
  }
  if (value >= 0.8) {
    return { emoji: '🎉', text: 'Mandou muito bem! Sua rotina está firme.', color: GOOD, soft: colors.yellow };
  }
  if (value >= 0.5) {
    return { emoji: '💪', text: 'Bom ritmo! Um passo de cada vez.', color: colors.primary, soft: colors.primarySoft };
  }
  return {
    emoji: '🌱',
    text: 'Dias difíceis acontecem. Cada item marcado já conta.',
    color: WARNING,
    soft: '#FDF3E3',
  };
}

function careSummary(board: ReturnType<typeof computeBoard>, showSleep: boolean, showMeals: boolean) {
  const parts = [`aulas ${pct(board.classes)}`];
  if (showMeals) {
    const done = board.meals.reduce((t, m) => t + m.ratio.done, 0);
    const total = board.meals.reduce((t, m) => t + m.ratio.total, 0);
    parts.push(`refeições ${total ? `${Math.round((done / total) * 100)}%` : '—'}`);
  }
  if (showSleep) parts.push(`sono ${pct(board.rest.sleep)}`);
  const text = parts.join(' · ');
  return text[0].toUpperCase() + text.slice(1);
}

function Chip({ text }: { text: string }) {
  return (
    <View style={styles.chip}>
      <Text style={styles.chipText}>{text}</Text>
    </View>
  );
}

/** A collapsible section: one summary line closed, the details when opened. */
function Group({
  icon,
  title,
  summary,
  children,
}: {
  icon: string;
  title: string;
  summary: string;
  children: React.ReactNode;
}) {
  const [open, setOpen] = useState(false);
  return (
    <View style={styles.group}>
      <Pressable
        accessibilityRole="button"
        accessibilityState={{ expanded: open }}
        accessibilityLabel={`${title}. ${summary}`}
        accessibilityHint={open ? 'Toque para recolher' : 'Toque para ver detalhes'}
        onPress={() => setOpen((value) => !value)}
        style={({ pressed }) => [styles.groupHeader, pressed ? styles.pressed : null]}>
        <View style={styles.groupIcon}>
          <Text style={styles.groupIconText}>{icon}</Text>
        </View>
        <View style={styles.groupCopy}>
          <Text style={styles.groupTitle}>{title}</Text>
          <Text style={styles.groupSummary}>{summary}</Text>
        </View>
        <Text style={styles.chevron}>{open ? '▴' : '▾'}</Text>
      </Pressable>
      {open ? <View style={styles.groupBody}>{children}</View> : null}
    </View>
  );
}

function Tile({ emoji, label, value, soft }: { emoji: string; label: string; value: string; soft?: boolean }) {
  return (
    <View style={styles.tile} accessible accessibilityLabel={`${label}: ${value}`}>
      <Text style={styles.tileEmoji}>{emoji}</Text>
      <Text style={[styles.tileValue, soft ? styles.tileValueSoft : null]}>{value}</Text>
      <Text style={styles.tileLabel}>{label}</Text>
    </View>
  );
}

/** Single-hue meter: fill = share, track = lighter step of the same blue. */
/** Each part's color on the week bar (and the dot on its button). */
const WEEK_COLORS: Record<string, string> = {
  free: '#2E9E48',
  focus: '#0AA9B0',
  classes: colors.primary,
  meals: '#D9A600',
  sleep: '#7B6CD9',
};

/** Colors for the items added to the routine, one each, in turn. */
const CUSTOM_COLORS = ['#E08A2E', '#D9547A', '#8A6A3F', '#4F8A3A', '#B65CC2', '#3F7FBF'];

/**
 * The whole week (100%) in one bar; below it, the parts to choose from, one or several. The
 * chosen parts are marked on the bar side by side, so their shares add up. Starts on
 * "Tempo livre".
 */
function WeekBar({
  total,
  parts,
}: {
  total: number;
  parts: readonly { key: string; label: string; minutes: number; color?: string }[];
}) {
  const colorOf = (p: { key: string; color?: string }) => p.color ?? WEEK_COLORS[p.key] ?? colors.primary;
  const [selected, setSelected] = useState<string[]>(['free']);
  const chosen = parts.filter((p) => selected.includes(p.key));
  const toggle = (key: string) =>
    setSelected((keys) => (keys.includes(key) ? keys.filter((k) => k !== key) : [...keys, key]));
  const shareOf = (minutes: number) => (total ? minutes / total : 0);
  const percentOf = (minutes: number) => `${Math.round(shareOf(minutes) * 100)}%`;
  const sum = chosen.reduce((t, p) => t + p.minutes, 0);
  const title =
    chosen.length === 0
      ? 'Escolha uma ou mais partes'
      : chosen.length === 1
        ? chosen[0].label
        : `${chosen.length} partes juntas`;
  return (
    <View style={styles.weekBar}>
      <View
        accessible
        accessibilityLabel={
          chosen.length
            ? `${chosen.map((p) => `${p.label} ${percentOf(p.minutes)}`).join(', ')}. Total: ${formatHours(sum)}, ${percentOf(sum)} da semana`
            : 'Nenhuma parte escolhida'
        }
        style={styles.meter}>
        <View style={styles.meterHeader}>
          <Text style={styles.meterLabel}>{title}</Text>
          {chosen.length ? (
            <Text style={styles.meterValue}>
              {formatHours(sum)} · {percentOf(sum)}
            </Text>
          ) : null}
        </View>
        <View style={styles.weekTrack}>
          {chosen.map((p) =>
            p.minutes > 0 ? (
              <View
                key={p.key}
                style={[
                  styles.weekFill,
                  { width: `${Math.min(100, shareOf(p.minutes) * 100)}%`, backgroundColor: colorOf(p) },
                ]}
              />
            ) : null,
          )}
        </View>
        <Text style={styles.meterDetail}>da semana (100% = 7 dias, 168h)</Text>
      </View>
      <View style={styles.weekChips}>
        {parts.map((p) => {
          const isOn = selected.includes(p.key);
          return (
            <Pressable
              key={p.key}
              accessibilityRole="checkbox"
              accessibilityState={{ checked: isOn }}
              accessibilityLabel={`${p.label}, ${percentOf(p.minutes)} da semana`}
              onPress={() => toggle(p.key)}
              style={[styles.periodChip, styles.weekChip, isOn ? styles.periodChipSelected : null]}>
              <View style={[styles.weekDot, { backgroundColor: isOn ? colorOf(p) : colors.border }]} />
              <Text style={[styles.periodText, isOn ? styles.periodTextSelected : null]}>
                {p.label}
                {isOn ? ` · ${percentOf(p.minutes)}` : ''}
              </Text>
            </Pressable>
          );
        })}
      </View>
    </View>
  );
}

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
    good: { icon: '🎉', label: 'Mandou bem', color: GOOD, soft: colors.yellow },
    warning: { icon: '💡', label: 'Fica a dica', color: WARNING, soft: '#FDF3E3' },
    info: { icon: '🔎', label: 'Curiosidade', color: colors.primary, soft: colors.primarySoft },
  }[insight.tone];
  return (
    <View
      style={[styles.insight, { backgroundColor: meta.soft }]}
      accessible
      accessibilityLabel={`${meta.label}: ${insight.text}`}>
      <Text style={styles.insightIcon}>{meta.icon}</Text>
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
    alignItems: 'flex-start',
    justifyContent: 'space-between',
    gap: 8,
  },
  headerCopy: {
    flex: 1,
    gap: 2,
  },
  sectionTitle: {
    color: colors.ink,
    fontSize: 20,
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
    borderRadius: 18,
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
  pressed: {
    opacity: 0.7,
  },
  empty: {
    gap: 6,
    padding: 18,
    borderRadius: 16,
    backgroundColor: colors.yellow,
  },
  emptyEmoji: {
    fontSize: 32,
  },
  emptyTitle: {
    color: colors.ink,
    fontSize: 17,
    fontWeight: '700',
  },
  emptyText: {
    color: colors.ink,
    fontSize: 14,
    lineHeight: 20,
  },
  emptyStep: {
    color: colors.ink,
    fontSize: 14,
    lineHeight: 22,
  },
  hero: {
    gap: 4,
    padding: 18,
    borderRadius: 18,
  },
  heroTop: {
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'space-between',
  },
  heroValue: {
    fontSize: 52,
    fontWeight: '800',
    lineHeight: 58,
  },
  heroEmoji: {
    fontSize: 40,
  },
  heroLabel: {
    color: colors.ink,
    fontSize: 16,
    fontWeight: '700',
  },
  heroText: {
    color: colors.ink,
    fontSize: 14,
    lineHeight: 20,
  },
  heroChips: {
    flexDirection: 'row',
    flexWrap: 'wrap',
    gap: 8,
    marginTop: 8,
  },
  chip: {
    paddingHorizontal: 12,
    paddingVertical: 6,
    borderRadius: 16,
    backgroundColor: colors.surface,
  },
  chipText: {
    color: colors.ink,
    fontSize: 13,
    fontWeight: '600',
  },
  insights: {
    gap: 8,
  },
  insight: {
    flexDirection: 'row',
    gap: 10,
    alignItems: 'flex-start',
    padding: 12,
    borderRadius: 14,
  },
  insightIcon: {
    fontSize: 20,
    lineHeight: 24,
  },
  insightCopy: {
    flex: 1,
    gap: 2,
  },
  insightLabel: {
    fontSize: 12,
    fontWeight: '800',
    textTransform: 'uppercase',
    letterSpacing: 0.4,
  },
  insightText: {
    color: colors.ink,
    fontSize: 14,
    lineHeight: 20,
  },
  group: {
    borderRadius: 16,
    borderWidth: 1,
    borderColor: colors.border,
    overflow: 'hidden',
  },
  groupHeader: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 12,
    minHeight: 64,
    paddingHorizontal: 12,
    paddingVertical: 10,
  },
  groupIcon: {
    width: 40,
    height: 40,
    borderRadius: 12,
    alignItems: 'center',
    justifyContent: 'center',
    backgroundColor: colors.background,
  },
  groupIconText: {
    fontSize: 20,
  },
  groupCopy: {
    flex: 1,
    gap: 2,
  },
  groupTitle: {
    color: colors.ink,
    fontSize: 16,
    fontWeight: '700',
  },
  groupSummary: {
    color: colors.muted,
    fontSize: 13,
    lineHeight: 18,
  },
  chevron: {
    color: colors.muted,
    fontSize: 18,
  },
  groupBody: {
    gap: 12,
    paddingHorizontal: 12,
    paddingBottom: 14,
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
    borderRadius: 14,
    backgroundColor: colors.background,
  },
  tileEmoji: {
    fontSize: 16,
  },
  tileValue: {
    color: colors.ink,
    fontSize: 20,
    fontWeight: '700',
  },
  tileValueSoft: {
    fontSize: 17,
    color: colors.navySoft,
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
    height: 10,
    borderRadius: 5,
    backgroundColor: colors.primarySoft,
    overflow: 'hidden',
  },
  meterFill: {
    height: 10,
    borderRadius: 5,
    backgroundColor: colors.primary,
  },
  weekBar: {
    gap: 12,
  },
  weekTrack: {
    flexDirection: 'row',
    height: 18,
    borderRadius: 9,
    backgroundColor: colors.primarySoft,
    overflow: 'hidden',
  },
  weekFill: {
    height: 18,
  },
  weekChip: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 6,
  },
  weekDot: {
    width: 10,
    height: 10,
    borderRadius: 5,
  },
  weekChips: {
    flexDirection: 'row',
    flexWrap: 'wrap',
    gap: 8,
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
    maxWidth: 26,
    justifyContent: 'flex-end',
  },
  bar: {
    width: '100%',
    borderRadius: 6,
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
