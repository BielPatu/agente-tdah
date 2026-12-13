'use no memo';
// Theme colors (☀️ / 🌙) are read while rendering: React Compiler memoization would keep the old ones.

import { useState } from 'react';
import { Pressable, ScrollView, Text, TextInput, View } from 'react-native';

import { LinkButtons, LinkedText } from '@/components/linked-text';
import { colors, themedStyles } from '@/components/mvp-ui';
import type { Activity } from '@/lib/activities';
import { formatDeadline, fromISODate, toISODate } from '@/lib/dates';
import { emojiOr } from '@/lib/emoji';
import { deadlineOf } from '@/lib/focus-time';

/** Rows shown at first, and added by each "Mostrar mais". */
const PAGE = 25;

/** When it was finished (or, for ones finished before the date was kept, its deadline). */
function finishedAt(activity: Activity) {
  return activity.completedAt ? new Date(activity.completedAt) : deadlineOf(activity);
}

/** Delivered by the deadline? Unknown for ones finished before the date was kept. */
function onTime(activity: Activity) {
  if (!activity.completedAt) return null;
  return new Date(activity.completedAt) <= deadlineOf(activity);
}

/** "dezembro de 2026" → "Dezembro 2026". */
function monthTitle(key: string) {
  const label = fromISODate(`${key}-01`).toLocaleDateString('pt-BR', { month: 'long', year: 'numeric' });
  return label.replace(' de ', ' ').replace(/^./, (c) => c.toUpperCase());
}

function normalize(text: string) {
  return text
    .normalize('NFD')
    .replace(/[̀-ͯ]/g, '')
    .toLowerCase();
}

/**
 * The finished activities, made for a long list: a search, a filter by subject, groups by
 * month (newest first, with a count and how many were on time) and compact rows that open
 * for details. Shows a page at a time.
 */
export function ActivityHistory({
  activities,
  onReopen,
  onRemove,
}: {
  /** Only the finished ones. */
  activities: Activity[];
  onReopen: (activity: Activity) => void;
  onRemove: (activity: Activity) => void;
}) {
  const [query, setQuery] = useState('');
  const [subject, setSubject] = useState<string | null>(null);
  const [limit, setLimit] = useState(PAGE);
  const [openId, setOpenId] = useState<string | null>(null);
  // Months the student closed (all open by default).
  const [closedMonths, setClosedMonths] = useState<string[]>([]);

  const subjects = [...new Set(activities.map((a) => a.subject?.trim()).filter((s): s is string => !!s))].sort(
    (a, b) => a.localeCompare(b, 'pt-BR'),
  );
  const words = normalize(query).split(/\s+/).filter(Boolean);
  const matches = activities
    .filter((a) => !subject || a.subject?.trim() === subject)
    .filter((a) => {
      if (!words.length) return true;
      const text = normalize(`${a.name} ${a.subject ?? ''} ${a.details}`);
      return words.every((word) => text.includes(word));
    })
    .sort((a, b) => finishedAt(b).getTime() - finishedAt(a).getTime());
  const shown = matches.slice(0, limit);

  // Month groups of what's shown; counts and on-time share come from all matches.
  const months = new Map<string, Activity[]>();
  for (const activity of matches) {
    const key = toISODate(finishedAt(activity)).slice(0, 7);
    months.set(key, [...(months.get(key) ?? []), activity]);
  }
  const shownIds = new Set(shown.map((a) => a.id));
  const toggleMonth = (key: string) =>
    setClosedMonths((keys) => (keys.includes(key) ? keys.filter((k) => k !== key) : [...keys, key]));

  return (
    <View style={styles.box}>
      <TextInput
        accessibilityLabel="Buscar no histórico"
        placeholder="🔎 Buscar por nome, matéria ou descrição"
        placeholderTextColor={colors.placeholder}
        value={query}
        onChangeText={(text) => {
          setQuery(text);
          setLimit(PAGE);
        }}
        style={styles.search}
      />

      {subjects.length > 1 ? (
        <ScrollView horizontal showsHorizontalScrollIndicator={false} contentContainerStyle={styles.chips}>
          {[null, ...subjects].map((item) => {
            const isOn = subject === item;
            return (
              <Pressable
                key={item ?? 'all'}
                accessibilityRole="radio"
                accessibilityState={{ checked: isOn }}
                onPress={() => {
                  setSubject(item);
                  setLimit(PAGE);
                }}
                style={[styles.chip, isOn ? styles.chipOn : null]}>
                <Text style={[styles.chipText, isOn ? styles.chipTextOn : null]} numberOfLines={1}>
                  {item ?? 'Todas'}
                </Text>
              </Pressable>
            );
          })}
        </ScrollView>
      ) : null}

      {matches.length === 0 ? <Text style={styles.empty}>Nada encontrado com esse filtro.</Text> : null}

      {[...months.entries()].map(([key, list]) => {
        const visible = list.filter((a) => shownIds.has(a.id));
        if (visible.length === 0) return null;
        const isOpen = !closedMonths.includes(key);
        const known = list.map(onTime).filter((value) => value !== null);
        const inTime = known.filter(Boolean).length;
        return (
          <View key={key} style={styles.month}>
            <Pressable
              accessibilityRole="button"
              accessibilityState={{ expanded: isOpen }}
              onPress={() => toggleMonth(key)}
              style={({ pressed }) => [styles.monthHeader, pressed ? styles.pressed : null]}>
              <Text style={styles.monthTitle}>{monthTitle(key)}</Text>
              <Text style={styles.monthMeta}>
                {list.length} {list.length === 1 ? 'entrega' : 'entregas'}
                {known.length ? ` · ${inTime} no prazo` : ''} {isOpen ? '⌃' : '⌄'}
              </Text>
            </Pressable>
            {isOpen
              ? visible.map((activity, index) => (
                  <HistoryRow
                    key={activity.id}
                    activity={activity}
                    isFirst={index === 0}
                    isOpen={openId === activity.id}
                    onToggle={() => setOpenId((id) => (id === activity.id ? null : activity.id))}
                    onReopen={() => onReopen(activity)}
                    onRemove={() => onRemove(activity)}
                  />
                ))
              : null}
          </View>
        );
      })}

      {matches.length > shown.length ? (
        <Pressable
          accessibilityRole="button"
          onPress={() => setLimit((value) => value + PAGE)}
          style={({ pressed }) => [styles.more, pressed ? styles.pressed : null]}>
          <Text style={styles.moreText}>
            Mostrar mais ({matches.length - shown.length} {matches.length - shown.length === 1 ? 'restante' : 'restantes'})
          </Text>
        </Pressable>
      ) : null}
    </View>
  );
}

function HistoryRow({
  activity,
  isFirst,
  isOpen,
  onToggle,
  onReopen,
  onRemove,
}: {
  activity: Activity;
  isFirst: boolean;
  isOpen: boolean;
  onToggle: () => void;
  onReopen: () => void;
  onRemove: () => void;
}) {
  const [confirming, setConfirming] = useState(false);
  const timely = onTime(activity);
  const date = finishedAt(activity);
  const when = `${formatDeadline(toISODate(date)).toLowerCase()}${
    activity.completedAt
      ? ` às ${String(date.getHours()).padStart(2, '0')}:${String(date.getMinutes()).padStart(2, '0')}`
      : ''
  }`;
  return (
    <View style={[styles.row, isFirst ? null : styles.rowDivider]}>
      <Pressable
        accessibilityRole="button"
        accessibilityState={{ expanded: isOpen }}
        accessibilityLabel={`${activity.name}${activity.subject ? `, ${activity.subject}` : ''}, concluída ${when}${timely === null ? '' : timely ? ', no prazo' : ', depois do prazo'}`}
        onPress={onToggle}
        style={({ pressed }) => [styles.rowMain, pressed ? styles.pressed : null]}>
        <Text style={styles.rowEmoji}>{emojiOr(activity.emoji, 'activity')}</Text>
        <View style={styles.rowCopy}>
          <Text style={styles.rowName} numberOfLines={isOpen ? undefined : 1}>
            {activity.name}
          </Text>
          <Text style={styles.rowMeta} numberOfLines={1}>
            {[activity.subject, activity.completedAt ? `✓ ${when}` : `prazo ${when}`].filter(Boolean).join(' · ')}
          </Text>
        </View>
        {timely !== null ? (
          <View style={[styles.badge, timely ? styles.badgeOk : styles.badgeLate]}>
            <Text style={[styles.badgeText, timely ? styles.badgeTextOk : styles.badgeTextLate]}>
              {timely ? 'no prazo' : 'atrasou'}
            </Text>
          </View>
        ) : null}
      </Pressable>
      {isOpen ? (
        <View style={styles.details}>
          <Text style={styles.rowMeta}>
            Prazo: {formatDeadline(activity.dueDate, activity.dueTime).toLowerCase()} · Prioridade{' '}
            {activity.priority.toLowerCase()}
          </Text>
          {activity.details ? <LinkedText style={styles.detailText}>{activity.details}</LinkedText> : null}
          <LinkButtons links={activity.links} />
          {confirming ? (
            <View style={styles.actions}>
              <Text style={styles.rowMeta}>Excluir de vez?</Text>
              <Pressable accessibilityRole="button" onPress={onRemove} style={[styles.action, styles.actionDanger]}>
                <Text style={[styles.actionText, styles.actionDangerText]}>Excluir</Text>
              </Pressable>
              <Pressable accessibilityRole="button" onPress={() => setConfirming(false)} style={styles.action}>
                <Text style={styles.actionText}>Cancelar</Text>
              </Pressable>
            </View>
          ) : (
            <View style={styles.actions}>
              <Pressable
                accessibilityRole="button"
                accessibilityLabel={`Reabrir ${activity.name}`}
                onPress={onReopen}
                style={styles.action}>
                <Text style={styles.actionText}>↺ Reabrir</Text>
              </Pressable>
              <Pressable
                accessibilityRole="button"
                accessibilityLabel={`Excluir ${activity.name}`}
                onPress={() => setConfirming(true)}
                style={styles.action}>
                <Text style={styles.actionText}>✕ Excluir</Text>
              </Pressable>
            </View>
          )}
        </View>
      ) : null}
    </View>
  );
}

const styles = themedStyles(() => ({
  box: {
    gap: 10,
  },
  search: {
    minHeight: 46,
    paddingHorizontal: 14,
    borderRadius: 14,
    borderWidth: 1,
    borderColor: colors.border,
    backgroundColor: colors.surface,
    color: colors.ink,
    fontSize: 15,
  },
  chips: {
    gap: 8,
    paddingVertical: 2,
  },
  chip: {
    maxWidth: 180,
    minHeight: 34,
    justifyContent: 'center',
    paddingHorizontal: 12,
    borderRadius: 17,
    borderWidth: 1,
    borderColor: colors.border,
    backgroundColor: colors.surface,
  },
  chipOn: {
    borderColor: colors.primary,
    backgroundColor: colors.primarySoft,
  },
  chipText: {
    color: colors.muted,
    fontSize: 13,
    fontWeight: '600',
  },
  chipTextOn: {
    color: colors.primary,
    fontWeight: '700',
  },
  empty: {
    color: colors.muted,
    fontSize: 14,
    textAlign: 'center',
    paddingVertical: 12,
  },
  month: {
    overflow: 'hidden',
    borderRadius: 16,
    borderWidth: 1,
    borderColor: colors.border,
    backgroundColor: colors.surface,
  },
  monthHeader: {
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'space-between',
    gap: 8,
    minHeight: 46,
    paddingHorizontal: 14,
    backgroundColor: colors.primarySoft,
  },
  monthTitle: {
    color: colors.ink,
    fontSize: 15,
    fontWeight: '700',
  },
  monthMeta: {
    color: colors.muted,
    fontSize: 13,
    fontWeight: '600',
  },
  row: {
    paddingHorizontal: 14,
  },
  rowDivider: {
    borderTopWidth: 1,
    borderTopColor: colors.border,
  },
  rowMain: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 10,
    minHeight: 56,
    paddingVertical: 8,
  },
  rowEmoji: {
    fontSize: 20,
  },
  rowCopy: {
    flex: 1,
    gap: 2,
  },
  rowName: {
    color: colors.ink,
    fontSize: 15,
    fontWeight: '700',
  },
  rowMeta: {
    color: colors.muted,
    fontSize: 13,
  },
  badge: {
    paddingHorizontal: 8,
    paddingVertical: 3,
    borderRadius: 10,
  },
  badgeOk: {
    backgroundColor: colors.successSoft,
  },
  badgeLate: {
    backgroundColor: colors.dangerSoft,
  },
  badgeText: {
    fontSize: 12,
    fontWeight: '700',
  },
  badgeTextOk: {
    color: colors.success,
  },
  badgeTextLate: {
    color: colors.danger,
  },
  details: {
    gap: 8,
    paddingBottom: 12,
    paddingLeft: 30,
  },
  detailText: {
    color: colors.ink,
    fontSize: 14,
    lineHeight: 20,
  },
  actions: {
    flexDirection: 'row',
    alignItems: 'center',
    flexWrap: 'wrap',
    gap: 8,
  },
  action: {
    minHeight: 36,
    justifyContent: 'center',
    paddingHorizontal: 12,
    borderRadius: 12,
    borderWidth: 1,
    borderColor: colors.border,
  },
  actionText: {
    color: colors.ink,
    fontSize: 13,
    fontWeight: '700',
  },
  actionDanger: {
    borderColor: colors.danger,
    backgroundColor: colors.dangerSoft,
  },
  actionDangerText: {
    color: colors.danger,
  },
  more: {
    alignSelf: 'center',
    paddingVertical: 10,
    paddingHorizontal: 18,
    borderRadius: 14,
    borderWidth: 1,
    borderColor: colors.primary,
  },
  moreText: {
    color: colors.primary,
    fontSize: 14,
    fontWeight: '700',
  },
  pressed: {
    opacity: 0.7,
  },
}));
