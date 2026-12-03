// Brief 5 Stage 2: Today v3's tiles and the space pastels. Made-up data only.
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { migrate } from '../src/lib/migrate';
import { nextPastel, pastelOf, withPastels } from '../src/lib/spaceColors';
import { spaceLine, todayModel, whenLine } from '../src/lib/todayModel';
import { lightColors } from '../src/theme/tokens';
import { DEFAULT_SETTINGS, type Space, type State, type Task } from '../src/lib/types';

const SP = (id: string, kind: Space['kind'] = 'general', privacy: Space['privacy'] = 'everywhere', color?: Space['color']): Space => ({ id, name: id, kind, privacy, icon: 'folder', ...(color ? { color } : {}) });

// ---------- Space pastels ----------

test('every shared space gets a pastel: home rose, shopping sage, the rest in order', () => {
  const out = withPastels([SP('a'), SP('house', 'home'), SP('b'), SP('shop', 'shopping'), SP('money', 'general', 'phone'), SP('me', 'private', 'phone'), SP('c'), SP('d')]);
  assert.deepEqual(out.map((s) => s.color), ['sky', 'rose', 'butter', 'sage', undefined, undefined, 'mint', 'peach']);
});

test('a chosen pastel stays, and a new space takes the next one not in use', () => {
  const out = withPastels([SP('a', 'general', 'everywhere', 'sky'), SP('b', 'general', 'everywhere', 'lilac'), SP('c')]);
  assert.deepEqual(out.map((s) => s.color), ['sky', 'lilac', 'butter']);
  assert.equal(nextPastel(out), 'mint');
  const all = withPastels([SP('house', 'home'), ...'abcdefgh'.split('').map((x) => SP(x))]);
  assert.ok(all.every((s) => !!s.color), 'more spaces than pastels: they start again');
});

test('saved data gains pastels once on load; the theme has a colour and ink for each', () => {
  const s = migrate({ spaces: [SP('house', 'home'), SP('x')] });
  assert.deepEqual(s.spaces.map((x) => x.color), ['rose', 'sky']);
  const p = pastelOf({ color: 'sage' }, lightColors as any);
  assert.equal(p.bg, lightColors.spaceSage);
  assert.equal(p.ink, lightColors.spaceSageInk);
  assert.equal(pastelOf(undefined, lightColors as any).bg, lightColors.spaceSand);
});

// ---------- Today ----------

const NOW = new Date('2026-12-03T18:30:00'); // a Thursday
const task = (p: Partial<Task> & { id: string; title: string }): Task => ({ kind: 'task', done: false, createdAt: '2026-12-01T09:00:00.000Z', ...p });
const state = (tasks: Task[]): State =>
  migrate({
    tasks,
    spaces: [SP('house', 'home'), SP('jobs'), SP('shop', 'shopping'), SP('cat')],
    settings: { ...DEFAULT_SETTINGS, places: [] },
  });

test('when lines: "by 22:00" today, "Sat 09:15" this week, "15 Dec" further, day-only deadlines', () => {
  assert.equal(whenLine(new Date('2026-12-03T22:00:00'), '2026-12-03', { by: true }), 'by 22:00');
  assert.equal(whenLine(new Date('2026-12-05T09:15:00'), '2026-12-03'), 'Sat 09:15');
  assert.equal(whenLine(new Date('2026-12-15T09:15:00'), '2026-12-03'), '15 Dec 09:15');
  assert.equal(whenLine(new Date('2026-12-04T00:00:00'), '2026-12-03', { noTime: true }), 'Fri');
});

test('Important is hard deadlines and fixed times only, today first; flexible jobs never', () => {
  const s = state([
    task({ id: 'bins', title: 'Bins out', dueAt: '2026-12-03T22:00', spaceId: 'house' }),
    task({ id: 'app', title: 'Job application', dueAt: '2026-12-04T14:00', spaceId: 'jobs' }),
    task({ id: 'jab', title: 'Jabs', kind: 'event', at: '2026-12-08T09:15' }),
    task({ id: 'far', title: 'Far off', dueDay: '2026-12-20' }),
    task({ id: 'flex', title: 'Hoover', flex: true, spaceId: 'house' }),
    task({ id: 'loose', title: 'Sort drawer', spaceId: 'house' }),
  ]);
  const m = todayModel(s, NOW);
  assert.deepEqual(m.important.map((l) => `${l.title} ${l.when}`), ['Bins out by 22:00', 'Job application Fri 14:00', 'Jabs Tue 09:15']);
});

test('Now is the top pick with a Start; Next is what follows; Focus says it in a sentence', () => {
  const s = state([
    task({ id: 'k', title: 'Kitchen reset', spaceId: 'house', priority: 1, estimateMin: 35 }),
    task({ id: 'l', title: 'Living room', spaceId: 'house' }),
    task({ id: 'e', title: 'Entrance', spaceId: 'house' }),
  ]);
  const m = todayModel(s, NOW, { where: 'Home' });
  assert.equal(m.now?.task.title, 'Kitchen reset');
  assert.equal(m.now?.label, 'Now · Home');
  assert.equal(m.now?.sub, 'About 35 min');
  assert.deepEqual(m.next.map((l) => l.title).sort(), ['Entrance', 'Living room']);
  assert.match(m.focusLine, /^Kitchen reset first, then /);
});

test('a running timer is Now, with when it started', () => {
  const s = state([task({ id: 'k', title: 'Kitchen reset', timer: { startedAt: '2026-12-03T18:10:00', accumulatedSec: 0 } }), task({ id: 'x', title: 'Other', priority: 1 })]);
  const m = todayModel(s, NOW);
  assert.equal(m.now?.task.id, 'k');
  assert.equal(m.now?.running, true);
  assert.equal(m.now?.sub, 'Started 18:10');
});

test('Tomorrow counts deadlines; This week leaves repeats out; Shopping counts every space', () => {
  const s = state([
    task({ id: 'a', title: 'Application', dueAt: '2026-12-04T14:00' }),
    task({ id: 'b', title: 'Other one', dueDay: '2026-12-04' }),
    task({ id: 'n', title: 'Nursery', at: '2026-12-01T08:15', repeatDays: [1, 2, 3, 4, 5] }),
    task({ id: 'i', title: 'Insurance renews', dueDay: '2026-12-07' }),
    task({ id: 'm', title: 'Milk', kind: 'buy', spaceId: 'shop' }),
    task({ id: 'l', title: 'Cat litter', kind: 'buy', spaceId: 'cat' }),
  ]);
  const m = todayModel(s, NOW);
  assert.equal(m.tomorrow.title, '3 things');
  assert.deepEqual(m.week.map((l) => l.title), ['Insurance renews']);
  assert.equal(m.shopping.n, 2);
  assert.equal(m.shopping.sub, 'Milk, Cat litter');
  const onlyDeadlines = todayModel(state([task({ id: 'a', title: 'A', dueAt: '2026-12-04T14:00' }), task({ id: 'b', title: 'B', dueDay: '2026-12-04' })]), NOW);
  assert.equal(onlyDeadlines.tomorrow.title, '2 deadlines');
  assert.equal(onlyDeadlines.tomorrow.sub, 'Fri 14:00, then Fri');
});

test('a space tile says what is next in it', () => {
  const s = state([
    task({ id: 'a', title: 'Cover letter', spaceId: 'jobs', dueDay: '2026-12-15' }),
    task({ id: 'b', title: 'Milk', kind: 'buy', spaceId: 'shop' }),
    task({ id: 'c', title: 'Vet', spaceId: 'cat', at: '2026-12-04T10:00' }),
  ]);
  const open = (id: string) => s.tasks.filter((t) => t.spaceId === id && !t.done);
  assert.equal(spaceLine(s, 'jobs', NOW, open('jobs')), 'Due 15 Dec');
  assert.equal(spaceLine(s, 'shop', NOW, open('shop')), '1 item');
  assert.equal(spaceLine(s, 'cat', NOW, open('cat')), 'Vet Fri 10:00');
  assert.equal(spaceLine(s, 'house', NOW, open('house')), 'Nothing open');
});
