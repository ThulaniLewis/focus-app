// The wind down check-in (docs/design/v3/CheckIn.dc.html): up to five quick yes or no questions
// from today, each with Focus's short reply. A "no" never marks anything missed; things roll on.
// Only what Focus really does is said in a reply. Nothing personal in here: it all comes from her data.
import { DAY_SHORT } from './views';
import { agendaFor, dayKey, isDoneOn, tasksFor } from './time';
import { whenLine } from './todayModel';
import type { State, Task } from './types';

export type Answer = 'yes' | 'no';
export type CheckQ = {
  /** Stable for the day, so answers stay with their question. */
  id: string;
  kind: 'done' | 'bought' | 'started';
  taskId: string;
  title: string;
  sub: string;
  spaceId?: string;
  /** What Focus says back, for each answer. */
  reply: Record<Answer, string>;
};

export const MAX_QUESTIONS = 5;
const DAY = 86400000;

const parse = (s: string) => new Date(s.length > 10 ? s : `${s}T00:00:00`);

/** "Skipped Mon and Tue": the skips in the last few days before today, oldest first. */
function skipLine(t: Task, today: string): string | null {
  const recent = (t.skipDays ?? []).filter((d) => d < today && parse(today).getTime() - parse(d).getTime() <= 6 * DAY).sort();
  if (!recent.length) return null;
  const names = recent.map((d) => DAY_SHORT[parse(d).getDay()]);
  return `Skipped ${names.length === 1 ? names[0] : `${names.slice(0, -1).join(', ')} and ${names[names.length - 1]}`}`;
}

/** "On your list since Monday" (or "since 28 Nov" when it's been more than a week). */
function sinceLine(createdAt: string, now: Date): string {
  const at = new Date(createdAt);
  const days = Math.floor((now.getTime() - at.getTime()) / DAY);
  if (days < 7) return `On your list since ${['Sunday', 'Monday', 'Tuesday', 'Wednesday', 'Thursday', 'Friday', 'Saturday'][at.getDay()]}`;
  return `On your list since ${at.getDate()} ${['Jan', 'Feb', 'Mar', 'Apr', 'May', 'Jun', 'Jul', 'Aug', 'Sep', 'Oct', 'Nov', 'Dec'][at.getMonth()]}`;
}

/** Tonight's questions, most useful first, at most five. */
export function checkInQuestions(state: State, now: Date): CheckQ[] {
  const today = dayKey(now);
  const spaceName = (id?: string) => state.spaces.find((s) => s.id === id)?.name;
  const out: CheckQ[] = [];
  const seen = new Set<string>();
  const push = (q: CheckQ) => {
    if (seen.has(q.taskId) || out.length >= MAX_QUESTIONS) return;
    seen.add(q.taskId);
    out.push(q);
  };

  // 1. Today's jobs still open: "Kitchen reset done?"
  const todays = tasksFor(state, today).filter(
    (t) => t.kind !== 'buy' && t.kind !== 'event' && !t.someday && !isDoneOn(t, today) && (t.day === today || t.at?.slice(0, 10) === today || !!t.repeatDays?.length),
  );
  for (const t of todays.slice(0, 3)) {
    const skips = t.repeatDays?.length ? skipLine(t, today) : null;
    push({
      id: `done:${t.id}`,
      kind: 'done',
      taskId: t.id,
      title: `${t.title} done?`,
      sub: skips ?? ([spaceName(t.spaceId), t.after ? `after ${t.after}` : null].filter(Boolean).join(' · ') || 'From today'),
      spaceId: t.spaceId,
      reply: t.repeatDays?.length
        ? { yes: skips ? 'Well done. That breaks the run.' : 'Nice. Ticked off.', no: "That's fine. Nothing marked missed." }
        : { yes: 'Nice. Ticked off.', no: 'It rolls to tomorrow. Nothing marked missed.' },
    });
  }

  // 2. A real deadline in the next three days: "Started the application?"
  const soon = state.tasks
    .filter((t) => !t.done && (t.dueAt || t.dueDay))
    .map((t) => ({ t, at: parse((t.dueAt ?? t.dueDay)!) }))
    .filter(({ at }) => at.getTime() >= now.getTime() - DAY && at.getTime() - now.getTime() <= 3 * DAY)
    .sort((a, b) => a.at.getTime() - b.at.getTime());
  for (const { t, at } of soon.slice(0, 2)) {
    // Due today (bins by 22:00): it either happened or it didn't, so it's a "done?" that ticks.
    if (dayKey(at) === today) {
      push({
        id: `done:${t.id}`,
        kind: 'done',
        taskId: t.id,
        title: `${t.title} done?`,
        sub: `Due ${whenLine(at, today, { by: !!t.dueAt, noTime: !t.dueAt })}`,
        spaceId: t.spaceId,
        reply: { yes: 'Nice. Ticked off.', no: "It stays in Important until it's done." },
      });
      continue;
    }
    push({
      id: `started:${t.id}`,
      kind: 'started',
      taskId: t.id,
      title: `Started ${t.title.charAt(0).toLowerCase()}${t.title.slice(1)}?`,
      sub: `Due ${whenLine(at, today, { noTime: !t.dueAt })}`,
      spaceId: t.spaceId,
      reply: { yes: "Good. It stays on your list until it's done.", no: "It stays in Important until it's done." },
    });
  }

  // 3. Something on the shopping list for two days or more: "Got the bin bags?"
  const buys = state.tasks
    .filter((t) => t.kind === 'buy' && !t.done && now.getTime() - new Date(t.createdAt).getTime() >= 2 * DAY)
    .sort((a, b) => a.createdAt.localeCompare(b.createdAt));
  for (const t of buys.slice(0, 2)) {
    push({
      id: `bought:${t.id}`,
      kind: 'bought',
      taskId: t.id,
      title: `Got the ${t.title.charAt(0).toLowerCase()}${t.title.slice(1)}?`,
      sub: sinceLine(t.createdAt, now),
      spaceId: t.spaceId,
      reply: { yes: 'Ticked off Shopping.', no: "Still on the list. It'll show when you get to the shop." },
    });
  }

  // Fill up with more of today's jobs if there's room.
  for (const t of todays.slice(3)) {
    push({ id: `done:${t.id}`, kind: 'done', taskId: t.id, title: `${t.title} done?`, sub: spaceName(t.spaceId) ?? 'From today', spaceId: t.spaceId, reply: { yes: 'Nice. Ticked off.', no: 'It rolls to tomorrow. Nothing marked missed.' } });
  }
  return out;
}

/** The ids to tick when she saves: a yes to "done?" or "got the…?". A yes to "started?" ticks nothing. */
export function toTick(qs: CheckQ[], answers: Record<string, Answer>): string[] {
  return qs.filter((q) => answers[q.id] === 'yes' && q.kind !== 'started').map((q) => q.taskId);
}

/** What Focus says at the top: what's already done today, then how many questions. */
export function checkInIntro(state: State, now: Date, n: number): string {
  const today = dayKey(now);
  const done = [
    ...tasksFor(state, today).filter((t) => isDoneOn(t, today) && t.kind !== 'buy'),
    ...agendaFor(state, today).filter((a) => a.done).map((a) => a.task),
  ];
  const names = [...new Set(done.map((t) => t.title.charAt(0).toLowerCase() + t.title.slice(1)))].slice(0, 2);
  const got = names.length ? `Got it: ${names.join(', ')} done. ` : '';
  const count = ['No', 'One', 'Two', 'Three', 'Four', 'Five'][n] ?? String(n);
  if (!n) return `${got}Nothing to ask tonight. Sleep well.`;
  return `${got}${count} quick ${n === 1 ? 'one' : 'ones'} from today.`;
}
