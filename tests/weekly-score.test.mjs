import { readFileSync } from 'node:fs';
import vm from 'node:vm';
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { weeklyContent, weeklyPeriod } from '../js/content.js';
import { ActionType, Phase, applyCommand, createSession, step } from '../js/rules.js';

const script = readFileSync(new URL('../score-script.js', import.meta.url), 'utf8');
// The platform denies its calendar API. The host supplies authoritative time instead.
const { game } = vm.runInNewContext(script + '\nglobalThis;', { Date: undefined });
const now = Date.parse('2026-12-02T12:00:00Z');
const period = weeklyPeriod(now);

function courier() {
  let saved = game.createSession({ now }).sessionState;
  return (data, at = now, from = 'pilot') => {
    // Round-trip state through JSON like the script host does between messages.
    const out = game.onPlayerMessage({ now: at, message: { from, data }, sessionState: JSON.parse(JSON.stringify(saved)) });
    if (out.sessionState) saved = out.sessionState;
    return out;
  };
}

function sample() {
  let state = createSession(weeklyContent(now));
  const taps = [];
  for (let i = 0; i < 360 && state.phase !== Phase.TERMINAL; i++) {
    if (i === 0 || state.bird.y < -1 && state.bird.vy < 0) {
      taps.push(state.tick);
      state = applyCommand(state, { type: ActionType.FLAP, id: 'pilot-' + i }).state;
    }
    state = step(state).state;
  }
  const abandon = state.phase !== Phase.TERMINAL;
  if (abandon) state = applyCommand(state, { type: ActionType.ABANDON, id: 'end' }).state;
  return { taps, state, abandon };
}

function submit(send, claimDelta = 0) {
  const { taps, state, abandon } = sample();
  let from = 0, seq = 1, result;
  for (;;) {
    const to = Math.min(state.tick, from + 45);
    const final = to === state.tick;
    const data = { type: 'weekly-step', seq, from, to, final,
      flaps: taps.filter(tick => tick >= from && tick < to), ...(final ? { score: state.score.total + claimDelta, abandon } : {}) };
    result = send(data);
    if (final || !result.ok) return { result, expected: state.score.total };
    assert.equal(send(data).broadcast[0].data.type, 'weekly-progress'); // idempotent retry
    from = to;
    seq++;
  }
}

test('only the correct UTC week and player can post a replayed score', () => {
  const send = courier();
  assert.equal(send({ type: 'weekly-start', period: period - 1, seq: 0 }).ok, false);
  assert.equal(send({ type: 'weekly-start', period, seq: 0 }).broadcast[0].data.type, 'weekly-ready');
  const wrongPlayer = send({ type: 'weekly-step', seq: 1, from: 0, to: 1, flaps: [0] }, now, 'later');
  assert.equal(wrongPlayer.ok, false);
  const { result, expected } = submit(send);
  assert.equal(result.result.kind, 'finished');
  assert.equal(result.scores['weekly-breeze'].pilot, expected);
});

test('the weekly board rejects a changed total, raw score, or replay from a closed week', () => {
  const send = courier();
  assert.equal(send({ type: 'result', scores: { 'weekly-breeze': 5000 } }).scores, undefined);
  assert.equal(send({ type: 'weekly-start', period, seq: 0 }).ok, true);
  assert.equal(send({ type: 'weekly-step', seq: 1, from: 0, to: 1, flaps: [0] }, now + 7 * 86400000).ok, false);
  assert.equal(submit(send, 1).result.ok, false);
});

test('high-score still accepts the legacy score command', () => {
  const result = courier()({ type: 'result', scores: { 'high-score': 900 } });
  assert.equal(result.scores['high-score'].pilot, 900);
});
