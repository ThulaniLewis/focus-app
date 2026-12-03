// Brief 5 Stage 2: the wind down check-in's questions and replies. Made-up data only.
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { checkInIntro, checkInQuestions, MAX_QUESTIONS, toTick } from '../src/lib/checkIn';
import { migrate } from '../src/lib/migrate';
import { DEFAULT_SETTINGS, type Space, type State, type Task } from '../src/lib/types';

const NOW = new Date('2026-12-03T21:40:00'); // a Thursday evening
const SP = (id: string, kind: Space['kind'] = 'general'): Space => ({ id, name: id, kind, privacy: 'everywhere', icon: 'folder' });
const task = (p: Partial<Task> & { id: string; title: string }): Task => ({ kind: 'task', done: false, createdAt: '2026-12-03T09:00:00.000Z', ...p });
const state = (tasks: Task[]): State =>
  migrate({ tasks, spaces: [SP('house', 'home'), SP('jobs'), SP('shop', 'shopping')], settings: { ...DEFAULT_SETTINGS, places: [], savPattern: null, dayPlans: {} } });

test("today's open jobs, a near deadline and an old shopping item each get a question", () => {
  const s = state([
    task({ id: 'k', title: 'Kitchen reset', day: '2026-12-03', spaceId: 'house', after: '19:30' }),
    task({ id: 'a', title: 'Job application', dueAt: '2026-12-04T14:00', spaceId: 'jobs' }),
    task({ id: 'b', title: 'Bin bags', kind: 'buy', spaceId: 'shop', createdAt: '2026-11-30T10:00:00.000Z' }),
    task({ id: 'new', title: 'Milk', kind: 'buy', spaceId: 'shop', createdAt: '2026-12-03T10:00:00.000Z' }),
    task({ id: 'far', title: 'Far deadline', dueDay: '2026-12-20' }),
  ]);
  const qs = checkInQuestions(s, NOW);
  assert.deepEqual(qs.map((q) => q.title), ['Kitchen reset done?', 'Started job application?', 'Got the bin bags?']);
  assert.equal(qs[0].sub, 'house · after 19:30');
  assert.equal(qs[1].sub, 'Due Fri 14:00');
  assert.equal(qs[2].sub, 'On your list since Monday');
});

test('never more than five, and a cross never ticks anything', () => {
  const many = Array.from({ length: 9 }, (_, i) => task({ id: `t${i}`, title: `Job ${i}`, day: '2026-12-03' }));
  const qs = checkInQuestions(state(many), NOW);
  assert.equal(qs.length, MAX_QUESTIONS);
  const answers = { [qs[0].id]: 'yes' as const, [qs[1].id]: 'no' as const };
  assert.deepEqual(toTick(qs, answers), [qs[0].taskId]);
});

test('a yes to "started?" ticks nothing; done jobs are not asked about', () => {
  const s = state([task({ id: 'a', title: 'Application', dueAt: '2026-12-04T14:00' }), task({ id: 'd', title: 'Hoover', day: '2026-12-03', done: true })]);
  const qs = checkInQuestions(s, NOW);
  assert.deepEqual(qs.map((q) => q.kind), ['started']);
  assert.deepEqual(toTick(qs, { [qs[0].id]: 'yes' }), []);
});

test("Focus's intro says what's done and how many questions", () => {
  const s = state([task({ id: 'd', title: 'Living room', day: '2026-12-03', done: true, doneAt: '2026-12-03T15:00:00.000Z' }), task({ id: 'k', title: 'Kitchen reset', day: '2026-12-03' })]);
  assert.equal(checkInIntro(s, NOW, 1), 'Got it: living room done. One quick one from today.');
  assert.equal(checkInIntro(state([]), NOW, 0), 'Nothing to ask tonight. Sleep well.');
});

test('a deadline due tonight is a "done?" that ticks, not a "started?"', () => {
  const qs = checkInQuestions(state([task({ id: 'bins', title: 'Bins out', dueAt: '2026-12-03T22:00' })]), NOW);
  assert.deepEqual(qs.map((q) => [q.title, q.sub, q.kind]), [['Bins out done?', 'Due by 22:00', 'done']]);
  assert.deepEqual(toTick(qs, { [qs[0].id]: 'yes' }), ['bins']);
});
