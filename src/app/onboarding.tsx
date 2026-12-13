'use no memo';
// Theme colors (☀️ / 🌙) are read while rendering: React Compiler memoization would keep the old ones.

import { Image } from 'expo-image';
import { useEffect, useEffectEvent, useState } from 'react';
import { BackHandler, Pressable, Text, View } from 'react-native';

import { AlarmButton } from '@/components/alarm-button';
import { BackupSection, RestoreOffer } from '@/components/backup-section';
import { ClassroomSuggestion } from '@/components/classroom-ui';
import { TimeField } from '@/components/date-time-field';
import { ActionButton, AppLogo, Card, colors, PageHeader, Screen, TextField, themedStyles } from '@/components/mvp-ui';
import { ScheduleImport } from '@/components/schedule-import';
import { WeekdayPicker } from '@/components/weekday-picker';
import { createAlarm, isAlarmAvailable } from '@/lib/alarm';
import { useBackup } from '@/lib/backup';
import { ensureNotificationPermission, isNotificationsSupported } from '@/lib/notifications';
import { ONBOARDING_STEPS, useOnboarding, type OnboardingStep } from '@/lib/onboarding';
import { MAX_NAME_LENGTH, useProfile } from '@/lib/profile';
import {
  DEFAULT_ROUTINE,
  hasPart,
  newId,
  sortMeals,
  sortWeekdays,
  useRoutine,
  type FocusPeriod,
  type Routine,
  type SleepPeriod,
} from '@/lib/routine';
import { useSchedule } from '@/lib/schedule';
import { SHORT_WEEKDAY_LABELS, WEEKDAYS, type Weekday } from '@/lib/schedule-model';
import { rangeProblem, tidyTime, toMinutes } from '@/lib/time';
import { useThemeMode } from '@/lib/theme';

const STEP_COUNT = ONBOARDING_STEPS.length;

/** Best time of the day to study: the first focus period starts there. */
const FOCUS_PRESETS = [
  { key: 'morning', label: '🌅 Manhã', start: '08:00', end: '10:00' },
  { key: 'afternoon', label: '☀️ Tarde', start: '14:00', end: '16:00' },
  { key: 'evening', label: '🌙 Noite', start: '19:00', end: '21:00' },
] as const;

const COMMITMENT_SUGGESTIONS = ['Trabalho', 'Estágio', 'Academia', 'Curso', 'Terapia'];
const WORK_WEEK: Weekday[] = ['mon', 'tue', 'wed', 'thu', 'fri'];

function daysLabel(days: Weekday[]) {
  if (days.length === 7) return 'todos os dias';
  if (days.join() === WORK_WEEK.join()) return 'seg a sex';
  return days.map((day) => SHORT_WEEKDAY_LABELS[day]).join(', ');
}

/**
 * First-run setup, right after the consent: a few short screens (profile, sleep, classes,
 * routine, reminders). Everything is optional and saved as it goes, so closing the app halfway
 * comes back to the same screen.
 */
export default function OnboardingScreen() {
  // ☀️ / 🌙: drawn again with the other colors.
  useThemeMode();
  const { step, goTo, finish } = useOnboarding();
  const index = ONBOARDING_STEPS.indexOf(step);
  // The timetable reader, opened from the classes screen.
  const [isScanning, setIsScanning] = useState(false);

  const next = () => goTo(ONBOARDING_STEPS[Math.min(index + 1, STEP_COUNT - 1)]);
  const back = () => goTo(ONBOARDING_STEPS[Math.max(index - 1, 0)]);

  // Android back button: the previous screen of the wizard, not out of the app.
  const onHardwareBack = useEffectEvent(() => {
    if (isScanning) {
      setIsScanning(false);
      return true;
    }
    if (index === 0) return false;
    back();
    return true;
  });
  useEffect(() => {
    const subscription = BackHandler.addEventListener('hardwareBackPress', onHardwareBack);
    return () => subscription.remove();
  }, []);

  if (isScanning) {
    return (
      <ScheduleImport
        cancelLabel="Voltar"
        onCancel={() => setIsScanning(false)}
        onSaved={() => {
          setIsScanning(false);
          next();
        }}
      />
    );
  }

  return (
    <Screen>
      {step !== 'welcome' ? <Progress step={step} onBack={back} /> : null}
      {step === 'welcome' ? <WelcomeStep onNext={next} /> : null}
      {step === 'profile' ? <ProfileStep onNext={next} /> : null}
      {step === 'sleep' ? <SleepStep onNext={next} /> : null}
      {step === 'classes' ? <ClassesStep onScan={() => setIsScanning(true)} onNext={next} /> : null}
      {step === 'routine' ? <RoutineStep onNext={next} /> : null}
      {step === 'done' ? <DoneStep onFinish={finish} /> : null}
    </Screen>
  );
}

function Progress({ step, onBack }: { step: OnboardingStep; onBack: () => void }) {
  const number = ONBOARDING_STEPS.indexOf(step) + 1;
  return (
    <View style={styles.progress}>
      <View style={styles.progressTop}>
        <Pressable accessibilityRole="button" hitSlop={12} onPress={onBack} style={styles.backButton}>
          <Text style={styles.backText}>← Voltar</Text>
        </Pressable>
        <Text style={styles.progressText}>
          {number} de {STEP_COUNT}
        </Text>
      </View>
      <View
        style={styles.progressTrack}
        accessibilityRole="progressbar"
        accessibilityValue={{ min: 1, max: STEP_COUNT, now: number }}>
        <View style={[styles.progressFill, { width: `${(number / STEP_COUNT) * 100}%` }]} />
      </View>
    </View>
  );
}

function SkipButton({ onPress, label = 'Pular por agora' }: { onPress: () => void; label?: string }) {
  return <ActionButton label={label} variant="quiet" onPress={onPress} />;
}

// ---------- 1. Boas-vindas ----------

const PROMISES = [
  { icon: '📚', text: 'Aulas, atividades e prazos num lugar só.' },
  { icon: '🌙', text: 'Sua rotina com lembretes na hora certa.' },
  { icon: '⏳', text: 'Um plano de foco pelo que vence primeiro.' },
];

function WelcomeStep({ onNext }: { onNext: () => void }) {
  const { firstName } = useProfile();
  return (
    <>
      <View style={styles.welcomeLogo}>
        <AppLogo size={88} />
      </View>
      <PageHeader
        showLogo={false}
        eyebrow="BEM-VINDO(A)"
        title={firstName ? `Oi, ${firstName}!` : 'Oi!'}
        subtitle="Vamos deixar o Atente com a sua cara. Leva uns 3 minutos, dá para pular qualquer parte e mudar tudo depois."
      />
      <Card>
        {PROMISES.map((item) => (
          <View key={item.text} style={styles.promiseRow}>
            <Text style={styles.promiseIcon}>{item.icon}</Text>
            <Text style={styles.bodyInk}>{item.text}</Text>
          </View>
        ))}
      </Card>
      <ActionButton label="Começar" onPress={onNext} />
      <RestoreOffer />
    </>
  );
}

// ---------- 2. Sobre você ----------

function ProfileStep({ onNext }: { onNext: () => void }) {
  const { displayName, photo, setDisplayName, pickPhoto } = useProfile();
  const [name, setName] = useState(displayName);
  const [error, setError] = useState('');
  const [isBusy, setIsBusy] = useState(false);

  async function choosePhoto() {
    setError('');
    try {
      await pickPhoto();
    } catch (e) {
      setError(e instanceof Error && e.message ? e.message : 'Não foi possível usar essa foto.');
    }
  }

  async function save() {
    setIsBusy(true);
    try {
      if (name.trim() !== displayName) await setDisplayName(name);
      onNext();
    } catch (e) {
      console.error('[onboarding] failed to save the name', e);
      setError('Não foi possível salvar agora. Tente de novo.');
      setIsBusy(false);
    }
  }

  return (
    <>
      <PageHeader showLogo={false} eyebrow="SOBRE VOCÊ" title="Como quer ser chamado(a)?" />
      <Card>
        <View style={styles.photoRow}>
          {photo ? (
            <Image source={{ uri: photo }} style={styles.photo} contentFit="cover" />
          ) : (
            <View style={[styles.photo, styles.photoEmpty]}>
              <Text style={styles.photoEmptyText}>🙂</Text>
            </View>
          )}
          <Pressable
            accessibilityRole="button"
            onPress={choosePhoto}
            style={({ pressed }) => [styles.smallButton, pressed ? styles.pressed : null]}>
            <Text style={styles.smallButtonText}>{photo ? 'Trocar foto' : 'Escolher foto'}</Text>
          </Pressable>
        </View>
        <TextField
          label="Nome ou apelido"
          placeholder="Ex.: Ju"
          value={name}
          maxLength={MAX_NAME_LENGTH}
          onChangeText={setName}
          autoCapitalize="words"
        />
        <Text style={styles.helper}>É o nome da saudação na tela Hoje.</Text>
      </Card>
      {error ? (
        <Text accessibilityRole="alert" style={styles.error}>
          {error}
        </Text>
      ) : null}
      <ActionButton label={isBusy ? 'Salvando…' : 'Continuar'} disabled={isBusy} onPress={save} />
      <SkipButton onPress={onNext} />
    </>
  );
}

// ---------- 3. Sono ----------

function SleepStep({ onNext }: { onNext: () => void }) {
  const { routine, updateRoutine } = useRoutine();
  const night = routine.sleep.find((item) => item.kind === 'night') ?? DEFAULT_ROUTINE.sleep[0];
  const problem = rangeProblem(night.start, night.end, { allowOvernight: true });

  function patchNight(patch: Partial<SleepPeriod>) {
    updateRoutine((current) => {
      const existing = current.sleep.find((item) => item.kind === 'night');
      const sleep = existing
        ? current.sleep.map((item) => (item.kind === 'night' ? { ...item, ...patch } : item))
        : [{ ...DEFAULT_ROUTINE.sleep[0], ...patch }, ...current.sleep];
      return { ...current, sleep, removed: current.removed.filter((part) => part !== 'sleep') };
    });
  }

  return (
    <>
      <PageHeader
        showLogo={false}
        eyebrow="SONO"
        title="Que horas você costuma dormir e acordar?"
        subtitle="O Atente não marca nada em cima do seu sono e avisa quando está chegando a hora de deitar."
      />
      <Card>
        <View style={styles.timeRow}>
          <View style={styles.timeField}>
            <TimeField label="🌙 Dormir" value={night.start} onChange={(start) => patchNight({ start })} />
          </View>
          <View style={styles.timeField}>
            <TimeField label="☀️ Acordar" value={night.end} onChange={(end) => patchNight({ end })} />
          </View>
        </View>
        {problem ? (
          <Text accessibilityRole="alert" style={styles.error}>
            {problem}
          </Text>
        ) : (
          <AlarmButton
            time={tidyTime(night.end)}
            label="Acordar"
            weekdays={[...WEEKDAYS]}
            hint="Cria um alarme no Relógio do celular, todos os dias."
            saved={night.alarm}
            onSavedChange={(alarm) => patchNight({ alarm })}
          />
        )}
      </Card>
      <ActionButton label="Continuar" disabled={Boolean(problem)} onPress={onNext} />
      <SkipButton onPress={onNext} />
    </>
  );
}

// ---------- 4. Aulas ----------

function ClassesStep({ onScan, onNext }: { onScan: () => void; onNext: () => void }) {
  const { events } = useSchedule();
  const weekly = events.filter((event) => !event.date).length;
  return (
    <>
      <PageHeader
        showLogo={false}
        eyebrow="AULAS"
        title="Vamos trazer sua grade?"
        subtitle="Com as aulas no app, a tela Hoje mostra seu dia certinho e os lembretes chegam antes de cada aula."
      />
      {weekly ? (
        <Card style={styles.doneCard}>
          <Text style={styles.bodyInk}>
            ✓ {weekly} {weekly === 1 ? 'aula semanal salva' : 'aulas semanais salvas'}.
          </Text>
        </Card>
      ) : null}
      <ClassroomSuggestion />
      <OptionButton
        icon="📷"
        title={weekly ? 'Enviar outra grade' : 'Enviar um print da grade'}
        text="Print, foto ou PDF. A leitura acontece no celular e você revisa tudo antes de salvar."
        onPress={onScan}
      />
      <OptionButton
        icon="✍️"
        title={weekly ? 'Continuar' : 'Adicionar à mão depois'}
        text={weekly ? 'Dá para ajustar as aulas na aba Agenda.' : 'Na aba Agenda, quando quiser.'}
        onPress={onNext}
      />
    </>
  );
}

function OptionButton({
  icon,
  title,
  text,
  onPress,
}: {
  icon: string;
  title: string;
  text: string;
  onPress: () => void;
}) {
  return (
    <Pressable
      accessibilityRole="button"
      accessibilityLabel={`${title}. ${text}`}
      onPress={onPress}
      style={({ pressed }) => [styles.option, pressed ? styles.pressed : null]}>
      <Text style={styles.optionIcon}>{icon}</Text>
      <View style={styles.flexOne}>
        <Text style={styles.optionTitle}>{title}</Text>
        <Text style={styles.helper}>{text}</Text>
      </View>
      <Text style={styles.optionChevron}>›</Text>
    </Pressable>
  );
}

// ---------- 5. Refeições, foco e compromissos ----------

function RoutineStep({ onNext }: { onNext: () => void }) {
  const { routine, updateRoutine } = useRoutine();
  const [draftName, setDraftName] = useState<string | null>(null);
  const firstFocus = routine.focus[0];
  const focusProblem = firstFocus ? rangeProblem(firstFocus.start, firstFocus.end) : null;

  function setMealTime(id: string, time: string) {
    updateRoutine((current) => ({
      ...current,
      meals: current.meals.map((meal) => (meal.id === id ? { ...meal, time } : meal)),
    }));
  }

  function patchFocus(patch: Partial<FocusPeriod>) {
    updateRoutine((current) => {
      const [first, ...rest] = current.focus;
      const focus = first
        ? [{ ...first, ...patch }, ...rest]
        : [{ ...DEFAULT_ROUTINE.focus[0], id: newId('focus'), ...patch }];
      return { ...current, focus, removed: current.removed.filter((part) => part !== 'focus') };
    });
  }

  function removeCustom(id: string) {
    updateRoutine((current) => ({ ...current, custom: current.custom.filter((item) => item.id !== id) }));
  }

  return (
    <>
      <PageHeader
        showLogo={false}
        eyebrow="SUA ROTINA"
        title="Refeições, foco e compromissos"
        subtitle="Já deixamos horários sugeridos: ajuste só o que for diferente para você."
      />

      {hasPart(routine, 'meals') && routine.meals.length ? (
        <Card>
          <Text style={styles.cardTitle}>🍽️ Refeições</Text>
          {sortMeals(routine.meals).map((meal) => (
            <TimeField
              key={meal.id}
              label={meal.name || 'Refeição'}
              value={meal.time}
              onChange={(time) => setMealTime(meal.id, time)}
            />
          ))}
        </Card>
      ) : null}

      <Card>
        <Text style={styles.cardTitle}>⏳ Período de foco</Text>
        <Text style={styles.helper}>Qual é a melhor hora do dia para você estudar?</Text>
        <View style={styles.chips}>
          {FOCUS_PRESETS.map((preset) => {
            const selected = firstFocus?.start === preset.start && firstFocus?.end === preset.end;
            return (
              <Pressable
                key={preset.key}
                accessibilityRole="radio"
                accessibilityState={{ checked: selected }}
                onPress={() => patchFocus({ start: preset.start, end: preset.end })}
                style={({ pressed }) => [
                  styles.chip,
                  selected ? styles.chipSelected : null,
                  pressed ? styles.pressed : null,
                ]}>
                <Text style={[styles.chipText, selected ? styles.chipTextSelected : null]}>{preset.label}</Text>
              </Pressable>
            );
          })}
        </View>
        {firstFocus ? (
          <>
            <View style={styles.timeRow}>
              <View style={styles.timeField}>
                <TimeField label="Começa" value={firstFocus.start} onChange={(start) => patchFocus({ start })} />
              </View>
              <View style={styles.timeField}>
                <TimeField label="Termina" value={firstFocus.end} onChange={(end) => patchFocus({ end })} />
              </View>
            </View>
            {focusProblem ? (
              <Text accessibilityRole="alert" style={styles.error}>
                {focusProblem}
              </Text>
            ) : null}
          </>
        ) : null}
      </Card>

      <Card>
        <Text style={styles.cardTitle}>📌 Outros compromissos</Text>
        <Text style={styles.helper}>Algo fixo na sua semana? Toque para adicionar.</Text>
        {routine.custom.map((item) => (
          <View key={item.id} style={styles.addedRow}>
            <Text style={[styles.bodyInk, styles.flexOne]} numberOfLines={1}>
              {item.emoji ? `${item.emoji} ` : ''}
              {item.name} · {item.end ? `${item.start}–${item.end}` : item.start} · {daysLabel(item.weekdays)}
            </Text>
            <Pressable
              accessibilityRole="button"
              accessibilityLabel={`Tirar ${item.name}`}
              hitSlop={8}
              onPress={() => removeCustom(item.id)}
              style={styles.removeButton}>
              <Text style={styles.removeText}>✕</Text>
            </Pressable>
          </View>
        ))}
        {draftName === null ? (
          <View style={styles.chips}>
            {[...COMMITMENT_SUGGESTIONS, 'Outro…'].map((suggestion) => (
              <Pressable
                key={suggestion}
                accessibilityRole="button"
                accessibilityLabel={suggestion === 'Outro…' ? 'Adicionar outro compromisso' : `Adicionar ${suggestion}`}
                onPress={() => setDraftName(suggestion === 'Outro…' ? '' : suggestion)}
                style={({ pressed }) => [styles.chip, pressed ? styles.pressed : null]}>
                <Text style={styles.chipText}>
                  {suggestion === 'Outro…' ? '＋ Outro' : `＋ ${suggestion}`}
                </Text>
              </Pressable>
            ))}
          </View>
        ) : (
          <CommitmentForm
            initialName={draftName}
            onCancel={() => setDraftName(null)}
            onAdd={(item) => {
              updateRoutine((current) => ({ ...current, custom: [...current.custom, item] }));
              setDraftName(null);
            }}
          />
        )}
      </Card>

      <ActionButton label="Continuar" onPress={onNext} />
      <SkipButton onPress={onNext} />
    </>
  );
}

function CommitmentForm({
  initialName,
  onCancel,
  onAdd,
}: {
  initialName: string;
  onCancel: () => void;
  onAdd: (item: Routine['custom'][number]) => void;
}) {
  const [name, setName] = useState(initialName);
  const [weekdays, setWeekdays] = useState<Weekday[]>(WORK_WEEK);
  const [start, setStart] = useState('09:00');
  const [end, setEnd] = useState('');
  const [withAlarm, setWithAlarm] = useState(false);
  const [error, setError] = useState('');

  function submit() {
    const trimmed = name.trim().replace(/\s+/g, ' ');
    if (!trimmed) return setError('Dê um nome, por exemplo “Trabalho”.');
    if (!weekdays.length) return setError('Escolha pelo menos um dia da semana.');
    if (toMinutes(start) === null) return setError('Use o formato HH:MM, por exemplo 09:00.');
    if (end.trim()) {
      const problem = rangeProblem(start, end);
      if (problem) return setError(problem);
    }
    const time = tidyTime(start);
    const days = sortWeekdays(weekdays);
    // The alarm is remembered only if the Clock app took it.
    const alarm = withAlarm && !createAlarm(time, trimmed, days) ? { time, days } : undefined;
    onAdd({
      id: newId('custom'),
      name: trimmed,
      weekdays: days,
      start: time,
      end: end.trim() ? tidyTime(end) : '',
      ...(alarm ? { alarm } : null),
    });
  }

  return (
    <View style={styles.form}>
      <TextField label="Nome" placeholder="Ex.: Trabalho" value={name} maxLength={40} onChangeText={setName} />
      <Text style={styles.fieldLabel}>Dias da semana</Text>
      <WeekdayPicker value={weekdays} onChange={setWeekdays} />
      <View style={styles.timeRow}>
        <View style={styles.timeField}>
          <TimeField label="Começa" value={start} onChange={setStart} />
        </View>
        <View style={styles.timeField}>
          <TimeField label="Termina (opcional)" placeholder="Sem fim" value={end} onChange={setEnd} clearable />
        </View>
      </View>
      {isAlarmAvailable ? (
        <Pressable
          accessibilityRole="checkbox"
          accessibilityState={{ checked: withAlarm }}
          onPress={() => setWithAlarm((value) => !value)}
          style={({ pressed }) => [styles.checkRow, pressed ? styles.pressed : null]}>
          <View style={[styles.checkbox, withAlarm ? styles.checkboxOn : null]}>
            {withAlarm ? <Text style={styles.checkboxMark}>✓</Text> : null}
          </View>
          <Text style={[styles.bodyInk, styles.flexOne]}>⏰ Adicionar despertador nos dias escolhidos</Text>
        </Pressable>
      ) : null}
      {error ? (
        <Text accessibilityRole="alert" style={styles.error}>
          {error}
        </Text>
      ) : null}
      <View style={styles.formActions}>
        <View style={styles.flexOne}>
          <ActionButton label="Cancelar" variant="secondary" onPress={onCancel} />
        </View>
        <View style={styles.flexOne}>
          <ActionButton label="Adicionar" onPress={submit} />
        </View>
      </View>
    </View>
  );
}

// ---------- 6. Lembretes e pronto ----------

function DoneStep({ onFinish }: { onFinish: () => void }) {
  const { routine } = useRoutine();
  const { events } = useSchedule();
  const backup = useBackup();
  const [permission, setPermission] = useState<'idle' | 'asking' | 'granted' | 'denied'>('idle');
  const night = routine.sleep.find((item) => item.kind === 'night');
  const weekly = events.filter((event) => !event.date).length;
  const focus = routine.focus[0];

  async function askPermission() {
    setPermission('asking');
    try {
      setPermission((await ensureNotificationPermission()) ? 'granted' : 'denied');
    } catch (e) {
      console.error('[onboarding] notification permission failed', e);
      setPermission('denied');
    }
  }

  const summary = [
    night ? { icon: '🌙', text: `Sono das ${night.start} às ${night.end}` } : null,
    { icon: '📚', text: weekly ? `${weekly} ${weekly === 1 ? 'aula' : 'aulas'} na semana` : 'Aulas: adicione na Agenda quando quiser' },
    hasPart(routine, 'meals') && routine.meals.length
      ? { icon: '🍽️', text: `${routine.meals.length} ${routine.meals.length === 1 ? 'refeição' : 'refeições'} por dia` }
      : null,
    focus ? { icon: '⏳', text: `Foco das ${focus.start} às ${focus.end}` } : null,
    routine.custom.length
      ? { icon: '📌', text: routine.custom.map((item) => item.name).join(', ') }
      : null,
  ].filter((item) => item !== null);

  return (
    <>
      <PageHeader
        showLogo={false}
        eyebrow="QUASE LÁ"
        title="Sua semana está pronta"
        subtitle="Tudo pode ser mudado depois nas abas Rotina e Agenda."
      />

      <Card>
        {summary.map((item) => (
          <View key={item.text} style={styles.promiseRow}>
            <Text style={styles.promiseIcon}>{item.icon}</Text>
            <Text style={styles.bodyInk}>{item.text}</Text>
          </View>
        ))}
      </Card>

      {isNotificationsSupported ? (
        <Card>
          <Text style={styles.cardTitle}>🔔 Lembretes</Text>
          <Text style={styles.helper}>
            Para avisar antes das aulas, quando um prazo está chegando e na hora de começar o foco,
            o Atente precisa da permissão de notificações.
          </Text>
          {permission === 'granted' ? (
            <Text style={styles.ok}>✓ Lembretes ativados.</Text>
          ) : permission === 'denied' ? (
            <Text style={styles.helper}>
              Sem permissão por enquanto. Dá para ativar depois nas configurações do celular.
            </Text>
          ) : (
            <ActionButton
              label={permission === 'asking' ? 'Aguardando…' : 'Ativar lembretes'}
              variant="secondary"
              disabled={permission === 'asking'}
              onPress={askPermission}
            />
          )}
        </Card>
      ) : null}

      {backup.canUse ? (
        <Card>
          <Text style={styles.cardTitle}>☁️ Backup no Google Drive</Text>
          <BackupSection />
        </Card>
      ) : null}

      <ActionButton label="Ver meu dia" onPress={onFinish} />
    </>
  );
}

const styles = themedStyles(() => ({
  flexOne: {
    flex: 1,
  },
  progress: {
    gap: 8,
  },
  progressTop: {
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'space-between',
  },
  backButton: {
    paddingVertical: 4,
  },
  backText: {
    color: colors.primary,
    fontSize: 15,
    fontWeight: '700',
  },
  progressText: {
    color: colors.muted,
    fontSize: 13,
    fontWeight: '600',
  },
  progressTrack: {
    height: 6,
    borderRadius: 3,
    backgroundColor: colors.border,
    overflow: 'hidden',
  },
  progressFill: {
    height: 6,
    borderRadius: 3,
    backgroundColor: colors.primary,
  },
  welcomeLogo: {
    alignItems: 'center',
    marginTop: 24,
  },
  promiseRow: {
    flexDirection: 'row',
    alignItems: 'flex-start',
    gap: 12,
  },
  promiseIcon: {
    fontSize: 20,
  },
  bodyInk: {
    flex: 1,
    color: colors.ink,
    fontSize: 15,
    lineHeight: 22,
  },
  cardTitle: {
    color: colors.ink,
    fontSize: 17,
    fontWeight: '700',
  },
  fieldLabel: {
    color: colors.ink,
    fontSize: 15,
    fontWeight: '600',
  },
  helper: {
    color: colors.muted,
    fontSize: 14,
    lineHeight: 20,
  },
  error: {
    color: colors.danger,
    fontSize: 14,
    lineHeight: 20,
  },
  ok: {
    color: colors.success,
    fontSize: 15,
    fontWeight: '700',
  },
  photoRow: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 16,
  },
  photo: {
    width: 72,
    height: 72,
    borderRadius: 36,
  },
  photoEmpty: {
    alignItems: 'center',
    justifyContent: 'center',
    backgroundColor: colors.primarySoft,
  },
  photoEmptyText: {
    fontSize: 34,
  },
  smallButton: {
    minHeight: 40,
    justifyContent: 'center',
    paddingHorizontal: 14,
    borderRadius: 12,
    borderWidth: 1,
    borderColor: colors.border,
    backgroundColor: colors.surface,
  },
  smallButtonText: {
    color: colors.ink,
    fontSize: 14,
    fontWeight: '700',
  },
  timeRow: {
    flexDirection: 'row',
    gap: 12,
  },
  timeField: {
    flex: 1,
  },
  doneCard: {
    backgroundColor: colors.yellow,
    borderColor: colors.mint,
  },
  option: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 14,
    padding: 18,
    borderRadius: 20,
    borderWidth: 1,
    borderColor: colors.border,
    backgroundColor: colors.surface,
  },
  optionIcon: {
    fontSize: 28,
  },
  optionTitle: {
    color: colors.ink,
    fontSize: 16,
    fontWeight: '700',
  },
  optionChevron: {
    color: colors.primary,
    fontSize: 28,
    fontWeight: '700',
  },
  chips: {
    flexDirection: 'row',
    flexWrap: 'wrap',
    gap: 8,
  },
  chip: {
    minHeight: 38,
    justifyContent: 'center',
    paddingHorizontal: 14,
    borderRadius: 19,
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
    fontSize: 14,
    fontWeight: '700',
  },
  chipTextSelected: {
    color: colors.surface,
  },
  addedRow: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 10,
    paddingVertical: 8,
    paddingHorizontal: 12,
    borderRadius: 12,
    backgroundColor: colors.primarySoft,
  },
  removeButton: {
    width: 32,
    height: 32,
    borderRadius: 16,
    alignItems: 'center',
    justifyContent: 'center',
    backgroundColor: colors.surface,
  },
  removeText: {
    color: colors.muted,
    fontSize: 14,
    fontWeight: '700',
  },
  form: {
    gap: 12,
    padding: 14,
    borderRadius: 16,
    borderWidth: 1,
    borderColor: colors.border,
    backgroundColor: colors.background,
  },
  formActions: {
    flexDirection: 'row',
    gap: 10,
  },
  checkRow: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 12,
  },
  checkbox: {
    width: 24,
    height: 24,
    borderRadius: 6,
    borderWidth: 2,
    borderColor: colors.primary,
    alignItems: 'center',
    justifyContent: 'center',
    backgroundColor: colors.surface,
  },
  checkboxOn: {
    backgroundColor: colors.primary,
  },
  checkboxMark: {
    color: colors.surface,
    fontSize: 14,
    fontWeight: '700',
  },
  pressed: {
    opacity: 0.7,
  },
}));
