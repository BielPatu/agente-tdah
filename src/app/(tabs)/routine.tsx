import { useEffect, useState, type ReactNode } from 'react';
import {
  KeyboardAvoidingView,
  Modal,
  Pressable,
  ScrollView,
  StyleSheet,
  Switch,
  Text,
  View,
} from 'react-native';

import { AlarmButton } from '@/components/alarm-button';
import { EmojiField } from '@/components/emoji-field';
import { ExactAlarmCard } from '@/components/exact-alarm-card';
import { TimeField } from '@/components/date-time-field';
import { ActionButton, Card, colors, PageHeader, Screen, TextField } from '@/components/mvp-ui';
import {
  DEFAULT_ROUTINE,
  focusOnDay,
  hasPart,
  newId,
  removePart,
  restorePart,
  sortMeals,
  sortRanges,
  sortWeekdays,
  useRoutine,
  type FocusPeriod,
  type Meal,
  type Routine,
  type RoutineBlock,
  type RoutinePart,
  type SavedAlarm,
  type SleepPeriod,
  type TimeRange,
} from '@/lib/routine';
import { SHORT_WEEKDAY_LABELS, WEEKDAY_LABELS, WEEKDAYS, type Weekday } from '@/lib/schedule-model';
import { createAlarm, isAlarmAvailable, openClockAlarms } from '@/lib/alarm';
import { DEFAULT_EMOJI, mealEmojiKind, type EmojiKind } from '@/lib/emoji';
import { oneHourAfter, rangeProblem, tidyTime, toMinutes } from '@/lib/time';

type AddKind = 'nap' | 'snack' | 'focus' | 'block' | 'custom';

/** Names offered in "Adicionar à rotina". */
const CUSTOM_SUGGESTIONS = ['Trabalho', 'Estágio', 'Academia', 'Curso', 'Terapia'];
type SectionKey = RoutinePart;

const PART_ORDER: RoutinePart[] = ['sleep', 'meals', 'focus', 'blocks'];

const PART_COPY: Record<RoutinePart, { title: string; effect: string; board: boolean }> = {
  sleep: {
    title: 'Sono',
    effect: 'O sono principal e os cochilos saem da tela Hoje e param de gerar lembretes.',
    board: true,
  },
  meals: {
    title: 'Refeições',
    effect: 'Todas as refeições e lanches saem da tela Hoje e param de gerar lembretes.',
    board: true,
  },
  focus: {
    title: 'Período de foco',
    effect: 'Os períodos de foco saem da tela Hoje e param de gerar lembretes.',
    board: true,
  },
  blocks: {
    title: 'Outros compromissos',
    effect: 'Todos os compromissos cadastrados aqui (trabalho, estágio…) são apagados.',
    board: false,
  },
};

type AddValues = {
  start: string;
  end: string;
  description: string;
  name: string;
  weekdays: Weekday[];
  emoji: string | undefined;
  /** Focus: every period added at once (the same days for all). */
  ranges: { start: string; end: string }[];
  /** Times whose Clock alarm was created in the window ("Adicionar despertador"). */
  alarmTimes: string[];
};

/** An item that can have a Clock alarm: when it rings, its name and days. */
type AlarmTarget = {
  part: 'sleep' | 'meals' | 'focus' | 'blocks' | 'custom';
  id: string;
  label: string;
  time: string;
  days: Weekday[];
  saved?: SavedAlarm;
};

function alarmTargets(routine: Routine): AlarmTarget[] {
  const everyDay = [...WEEKDAYS];
  return [
    ...routine.sleep.map((item) => ({
      part: 'sleep' as const,
      id: item.id,
      label: item.kind === 'night' ? 'Acordar' : 'Fim do cochilo',
      time: item.end,
      days: everyDay,
      saved: item.alarm,
    })),
    ...routine.meals.map((item) => ({
      part: 'meals' as const,
      id: item.id,
      label: item.name || 'Refeição',
      time: item.time,
      days: everyDay,
      saved: item.alarm,
    })),
    ...routine.focus.map((item) => ({
      part: 'focus' as const,
      id: item.id,
      label: 'Período de foco',
      time: item.start,
      days: item.weekdays ?? everyDay,
      saved: item.alarm,
    })),
    ...routine.blocks.map((item) => ({
      part: 'blocks' as const,
      id: item.id,
      label: item.name,
      time: item.start,
      days: item.weekdays,
      saved: item.alarm,
    })),
    ...routine.custom.map((item) => ({
      part: 'custom' as const,
      id: item.id,
      label: item.name,
      time: item.start,
      days: item.weekdays,
      saved: item.alarm,
    })),
  ];
}

function withAlarm(routine: Routine, target: AlarmTarget, alarm: SavedAlarm): Routine {
  const list = routine[target.part] as { id: string }[];
  return { ...routine, [target.part]: list.map((item) => (item.id === target.id ? { ...item, alarm } : item)) };
}

/** Its alarm rings at another time or on other days than the item now has. */
function alarmIsStale(target: AlarmTarget) {
  if (!target.saved || !/^\d{2}:\d{2}$/.test(target.time) || toMinutes(target.time) === null) return false;
  if (target.days.length === 0) return false;
  const savedDays = [...target.saved.days].sort().join();
  return target.saved.time !== target.time || savedDays !== [...target.days].sort().join();
}

const ADD_EMOJI_KIND: Record<AddKind, EmojiKind> = {
  nap: 'sleep',
  snack: 'meal',
  focus: 'focus',
  block: 'block',
  custom: 'block',
};

const WORK_WEEK: Weekday[] = ['mon', 'tue', 'wed', 'thu', 'fri'];

export default function RoutineScreen() {
  const { routine, updateRoutine } = useRoutine();
  const { sleep, meals, focus, blocks, custom, muted } = routine;
  const [adding, setAdding] = useState<AddKind | null>(null);
  // Every section starts closed; tapping its heading shows the details.
  const [expanded, setExpanded] = useState<SectionKey[]>([]);

  function toggle(key: SectionKey) {
    setExpanded((keys) => (keys.includes(key) ? keys.filter((k) => k !== key) : [...keys, key]));
  }
  /** Opening the "+" window also opens its section, so the new item shows up right away. */
  function startAdding(kind: AddKind, section: SectionKey) {
    setExpanded((keys) => (keys.includes(section) ? keys : [...keys, section]));
    setAdding(kind);
  }
  // Meals whose description field was opened while still empty.
  const [openDescriptions, setOpenDescriptions] = useState<string[]>([]);
  // Meals start closed (emoji, name and time); tapping one shows its fields.
  const [openMeals, setOpenMeals] = useState<string[]>([]);
  const toggleMeal = (id: string) =>
    setOpenMeals((ids) => (ids.includes(id) ? ids.filter((i) => i !== id) : [...ids, id]));
  // Section waiting for the "remove?" confirmation.
  const [confirmRemove, setConfirmRemove] = useState<RoutinePart | null>(null);
  // Item of its own ("Adicionar à rotina") waiting for the "remove?" confirmation.
  const [confirmCustom, setConfirmCustom] = useState<RoutineBlock | null>(null);
  const removedParts = PART_ORDER.filter((part) => !hasPart(routine, part));
  // Shown after an alarm was moved to the item's new time: the old one stays in the Clock app.
  const [alarmNotice, setAlarmNotice] = useState<{ ok: boolean; text: string } | null>(null);

  // Editing the time (or days) of an item with an alarm creates the new alarm by itself, a moment
  // after the last change, so half-typed times don't ring. Android can't change the old one.
  useEffect(() => {
    if (!isAlarmAvailable) return;
    const stale = alarmTargets(routine).filter(alarmIsStale);
    if (stale.length === 0) return;
    const timer = setTimeout(() => {
      const moved: AlarmTarget[] = [];
      let failure: string | null = null;
      for (const target of stale) {
        const error = createAlarm(target.time, target.label, target.days);
        if (error) failure = error;
        else moved.push(target);
      }
      if (moved.length > 0) {
        updateRoutine((current) =>
          moved.reduce(
            (next, target) => withAlarm(next, target, { time: target.time, days: [...target.days] }),
            current,
          ),
        );
        const old = moved
          .map((target) => `“Atente · ${target.label}” das ${target.saved?.time}`)
          .join(', ');
        setAlarmNotice({
          ok: true,
          text:
            moved.length === 1
              ? `Despertador atualizado para ${moved[0].time}. Apague o antigo no Relógio: ${old}.`
              : `Despertadores atualizados. Apague os antigos no Relógio: ${old}.`,
        });
      } else if (failure) {
        setAlarmNotice({ ok: false, text: failure });
      }
    }, 1500);
    return () => clearTimeout(timer);
  }, [routine, updateRoutine]);

  // Saved to SQLite on every change; the "Hoje" screen reads the same routine.
  function field<K extends keyof Routine>(key: K) {
    return (update: (current: Routine[K]) => Routine[K]) =>
      updateRoutine((current) => ({ ...current, [key]: update(current[key]) }));
  }
  const setSleep = field('sleep');
  const setMeals = field('meals');
  const setFocus = field('focus');
  const setBlocks = field('blocks');
  const setCustom = field('custom');
  const setMuted = (value: boolean) => updateRoutine((current) => ({ ...current, muted: value }));

  function patchSleep(id: string, patch: Partial<SleepPeriod>) {
    setSleep((list) => list.map((item) => (item.id === id ? { ...item, ...patch } : item)));
  }
  function patchMeal(id: string, patch: Partial<Meal>) {
    setMeals((list) => list.map((item) => (item.id === id ? { ...item, ...patch } : item)));
  }
  function patchFocus(id: string, patch: Partial<FocusPeriod>) {
    setFocus((list) => list.map((item) => (item.id === id ? { ...item, ...patch } : item)));
  }
  function patchBlock(id: string, patch: Partial<RoutineBlock>) {
    setBlocks((list) => list.map((item) => (item.id === id ? { ...item, ...patch } : item)));
  }
  function patchCustom(id: string, patch: Partial<RoutineBlock>) {
    setCustom((list) => list.map((item) => (item.id === id ? { ...item, ...patch } : item)));
  }

  // Leaving a time field: store it as HH:MM and put the list back in clock order.
  function commitSleep() {
    setSleep((list) => {
      const tidy = list.map((item) => ({ ...item, start: tidyTime(item.start), end: tidyTime(item.end) }));
      return [
        ...tidy.filter((item) => item.kind === 'night'),
        ...sortRanges(tidy.filter((item) => item.kind === 'nap')),
      ];
    });
  }
  function commitMeals() {
    setMeals((list) => sortMeals(list.map((item) => ({ ...item, time: tidyTime(item.time) }))));
  }
  function commitFocus() {
    setFocus((list) =>
      sortRanges(list.map((item) => ({ ...item, start: tidyTime(item.start), end: tidyTime(item.end) }))),
    );
  }

  function commitCustom() {
    setCustom((list) =>
      sortRanges(
        list.map((item) => ({
          ...item,
          name: item.name.trim() || 'Rotina',
          start: tidyTime(item.start),
          end: tidyTime(item.end),
        })),
      ),
    );
  }

  function commitBlocks() {
    setBlocks((list) =>
      sortRanges(
        list.map((item) => ({
          ...item,
          name: item.name.trim() || 'Compromisso',
          start: tidyTime(item.start),
          end: tidyTime(item.end),
        })),
      ),
    );
  }

  function handleAdd(input: AddValues) {
    const values = { ...input, start: tidyTime(input.start), end: tidyTime(input.end) };
    const alarmAt = (time: string, days: Weekday[]): SavedAlarm | undefined =>
      input.alarmTimes.map(tidyTime).includes(time) ? { time, days: sortWeekdays(days) } : undefined;
    if (adding === 'nap') {
      setSleep((list) => [
        ...list.filter((item) => item.kind === 'night'),
        ...sortRanges([
          ...list.filter((item) => item.kind === 'nap'),
          {
            id: newId('nap'),
            kind: 'nap' as const,
            start: values.start,
            end: values.end,
            emoji: values.emoji,
            alarm: alarmAt(values.end, [...WEEKDAYS]),
          },
        ]),
      ]);
    } else if (adding === 'snack') {
      setMeals((list) =>
        sortMeals([
          ...list,
          {
            id: newId('snack'),
            kind: 'snack',
            name: 'Lanche',
            time: values.start,
            description: values.description,
            emoji: values.emoji,
            alarm: alarmAt(values.start, [...WEEKDAYS]),
          },
        ]),
      );
    } else if (adding === 'focus') {
      setFocus((list) =>
        sortRanges([
          ...list,
          ...values.ranges.map((range) => ({
            id: newId('focus'),
            start: range.start,
            end: range.end,
            weekdays: sortWeekdays(values.weekdays),
            emoji: values.emoji,
            alarm: alarmAt(range.start, values.weekdays),
          })),
        ]),
      );
    } else if (adding === 'custom') {
      setCustom((list) =>
        sortRanges([
          ...list,
          {
            id: newId('custom'),
            name: values.name,
            weekdays: sortWeekdays(values.weekdays),
            start: values.start,
            end: values.end,
            emoji: values.emoji,
            alarm: alarmAt(values.start, values.weekdays),
          },
        ]),
      );
    } else if (adding === 'block') {
      setBlocks((list) =>
        sortRanges([
          ...list,
          {
            id: newId('block'),
            name: values.name,
            weekdays: sortWeekdays(values.weekdays),
            start: values.start,
            end: values.end,
            emoji: values.emoji,
            alarm: alarmAt(values.start, values.weekdays),
          },
        ]),
      );
    }
    setAdding(null);
  }

  const naps = sleep.filter((item) => item.kind === 'nap');
  const night = sleep.find((item) => item.kind === 'night');
  // Default items the student removed, offered back with their usual times.
  const missingMeals = DEFAULT_ROUTINE.meals.filter(
    (meal) => !meals.some((item) => item.kind === meal.kind),
  );

  function restoreNight() {
    setSleep((list) => [DEFAULT_ROUTINE.sleep[0], ...list.filter((item) => item.kind !== 'night')]);
  }
  function restoreMeal(meal: Meal) {
    setMeals((list) => sortMeals([...list, { ...meal, id: newId(meal.kind) }]));
  }

  const sleepSummary = [
    night ? `Dormir ${night.start} · Acordar ${night.end}` : null,
    naps.length ? `${naps.length} ${naps.length === 1 ? 'cochilo' : 'cochilos'}` : null,
  ]
    .filter(Boolean)
    .join(' · ') || 'Nenhum horário de sono';
  const mealsSummary = meals.length
    ? meals.map((meal) => `${meal.name} ${meal.time}`).join(' · ')
    : 'Nenhuma refeição';
  const focusSummary = focus.length
    ? focus.map((period) => `${period.start}–${period.end} (${daysLabel(period.weekdays)})`).join(' · ')
    : 'Nenhum período de foco';

  const blocksSummary = blocks.length
    ? blocks
        .map((block) => `${block.name} ${block.start}${block.end.trim() ? `–${block.end}` : ''}`)
        .join(' · ')
    : 'Nada adicionado ainda';

  return (
    <Screen>
      <PageHeader
        eyebrow="SEU BEM-ESTAR"
        title="Rotina"
        subtitle="Horários gentis ajudam a deixar espaço para o que importa." />

      {alarmNotice ? (
        <Card style={styles.introCard}>
          <Text
            accessibilityLiveRegion="polite"
            style={[styles.secondaryText, alarmNotice.ok ? null : styles.error]}>
            ⏰ {alarmNotice.text}
          </Text>
          <View style={styles.noticeActions}>
            {alarmNotice.ok ? (
              <Pressable
                accessibilityRole="button"
                onPress={() => {
                  const error = openClockAlarms();
                  if (error) setAlarmNotice({ ok: false, text: error });
                }}
                style={styles.linkButton}>
                <Text style={styles.linkText}>Abrir o Relógio</Text>
              </Pressable>
            ) : null}
            <Pressable accessibilityRole="button" onPress={() => setAlarmNotice(null)} style={styles.linkButton}>
              <Text style={styles.linkText}>Entendi</Text>
            </Pressable>
          </View>
        </Card>
      ) : null}

      {hasPart(routine, 'sleep') ? (
      <Section
          onRemoveSection={() => setConfirmRemove('sleep')}
          icon={DEFAULT_EMOJI.sleep}
          iconStyle={styles.sleepIcon}
          title="Sono"
          addLabel="Adicionar cochilo"
          onAdd={() => startAdding('nap', 'sleep')}
          summary={sleepSummary}
          expanded={expanded.includes('sleep')}
          onToggle={() => toggle('sleep')}>
        {night ? (
          <PeriodRow
            title="Sono principal"
            startLabel="Dormir"
            endLabel="Acordar"
            period={night}
            allowOvernight
            emojiKind="sleep"
            alarm={{ time: night.end, label: 'Acordar', weekdays: [...WEEKDAYS]  }}
            onChange={(patch) => patchSleep(night.id, patch)}
            onCommit={commitSleep}
            onRemove={() => setSleep((list) => list.filter((item) => item.id !== night.id))}
          />
        ) : (
          <RestoreLink label="Sono principal" onPress={restoreNight} />
        )}
        {naps.map((nap) => (
          <PeriodRow
            key={nap.id}
            title="Cochilo"
            startLabel="Começa"
            endLabel="Termina"
            period={nap}
            emojiKind="sleep"
            alarm={{ time: nap.end, label: 'Fim do cochilo', weekdays: [...WEEKDAYS]  }}
            onChange={(patch) => patchSleep(nap.id, patch)}
            onCommit={commitSleep}
            onRemove={() => setSleep((list) => list.filter((item) => item.id !== nap.id))}
          />
        ))}
      </Section>
      ) : null}

      {hasPart(routine, 'meals') ? (
      <Section
          onRemoveSection={() => setConfirmRemove('meals')}
          icon={DEFAULT_EMOJI.meal}
          iconStyle={styles.mealIcon}
          title="Refeições"
          subtitle="Lembretes para fazer uma pausa"
          addLabel="Adicionar lanche"
          onAdd={() => startAdding('snack', 'meals')}
          summary={mealsSummary}
          expanded={expanded.includes('meals')}
          onToggle={() => toggle('meals')}>
        {meals.map((meal) => {
          const showDescription =
            meal.description.length > 0 || openDescriptions.includes(meal.id);
          const isOpen = openMeals.includes(meal.id);
          const timeInvalid = toMinutes(meal.time) === null;
          return (
            <View key={meal.id} style={[styles.item, isOpen ? null : styles.itemClosed]}>
              <View style={styles.itemHeader}>
                <View style={styles.itemHeading}>
                  <EmojiField
                    compact
                    label={`Emoji de ${meal.name || 'Refeição'}`}
                    value={meal.emoji}
                    kind={mealEmojiKind(meal.kind)}
                    onChange={(emoji) => patchMeal(meal.id, { emoji })}
                  />
                  <Pressable
                    accessibilityRole="button"
                    accessibilityState={{ expanded: isOpen }}
                    accessibilityLabel={`${meal.name || 'Refeição'}, ${meal.time}. ${isOpen ? 'Toque para recolher' : 'Toque para editar'}`}
                    onPress={() => toggleMeal(meal.id)}
                    style={({ pressed }) => [styles.mealToggle, pressed ? styles.pressed : null]}>
                    <View style={styles.flexOne}>
                      <Text style={styles.itemTitle} numberOfLines={1}>
                        {meal.name || 'Refeição'}
                      </Text>
                      <Text style={[styles.mealTime, timeInvalid ? styles.error : null]}>
                        {timeInvalid ? 'Horário inválido' : meal.time}
                      </Text>
                    </View>
                    <Text style={styles.chevron}>{isOpen ? '⌃' : '⌄'}</Text>
                  </Pressable>
                </View>
                {isOpen ? (
                  <RemoveButton
                    label={`Remover ${meal.name} das ${meal.time}`}
                    onPress={() => setMeals((list) => list.filter((item) => item.id !== meal.id))}
                  />
                ) : null}
              </View>
              {isOpen ? (
              <>
              <TextField
                label="Nome"
                value={meal.name}
                maxLength={40}
                onChangeText={(name) => patchMeal(meal.id, { name })}
                onBlur={() => {
                  if (!meal.name.trim()) patchMeal(meal.id, { name: 'Refeição' });
                }}
              />
              <TimeField
                label="Horário"
                value={meal.time}
                onChange={(time) => {
                  patchMeal(meal.id, { time });
                  commitMeals();
                }}
              />
              {toMinutes(meal.time) === null ? (
                <Text accessibilityRole="alert" style={styles.error}>
                  Use o formato HH:MM. Enquanto isso, esta refeição não aparece em Hoje.
                </Text>
              ) : null}
              {showDescription ? (
                <TextField
                  label="Descrição (opcional)"
                  placeholder="Ex.: frutas e iogurte"
                  value={meal.description}
                  onChangeText={(description) => patchMeal(meal.id, { description })}
                  autoFocus={meal.description.length === 0}
                  onBlur={() => {
                    // Empty description → the field disappears again.
                    if (!meal.description.trim()) {
                      patchMeal(meal.id, { description: '' });
                      setOpenDescriptions((ids) => ids.filter((id) => id !== meal.id));
                    }
                  }}
                />
              ) : (
                <Pressable
                  accessibilityRole="button"
                  onPress={() => setOpenDescriptions((ids) => [...ids, meal.id])}
                  style={styles.linkButton}>
                  <Text style={styles.linkText}>+ Adicionar descrição</Text>
                </Pressable>
              )}
              {toMinutes(meal.time) !== null ? (
                <AlarmButton
                  time={meal.time}
                  label={meal.name || 'Refeição'}
                  weekdays={[...WEEKDAYS]}
                  saved={meal.alarm}
                  onSavedChange={(alarm) => patchMeal(meal.id, { alarm })}
                />
              ) : null}
              </>
              ) : null}
            </View>
          );
        })}
        {meals.length === 0 ? (
          <Text style={styles.secondaryText}>Nenhuma refeição. Toque em + para adicionar.</Text>
        ) : null}
        {missingMeals.map((meal) => (
          <RestoreLink key={meal.kind} label={meal.name} onPress={() => restoreMeal(meal)} />
        ))}
      </Section>
      ) : null}

      {hasPart(routine, 'focus') ? (
      <Section
          onRemoveSection={() => setConfirmRemove('focus')}
          icon={DEFAULT_EMOJI.focus}
          iconStyle={styles.focusIcon}
          title="Período de foco"
          addLabel="Adicionar período de foco"
          onAdd={() => startAdding('focus', 'focus')}
          summary={focusSummary}
          expanded={expanded.includes('focus')}
          onToggle={() => toggle('focus')}>
        {focus.length === 0 ? (
          <Text style={styles.secondaryText}>Nenhum período de foco. Toque em + para adicionar.</Text>
        ) : null}
        {focus.map((period) => {
          const days = period.weekdays ?? [...WEEKDAYS];
          const overlap = focus.find(
            (other) =>
              other.id !== period.id &&
              days.some((day) => focusOnDay(other, day)) &&
              overlaps(period, other),
          );
          return (
            <PeriodRow
              key={period.id}
              title={`Foco ${focus.indexOf(period) + 1}`}
              startLabel="Começa"
              endLabel="Termina"
              period={period}
              emojiKind="focus"
              alarm={{ time: period.start, label: 'Período de foco', weekdays: days  }}
              days={days}
              onChange={(patch) => patchFocus(period.id, patch)}
              onCommit={commitFocus}
              onRemove={() => setFocus((list) => list.filter((item) => item.id !== period.id))}>
              <WeekdayPicker value={days} onChange={(weekdays) => patchFocus(period.id, { weekdays })} />
              {days.length === 0 ? (
                <Text accessibilityRole="alert" style={styles.error}>
                  Escolha pelo menos um dia. Enquanto isso, este período não aparece em Hoje.
                </Text>
              ) : overlap ? (
                <Text style={styles.helperText}>
                  Encosta em outro período de foco ({overlap.start}–{overlap.end}) em algum dos dias.
                </Text>
              ) : null}
            </PeriodRow>
          );
        })}
      </Section>
      ) : null}

      {custom.map((item) => (
        <Card key={item.id}>
          <PeriodRow
            standalone
            title={item.name}
            startLabel="Começa"
            endLabel="Termina"
            period={item}
            emojiKind="block"
            optionalEnd
            alarm={{ time: item.start, label: item.name, weekdays: item.weekdays }}
            days={item.weekdays}
            onChange={(patch) => patchCustom(item.id, patch)}
            onCommit={commitCustom}
            onRemove={() => setConfirmCustom(item)}>
            <TextField
              label="Nome"
              value={item.name}
              maxLength={40}
              onChangeText={(name) => patchCustom(item.id, { name })}
              onBlur={commitCustom}
            />
            <WeekdayPicker value={item.weekdays} onChange={(weekdays) => patchCustom(item.id, { weekdays })} />
            {item.weekdays.length === 0 ? (
              <Text accessibilityRole="alert" style={styles.error}>
                Escolha pelo menos um dia. Enquanto isso, este item não aparece em Hoje.
              </Text>
            ) : null}
          </PeriodRow>
        </Card>
      ))}

      {/* "Outros compromissos" always closes the list. */}
      {hasPart(routine, 'blocks') ? (
      <Section
          icon={DEFAULT_EMOJI.block}
          iconStyle={styles.blockIcon}
          title="Outros compromissos"
          addLabel="Adicionar compromisso à rotina"
          onAdd={() => startAdding('block', 'blocks')}
          summary={blocksSummary}
          expanded={expanded.includes('blocks')}
          onToggle={() => toggle('blocks')}>
        {blocks.length === 0 ? (
          <Text style={styles.secondaryText}>
            Nada por aqui ainda. Toque em + para adicionar, por exemplo, o seu horário de trabalho.
          </Text>
        ) : null}
        {blocks.map((block) => (
          <PeriodRow
            key={block.id}
            title={block.name}
            startLabel="Começa"
            endLabel="Termina"
            period={block}
            emojiKind="block"
            optionalEnd
            alarm={{ time: block.start, label: block.name, weekdays: block.weekdays  }}
            days={block.weekdays}
            onChange={(patch) => patchBlock(block.id, patch)}
            onCommit={commitBlocks}
            onRemove={() => setBlocks((list) => list.filter((item) => item.id !== block.id))}>
            <TextField
              label="Nome"
              value={block.name}
              maxLength={40}
              onChangeText={(name) => patchBlock(block.id, { name })}
              onBlur={commitBlocks}
            />
            <WeekdayPicker
              value={block.weekdays}
              onChange={(weekdays) => patchBlock(block.id, { weekdays })}
            />
            {block.weekdays.length === 0 ? (
              <Text accessibilityRole="alert" style={styles.error}>
                Escolha pelo menos um dia. Enquanto isso, este compromisso não aparece em Hoje.
              </Text>
            ) : null}
          </PeriodRow>
        ))}
      </Section>
      ) : null}

      <ActionButton label="＋ Adicionar à rotina" variant="secondary" onPress={() => setAdding('custom')} />

      {removedParts.length > 0 ? (
        <Card>
          <Text style={styles.cardTitle}>Partes removidas</Text>
          <Text style={styles.secondaryText}>
            Toque para trazer de volta, com os horários padrão.
          </Text>
          <View style={styles.weekdays}>
            {removedParts.map((part) => (
              <Pressable
                key={part}
                accessibilityRole="button"
                accessibilityLabel={`Adicionar ${PART_COPY[part].title} de volta à rotina`}
                onPress={() => updateRoutine((current) => restorePart(current, part))}
                style={({ pressed }) => [styles.chip, pressed ? styles.pressed : null]}>
                <Text style={styles.chipText}>+ {PART_COPY[part].title}</Text>
              </Pressable>
            ))}
          </View>
        </Card>
      ) : null}

      {!muted ? <ExactAlarmCard /> : null}

      <Card style={styles.muteCard}>
        <View style={styles.muteCopy}>
          <Text style={styles.cardTitle}>Silenciar lembretes</Text>
          <Text style={styles.secondaryText}>
            {muted ? 'Sem lembretes enquanto estiver silenciado.' : 'Você pode mudar isso quando quiser.'}
          </Text>
        </View>
        <Switch
          accessibilityLabel="Silenciar lembretes"
          value={muted}
          onValueChange={setMuted}
          trackColor={{ false: colors.silver, true: colors.primary }}
          thumbColor="#FFFFFF"
        />
      </Card>

      <Text style={styles.prototypeNote}>Suas alterações são salvas neste aparelho.</Text>

      {confirmRemove ? (
        <RemovePartModal
          part={confirmRemove}
          onCancel={() => setConfirmRemove(null)}
          onConfirm={() => {
            const part = confirmRemove;
            setConfirmRemove(null);
            setExpanded((keys) => keys.filter((key) => key !== part));
            updateRoutine((current) => removePart(current, part));
          }}
        />
      ) : null}

      {confirmCustom ? (
        <RemoveCustomModal
          name={confirmCustom.name}
          hasAlarm={Boolean(confirmCustom.alarm)}
          onCancel={() => setConfirmCustom(null)}
          onConfirm={() => {
            const id = confirmCustom.id;
            setConfirmCustom(null);
            setCustom((list) => list.filter((other) => other.id !== id));
          }}
        />
      ) : null}

      {adding ? (
        <AddModal
          kind={adding}
          initialWeekdays={adding === 'focus' ? [] : WORK_WEEK}
          onCancel={() => setAdding(null)}
          onSubmit={handleAdd}
        />
      ) : null}
    </Screen>
  );
}

/** "Todo dia", "Seg a sex", "Seg, Qua, Sex"… */
function daysLabel(weekdays: Weekday[] | undefined) {
  const days = weekdays ?? WEEKDAYS;
  if (days.length === 7) return 'todo dia';
  if (days.length === 0) return 'nenhum dia';
  if (days.length === 5 && WORK_WEEK.every((day) => days.includes(day))) return 'seg a sex';
  return days.map((day) => SHORT_WEEKDAY_LABELS[day]).join(', ');
}

function overlaps(a: { start: string; end: string }, b: { start: string; end: string }) {
  const [as, ae, bs, be] = [toMinutes(a.start), toMinutes(a.end), toMinutes(b.start), toMinutes(b.end)];
  if (as === null || ae === null || bs === null || be === null) return false;
  return as < be && bs < ae;
}

function Section({
  icon,
  iconStyle,
  title,
  subtitle,
  summary,
  addLabel,
  onAdd,
  expanded,
  onToggle,
  onRemoveSection,
  children,
}: {
  icon: string;
  iconStyle: object;
  title: string;
  /** Line under the title while open; none = nothing there. */
  subtitle?: string;
  /** One line with the current times, shown while the section is closed. */
  summary: string;
  addLabel: string;
  onAdd: () => void;
  expanded: boolean;
  onToggle: () => void;
  /** Asks to take the whole section out of the routine; none = the section always stays. */
  onRemoveSection?: () => void;
  children: ReactNode;
}) {
  return (
    <Card>
      <View style={styles.cardHeading}>
        <Pressable
          accessibilityRole="button"
          accessibilityState={{ expanded }}
          accessibilityLabel={`${title}. ${expanded ? 'Toque para recolher' : `${summary}. Toque para ver e editar`}`}
          onPress={onToggle}
          style={({ pressed }) => [styles.headingToggle, pressed ? styles.pressed : null]}>
          <View style={[styles.iconBox, iconStyle]}>
            <Text style={styles.iconText}>{icon}</Text>
          </View>
          <View style={styles.headingCopy}>
            <Text style={styles.cardTitle}>{title}</Text>
            {!expanded || subtitle ? (
              <Text style={styles.secondaryText} numberOfLines={expanded ? undefined : 2}>
                {expanded ? subtitle : summary}
              </Text>
            ) : null}
          </View>
          <Text style={styles.chevron}>{expanded ? '⌃' : '⌄'}</Text>
        </Pressable>
        {/* The "+" shows only with the section open, to keep the closed list calm. */}
        {expanded ? (
          <Pressable
            accessibilityRole="button"
            accessibilityLabel={addLabel}
            hitSlop={4}
            onPress={onAdd}
            style={({ pressed }) => [styles.addButton, pressed ? styles.pressed : null]}>
            <Text style={styles.addButtonText}>+</Text>
          </Pressable>
        ) : null}
      </View>
      {expanded ? (
        <>
          {children}
          {onRemoveSection ? (
            <Pressable
              accessibilityRole="button"
              accessibilityLabel={`Remover ${title} da rotina`}
              onPress={onRemoveSection}
              style={({ pressed }) => [styles.removeSectionLink, pressed ? styles.pressed : null]}>
              <Text style={styles.removeSectionText}>Remover “{title}” da rotina</Text>
            </Pressable>
          ) : null}
        </>
      ) : null}
    </Card>
  );
}

/** "Are you sure?" before a whole section leaves the routine. */
function RemovePartModal({
  part,
  onCancel,
  onConfirm,
}: {
  part: RoutinePart;
  onCancel: () => void;
  onConfirm: () => void;
}) {
  const copy = PART_COPY[part];
  return (
    <Modal transparent animationType="fade" visible onRequestClose={onCancel}>
      <View style={styles.backdrop}>
        <Pressable style={StyleSheet.absoluteFill} onPress={onCancel} accessibilityLabel="Fechar" />
        <View style={[styles.sheet, styles.warningSheet]} accessibilityViewIsModal>
          <Text accessibilityRole="header" style={styles.sheetTitle}>
            Remover “{copy.title}” da rotina?
          </Text>
          <Text style={styles.secondaryText}>{copy.effect}</Text>
          {copy.board ? (
            <View style={styles.warningBox}>
              <Text style={styles.warningText}>
                Os dados de constância de {copy.title.toLowerCase()} vão sumir do seu board pessoal
                (Meu board), incluindo o histórico já registrado.
              </Text>
            </View>
          ) : null}
          <Text style={styles.secondaryText}>
            Você pode adicionar de volta depois, com os horários padrão.
          </Text>
          <Pressable
            accessibilityRole="button"
            onPress={onConfirm}
            style={({ pressed }) => [styles.dangerButton, pressed ? styles.pressed : null]}>
            <Text style={styles.dangerButtonText}>Remover {copy.title.toLowerCase()}</Text>
          </Pressable>
          <ActionButton label="Cancelar" variant="quiet" onPress={onCancel} />
        </View>
      </View>
    </Modal>
  );
}

/** "Are you sure?" before an item of its own ("Adicionar à rotina") leaves the routine. */
function RemoveCustomModal({
  name,
  hasAlarm,
  onCancel,
  onConfirm,
}: {
  name: string;
  hasAlarm: boolean;
  onCancel: () => void;
  onConfirm: () => void;
}) {
  return (
    <Modal transparent animationType="fade" visible onRequestClose={onCancel}>
      <View style={styles.backdrop}>
        <Pressable style={StyleSheet.absoluteFill} onPress={onCancel} accessibilityLabel="Fechar" />
        <View style={[styles.sheet, styles.warningSheet]} accessibilityViewIsModal>
          <Text accessibilityRole="header" style={styles.sheetTitle}>
            Remover “{name}” da rotina?
          </Text>
          <Text style={styles.secondaryText}>Sai da tela Hoje e para de gerar lembretes.</Text>
          <View style={styles.warningBox}>
            <Text style={styles.warningText}>
              “{name}” também vai sair do seu board pessoal (Meu board), incluindo o histórico já
              registrado.
            </Text>
          </View>
          {hasAlarm ? (
            <Text style={styles.secondaryText}>
              O despertador dele continua no Relógio: apague “Atente · {name}” por lá.
            </Text>
          ) : null}
          <Pressable
            accessibilityRole="button"
            onPress={onConfirm}
            style={({ pressed }) => [styles.dangerButton, pressed ? styles.pressed : null]}>
            <Text style={styles.dangerButtonText}>Remover {name}</Text>
          </Pressable>
          <ActionButton label="Cancelar" variant="quiet" onPress={onCancel} />
        </View>
      </View>
    </Modal>
  );
}

/** Brings back a default item (main sleep, breakfast…) that was removed. */
function RestoreLink({ label, onPress }: { label: string; onPress: () => void }) {
  return (
    <Pressable
      accessibilityRole="button"
      accessibilityLabel={`Adicionar ${label} de volta`}
      onPress={onPress}
      style={({ pressed }) => [styles.linkButton, pressed ? styles.pressed : null]}>
      <Text style={styles.linkText}>+ {label}</Text>
    </Pressable>
  );
}

function RemoveButton({ label, onPress }: { label: string; onPress: () => void }) {
  return (
    <Pressable
      accessibilityRole="button"
      accessibilityLabel={label}
      hitSlop={6}
      onPress={onPress}
      style={({ pressed }) => [styles.removeButton, pressed ? styles.pressed : null]}>
      <Text style={styles.removeButtonText}>✕</Text>
    </Pressable>
  );
}

function WeekdayPicker({ value, onChange }: { value: Weekday[]; onChange: (days: Weekday[]) => void }) {
  return (
    <View style={styles.dayRow} accessibilityLabel="Dias da semana">
      {WEEKDAYS.map((day) => {
        const selected = value.includes(day);
        return (
          <Pressable
            key={day}
            accessibilityRole="checkbox"
            accessibilityState={{ checked: selected }}
            accessibilityLabel={WEEKDAY_LABELS[day]}
            hitSlop={2}
            onPress={() =>
              onChange(sortWeekdays(selected ? value.filter((d) => d !== day) : [...value, day]))
            }
            style={({ pressed }) => [
              styles.chip,
              styles.dayChip,
              selected ? styles.chipSelected : null,
              pressed ? styles.pressed : null,
            ]}>
            <Text
              numberOfLines={1}
              style={[styles.chipText, styles.dayChipText, selected ? styles.chipTextSelected : null]}>
              {SHORT_WEEKDAY_LABELS[day]}
            </Text>
          </Pressable>
        );
      })}
    </View>
  );
}

function PeriodRow({
  title,
  startLabel,
  endLabel,
  period,
  allowOvernight = false,
  emojiKind,
  optionalEnd = false,
  alarm,
  days,
  onChange,
  onCommit,
  onRemove,
  standalone = false,
  children,
}: {
  title: string;
  startLabel: string;
  endLabel: string;
  period: TimeRange;
  /** The main sleep may cross midnight (22:30 → 07:00). */
  allowOvernight?: boolean;
  /** Shows the emoji button (the period's own emoji, or this kind's default). */
  emojiKind?: EmojiKind;
  /** The end may stay empty: then it's a reminder at the start time (medicine at 06:00). */
  optionalEnd?: boolean;
  /** "⏰ Adicionar despertador" for this period: when it rings, its name and days. */
  alarm?: { time: string; label: string; weekdays?: Weekday[] };
  /** Its weekdays, shown in the closed row ("seg a sex"). */
  days?: Weekday[];
  onChange: (patch: Partial<TimeRange>) => void;
  onCommit: () => void;
  onRemove?: () => void;
  /** Alone in its own card ("Adicionar à rotina"): no divider line above it. */
  standalone?: boolean;
  /** Extra fields shown between the title and the times. */
  children?: ReactNode;
}) {
  const noEnd = optionalEnd && !period.end.trim();
  const problem = noEnd
    ? toMinutes(period.start) === null
      ? 'Use o formato HH:MM, por exemplo 08:00.'
      : null
    : rangeProblem(period.start, period.end, { allowOvernight });
  // Starts closed (emoji, name, times and days); tapping it shows the fields.
  const [isOpen, setIsOpen] = useState(false);
  const times = noEnd || !period.end.trim() ? period.start : `${period.start} – ${period.end}`;
  const summary = [problem ? 'Horário a corrigir' : times, days ? daysLabel(days) : null]
    .filter(Boolean)
    .join(' · ');
  return (
    <View style={[styles.item, isOpen ? null : styles.itemClosed, standalone ? styles.itemStandalone : null]}>
      <View style={styles.itemHeader}>
        <View style={styles.itemHeading}>
          {emojiKind ? (
            <EmojiField
              compact
              label={`Emoji de ${title}`}
              value={period.emoji}
              kind={emojiKind}
              onChange={(emoji) => onChange({ emoji })}
              // Items of their own ("Adicionar à rotina"): the emoji changes only with the item open.
              readOnly={standalone && !isOpen}
            />
          ) : null}
          <Pressable
            accessibilityRole="button"
            accessibilityState={{ expanded: isOpen }}
            accessibilityLabel={`${title}, ${summary}. ${isOpen ? 'Toque para recolher' : 'Toque para editar'}`}
            onPress={() => setIsOpen((open) => !open)}
            style={({ pressed }) => [styles.mealToggle, pressed ? styles.pressed : null]}>
            <View style={styles.flexOne}>
              <Text style={styles.itemTitle} numberOfLines={1}>
                {title}
              </Text>
              <Text style={[styles.mealTime, problem ? styles.error : null]} numberOfLines={1}>
                {summary}
              </Text>
            </View>
            <Text style={styles.chevron}>{isOpen ? '⌃' : '⌄'}</Text>
          </Pressable>
        </View>
        {onRemove && isOpen ? (
          <RemoveButton
            label={`Remover ${title} de ${period.start} a ${period.end}`}
            onPress={onRemove}
          />
        ) : null}
      </View>
      {isOpen ? (
      <>
      {children}
      <View style={styles.timeFields}>
        <View style={styles.timeField}>
          <TimeField
            label={startLabel}
            value={period.start}
            onChange={(start) => {
              onChange({ start });
              onCommit();
            }}
          />
        </View>
        <View style={styles.timeField}>
          <TimeField
            label={optionalEnd ? `${endLabel} (opcional)` : endLabel}
            placeholder={optionalEnd ? 'Sem fim' : undefined}
            value={period.end}
            onChange={(end) => {
              onChange({ end });
              onCommit();
            }}
            clearable={optionalEnd}
          />
        </View>
      </View>
      {problem ? (
        <Text accessibilityRole="alert" style={styles.error}>
          {problem} Enquanto isso, este período não aparece em Hoje.
        </Text>
      ) : null}
      {noEnd && !problem ? (
        <Text style={styles.helperText}>Sem fim: é só um lembrete às {period.start}.</Text>
      ) : null}
      {alarm && !problem ? (
        <AlarmButton
          time={alarm.time}
          label={alarm.label}
          weekdays={alarm.weekdays}
          saved={period.alarm}
          onSavedChange={(saved) => onChange({ alarm: saved })}
        />
      ) : null}
      </>
      ) : null}
    </View>
  );
}

const ADD_COPY: Record<AddKind, { title: string; hint: string; start: string; end: string }> = {
  nap: { title: 'Novo cochilo', hint: 'Um descanso curto durante o dia.', start: '13:00', end: '13:30' },
  snack: { title: 'Novo lanche', hint: 'Uma pausa para comer algo.', start: '16:00', end: '' },
  focus: { title: 'Novo período de foco', hint: 'Blocos curtos também contam.', start: '09:00', end: '10:00' },
  custom: {
    title: 'Adicionar à rotina',
    hint: 'Ganha um espaço só seu na rotina e aparece em Hoje nos dias escolhidos.',
    start: '09:00',
    end: '',
  },
  block: {
    title: 'Novo compromisso',
    hint: 'Algo fixo da sua semana, como trabalho ou estágio. Aparece em Hoje nos dias escolhidos.',
    start: '09:00',
    // No end by default: a reminder (medicine at 06:00); add an end for things that last.
    end: '',
  },
};

/** The window opened by the "+" buttons. */
function AddModal({
  kind,
  initialWeekdays,
  onCancel,
  onSubmit,
}: {
  kind: AddKind;
  /** Days already ticked: the work week for a commitment; none for focus (the student picks). */
  initialWeekdays: Weekday[];
  onCancel: () => void;
  onSubmit: (values: AddValues) => void;
}) {
  const copy = ADD_COPY[kind];
  const [start, setStart] = useState(copy.start);
  const [end, setEnd] = useState(copy.end);
  const [description, setDescription] = useState('');
  const [name, setName] = useState('');
  const [weekdays, setWeekdays] = useState<Weekday[]>(initialWeekdays);
  const [emoji, setEmoji] = useState<string | undefined>(undefined);
  const [withAlarm, setWithAlarm] = useState(false);
  // Focus: several periods for the chosen days, added at once.
  const [ranges, setRanges] = useState([{ key: 0, start: copy.start, end: copy.end }]);
  const [error, setError] = useState('');
  const isSnack = kind === 'snack';
  const isFocus = kind === 'focus';

  function addRange() {
    setRanges((list) => {
      const last = list[list.length - 1];
      // The next one starts an hour after the last ends, one hour long.
      const from = oneHourAfter(last?.end ?? '') ?? copy.start;
      return [...list, { key: Math.max(...list.map((item) => item.key)) + 1, start: from, end: oneHourAfter(from) ?? '' }];
    });
    setError('');
  }

  function patchRange(key: number, patch: { start?: string; end?: string }) {
    setRanges((list) => list.map((item) => (item.key === key ? { ...item, ...patch } : item)));
    setError('');
  }
  const isCustom = kind === 'custom';
  // Named items on chosen weekdays: a commitment or an item of its own.
  const isBlock = kind === 'block' || isCustom;

  function submit() {
    if (isBlock && !name.trim()) {
      setError('Dê um nome, por exemplo “Trabalho”.');
      return;
    }
    if ((isBlock || isFocus) && weekdays.length === 0) {
      setError('Escolha pelo menos um dia da semana.');
      return;
    }
    if (isFocus) {
      for (const [index, range] of ranges.entries()) {
        const problem = rangeProblem(range.start, range.end);
        if (problem) {
          setError(ranges.length > 1 ? `Período ${index + 1}: ${problem}` : problem);
          return;
        }
      }
      const clash = ranges.find((a, i) => ranges.some((b, j) => j > i && overlaps(a, b)));
      if (clash) {
        setError(`Dois períodos se sobrepõem (${clash.start}–${clash.end}). Ajuste os horários.`);
        return;
      }
      const tidy = ranges.map((range) => ({ start: tidyTime(range.start), end: tidyTime(range.end) }));
      const alarmTimes = withAlarm
        ? tidy.filter((range) => !createAlarm(range.start, 'Período de foco', weekdays)).map((range) => range.start)
        : [];
      onSubmit({
        start: '',
        end: '',
        description: '',
        name: '',
        weekdays,
        emoji,
        ranges: tidy,
        alarmTimes,
      });
      return;
    }
    const startMinutes = toMinutes(start);
    if (startMinutes === null) {
      setError('Use o formato HH:MM, por exemplo 13:30.');
      return;
    }
    // A commitment may have no end: a reminder at the start time.
    if (!isSnack && !(isBlock && !end.trim())) {
      const endMinutes = toMinutes(end);
      if (endMinutes === null) {
        setError('Use o formato HH:MM, por exemplo 13:30.');
        return;
      }
      if (endMinutes <= startMinutes) {
        setError('O horário de término precisa ser depois do início.');
        return;
      }
    }
    const alarmTimes: string[] = [];
    if (withAlarm) {
      const label = isBlock ? name.trim() : kind === 'nap' ? 'Fim do cochilo' : 'Lanche';
      const time = tidyTime(kind === 'nap' ? end.trim() : start.trim());
      if (!createAlarm(time, label, isBlock ? weekdays : [...WEEKDAYS])) alarmTimes.push(time);
    }
    onSubmit({
      start: start.trim(),
      end: end.trim(),
      description: description.trim(),
      name: name.trim().replace(/\s+/g, ' '),
      weekdays,
      emoji,
      ranges: [],
      alarmTimes,
    });
  }

  return (
    <Modal transparent animationType="fade" visible onRequestClose={onCancel}>
      {/* The keyboard pushes the window up from the bottom; the sheet scrolls if it gets tight. */}
      <KeyboardAvoidingView behavior="padding" style={styles.backdrop}>
        <Pressable style={StyleSheet.absoluteFill} onPress={onCancel} accessibilityLabel="Fechar" />
        <View style={[styles.sheet, styles.scrollSheet]} accessibilityViewIsModal>
          <ScrollView keyboardShouldPersistTaps="handled" contentContainerStyle={styles.scrollSheetContent}>
          <View style={styles.itemHeading}>
            <EmojiField value={emoji} kind={ADD_EMOJI_KIND[kind]} onChange={setEmoji} label="Emoji deste item" />
            <Text accessibilityRole="header" style={[styles.sheetTitle, styles.itemTitleFlex]}>
              {copy.title}
            </Text>
          </View>
          <Text style={styles.secondaryText}>{copy.hint}</Text>
          {isBlock ? (
            <ModalFields>
              <TextField
                label="Nome"
                placeholder="Ex.: Trabalho"
                value={name}
                maxLength={40}
                onChangeText={setName}
              />
              {isCustom ? (
                <View style={styles.weekdays}>
                  {CUSTOM_SUGGESTIONS.map((suggestion) => (
                    <Pressable
                      key={suggestion}
                      accessibilityRole="button"
                      accessibilityLabel={`Usar o nome ${suggestion}`}
                      onPress={() => setName(suggestion)}
                      style={({ pressed }) => [
                        styles.chip,
                        name === suggestion ? styles.chipSelected : null,
                        pressed ? styles.pressed : null,
                      ]}>
                      <Text style={[styles.chipText, name === suggestion ? styles.chipTextSelected : null]}>
                        {suggestion}
                      </Text>
                    </Pressable>
                  ))}
                </View>
              ) : null}
              <WeekdayPicker value={weekdays} onChange={setWeekdays} />
            </ModalFields>
          ) : null}
          {isFocus ? (
            <ModalFields>
              <Text style={styles.fieldLabel}>Dias da semana</Text>
              <WeekdayPicker value={weekdays} onChange={setWeekdays} />
              <Text style={styles.fieldLabel}>Horários</Text>
              {ranges.map((range, index) => (
                <View key={range.key} style={styles.rangeRow}>
                  <View style={styles.timeFields}>
                    <View style={styles.timeField}>
                      <TimeField
                        label={ranges.length > 1 ? `${index + 1}. Começa` : 'Começa'}
                        value={range.start}
                        onChange={(start) => patchRange(range.key, { start })}
                      />
                    </View>
                    <View style={styles.timeField}>
                      <TimeField
                        label="Termina"
                        value={range.end}
                        onChange={(end) => patchRange(range.key, { end })}
                        defaultTime={oneHourAfter(range.start)}
                      />
                    </View>
                  </View>
                  {ranges.length > 1 ? (
                    <RemoveButton
                      label={`Tirar o período ${index + 1}`}
                      onPress={() => setRanges((list) => list.filter((item) => item.key !== range.key))}
                    />
                  ) : null}
                </View>
              ))}
              <Pressable
                accessibilityRole="button"
                onPress={addRange}
                style={({ pressed }) => [styles.addRangeButton, pressed ? styles.pressed : null]}>
                <Text style={styles.addRangeText}>+ Adicionar outro horário</Text>
              </Pressable>
              <Text style={styles.helperText}>
                Todos os horários valem para os dias escolhidos. Para outros dias com horários
                diferentes, toque em + de novo depois de salvar.
              </Text>
            </ModalFields>
          ) : isSnack ? (
            <ModalFields>
              <TimeField label="Horário" value={start} onChange={setStart} />
              <TextField
                label="Descrição (opcional)"
                placeholder="Ex.: frutas e iogurte"
                value={description}
                onChangeText={setDescription}
              />
            </ModalFields>
          ) : (
            <View style={styles.timeFields}>
              <View style={styles.timeField}>
                <TimeField label="Começa" value={start} onChange={setStart} />
              </View>
              <View style={styles.timeField}>
                <TimeField
                  label={isBlock ? 'Termina (opcional)' : 'Termina'}
                  placeholder={isBlock ? 'Sem fim' : undefined}
                  value={end}
                  onChange={setEnd}
                  clearable={isBlock}
                />
              </View>
            </View>
          )}
          {isBlock ? (
            <Text style={styles.helperText}>
              Sem horário de fim, vira só um lembrete (ex.: remédio às 06:00).
            </Text>
          ) : null}
          {isAlarmAvailable ? (
            <Pressable
              accessibilityRole="checkbox"
              accessibilityState={{ checked: withAlarm }}
              onPress={() => setWithAlarm((value) => !value)}
              style={({ pressed }) => [styles.alarmToggle, pressed ? styles.pressed : null]}>
              <View style={[styles.checkbox, withAlarm ? styles.checkboxOn : null]}>
                {withAlarm ? <Text style={styles.checkboxMark}>✓</Text> : null}
              </View>
              <View style={styles.alarmCopy}>
                <Text style={styles.fieldLabel}>⏰ Adicionar despertador para este item</Text>
                <Text style={styles.helperText}>
                  Cria um alarme no Relógio do Android
                  {kind === 'nap' ? ', no fim do cochilo' : ''}
                  {isBlock || isFocus ? ', nos dias escolhidos' : ', todos os dias'}.
                </Text>
              </View>
            </Pressable>
          ) : null}
          {error ? (
            <Text accessibilityRole="alert" style={styles.error}>
              {error}
            </Text>
          ) : null}
          <ActionButton
            label={isFocus && ranges.length > 1 ? `Adicionar ${ranges.length} períodos` : 'Adicionar'}
            onPress={submit}
          />
          <ActionButton label="Cancelar" variant="quiet" onPress={onCancel} />
          </ScrollView>
        </View>
      </KeyboardAvoidingView>
    </Modal>
  );
}

function ModalFields({ children }: { children: ReactNode }) {
  return <View style={styles.modalFields}>{children}</View>;
}

const styles = StyleSheet.create({
  introCard: {
    backgroundColor: colors.primarySoft,
    borderColor: '#C6E6F5',
  },
  secondaryText: {
    color: colors.muted,
    fontSize: 14,
    lineHeight: 20,
  },
  cardHeading: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 12,
    marginBottom: 4,
  },
  iconBox: {
    width: 42,
    height: 42,
    borderRadius: 14,
    alignItems: 'center',
    justifyContent: 'center',
  },
  sleepIcon: {
    backgroundColor: colors.lavender,
  },
  mealIcon: {
    backgroundColor: colors.accentSoft,
  },
  focusIcon: {
    backgroundColor: colors.yellow,
  },
  removeSectionLink: {
    alignSelf: 'flex-start',
    paddingTop: 12,
    paddingBottom: 4,
  },
  removeSectionText: {
    color: '#C2453A',
    fontSize: 14,
    fontWeight: '700',
  },
  warningSheet: {
    borderTopWidth: 4,
    borderTopColor: '#C2453A',
  },
  warningBox: {
    padding: 12,
    borderRadius: 12,
    backgroundColor: '#FBEAE8',
  },
  warningText: {
    color: colors.ink,
    fontSize: 14,
    lineHeight: 20,
    fontWeight: '600',
  },
  dangerButton: {
    minHeight: 50,
    borderRadius: 14,
    alignItems: 'center',
    justifyContent: 'center',
    paddingHorizontal: 18,
    backgroundColor: '#C2453A',
  },
  dangerButtonText: {
    color: colors.surface,
    fontSize: 16,
    fontWeight: '700',
  },
  blockIcon: {
    backgroundColor: '#FBEFE3',
  },
  weekdays: {
    flexDirection: 'row',
    flexWrap: 'wrap',
    gap: 6,
  },
  /** The seven days (and "Todos") always on one line, sharing the width. */
  dayRow: {
    flexDirection: 'row',
    gap: 4,
  },
  dayChip: {
    flex: 1,
    minWidth: 0,
    paddingHorizontal: 0,
  },
  noticeActions: {
    flexDirection: 'row',
    flexWrap: 'wrap',
    gap: 16,
  },
  alarmToggle: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 12,
    padding: 12,
    borderRadius: 14,
    borderWidth: 1,
    borderColor: colors.border,
  },
  alarmCopy: {
    flex: 1,
    gap: 2,
  },
  checkbox: {
    width: 26,
    height: 26,
    borderRadius: 8,
    borderWidth: 2,
    borderColor: colors.border,
    alignItems: 'center',
    justifyContent: 'center',
  },
  checkboxOn: {
    borderColor: colors.primary,
    backgroundColor: colors.primary,
  },
  checkboxMark: {
    color: colors.surface,
    fontSize: 16,
    fontWeight: '800',
  },
  rangeRow: {
    flexDirection: 'row',
    alignItems: 'flex-end',
    gap: 8,
  },
  addRangeButton: {
    minHeight: 46,
    alignItems: 'center',
    justifyContent: 'center',
    borderRadius: 12,
    borderWidth: 1,
    borderStyle: 'dashed',
    borderColor: colors.primary,
  },
  addRangeText: {
    color: colors.primary,
    fontSize: 15,
    fontWeight: '700',
  },
  dayChipText: {
    fontSize: 13,
  },
  chip: {
    minWidth: 44,
    minHeight: 36,
    paddingHorizontal: 10,
    borderRadius: 18,
    alignItems: 'center',
    justifyContent: 'center',
    borderWidth: 1,
    borderColor: colors.border,
    backgroundColor: colors.surface,
  },
  chipSelected: {
    borderColor: colors.primary,
    backgroundColor: colors.primary,
  },
  chipText: {
    color: colors.ink,
    fontSize: 13,
    fontWeight: '700',
  },
  chipTextSelected: {
    color: colors.surface,
  },
  iconText: {
    color: colors.ink,
    fontSize: 20,
    fontWeight: '800',
  },
  headingToggle: {
    flex: 1,
    flexDirection: 'row',
    alignItems: 'center',
    gap: 12,
  },
  chevron: {
    color: colors.muted,
    fontSize: 18,
    fontWeight: '700',
  },
  headingCopy: {
    flex: 1,
    gap: 3,
  },
  cardTitle: {
    color: colors.ink,
    fontSize: 16,
    fontWeight: '700',
  },
  addButton: {
    width: 44,
    height: 44,
    borderRadius: 22,
    alignItems: 'center',
    justifyContent: 'center',
    backgroundColor: colors.primary,
  },
  addButtonText: {
    color: colors.surface,
    fontSize: 24,
    lineHeight: 26,
    fontWeight: '700',
  },
  item: {
    gap: 8,
    paddingTop: 12,
    borderTopWidth: 1,
    borderTopColor: colors.border,
  },
  itemStandalone: {
    paddingTop: 0,
    borderTopWidth: 0,
  },
  itemHeader: {
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'space-between',
    minHeight: 36,
  },
  itemHeading: {
    flex: 1,
    flexDirection: 'row',
    alignItems: 'center',
    gap: 10,
  },
  itemClosed: {
    paddingVertical: 8,
  },
  mealToggle: {
    flex: 1,
    flexDirection: 'row',
    alignItems: 'center',
    gap: 8,
    minHeight: 44,
  },
  mealTime: {
    color: colors.muted,
    fontSize: 14,
    fontWeight: '600',
  },
  flexOne: {
    flex: 1,
  },
  itemTitleFlex: {
    flex: 1,
  },
  itemTitle: {
    flexShrink: 1,
    color: colors.ink,
    fontSize: 15,
    fontWeight: '700',
  },
  removeButton: {
    width: 36,
    height: 36,
    borderRadius: 18,
    alignItems: 'center',
    justifyContent: 'center',
    borderWidth: 1,
    borderColor: colors.border,
    backgroundColor: colors.surface,
  },
  removeButtonText: {
    color: '#C2453A',
    fontSize: 16,
    fontWeight: '800',
  },
  pressed: {
    opacity: 0.7,
  },
  linkButton: {
    alignSelf: 'flex-start',
    paddingVertical: 6,
  },
  linkText: {
    color: colors.primary,
    fontSize: 14,
    fontWeight: '700',
  },
  timeFields: {
    flexDirection: 'row',
    gap: 12,
  },
  timeField: {
    flex: 1,
  },
  fieldLabel: {
    color: colors.ink,
    fontSize: 15,
    fontWeight: '600',
  },
  helperText: {
    color: colors.muted,
    fontSize: 13,
  },
  muteCard: {
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'space-between',
  },
  muteCopy: {
    flex: 1,
    gap: 5,
    paddingRight: 12,
  },
  prototypeNote: {
    color: colors.muted,
    textAlign: 'center',
    fontSize: 12,
    lineHeight: 18,
  },
  backdrop: {
    flex: 1,
    justifyContent: 'center',
    padding: 20,
    backgroundColor: 'rgba(15, 46, 64, 0.45)',
  },
  sheet: {
    width: '100%',
    maxWidth: 480,
    alignSelf: 'center',
    gap: 12,
    padding: 20,
    borderRadius: 20,
    backgroundColor: colors.surface,
  },
  scrollSheet: {
    maxHeight: '100%',
    padding: 0,
  },
  scrollSheetContent: {
    gap: 12,
    padding: 20,
  },
  sheetTitle: {
    color: colors.ink,
    fontSize: 20,
    fontWeight: '700',
  },
  modalFields: {
    gap: 12,
  },
  error: {
    color: '#C2453A',
    fontSize: 14,
  },
});
