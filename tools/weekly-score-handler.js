// BOARDS:BEGIN
var BOARDS = {
  "high-score": { "name": "High score", "scoreType": "integer", "sortDirection": "desc", "minScore": 0, "maxScore": 1000000 },
  "weekly-breeze": { "name": "Weekly Flight", "scoreType": "integer", "sortDirection": "desc", "minScore": 0, "maxScore": 1000000, "resetSchedule": "weekly" }
};
// BOARDS:END

function reply(ctx, data) {
  return [{ to: [ctx.message.from], data: data }];
}

function validScore(key, score) {
  return Number.isSafeInteger(score) && score >= BOARDS[key].minScore && score <= BOARDS[key].maxScore;
}

function finished(ctx, state, key, score, message) {
  var scores = {};
  scores[key] = {};
  scores[key][ctx.message.from] = score;
  return {
    ok: true,
    sessionState: { startedAt: state.startedAt, summary: { status: 'finished' } },
    scores: scores,
    broadcast: reply(ctx, message),
    result: { kind: 'finished', reason: 'result' }
  };
}

function startWeekly(ctx, data, state) {
  var period = BW.weeklyPeriod(ctx.now);
  if (period === null || data.period !== period || data.seq !== 0) return { ok: false, error: 'This weekly flight has closed.' };
  if (state.weekly) {
    if (state.weekly.player !== ctx.message.from || state.weekly.period !== period) return { ok: false, error: 'Weekly flight already started.' };
    return { ok: true, broadcast: reply(ctx, { type: 'weekly-ready', seq: 0 }) };
  }
  var config = BW.weeklyRules(period);
  if (!config) return { ok: false, error: 'Weekly course unavailable.' };
  state.weekly = { player: ctx.message.from, period: period, tick: 0, seq: 0, sim: BW.createSession(config) };
  return { ok: true, sessionState: state, broadcast: reply(ctx, { type: 'weekly-ready', seq: 0 }) };
}

function stepWeekly(ctx, data, state) {
  var flight = state.weekly;
  if (!flight || flight.player !== ctx.message.from || flight.period !== BW.weeklyPeriod(ctx.now)) {
    return { ok: false, error: 'This weekly flight has closed.' };
  }
  if (data.seq === flight.seq && data.to === flight.tick && !data.final) {
    return { ok: true, broadcast: reply(ctx, { type: 'weekly-progress', seq: flight.seq }) };
  }
  if (data.seq !== flight.seq + 1 || data.from !== flight.tick || !Number.isSafeInteger(data.to) ||
      data.to < data.from || data.to - data.from > 180 || (!data.final && data.to === data.from) ||
      !Array.isArray(data.flaps) || data.flaps.length > 180 || (!data.final && data.abandon)) {
    return { ok: false, error: 'Invalid weekly input batch.' };
  }
  var prior = data.from - 1;
  for (var n = 0; n < data.flaps.length; n++) {
    var tick = data.flaps[n];
    if (!Number.isSafeInteger(tick) || tick <= prior || tick >= data.to) return { ok: false, error: 'Invalid weekly flap.' };
    prior = tick;
  }
  var sim = flight.sim;
  var index = 0;
  while (sim.tick < data.to && sim.phase !== BW.Phase.TERMINAL) {
    if (data.flaps[index] === sim.tick) {
      var applied = BW.applyCommand(sim, { type: BW.ActionType.FLAP, id: 'f' + sim.tick });
      if (!applied.accepted) return { ok: false, error: 'Invalid weekly flap.' };
      sim = applied.state;
      index++;
    }
    var next = BW.step(sim).state;
    if (next.tick <= sim.tick) return { ok: false, error: 'Weekly flight has no takeoff.' };
    sim = next;
  }
  if (sim.tick !== data.to || index !== data.flaps.length) return { ok: false, error: 'Weekly flight ended earlier.' };
  if (data.final === true) {
    if (data.abandon === true && sim.phase !== BW.Phase.TERMINAL) {
      sim = BW.applyCommand(sim, { type: BW.ActionType.ABANDON, id: 'end' }).state;
    }
    var score = sim.score.total;
    if (sim.phase !== BW.Phase.TERMINAL || !validScore('weekly-breeze', score) || score !== data.score) {
      return { ok: false, error: 'Weekly score did not match the flight.' };
    }
    return finished(ctx, state, 'weekly-breeze', score, { type: 'weekly-posted', seq: data.seq, score: score });
  }
  // The socket sequence handles retries. Old command IDs are irrelevant to the next batch.
  sim.commands = [];
  flight.sim = sim;
  flight.tick = data.to;
  flight.seq = data.seq;
  return { ok: true, sessionState: state, broadcast: reply(ctx, { type: 'weekly-progress', seq: data.seq }) };
}

globalThis.game = {
  tickRateHz: 0,
  createSession: function (ctx) {
    return { ok: true, sessionState: { startedAt: ctx.now, summary: { status: 'active' } } };
  },
  onPlayerMessage: function (ctx) {
    var data = ctx.message.data || {};
    var state = ctx.sessionState || {};
    if (state.summary && state.summary.status === 'finished') return { ok: false, error: 'Flight already posted.' };
    if (data.type === 'weekly-start') return startWeekly(ctx, data, state);
    if (data.type === 'weekly-step') return stepWeekly(ctx, data, state);
    if (data.type !== 'result' || !data.scores || typeof data.scores !== 'object' || state.weekly) {
      return { ok: false, error: 'Unknown command' };
    }
    var score = data.scores['high-score'];
    if (!validScore('high-score', score)) {
      return { ok: true, broadcast: reply(ctx, { type: 'result-ack', accepted: [] }) };
    }
    return finished(ctx, state, 'high-score', score, { type: 'result-ack', accepted: ['high-score'] });
  },
  onTick: function () { return { ok: true }; }
};
