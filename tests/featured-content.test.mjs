import { test } from 'node:test';
import assert from 'node:assert/strict';
import {
  BIRDS, ROOSTS, SECRET_TRIALS, JOURNEY, FEATURED_VERSION,
  weeklyContent, weeklyPeriod, weeklyRules, weekendContent, nextWeekendStart, featuredContentById,
} from '../js/content.js';
import { hashState, runReplay, TerminalReason, Phase } from '../js/rules.js';
import { GameSession } from '../js/session.js';

test('weekly flights use the same UTC Monday cohort on the client and the score service', () => {
  const sunday = new Date('2026-12-06T23:59:59.999Z');
  const sundayAbroad = '2026-12-07T10:59:59.999+11:00';
  const monday = '2026-12-07T00:00:00.000Z';
  const current = weeklyContent(sunday);
  const next = weeklyContent(monday);
  assert.equal(current.id, 'weekly-2026-11-30');
  assert.equal(current.endsAt, monday);
  assert.equal(current.boardWeek, weeklyPeriod(sunday.getTime()));
  assert.deepEqual(weeklyRules(current.boardWeek), current);
  assert.deepEqual(weeklyContent(sundayAbroad), current);
  assert.deepEqual(featuredContentById(current.id), current);
  assert.equal(current.ranked, true);
  assert.equal(current.goal.type, 'endless');
  assert.equal(current.params.timeLimitTicks, 0);
  assert.equal(current.continuousSpacing, true);
  assert.equal(next.id, 'weekly-2026-12-07');
  assert.equal(next.boardWeek, current.boardWeek + 1);
  assert.notEqual(next.seed, current.seed);
  assert.equal(featuredContentById('weekly-2026-12-01'), null);
  assert.equal(weeklyRules(0).dateKey, '1970-01-05');
  assert.equal(weeklyRules(-1).dateKey, '1969-12-29');
  assert.equal(weeklyContent('2000-02-29').dateKey, '2000-02-28');
  assert.equal(weeklyContent('2100-03-01').dateKey, '2100-03-01');
});

test('weekend skies close on Monday and their old rules and bird rewards remain identifiable', () => {
  const aprilFriday = '2026-04-03T00:00:00.000Z';
  const course = weekendContent(aprilFriday);
  const reward = BIRDS.find(bird => bird.id === course.rewardBird);
  assert.equal(weekendContent('2026-04-02T23:59:59.999Z'), null);
  assert.equal(weekendContent('2026-04-06T00:00:00.000Z'), null);
  assert.equal(nextWeekendStart('2026-04-02T23:59:59.999Z'), aprilFriday);
  assert.deepEqual(weekendContent('2026-04-05T23:59:59.999Z'), course);
  assert.deepEqual(featuredContentById(course.id), course);
  assert.equal(featuredContentById('weekend-2026-04-04'), null);
  assert.equal(course.version, FEATURED_VERSION);
  assert.equal(course.goal.value, 8);
  assert.equal(course.continuousSpacing, true);
  assert.ok(course.hazards.driftEvery && course.hazards.spikeEvery);
  assert.equal(reward.unlock.type, 'weekend');
  const threeWeekends = [3, 10, 17].map(day => weekendContent(`2026-04-${String(day).padStart(2, '0')}`));
  assert.equal(new Set(threeWeekends.map(cfg => cfg.rewardBird)).size, 3);
  assert.equal(new Set(threeWeekends.map(cfg => cfg.params.spacing)).size, 3);
});

test('earned flock milestones and roost requirements cover the original Journey', () => {
  assert.equal(new Set(BIRDS.map(bird => bird.id)).size, BIRDS.length);
  assert.deepEqual(BIRDS.flatMap(bird => bird.unlock?.type === 'gates' ? [bird.unlock.count] : []), [10, 35, 80]);
  assert.equal(ROOSTS.length, 5);
  assert.ok(ROOSTS.every(roost => roost.stageIds.length === 8));
  assert.deepEqual(new Set(ROOSTS.flatMap(roost => roost.stageIds)), new Set(JOURNEY.map(stage => stage.id)));
  assert.ok(JOURNEY.every(stage => stage.version === 1 && stage.hazards === undefined));
});

test('Moonlit Thread rewards one well-timed flap and replays that timing exactly', () => {
  const trial = SECRET_TRIALS[0];
  assert.equal(trial.rollingStart, true);
  assert.equal(trial.params.moveLimit, 1);
  assert.equal(trial.rewardBird, 'moon-kite');
  const play = at => {
    const session = new GameSession(trial, { sessionId: 'moonlit' });
    assert.equal(session.phase, Phase.ACTIVE);
    while (session.phase !== Phase.TERMINAL && session.state.tick < 240) {
      if (session.state.tick === at) assert.equal(session.command('flap').accepted, true);
      session.tick();
    }
    return session;
  };
  const winner = play(47);
  assert.equal(winner.state.terminal.reason, TerminalReason.CLEARED);
  assert.equal(winner.state.gatesPassed, 3);
  assert.equal(winner.state.flapsUsed, 1);
  assert.notEqual(play(0).state.terminal.reason, TerminalReason.CLEARED);
  assert.notEqual(play(null).state.terminal.reason, TerminalReason.CLEARED);
  const replayed = runReplay(winner.envelope);
  assert.equal(replayed.ok, true);
  assert.equal(hashState(replayed.state), hashState(winner.state));
});
