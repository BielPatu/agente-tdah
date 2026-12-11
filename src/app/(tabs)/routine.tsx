import { useState, type ReactNode } from 'react';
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

import { ExactAlarmCard } from '@/components/exact-alarm-card';
import { TimeField } from '@/components/date-time-field';
import { ActionButton, Card, colors, PageHeader, Screen, TextField } from '@/components/mvp-ui';
import {
  BLOCK_SUGGESTIONS,
  DEFAULT_ROUTINE,
  hasPart,
  newId,
  removePart,
  restorePart,
  sortMeals,
  sortRanges,
  sortWeekdays,
  useRoutine,
  type Meal,
  type Routine,
  type RoutineBlock,
  type RoutinePart,
  type SleepPeriod,
  type TimeRange,
} from '@/lib/routine';
import { SHORT_WEEKDAY_LABELS, WEEKDAY_LABELS, WEEKDAYS, type Weekday } from '@/lib/schedule-model';
import { rangeProblem, tidyTime, toMinutes } from '@/lib/time';

type AddKind = 'nap' | 'snack' | 'focus' | 'block';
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

type AddValues = { start: string; end: string; description: string; name: string; weekdays: Weekday[] };

const WORK_WEEK: Weekday[] = ['mon', 'tue', 'wed', 'thu', 'fri'];

export default function RoutineScreen() {
  const { routine, updateRoutine } = useRoutine();
  const { sleep, meals, focus, blocks, muted } = routine;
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
  // Section waiting for the "remove?" confirmation.
  const [confirmRemove, setConfirmRemove] = useState<RoutinePart | null>(null);
  const removedParts = PART_ORDER.filter((part) => !hasPart(routine, part));

  // Saved to SQLite on every change; the "Hoje" screen reads the same routine.
  function field<K extends keyof Routine>(key: K) {
    return (update: (current: Routine[K]) => Routine[K]) =>
      updateRoutine((current) => ({ ...current, [key]: update(current[key]) }));
  }
  const setSleep = field('sleep');
  const setMeals = field('meals');
  const setFocus = field('focus');
  const setBlocks = field('blocks');
  const setMuted = (value: boolean) => updateRoutine((current) => ({ ...current, muted: value }));

  function patchSleep(id: string, patch: Partial<SleepPeriod>) {
    setSleep((list) => list.map((item) => (item.id === id ? { ...item, ...patch } : item)));
  }
  function patchMeal(id: string, patch: Partial<Meal>) {
    setMeals((list) => list.map((item) => (item.id === id ? { ...item, ...patch } : item)));
  }
  function patchFocus(id: string, patch: Partial<TimeRange>) {
    setFocus((list) => list.map((item) => (item.id === id ? { ...item, ...patch } : item)));
  }
  function patchBlock(id: string, patch: Partial<RoutineBlock>) {
    setBlocks((list) => list.map((item) => (item.id === id ? { ...item, ...patch } : item)));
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
    if (adding === 'nap') {
      setSleep((list) => [
        ...list.filter((item) => item.kind === 'night'),
        ...sortRanges([
          ...list.filter((item) => item.kind === 'nap'),
          { id: newId('nap'), kind: 'nap' as const, start: values.start, end: values.end },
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
          },
        ]),
      );
    } else if (adding === 'focus') {
      setFocus((list) =>
        sortRanges([...list, { id: newId('focus'), start: values.start, end: values.end }]),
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
    ? focus.map((period) => `${period.start}–${period.end}`).join(' · ')
    : 'Nenhum período de foco';
  const blocksSummary = blocks.length
    ? blocks.map((block) => `${block.name} ${block.start}–${block.end}`).join(' · ')
    : 'Nada adicionado ainda';

  return (
    <Screen>
      <PageHeader
        eyebrow="SEU BEM-ESTAR"
        title="Rotina"
        subtitle="Horários gentis ajudam a deixar espaço para o que importa." />

      <Card style={styles.introCard}>
        <Text style={styles.introTitle}>Seus horários, do seu jeito</Text>
        <Text style={styles.secondaryText}>
          Estes são pontos de partida. Ajuste para combinar com a sua realidade.
        </Text>
      </Card>

      {hasPart(routine, 'sleep') ? (
      <Section
          onRemoveSection={() => setConfirmRemove('sleep')}
          icon="Z"
          iconStyle={styles.sleepIcon}
          title="Sono"
          subtitle="Uma rotina de descanso possível"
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
          icon="+"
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
          return (
            <View key={meal.id} style={styles.item}>
              <View style={styles.itemHeader}>
                <Text style={styles.itemTitle}>{meal.name || 'Refeição'}</Text>
                <RemoveButton
                  label={`Remover ${meal.name} das ${meal.time}`}
                  onPress={() => setMeals((list) => list.filter((item) => item.id !== meal.id))}
                />
              </View>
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
          icon="25"
          iconStyle={styles.focusIcon}
          title="Período de foco"
          subtitle="Blocos curtos também contam"
          addLabel="Adicionar período de foco"
          onAdd={() => startAdding('focus', 'focus')}
          summary={focusSummary}
          expanded={expanded.includes('focus')}
          onToggle={() => toggle('focus')}>
        {focus.length === 0 ? (
          <Text style={styles.secondaryText}>
            Nenhum período de foco. Toque em + para adicionar.
          </Text>
        ) : null}
        {focus.map((period, index) => (
          <PeriodRow
            key={period.id}
            title={focus.length > 1 ? `Foco ${index + 1}` : 'Foco'}
            startLabel="Começa"
            endLabel="Termina"
            period={period}
            onChange={(patch) => patchFocus(period.id, patch)}
            onCommit={commitFocus}
            onRemove={() => setFocus((list) => list.filter((item) => item.id !== period.id))}
          />
        ))}
        <Text style={styles.helperText}>Sugestão de duração: 25 minutos com pausas.</Text>
      </Section>
      ) : null}

      {hasPart(routine, 'blocks') ? (
      <Section
          onRemoveSection={() => setConfirmRemove('blocks')}
          icon="•••"
          iconStyle={styles.blockIcon}
          title="Outros compromissos"
          subtitle="Trabalho, estágio, academia… o que mais faz parte da sua semana"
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

      {adding ? (
        <AddModal kind={adding} onCancel={() => setAdding(null)} onSubmit={handleAdd} />
      ) : null}
    </Screen>
  );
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
  subtitle: string;
  /** One line with the current times, shown while the section is closed. */
  summary: string;
  addLabel: string;
  onAdd: () => void;
  expanded: boolean;
  onToggle: () => void;
  /** Asks to take the whole section out of the routine. */
  onRemoveSection: () => void;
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
            <Text style={styles.secondaryText} numberOfLines={expanded ? undefined : 2}>
              {expanded ? subtitle : summary}
            </Text>
          </View>
          <Text style={styles.chevron}>{expanded ? '⌃' : '⌄'}</Text>
        </Pressable>
        <Pressable
          accessibilityRole="button"
          accessibilityLabel={addLabel}
          hitSlop={4}
          onPress={onAdd}
          style={({ pressed }) => [styles.addButton, pressed ? styles.pressed : null]}>
          <Text style={styles.addButtonText}>+</Text>
        </Pressable>
      </View>
      {expanded ? (
        <>
          {children}
          <Pressable
            accessibilityRole="button"
            accessibilityLabel={`Remover ${title} da rotina`}
            onPress={onRemoveSection}
            style={({ pressed }) => [styles.removeSectionLink, pressed ? styles.pressed : null]}>
            <Text style={styles.removeSectionText}>Remover “{title}” da rotina</Text>
          </Pressable>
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
    <View style={styles.weekdays} accessibilityLabel="Dias da semana">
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
              selected ? styles.chipSelected : null,
              pressed ? styles.pressed : null,
            ]}>
            <Text style={[styles.chipText, selected ? styles.chipTextSelected : null]}>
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
  onChange,
  onCommit,
  onRemove,
  children,
}: {
  title: string;
  startLabel: string;
  endLabel: string;
  period: TimeRange;
  /** The main sleep may cross midnight (22:30 → 07:00). */
  allowOvernight?: boolean;
  onChange: (patch: Partial<TimeRange>) => void;
  onCommit: () => void;
  onRemove?: () => void;
  /** Extra fields shown between the title and the times. */
  children?: ReactNode;
}) {
  const problem = rangeProblem(period.start, period.end, { allowOvernight });
  return (
    <View style={styles.item}>
      <View style={styles.itemHeader}>
        <Text style={styles.itemTitle}>{title}</Text>
        {onRemove ? (
          <RemoveButton
            label={`Remover ${title} de ${period.start} a ${period.end}`}
            onPress={onRemove}
          />
        ) : null}
      </View>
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
            label={endLabel}
            value={period.end}
            onChange={(end) => {
              onChange({ end });
              onCommit();
            }}
          />
        </View>
      </View>
      {problem ? (
        <Text accessibilityRole="alert" style={styles.error}>
          {problem} Enquanto isso, este período não aparece em Hoje.
        </Text>
      ) : null}
    </View>
  );
}

const ADD_COPY: Record<AddKind, { title: string; hint: string; start: string; end: string }> = {
  nap: { title: 'Novo cochilo', hint: 'Um descanso curto durante o dia.', start: '13:00', end: '13:30' },
  snack: { title: 'Novo lanche', hint: 'Uma pausa para comer algo.', start: '16:00', end: '' },
  focus: { title: 'Novo período de foco', hint: 'Blocos curtos também contam.', start: '09:00', end: '10:00' },
  block: {
    title: 'Novo compromisso',
    hint: 'Algo fixo da sua semana, como trabalho ou estágio. Aparece em Hoje nos dias escolhidos.',
    start: '09:00',
    end: '18:00',
  },
};

/** The window opened by the "+" buttons. */
function AddModal({
  kind,
  onCancel,
  onSubmit,
}: {
  kind: AddKind;
  onCancel: () => void;
  onSubmit: (values: AddValues) => void;
}) {
  const copy = ADD_COPY[kind];
  const [start, setStart] = useState(copy.start);
  const [end, setEnd] = useState(copy.end);
  const [description, setDescription] = useState('');
  const [name, setName] = useState('');
  const [weekdays, setWeekdays] = useState<Weekday[]>(WORK_WEEK);
  const [error, setError] = useState('');
  const isSnack = kind === 'snack';
  const isBlock = kind === 'block';

  function submit() {
    if (isBlock && !name.trim()) {
      setError('Dê um nome, por exemplo “Trabalho”.');
      return;
    }
    if (isBlock && weekdays.length === 0) {
      setError('Escolha pelo menos um dia da semana.');
      return;
    }
    const startMinutes = toMinutes(start);
    if (startMinutes === null) {
      setError('Use o formato HH:MM, por exemplo 13:30.');
      return;
    }
    if (!isSnack) {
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
    onSubmit({
      start: start.trim(),
      end: end.trim(),
      description: description.trim(),
      name: name.trim().replace(/\s+/g, ' '),
      weekdays,
    });
  }

  return (
    <Modal transparent animationType="fade" visible onRequestClose={onCancel}>
      {/* The keyboard pushes the window up from the bottom; the sheet scrolls if it gets tight. */}
      <KeyboardAvoidingView behavior="padding" style={styles.backdrop}>
        <Pressable style={StyleSheet.absoluteFill} onPress={onCancel} accessibilityLabel="Fechar" />
        <View style={[styles.sheet, styles.scrollSheet]} accessibilityViewIsModal>
          <ScrollView keyboardShouldPersistTaps="handled" contentContainerStyle={styles.scrollSheetContent}>
          <Text accessibilityRole="header" style={styles.sheetTitle}>
            {copy.title}
          </Text>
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
              <View style={styles.weekdays}>
                {BLOCK_SUGGESTIONS.map((suggestion) => (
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
              <WeekdayPicker value={weekdays} onChange={setWeekdays} />
            </ModalFields>
          ) : null}
          {isSnack ? (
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
                <TimeField label="Termina" value={end} onChange={setEnd} />
              </View>
            </View>
          )}
          {error ? (
            <Text accessibilityRole="alert" style={styles.error}>
              {error}
            </Text>
          ) : null}
          <ActionButton label="Adicionar" onPress={submit} />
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
  introTitle: {
    color: colors.ink,
    fontSize: 16,
    fontWeight: '700',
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
    fontSize: 14,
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
  itemHeader: {
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'space-between',
    minHeight: 36,
  },
  itemTitle: {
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
