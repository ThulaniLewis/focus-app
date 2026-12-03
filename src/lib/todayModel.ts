// What Today's dashboard shows (brief 5 Stage 2, the Today v3 artboard), worked out from her data.
// Plain logic, tested. The screen draws it as fixed size tiles: Important, Now, Next, Focus, Tomorrow,
// This week and Shopping. Nothing here knows her life: every line comes from her tasks and diary.
import type { DiaryEvent } from './calendar';
import { shoppingItems } from './geo';
import { topPicks } from './picks';
import { agendaFor, dayKey, dayPlanFor, fmtTime, isDoneOn, parseLocal, roomNameOf } from './time';
import type { State, Task } from './types';
import { DAY_NAMES, DAY_SHORT, MONTH_SHORT, openInRoom } from './views';

/** One line in a tile: a dot in its space's colour, the title, and when. */
export type Line = { id: string; title: string; when?: string; spaceId?: string; taskId?: string };

export type TodayModel = {
  /** Hard deadlines and fixed times only, today first. Flexible jobs never go here. */
  important: Line[];
  now: { task: Task; label: string; sub: string; running: boolean; jobs: Line[] } | null;
  next: Line[];
  focusLine: string;
  tomorrow: { title: string; sub: string; items: Line[] };
  week: Line[];
  shopping: { n: number; sub: string; items: Line[] };
};

const at0 = (day: string) => new Date(`${day}T00:00:00`);
const plusDays = (day: string, n: number) => {
  const d = at0(day);
  d.setDate(d.getDate() + n);
  return dayKey(d);
};

/** "by 22:00" today, "Fri 14:00" this week, "3 Dec" further off or with no time. */
export function whenLine(at: Date | null, today: string, opts: { by?: boolean; noTime?: boolean } = {}): string {
  if (!at) return '';
  const day = dayKey(at);
  const time = opts.noTime ? '' : fmtTime(at);
  if (day === today) return opts.noTime ? 'today' : `${opts.by ? 'by ' : ''}${time}`;
  const days = Math.round((at0(day).getTime() - at0(today).getTime()) / 86400000);
  const name = days > 0 && days < 7 ? DAY_SHORT[at.getDay()] : `${at.getDate()} ${MONTH_SHORT[at.getMonth()]}`;
  return time ? `${name} ${time}` : name;
}

type Dated = Line & { sort: number };

/** Deadlines (a time or just a day) and one-off fixed times from `from` to `to` (days, inclusive). */
function fixedBetween(state: State, diary: DiaryEvent[], today: string, now: Date, from: string, to: string, withRepeats: (day: string) => boolean): Dated[] {
  const out: Dated[] = [];
  const seen = new Set<string>();
  const push = (d: Dated) => {
    if (seen.has(d.id)) return;
    seen.add(d.id);
    out.push(d);
  };
  for (let day = from; day <= to; day = plusDays(day, 1)) {
    for (const a of agendaFor(state, day)) {
      if (a.done || (a.task.repeatDays?.length && !withRepeats(day))) continue;
      if (day === today && a.at.getTime() < now.getTime() - 30 * 60000) continue;
      push({ id: `${a.task.id}@${day}`, taskId: a.task.id, title: a.task.title, when: whenLine(a.at, today), spaceId: a.task.spaceId, sort: a.at.getTime() });
    }
  }
  for (const t of state.tasks) {
    if (t.done || t.kind === 'buy' || t.kind === 'note') continue;
    const due = t.dueAt ? parseLocal(t.dueAt) : t.dueDay ? at0(t.dueDay) : null;
    if (!due) continue;
    const d = dayKey(due);
    // Overdue deadlines stay in Important until they're done.
    if (d > to || (d < from && !(from === today && d < today))) continue;
    push({ id: `${t.id}@due`, taskId: t.id, title: t.title, when: whenLine(due, today, { by: !!t.dueAt, noTime: !t.dueAt }), spaceId: t.spaceId, sort: due.getTime() + (t.dueAt ? 0 : 86399000) });
  }
  for (const e of diary) {
    const d = dayKey(e.start);
    if (d < from || d > to || (d === today && !e.allDay && e.end.getTime() < now.getTime())) continue;
    push({ id: `diary-${e.id}@${d}`, title: e.title, when: whenLine(e.start, today, { noTime: e.allDay }), sort: e.start.getTime() });
  }
  return out.sort((a, b) => a.sort - b.sort);
}

const strip = ({ sort: _s, ...l }: Dated): Line => l;

export function todayModel(state: State, now: Date, opts: { diary?: DiaryEvent[]; where?: string | null; paused?: (t: Task) => boolean } = {}): TodayModel {
  const today = dayKey(now);
  const tomorrow = plusDays(today, 1);
  const diary = opts.diary ?? [];
  const paused = opts.paused ?? (() => false);
  const room = (slug?: string) => roomNameOf(state.settings.rooms, slug);

  // Important: today's fixed times (repeats too, say the bins) and the week's one-off deadlines and appointments.
  const important = fixedBetween(state, diary, today, now, today, plusDays(today, 6), (d) => d === today).filter((l) => !l.taskId || !paused(state.tasks.find((t) => t.id === l.taskId)!));

  // Now: what's running, else the top pick that isn't a fixed appointment.
  const picks = topPicks(state, today, now, 10).filter((p) => !paused(p.task));
  const running = state.tasks.find((t) => t.timer?.startedAt && !t.done);
  const first = running ?? picks.find((p) => p.task.kind !== 'event')?.task;
  let now_: TodayModel['now'] = null;
  if (first) {
    const r = room(first.room);
    const jobs = first.room
      ? openInRoom(state, { name: r ?? first.room, floor: '' })
          .filter((t) => t.id !== first.id && !isDoneOn(t, today))
          .slice(0, 6)
          .map((t) => ({ id: t.id, taskId: t.id, title: t.title, spaceId: t.spaceId }))
      : [];
    const sub = running
      ? `Started ${fmtTime(new Date(running.timer!.startedAt!))}`
      : [r && r !== first.title ? r : '', first.estimateMin ? `about ${first.estimateMin} min` : ''].filter(Boolean).join(', ') || (first.at ? fmtTime(parseLocal(first.at)!) : 'Whenever suits');
    now_ = { task: first, label: opts.where ? `Now · ${opts.where}` : 'Now', sub: sub.charAt(0).toUpperCase() + sub.slice(1), running: !!running, jobs };
  }

  // Next: the picks after Now, appointments left to Important, and Now's own room jobs left to Now.
  const next = picks
    .filter((p) => p.task.id !== first?.id && p.task.kind !== 'event' && !(first?.room && p.task.room === first.room))
    .slice(0, 5)
    .map((p) => ({ id: p.task.id, taskId: p.task.id, title: p.task.title, when: p.at ? fmtTime(p.at) : undefined, spaceId: p.task.spaceId }));

  // Focus's line: what comes first and what follows, in one or two sentences.
  const { focus } = dayPlanFor(state.settings, today);
  const focusName = state.spaces.find((s) => s.id === focus)?.name;
  const order = [now_?.task.title, ...next.map((l) => l.title)].filter(Boolean).slice(0, 3) as string[];
  const lead = focusName ? `${DAY_NAMES[now.getDay()]}: ${focusName} comes first.` : '';
  const flow = order.length ? `${order[0]} first${order.length > 1 ? `, then ${order.slice(1).join(' and ')}` : ''}.` : "Nothing urgent. That's a good day.";
  const focusLine = [lead, flow].filter(Boolean).join(' ');

  // Tomorrow: fixed times and deadlines.
  const tItems = fixedBetween(state, diary, today, now, tomorrow, tomorrow, () => true);
  const deadlines = tItems.filter((l) => l.id.endsWith('@due')).length;
  const tTitle = !tItems.length ? 'Nothing fixed' : deadlines === tItems.length ? `${deadlines} ${deadlines === 1 ? 'deadline' : 'deadlines'}` : `${tItems.length} ${tItems.length === 1 ? 'thing' : 'things'}`;
  const tWhens = tItems.map((l) => l.when).filter(Boolean) as string[];

  // This week: after tomorrow, one-offs only.
  const week = fixedBetween(state, diary, today, now, plusDays(today, 2), plusDays(today, 7), () => false);

  // Shopping: everything to buy, from every space.
  const buy = shoppingItems(state);

  return {
    important: important.map(strip),
    now: now_,
    next,
    focusLine,
    tomorrow: { title: tTitle, sub: tWhens.length ? tWhens.slice(0, 2).join(', then ') : tItems.length ? tItems[0].title : 'A clear day so far', items: tItems.map(strip) },
    week: week.map(strip),
    shopping: { n: buy.length, sub: buy.length ? `${buy.slice(0, 3).map((b) => b.title).join(', ')}${buy.length > 3 ? '…' : ''}` : 'Nothing to get', items: buy.map((b) => ({ id: b.id, taskId: b.id, title: b.title, spaceId: b.spaceId })) },
  };
}


/**
 * The short line under a space's tile (Spaces D): what's next in it. "18 items" for shopping, else the
 * soonest deadline or fixed time ("Due 23 Nov", "Pick up 17:45"), else the first open thing.
 */
export function spaceLine(state: State, spaceId: string, now: Date, open: Task[]): string {
  const sp = state.spaces.find((s) => s.id === spaceId);
  if (!sp) return '';
  if (sp.kind === 'private') return `${open.length} ${open.length === 1 ? 'note' : 'notes'}`;
  if (sp.kind === 'shopping') {
    // Everything to buy, from every space, the same count as Today's Shopping tile.
    const n = shoppingItems(state).length;
    return n ? `${n} ${n === 1 ? 'item' : 'items'}` : 'Nothing to get';
  }
  if (!open.length) return 'Nothing open';
  const today = dayKey(now);
  const dated = open
    .map((t) => ({ t, due: t.dueAt ? parseLocal(t.dueAt) : t.dueDay ? at0(t.dueDay) : null, at: t.at && !t.flex ? parseLocal(t.at) : null }))
    .filter((x) => x.due || (x.at && x.at.getTime() >= now.getTime()))
    .sort((a, b) => (a.due ?? a.at)!.getTime() - (b.due ?? b.at)!.getTime())[0];
  if (dated?.due) return `Due ${whenLine(dated.due, today, { noTime: !dated.t.dueAt, by: !!dated.t.dueAt })}`;
  if (dated?.at) return `${dated.t.title} ${whenLine(dated.at, today)}`;
  return open[0].title;
}
