import { useState, type ReactNode } from 'react';
import { Modal, Pressable, StyleSheet, Switch, Text, View } from 'react-native';

import { ExactAlarmCard } from '@/components/exact-alarm-card';
import { TimeField } from '@/components/date-time-field';
import { ActionButton, Card, colors, PageHeader, Screen, TextField } from '@/components/mvp-ui';
import {
  newId,
  sortMeals,
  sortRanges,
  useRoutine,
  type Meal,
  type Routine,
  type SleepPeriod,
  type TimeRange,
} from '@/lib/routine';
import { rangeProblem, tidyTime, toMinutes } from '@/lib/time';

type AddKind = 'nap' | 'snack' | 'focus';

export default function RoutineScreen() {
  const { routine, updateRoutine } = useRoutine();
  const { sleep, meals, focus, muted } = routine;
  const [adding, setAdding] = useState<AddKind | null>(null);
  // Meals whose description field was opened while still empty.
  const [openDescriptions, setOpenDescriptions] = useState<string[]>([]);

  // Saved to SQLite on every change; the "Hoje" screen reads the same routine.
  function field<K extends keyof Routine>(key: K) {
    return (update: (current: Routine[K]) => Routine[K]) =>
      updateRoutine((current) => ({ ...current, [key]: update(current[key]) }));
  }
  const setSleep = field('sleep');
  const setMeals = field('meals');
  const setFocus = field('focus');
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

  function handleAdd(input: { start: string; end: string; description: string }) {
    const values = { ...input, start: tidyTime(input.start), end: tidyTime(input.end) };
    if (adding === 'nap') {
      setSleep((list) => [
        list.find((item) => item.kind === 'night')!,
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
    }
    setAdding(null);
  }

  const naps = sleep.filter((item) => item.kind === 'nap');
  const night = sleep.find((item) => item.kind === 'night');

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

      <Card>
        <SectionHeading
          icon="Z"
          iconStyle={styles.sleepIcon}
          title="Sono"
          subtitle="Uma rotina de descanso possível"
          addLabel="Adicionar cochilo"
          onAdd={() => setAdding('nap')}
        />
        {night ? (
          <PeriodRow
            title="Sono principal"
            startLabel="Dormir"
            endLabel="Acordar"
            period={night}
            allowOvernight
            onChange={(patch) => patchSleep(night.id, patch)}
            onCommit={commitSleep}
          />
        ) : null}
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
      </Card>

      <Card>
        <SectionHeading
          icon="+"
          iconStyle={styles.mealIcon}
          title="Refeições"
          subtitle="Lembretes para fazer uma pausa"
          addLabel="Adicionar lanche"
          onAdd={() => setAdding('snack')}
        />
        {meals.map((meal) => {
          const showDescription =
            meal.description.length > 0 || openDescriptions.includes(meal.id);
          return (
            <View key={meal.id} style={styles.item}>
              <View style={styles.itemHeader}>
                <Text style={styles.itemTitle}>{meal.name}</Text>
                {meal.kind === 'snack' ? (
                  <RemoveButton
                    label={`Remover ${meal.name} das ${meal.time}`}
                    onPress={() => setMeals((list) => list.filter((item) => item.id !== meal.id))}
                  />
                ) : null}
              </View>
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
      </Card>

      <Card>
        <SectionHeading
          icon="25"
          iconStyle={styles.focusIcon}
          title="Período de foco"
          subtitle="Blocos curtos também contam"
          addLabel="Adicionar período de foco"
          onAdd={() => setAdding('focus')}
        />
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
      </Card>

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

      {adding ? (
        <AddModal kind={adding} onCancel={() => setAdding(null)} onSubmit={handleAdd} />
      ) : null}
    </Screen>
  );
}

function SectionHeading({
  icon,
  iconStyle,
  title,
  subtitle,
  addLabel,
  onAdd,
}: {
  icon: string;
  iconStyle: object;
  title: string;
  subtitle: string;
  addLabel: string;
  onAdd: () => void;
}) {
  return (
    <View style={styles.cardHeading}>
      <View style={[styles.iconBox, iconStyle]}>
        <Text style={styles.iconText}>{icon}</Text>
      </View>
      <View style={styles.headingCopy}>
        <Text style={styles.cardTitle}>{title}</Text>
        <Text style={styles.secondaryText}>{subtitle}</Text>
      </View>
      <Pressable
        accessibilityRole="button"
        accessibilityLabel={addLabel}
        hitSlop={4}
        onPress={onAdd}
        style={({ pressed }) => [styles.addButton, pressed ? styles.pressed : null]}>
        <Text style={styles.addButtonText}>+</Text>
      </Pressable>
    </View>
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

function PeriodRow({
  title,
  startLabel,
  endLabel,
  period,
  allowOvernight = false,
  onChange,
  onCommit,
  onRemove,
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
};

/** The window opened by the "+" buttons. */
function AddModal({
  kind,
  onCancel,
  onSubmit,
}: {
  kind: AddKind;
  onCancel: () => void;
  onSubmit: (values: { start: string; end: string; description: string }) => void;
}) {
  const copy = ADD_COPY[kind];
  const [start, setStart] = useState(copy.start);
  const [end, setEnd] = useState(copy.end);
  const [description, setDescription] = useState('');
  const [error, setError] = useState('');
  const isSnack = kind === 'snack';

  function submit() {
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
    onSubmit({ start: start.trim(), end: end.trim(), description: description.trim() });
  }

  return (
    <Modal transparent animationType="fade" visible onRequestClose={onCancel}>
      <View style={styles.backdrop}>
        <Pressable style={StyleSheet.absoluteFill} onPress={onCancel} accessibilityLabel="Fechar" />
        <View style={styles.sheet} accessibilityViewIsModal>
          <Text accessibilityRole="header" style={styles.sheetTitle}>
            {copy.title}
          </Text>
          <Text style={styles.secondaryText}>{copy.hint}</Text>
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
        </View>
      </View>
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
  iconText: {
    color: colors.ink,
    fontSize: 14,
    fontWeight: '800',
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
