import { test } from 'node:test';
import assert from 'node:assert/strict';
import {
  createSession, gateSilhouette, hashState, runReplay, step,
  ActionType, Phase, TerminalReason, WORLD,
} from '../js/rules.js';
import { GameSession } from '../js/session.js';

const layoutConfig = {
  id: 'hazard-fixture', version: 2, seed: 0x5150,
  params: { gravity: 0, lift: 0, speed: 10, gateCount: 2, gapRange: 0, gapHalf: 4 },
  goal: { type: 'gates', value: 2 },
};

function crossing(hazards, y, i = 0) {
  const state = createSession({ ...layoutConfig, hazards, rollingStart: true });
  state.bird = { y, vy: 0 };
  state.gates[i].x = WORLD.birdX;
  return step(state).state;
}

test('spike lips make each painted edge unsafe and leave the middle open', () => {
  const hazards = { spikeEvery: 1, spikeDepth: 0.45 };
  const edge = 4 - WORLD.birdRadius - 0.2;
  assert.equal(crossing(hazards, edge).terminal.reason, TerminalReason.SPIKES);
  assert.equal(crossing(hazards, -edge).terminal.reason, TerminalReason.SPIKES);
  assert.equal(crossing(hazards, 4).terminal.reason, TerminalReason.GATE);
  assert.equal(crossing(hazards, 0).terminal, null);
  assert.equal(crossing({}, edge).terminal, null);
});

test('a drifting obstacle hits at its drawn center and leaves the opposite lane open', () => {
  const hazards = { driftEvery: 1, spikeEvery: 1 };
  const state = createSession({ ...layoutConfig, hazards });
  const first = gateSilhouette(state.config, state.gates[0], 1);
  const later = gateSilhouette(state.config, state.gates[0], 21);
  const second = gateSilhouette(state.config, state.gates[1], 1);
  assert.equal(first.drifter.kind, 'moth');
  assert.equal(second.drifter.kind, 'thorn');
  assert.notEqual(first.drifter.y, later.drifter.y);
  assert.ok(first.drifter.y > first.gapY);
  assert.ok(second.drifter.y < second.gapY);
  assert.equal(crossing(hazards, first.drifter.y - 0.35).terminal.reason, TerminalReason.DRIFTER);
  assert.equal(crossing(hazards, -1.2).terminal, null);
  const occasional = createSession({ ...layoutConfig, hazards: { driftEvery: 2, spikeEvery: 2 } });
  const opener = gateSilhouette(occasional.config, occasional.gates[0], 1);
  assert.equal(opener.drifter, null);
  assert.equal(opener.spikeDepth, 0);
  assert.ok(gateSilhouette(occasional.config, occasional.gates[1], 1).spikeDepth > 0);
});

test('disabled hazards and rolling starts preserve the classic state', () => {
  const classic = createSession(layoutConfig);
  const disabled = createSession({
    ...layoutConfig, rollingStart: false, continuousSpacing: false, hazards: { driftEvery: 0, spikeEvery: 0 },
  });
  assert.deepEqual(disabled, classic);
  assert.deepEqual(Object.keys(classic.config).sort(), [
    'goal', 'id', 'mode', 'name', 'parTicks', 'params', 'ranked', 'seed', 'theme', 'tutorial', 'version',
  ]);
});

test('featured flights keep authored spacing after the initial gates stream offscreen', () => {
  let state = createSession({
    ...layoutConfig, rollingStart: true, continuousSpacing: true,
    params: { ...layoutConfig.params, gateCount: 0, spacing: 6.9 },
    goal: { type: 'endless', value: 0 },
  });
  for (let tick = 0; tick < 500; tick++) {
    state = step(state).state;
    for (let i = 1; i < state.gates.length; i++) {
      assert.ok(Math.abs(state.gates[i].x - state.gates[i - 1].x - 6.9) < 1e-9);
    }
  }
  assert.ok(state.nextGateIndex > 8);
});

test('featured geometry replays identically with a delayed rolling flap', () => {
  const config = { ...layoutConfig, rollingStart: true, hazards: { driftEvery: 1, spikeEvery: 1 } };
  const session = new GameSession(config);
  assert.equal(session.phase, Phase.ACTIVE);
  for (let tick = 0; tick < 6; tick++) session.tick();
  assert.equal(session.state.tick, 6);
  assert.equal(session.state.flapsUsed, 0);
  assert.equal(session.command(ActionType.FLAP).accepted, true);
  for (let tick = 0; session.phase !== Phase.TERMINAL && tick < 300; tick++) session.tick();
  assert.equal(session.state.terminal?.reason, TerminalReason.CLEARED);
  const replay = runReplay(session.envelope);
  assert.equal(replay.ok, true);
  assert.equal(hashState(replay.state), hashState(session.state));
});
