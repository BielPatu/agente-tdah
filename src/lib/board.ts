// "Meu board": KPIs for the student's own behavioral self-analysis, computed only from what
// the app recorded on the device. Pure TypeScript, so it can be tested in Node.

import type { Activity } from './activities';
import type { BehaviorEvent, DayItemRecord } from './behavior';
import { addDays, fromISODate, toISODate } from './dates';
import { deadlineOf, sleepIntervals } from './focus-time';
import { hasPart, PART_ITEM_KINDS, type Routine } from './routine';
import { SHORT_WEEKDAY_LABELS, todayWeekday, type ClassEvent, type Weekday } from './schedule-model';
import { buildTodayItems } from './today';

const DAY = 24 * 60;
/** Below this many samples a rate isn't shown as an insight: too little to mean anything. */
const MIN_SAMPLES = 3;

export type Ratio = { done: number; total: number; pct: number | null };
export type Insight = { tone: 'good' | 'warning' | 'info'; text: string };

export type Board = {
  periodDays: number;
  /** False until the app has recorded at least one marked item or delivery. */
  hasHistory: boolean;
  /** Share of the planned items (already over) that were checked off. */
  adherence: Ratio;
  activeDays: number;
  streak: number;
  deliveries: {
    completed: number;
    onTime: Ratio;
    /** Average hours delivered before the deadline (on-time ones). */
    avgLeadHours: number | null;
    late: number;
    overdueNow: number;
    postponed: number;
    avgPostponeHours: number | null;
    lateNight: number;
  };
  focus: {
    ratio: Ratio;
    skipped: number;
    minutesDone: number;
    planChanges: number;
    /** Last 7 days, oldest first. */
    perDay: { day: string; label: string; minutes: number }[];
    bestWeekday: Weekday | null;
  };
  classes: Ratio & { skipped: number };
  /** Each item added with "Adicionar à rotina" (Academia, Terapia…): how often it happened. */
  custom: { id: string; name: string; emoji?: string; ratio: Ratio; skipped: number }[];
  meals: { kind: 'breakfast' | 'lunch' | 'dinner'; label: string; ratio: Ratio; skipped: number }[];
  rest: {
    /** Nights the student said they slept as planned (checked off) vs nights already over. */
    sleep: Ratio & { skipped: number };
    napsDone: number;
    napsPlanned: number;
    sleepMinutesPerNight: number;
  };
  /** Planned minutes over the next 7 days (current routine and agenda). */
  week: {
    sleep: number;
    classes: number;
    /** All items added with "Adicionar à rotina" together. */
    custom: number;
    /** The same, item by item (Academia, Terapia…), in the routine's order. */
    customItems: { id: string; name: string; emoji?: string; minutes: number }[];
    meals: number;
    focus: number;
    free: number;
  };
  insights: Insight[];
};

export type BoardInput = {
  items: DayItemRecord[];
  events: BehaviorEvent[];
  activities: Activity[];
  schedule: ClassEvent[];
  routine: Routine;
  now: Date;
  periodDays: number;
};

const MEALS = [
  { kind: 'breakfast', label: 'Café da manhã', inSentence: 'o café da manhã' },
  { kind: 'lunch', label: 'Almoço', inSentence: 'o almoço' },
  { kind: 'dinner', label: 'Jantar', inSentence: 'o jantar' },
] as const;

const WEEKDAY_NAMES: Record<Weekday, string> = {
  mon: 'segunda',
  tue: 'terça',
  wed: 'quarta',
  thu: 'quinta',
  fri: 'sexta',
  sat: 'sábado',
  sun: 'domingo',
};
function ratio(done: number, total: number): Ratio {
  return { done, total, pct: total ? done / total : null };
}

function average(values: number[]) {
  return values.length ? values.reduce((a, b) => a + b, 0) / values.length : null;
}

export function formatHours(minutes: number) {
  const rounded = Math.round(minutes / 5) * 5;
  const h = Math.floor(rounded / 60);
  const m = rounded % 60;
  if (!h) return `${m} min`;
  return m ? `${h}h${String(m).padStart(2, '0')}` : `${h}h`;
}

const percent = (value: number) => `${Math.round(value * 100)}%`;

/** Planned minutes per category over the next 7 days. Each minute counts once (priority order). */
function plannedWeek(schedule: ClassEvent[], routine: Routine, now: Date) {
  const totals = { sleep: 0, classes: 0, custom: 0, meals: 0, focus: 0, free: 0 };
  const own = routine.custom ?? [];
  const ownCode = new Map(own.map((item, index) => [`custom-${item.id}`, 10 + index]));
  const ownMinutes = own.map(() => 0);
  for (let offset = 0; offset < 7; offset += 1) {
    const day = addDays(now, offset);
    // 0 free, 1 sleep, 2 class/commitment, 3 meal, 4 focus, 10+ each item added with
    // "Adicionar à rotina"
    const minutes = new Uint16Array(DAY);
    const paint = (start: number, end: number, code: number) => {
      for (let m = Math.max(0, start); m < Math.min(DAY, end); m += 1) if (!minutes[m]) minutes[m] = code;
    };
    for (const [a, b] of sleepIntervals(routine)) paint(a, b, 1);
    const items = buildTodayItems(schedule, routine, todayWeekday(day), toISODate(day));
    for (const item of items) if (item.kind === 'nap') paint(item.start, item.end, 1);
    for (const item of items) {
      if (item.kind === 'class' || item.kind === 'event' || item.kind === 'block') {
        paint(item.start, item.end, ownCode.get(item.id) ?? 2);
      }
    }
    for (const item of items) if (item.kind === 'meal') paint(item.start, item.end, 3);
    for (const item of items) if (item.kind === 'focus') paint(item.start, item.end, 4);
    for (const code of minutes) {
      if (code === 1) totals.sleep += 1;
      else if (code === 2) totals.classes += 1;
      else if (code === 3) totals.meals += 1;
      else if (code === 4) totals.focus += 1;
      else if (code >= 10) {
        totals.custom += 1;
        ownMinutes[code - 10] += 1;
      } else totals.free += 1;
    }
  }
  return {
    ...totals,
    customItems: own.map((item, index) => ({
      id: item.id,
      name: item.name,
      emoji: item.emoji,
      minutes: ownMinutes[index],
    })),
  };
}

function sleepPerNight(routine: Routine) {
  const night = routine.sleep.find((s) => s.kind === 'night');
  if (!night) return 0;
  return sleepIntervals({ ...routine, sleep: [night] }).reduce((total, [a, b]) => total + b - a, 0);
}

export function computeBoard({ items: allItems, events, activities, schedule, routine, now, periodDays }: BoardInput): Board {
  // Sections the student removed from the routine leave the board, history included.
  const removedKinds = new Set(routine.removed.flatMap((part) => PART_ITEM_KINDS[part]));
  // Items of their own ("Adicionar à rotina") that were removed leave too, history included.
  const customIds = new Set((routine.custom ?? []).map((item) => `custom-${item.id}`));
  const items = allItems.filter(
    (item) =>
      !removedKinds.has(item.kind) && (!item.itemId.startsWith('custom-') || customIds.has(item.itemId)),
  );
  const today = toISODate(now);
  const nowMinutes = now.getHours() * 60 + now.getMinutes();
  const periodStart = toISODate(addDays(now, -(periodDays - 1)));
  const inPeriod = items.filter((item) => item.day >= periodStart && item.day <= today);
  // Only what's already over (or already marked) can be judged.
  const resolved = inPeriod.filter(
    (item) => item.day < today || item.end <= nowMinutes || item.status !== 'pending',
  );
  const periodEvents = events.filter((event) => event.at.slice(0, 10) >= periodStart);

  const countBy = (list: DayItemRecord[]) => ({
    done: list.filter((i) => i.status === 'done').length,
    skipped: list.filter((i) => i.status === 'skipped').length,
    total: list.length,
  });

  // ---------- routine adherence ----------
  const all = countBy(resolved);
  const adherence = ratio(all.done, all.total);

  const activeDays = new Set(inPeriod.filter((i) => i.status !== 'pending').map((i) => i.day)).size;
  const doneDays = new Set(items.filter((i) => i.status === 'done').map((i) => i.day));
  let streak = 0;
  for (let day = doneDays.has(today) ? now : addDays(now, -1); doneDays.has(toISODate(day)); day = addDays(day, -1)) {
    streak += 1;
  }

  // ---------- deliveries ----------
  const lastCompletion = new Map<string, BehaviorEvent>();
  for (const event of periodEvents) {
    if (!event.ref) continue;
    if (event.type === 'activity_completed') lastCompletion.set(event.ref, event);
    if (event.type === 'activity_reopened') lastCompletion.delete(event.ref);
  }
  const completions = [...lastCompletion.values()].map((event) => ({
    deadline: new Date(String(event.data.deadline)),
    completedAt: new Date(String(event.data.completedAt ?? event.at)),
  }));
  const onTimeList = completions.filter((c) => c.completedAt <= c.deadline);
  const postponements = periodEvents
    .filter((e) => e.type === 'deadline_changed')
    .map((e) => (new Date(String(e.data.to)).getTime() - new Date(String(e.data.from)).getTime()) / 3_600_000)
    .filter((hours) => hours > 0);
  const lateNight = completions.filter((c) => c.completedAt.getHours() >= 23 || c.completedAt.getHours() < 5).length;
  const deliveries = {
    completed: completions.length,
    onTime: ratio(onTimeList.length, completions.length),
    avgLeadHours: average(onTimeList.map((c) => (c.deadline.getTime() - c.completedAt.getTime()) / 3_600_000)),
    late: completions.length - onTimeList.length,
    overdueNow: activities.filter((a) => !a.completed && deadlineOf(a) < now).length,
    postponed: postponements.length,
    avgPostponeHours: average(postponements),
    lateNight,
  };

  // ---------- focus ----------
  const focusItems = resolved.filter((i) => i.kind === 'focus');
  const focusCount = countBy(focusItems);
  const focusDone = focusItems.filter((i) => i.status === 'done');
  const perDay = Array.from({ length: 7 }, (_, index) => {
    const date = addDays(now, index - 6);
    const iso = toISODate(date);
    return {
      day: iso,
      label: SHORT_WEEKDAY_LABELS[todayWeekday(date)],
      minutes: focusDone.filter((i) => i.day === iso).reduce((t, i) => t + (i.end - i.start), 0),
    };
  });
  const byWeekday = new Map<Weekday, number>();
  for (const item of focusDone) {
    const weekday = todayWeekday(fromISODate(item.day));
    byWeekday.set(weekday, (byWeekday.get(weekday) ?? 0) + item.end - item.start);
  }
  const bestWeekday =
    focusDone.length >= MIN_SAMPLES
      ? ([...byWeekday.entries()].sort((a, b) => b[1] - a[1])[0]?.[0] ?? null)
      : null;
  const planChangeDays = new Set(
    periodEvents.filter((e) => e.type === 'focus_plan_changed').map((e) => e.at.slice(0, 10)),
  );
  const focus = {
    ratio: ratio(focusCount.done, focusCount.total),
    skipped: focusCount.skipped,
    minutesDone: focusDone.reduce((t, i) => t + (i.end - i.start), 0),
    planChanges: planChangeDays.size,
    perDay,
    bestWeekday,
  };

  // ---------- classes, meals, rest ----------
  const classCount = countBy(resolved.filter((i) => i.kind === 'class' || i.kind === 'event'));
  const meals = MEALS.map((meal) => {
    const count = countBy(resolved.filter((i) => i.kind === 'meal' && i.sub === meal.kind));
    return { kind: meal.kind, label: meal.label, ratio: ratio(count.done, count.total), skipped: count.skipped };
  });
  const custom = (routine.custom ?? []).map((own) => {
    const count = countBy(resolved.filter((i) => i.itemId === `custom-${own.id}`));
    return {
      id: own.id,
      name: own.name,
      emoji: own.emoji,
      ratio: ratio(count.done, count.total),
      skipped: count.skipped,
    };
  });
  const naps = countBy(resolved.filter((i) => i.kind === 'nap'));
  const nights = countBy(resolved.filter((i) => i.kind === 'sleep'));
  const rest = {
    sleep: { ...ratio(nights.done, nights.total), skipped: nights.skipped },
    napsDone: naps.done,
    napsPlanned: naps.total,
    sleepMinutesPerNight: sleepPerNight(routine),
  };

  const week = plannedWeek(schedule, routine, now);

  // ---------- insights ----------
  const insights: Insight[] = [];
  const worstMeal = meals
    .map((meal, index) => ({ meal, info: MEALS[index] }))
    .filter(({ meal }) => meal.ratio.total >= MIN_SAMPLES && meal.skipped / meal.ratio.total >= 0.3)
    .sort((a, b) => b.meal.skipped / b.meal.ratio.total - a.meal.skipped / a.meal.ratio.total)[0];
  if (worstMeal) {
    insights.push({
      tone: 'warning',
      text: `Você pulou ${worstMeal.info.inSentence} em ${worstMeal.meal.skipped} de ${worstMeal.meal.ratio.total} dias. Comer na hora ajuda a manter energia e foco.`,
    });
  }
  const worstCustom = custom
    .filter((own) => own.ratio.total >= MIN_SAMPLES && own.skipped / own.ratio.total >= 0.3)
    .sort((a, b) => b.skipped / b.ratio.total - a.skipped / a.ratio.total)[0];
  if (worstCustom) {
    insights.push({
      tone: 'info',
      text: `“${worstCustom.name}” ficou de fora em ${worstCustom.skipped} de ${worstCustom.ratio.total} dias. Vale ver se o horário ainda combina com você.`,
    });
  }
  if (rest.sleep.total >= MIN_SAMPLES && rest.sleep.pct !== null && rest.sleep.pct < 0.6) {
    insights.push({
      tone: 'warning',
      text: `Você dormiu como planejado em ${rest.sleep.done} de ${rest.sleep.total} noites. Sono curto pesa na atenção do dia seguinte.`,
    });
  }
  if (focus.ratio.total >= MIN_SAMPLES && focus.ratio.pct !== null) {
    if (focus.ratio.pct < 0.5) {
      insights.push({
        tone: 'warning',
        text: `${percent(focus.ratio.pct)} dos períodos de foco rolaram. Que tal testar blocos mais curtos, ou em outro horário?`,
      });
    } else if (focus.ratio.pct >= 0.8) {
      insights.push({ tone: 'good', text: `Você cumpriu ${percent(focus.ratio.pct)} dos períodos de foco. Ótima constância!` });
    }
  }
  if (deliveries.postponed >= 2) {
    insights.push({
      tone: 'warning',
      text: `${deliveries.postponed} prazos foram adiados neste período. Quebrar a entrega em etapas pequenas ajuda a não apertar no fim.`,
    });
  }
  if (deliveries.completed >= MIN_SAMPLES && deliveries.onTime.pct !== null) {
    insights.push(
      deliveries.onTime.pct >= 0.8
        ? { tone: 'good', text: `${percent(deliveries.onTime.pct)} das suas entregas saíram no prazo.` }
        : {
            tone: 'warning',
            text: `${deliveries.late} de ${deliveries.completed} entregas ${deliveries.late === 1 ? 'saiu' : 'saíram'} depois do prazo. Começar um pouquinho antes pode ajudar.`,
          },
    );
  }
  if (deliveries.lateNight >= 2) {
    insights.push({
      tone: 'info',
      text: `${deliveries.lateNight} entregas foram finalizadas depois das 23h. Terminar mais cedo protege seu sono.`,
    });
  }
  if (focus.planChanges >= 3) {
    insights.push({
      tone: 'info',
      text: `Você reajustou o plano de foco em ${focus.planChanges} dias. Talvez os horários não combinem com sua rotina real.`,
    });
  }
  if (week.free < 7 * 60) {
    insights.push({
      tone: 'warning',
      text: `Sua semana está cheia: ${formatHours(week.free)} de tempo livre. Lembre que descanso também faz parte do plano.`,
    });
  } else if (hasPart(routine, 'focus') && week.focus < 5 * 60 && week.free > 20 * 60) {
    insights.push({
      tone: 'info',
      text: `Você tem ${formatHours(week.free)} livres e só ${formatHours(week.focus)} de foco planejado na semana. Dá para reservar mais um bloco.`,
    });
  }
  if (focus.bestWeekday) {
    insights.push({ tone: 'info', text: `Seu dia de mais foco tem sido ${WEEKDAY_NAMES[focus.bestWeekday]}.` });
  }

  const order = { warning: 0, info: 1, good: 2 };
  return {
    periodDays,
    hasHistory: items.some((i) => i.status !== 'pending') || completions.length > 0,
    adherence,
    activeDays,
    streak,
    deliveries,
    focus,
    classes: { ...ratio(classCount.done, classCount.total), skipped: classCount.skipped },
    custom,
    meals,
    rest,
    week,
    insights: insights.sort((a, b) => order[a.tone] - order[b.tone]).slice(0, 4),
  };
}

