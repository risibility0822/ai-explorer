/*!
 * GAEngine: Corner Market rules + env layer + Q-learning trainer, in one plain-JS file.
 *
 * Source:   https://github.com/HKUDS/Game-Anything  (commit 0e13dda66d07930737231707b5ca2a9b7841c6f1)
 * License:  MIT, Copyright (c) Game-Anything contributors
 *
 * What is what:
 *  - Section 1 (kernel) and section 2 (rules) are copied VERBATIM from
 *      harness/agent-api/examples/market/game/ga-kernel.js and .../game/rules.js.
 *    Only a local `window` shim is added so they can run in a Worker / node.
 *  - Section 3 is our port (Python/JS -> JS), written for episode 005:
 *      seededRandom      <- harness/agent-api/js/env-runtime.mjs seededRandom (== baselines/rollouts.py seeded_random)
 *      Env               <- harness/agent-api/js/env-runtime.mjs createEpisodeReset + createRuntime
 *                           (solo scenario only: api.reset(seed), then rules.env.task(...)/setup(...))
 *      sampleSeeds       <- baselines/rollouts.py sample_train and harness/cli/lib/arena.mjs sampleTasks
 *      stateKey/candidates/policy lookup <- baselines/policy.py (state_key, candidates, run)
 *      train             <- baselines/train.py (episode, mean, main)
 *      wilson            <- harness/cli/lib/arena.mjs winInterval
 *      evaluate          <- harness/cli/lib/arena.mjs evaluatePolicy
 *  - Tie-breaking differs from upstream on purpose: policy.py uses random.Random.choice (Mersenne Twister),
 *    here ties are broken with seededRandom(policySeed). Training is bit-exact (it uses seeded_random
 *    in both languages); frozen-policy evaluation can differ from upstream only where a state has tied Q values.
 *  - Model "game.digest" is copied from the upstream model file (ga env describe digest of the market package).
 */
(function (root) {
  'use strict';
  var window = {};   // shim: kernel and rules assign window.GAKernel / window.GAME_RULES

  // ===== 1. ga-kernel.js (verbatim) =====
// Game-Anything kernel: turns a pure rules definition into window.__GA__.
// The random generator lives inside the state, so reset/snapshot/restore are exact for free.
(function () {
  function makeKernel(def) {
    let S = null;
    const listeners = [];
    const clone = (x) => JSON.parse(JSON.stringify(x));

    function rand() {
      S._rng = (S._rng + 0x6d2b79f5) >>> 0;
      let t = S._rng;
      t = Math.imul(t ^ (t >>> 15), t | 1);
      t ^= t + Math.imul(t ^ (t >>> 7), t | 61);
      return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
    }
    const tools = {
      rand,
      int: (lo, hi) => lo + Math.floor(rand() * (hi - lo + 1)),
      pick: (arr) => arr[Math.floor(rand() * arr.length)],
      chance: (p) => rand() < p,
      log: (text, kind) => { S.log.push({ t: S.turn, text, kind: kind || 'info' }); if (S.log.length > 60) S.log.shift(); },
    };
    const emit = (ev, a) => listeners.forEach((f) => f(ev, a));

    function reset(seed) {
      seed = (seed >>> 0) || 1;
      S = { _rng: Math.imul(seed, 2654435761) >>> 0, seed, turn: 0, log: [] };
      Object.assign(S, def.init(seed, tools));
      emit('reset');
    }
    function status() { return def.status(S); }
    function legalActions() { return status() === 'playing' ? def.actions(S) : []; }
    function find(a) {
      const id = typeof a === 'string' ? a : a && a.id;
      return legalActions().find((x) => x.id === id);
    }
    function step(a) {
      const act = find(a);
      if (!act) return false;
      def.apply(S, act, tools);
      S.turn += 1;
      emit('step', act);
      return true;
    }
    return {
      def,
      on: (f) => listeners.push(f),
      get S() { return S; },
      api: {
        version: 1,
        reset,
        state: () => clone(S),
        status,
        legalActions: () => clone(legalActions()),
        step,
        progress: () => Math.max(0, Math.min(1, def.progress(S))),
        snapshot: () => clone(S),
        restore: (snap) => { S = clone(snap); emit('restore'); },
        actionTags: (a) => { const act = find(a); return act && def.tags ? def.tags(S, act) : []; },
        phase: () => (def.phase ? String(def.phase(S)) : 'all'),
      },
    };
  }
  window.GAKernel = makeKernel;
})();
  // ===== 2. rules.js (verbatim) =====
// Corner Market: receive crates, set the shelf price, then work the till.
(() => {
  const DAYS = 14, START_CASH = 180, COST = 5;
  const rents = [10, 17, 23, 29, 35, 41, 49];
  const prices = [8, 11, 14];
  const ids = ['player', 'rival'];
  const commands = {
    'crate-half': { id: 'crate-half', label: '6 units', at: 'dock-small', units: 6 },
    'crate-full': { id: 'crate-full', label: '12 units', at: 'dock-large', units: 12 },
    discount: { id: 'discount', label: '$8', at: 'sale-tag', price: 8 },
    premium: { id: 'premium', label: '$14', at: 'premium-tag', price: 14 },
    open: { id: 'open', label: 'Open tills', at: 'register', idle: true },
  };
  const shop = () => ({
    cash: START_CASH, fresh: 0, aged: 0, price: 11, ordered: false, priced: false,
    sales: 0, waste: 0, revenue: 0, restock: 0, reward: 0, unitsSold: 0, unitsWasted: 0,
  });
  const weekday = (s) => (s.day - 1 + s.weekStart) % 7;
  const weather = (s) => s.weather[s.day - 1] ?? s.weather.at(-1);
  const forecast = (s) => 8 + (weekday(s) >= 5 ? 4 : 0) - (weather(s) === 'rain' ? 3 : 0);
  const profit = (store) => store.cash - START_CASH;
  const current = (s) => s.shops[s.active];
  const insolvent = (s) => !s.shops.rival && s.shops.player.cash < 0;
  const terminal = (s) => s.day > DAYS || insolvent(s);
  const score = (s, seat) => profit(s.shops[seat]);

  function actions(s) {
    const store = current(s);
    const available = [];
    if (!store.ordered && !store.priced) {
      if (store.cash >= 6 * COST) available.push(commands['crate-half']);
      if (store.cash >= 12 * COST) available.push(commands['crate-full']);
    }
    if (store.ordered && !store.priced) available.push(commands.discount, commands.premium);
    return [...available, commands.open];
  }

  function settle(s) {
    const events = [];
    for (const [seat, store] of Object.entries(s.shops)) {
      const other = s.shops[seat === 'player' ? 'rival' : 'player'];
      const competition = other ? Math.sign(other.price - store.price) * 2 : 0;
      const demand = Math.max(0, forecast(s) + s.shocks[s.day - 1] + (11 - store.price) + competition);
      const sold = Math.min(store.aged + store.fresh, demand);
      const fromAged = Math.min(store.aged, sold);
      store.waste = store.aged - fromAged;
      store.aged = store.fresh - (sold - fromAged);
      store.fresh = 0;
      store.sales = sold;
      store.unitsSold += sold;
      store.unitsWasted += store.waste;
      store.revenue = sold * store.price;
      store.reward = store.revenue - s.rent;
      store.cash += store.reward;
      events.push({ kind: 'register', seat, revenue: store.revenue, waste: store.waste, at: 'register' });
    }
    // Both tills settle against the committed prices before either store's prices reset.
    for (const store of Object.values(s.shops)) {
      store.ordered = false;
      store.priced = false;
      store.price = prices[1];
    }
    s.day++;
    s.active = 'player';
    return events;
  }

  function apply(s, action) {
    for (const store of Object.values(s.shops)) store.reward = 0;
    const store = current(s);
    if (action.units) {
      store.restock = action.units * COST;
      store.cash -= store.restock;
      store.reward = -store.restock;
      store.fresh += action.units;
      store.ordered = true;
      s.events = [{ kind: 'delivery', seat: s.active, at: action.at }];
    } else if (action.price) {
      store.price = action.price;
      store.priced = true;
      s.events = [{ kind: 'price', seat: s.active, at: action.at }];
    } else if (s.shops.rival && s.active === 'player') {
      s.active = 'rival';
      s.events = [];
    } else {
      s.events = settle(s);
    }
  }

  function expectedValue(s, store, price, units = 0) {
    const fresh = store.fresh + units;
    return [-3, -2, -1, 0, 1, 2, 3].reduce((sum, shock) => {
      const demand = Math.max(0, forecast(s) + 11 - price + shock);
      const sold = Math.min(store.aged + fresh, demand);
      const carry = Math.max(0, fresh - Math.max(0, sold - store.aged));
      return sum + (sold * price + (s.day < DAYS ? carry * 4 : 0)) / 7;
    }, 0);
  }

  function orderValue(s, store, units) {
    return Math.max(...prices.map((price) => expectedValue(s, store, price, units))) - units * COST;
  }

  function verify(s, seat) {
    const own = score(s, seat);
    const other = s.shops[seat === 'player' ? 'rival' : 'player'];
    const margin = other ? own - profit(other) : own - s.target;
    return { metrics: { expired: s.shops[seat].unitsWasted }, success: other ? margin > 0 : margin >= 0, score: own,
      outcome: other && margin === 0 ? 'draw' : margin >= 0 ? 'won' : 'lost' };
  }

  window.GAME_RULES = {
    init(_seed, t) {
      return {
        day: 1, days: DAYS, rent: rents[3], target: 130, weekStart: t.int(0, 6),
        weather: Array.from({ length: DAYS }, () => t.chance(0.35) ? 'rain' : 'fair'),
        shocks: Array.from({ length: DAYS }, () => t.int(-3, 3)),
        active: 'player', shops: { player: shop() }, events: [],
      };
    },
    actions,
    apply,
    status: (s) => terminal(s) ? (verify(s, 'player').success ? 'won' : 'lost') : 'playing',
    progress(s) {
      const store = s.shops.player;
      const inventory = store.ordered && !store.priced
        ? orderValue(s, store, 0)
        : expectedValue(s, store, store.price);
      return (score(s, 'player') + inventory + 150) / 620 + (s.day - 1) / DAYS * 0.15;
    },
    phase: (s) => s.day <= 2 ? 'delivery' : s.day <= 9 ? 'turnover' : 'weekend',
    tags(s, action) {
      const store = current(s);
      if (action.units) {
        const small = orderValue(s, store, 6);
        const large = orderValue(s, store, 12);
        if (action.units === 12 && small > large + 3) return ['K1:violate'];
        if (action.units === 6 && small > large + 3) return ['K1:follow'];
        if (action.units === 12 && large > small + 3) return ['K1:follow'];
        return [];
      }
      if (store.ordered && !store.priced) {
        const price = action.price ?? store.price;
        const expected = expectedValue(s, store, price);
        const best = orderValue(s, store, 0);
        if (expected < best - 3) return ['K2:violate'];
        if (expected >= best - 1) return ['K2:follow'];
      }
      return [];
    },
    env: {
      seats: (s) => ids.filter((id) => Object.hasOwn(s.shops, id)),
      active: (s) => s.active,
      observe(s, seat) {
        const store = s.shops[seat];
        return {
          day: Math.min(s.day, DAYS), days: DAYS, weekday: weekday(s), weather: weather(s),
          forecast: forecast(s), cash: store.cash, fresh: store.fresh, aged: store.aged,
          price: store.price, sales: store.sales, waste: store.waste, rent: s.rent,
          target: s.target, rival: Boolean(s.shops.rival),
        };
      },
      reward: (s, seat) => s.shops[seat].reward,
      task(task, random) {
        return {
          rent: rents[task.difficulty],
          target: 130,
          weekStart: Math.floor(random() * 7),
          rival: task.scenario === 'rival',
        };
      },
      setup(s, { spec }) {
        s.rent = spec.rent;
        s.target = spec.target;
        s.weekStart = spec.weekStart;
        if (spec.rival) s.shops.rival = shop();
      },
      verify,
      counterfactual(s) {
        const variants = [
          { ...s, _rng: (s._rng + 1234567) >>> 0 },
          { ...s, seed: (s.seed ^ 561) >>> 0 },
          { ...s, shocks: s.shocks.map((shock) => shock + 1) },
        ];
        if (s.day < DAYS) variants.push({
          ...s, weather: s.weather.map((value, day) => day < s.day ? value : value === 'rain' ? 'fair' : 'rain'),
        });
        if (s.shops.rival && !terminal(s)) {
          for (const seat of ids) {
            const opponent = ids.find((id) => id !== seat);
            const privateState = JSON.parse(JSON.stringify(s));
            privateState.shops[opponent].fresh += 17;
            privateState.shops[opponent].cash += 42;
            privateState.shops[opponent].price = s.shops[opponent].price === 14 ? 8 : 14;
            variants.push({ state: privateState, privateTo: [seat] });
          }
        }
        return variants;
      },
    },
  };
})();

  // ===== 3. env layer, seeding, trainer, policy, evaluation =====
  var makeKernel = window.GAKernel, RULES = window.GAME_RULES, ENV = RULES.env;
  var DAYS = 14, START_CASH = 180;
  var TRAIN = { from: 100000, to: 199999 }, HELDOUT = { from: 400000, to: 499999 };
  var DEFAULT_FEATURES = [
    { field: 'forecast', width: 2 }, { field: 'aged', width: 2 }, { field: 'fresh', width: 3 },
    { field: 'price', width: 3 }, { field: 'day', width: 7 },
  ];
  var GAMMA = 0.9, ALPHA = 0.22, MAX_STEPS = 100;     // MAX_STEPS = ga.json playtest.maxSteps
  var GAME = { id: 'env-market', version: '0.1.0',
    digest: '748c3b48f5dc98c60e2fcc5c8c72b628d2c38c99ed274c4c20965c6ecb306667' };
  var VERSION = { upstream: 'https://github.com/HKUDS/Game-Anything',
    upstreamCommit: '0e13dda66d07930737231707b5ca2a9b7841c6f1', license: 'MIT', modelFormat: 'ga.baselines.v2', game: GAME };

  // baselines/rollouts.py seeded_random == env-runtime.mjs seededRandom
  function seededRandom(seed) {
    var state = seed >>> 0;
    return function () {
      state = (state + 0x6d2b79f5) >>> 0;
      var mixed = Math.imul(state ^ (state >>> 15), state | 1);
      mixed ^= mixed + Math.imul(mixed ^ (mixed >>> 7), mixed | 61);
      return ((mixed ^ (mixed >>> 14)) >>> 0) / 4294967296;
    };
  }

  // Slice [offset, offset+n) of the seeded partial shuffle of a split (rollouts.sample_train / arena.sampleTasks).
  function sampleSeeds(range, n, offset, sampleSeed) {
    var size = range.to - range.from + 1;
    if (!(n >= 1) || !(offset >= 0) || offset + n > size) throw new Error('Invalid task split or sample size');
    var draw = seededRandom(sampleSeed), swapped = new Map(), seeds = [];
    for (var i = 0; i < offset + n; i++) {
      var j = i + Math.floor(draw() * (size - i));
      var pick = swapped.has(j) ? swapped.get(j) : j;
      swapped.set(j, swapped.has(i) ? swapped.get(i) : i);
      swapped.delete(i);
      if (i >= offset) seeds.push(range.from + pick);
    }
    return seeds;
  }
  function trainSeeds(n, offset) { return sampleSeeds(TRAIN, n, offset || 0, 349129); }
  // The tasks `ga arena --split heldout --n N` plays. policySeed is the arena's per-episode policy seed.
  function heldoutTasks(n, opts) {
    opts = opts || {};
    var difficulty = opts.difficulty == null ? 3 : opts.difficulty, offset = opts.offset || 0;
    return sampleSeeds(HELDOUT, n, offset, opts.sampleSeed == null ? 349129 : opts.sampleSeed).map(function (seed, i) {
      return { seed: seed, split: 'heldout', difficulty: difficulty, policySeed: (0x73291a00 + i * 47) >>> 0 };
    });
  }

  // One solo episode of Corner Market. Same construction as `ga env` reset({seed, split, difficulty}):
  // kernel reset(seed) draws weather/shocks from the kernel RNG, then setup() overrides rent/target/weekStart.
  function Env(seed, split, difficulty, track) {
    if (!(difficulty >= 0 && difficulty <= 6) || difficulty % 1) throw new Error('Unknown task difficulty ' + difficulty);
    var kernel = makeKernel(RULES), api = kernel.api;
    api.reset(seed);
    var spec = ENV.task({ seed: seed, split: split, difficulty: difficulty }, seededRandom(seed));
    ENV.setup(kernel.S, { spec: spec });
    var self = {
      seed: seed, split: split, difficulty: difficulty, log: [],
      task: { seed: seed, split: split, difficulty: difficulty, rent: spec.rent, target: spec.target, weekStart: spec.weekStart },
      get S() { return kernel.S; },
      observe: function () { return ENV.observe(kernel.S, 'player'); },
      legal: function () { return self.status() === 'playing' ? RULES.actions(kernel.S) : []; },
      status: function () { return api.status(); },
      verify: function () { return self.status() === 'playing' ? null : ENV.verify(kernel.S, 'player'); },
      step: function (id) {
        var before = track ? self.observe() : null;
        if (!api.step(id)) throw new Error('Illegal action ' + id);
        var S = kernel.S, shop = S.shops.player;
        if (before && id === 'open') self.log.push({
          day: before.day, weekday: before.weekday, weather: before.weather, forecast: before.forecast,
          aged: before.aged, order: before.fresh, price: before.price, sold: shop.sales, waste: shop.waste,
          revenue: shop.revenue, rent: S.rent, cash: shop.cash, leftover: shop.aged,
        });
        return ENV.reward(S, 'player');
      },
    };
    return self;
  }

  function result(env) {
    var v = env.verify(), shop = env.S.shops.player;
    return v && { success: v.success, outcome: v.outcome, score: v.score, expired: v.metrics.expired,
      cash: shop.cash, profit: shop.cash - START_CASH, target: env.S.target };
  }

  // ---- human player ----
  function newGame(seed, opts) {
    opts = opts || {};
    var env = Env(seed, opts.split || 'showcase', opts.difficulty == null ? 3 : opts.difficulty, true);
    return {
      task: env.task, log: env.log,
      observe: env.observe,
      legal: function () {
        return env.legal().map(function (a) {
          var out = { id: a.id, label: a.label };
          if (a.units) out.units = a.units;
          if (a.price) out.price = a.price;
          return out;
        });
      },
      step: function (id) {
        var reward = env.step(id);
        return { reward: reward, done: env.status() !== 'playing',
          events: env.S.events.map(function (e) { return Object.assign({}, e); }) };
      },
      status: env.status,
      result: function () { return result(env); },
    };
  }

  // ---- policy (baselines/policy.py) ----
  function stateKey(observation, features) {
    return JSON.stringify(features.map(function (f) {
      var v = observation[f.field], ratio = typeof v === 'number' ? v / f.width : NaN;
      return Number.isFinite(ratio) && Math.abs(Math.floor(ratio)) <= 9007199254740991 ? Math.floor(ratio) : null;
    }));
  }

  function choose(model, kind, rng, obs, legal) {
    if (kind === 'random') return legal[Math.floor(rng() * legal.length)].id;
    var table = model[kind], est = table.states[stateKey(obs, model.features)] || {}, best = -Infinity, pool = [];
    legal.forEach(function (a) {
      var k = '0:' + a.id, v = est[k] !== undefined ? est[k] : (table.prior[k] !== undefined ? table.prior[k] : 0);
      if (v > best) { best = v; pool = []; }
      if (v === best) pool.push(a.id);
    });
    return pool[Math.floor(rng() * pool.length)];
  }

  function play(model, kind, seed, split, difficulty, policySeed, track) {
    var env = Env(seed, split, difficulty, track), rng = seededRandom(policySeed), actions = [];
    while (env.status() === 'playing') {
      var id = choose(model, kind, rng, env.observe(), env.legal());
      actions.push(id);
      env.step(id);
    }
    return { env: env, actions: actions, result: result(env) };
  }

  // Same task as the human game; the AI plays it with the frozen policy.
  function playPolicy(model, kind, seed, opts) {
    opts = opts || {};
    var g = play(model, kind, seed, opts.split || 'showcase', opts.difficulty == null ? 3 : opts.difficulty,
      opts.policySeed == null ? 0x73291a00 : opts.policySeed, true);
    var r = g.result;
    return { seed: seed, log: g.env.log, result: r, actions: g.actions, won: r.success, cash: r.cash,
      profit: r.profit, expired: r.expired, task: g.env.task };
  }

  // arena.mjs winInterval (Wilson 95%)
  function wilson(wins, n) {
    if (!n) return [0, 1];
    var p = wins / n, z = 1.959963984540054, w = z * z / n, mid = (p + w / 2) / (1 + w);
    var radius = z * Math.sqrt((p * (1 - p) + w / 4) / n) / (1 + w);
    return [wins === 0 ? 0 : Math.max(0, mid - radius), wins === n ? 1 : Math.min(1, mid + radius)];
  }

  // arena.evaluatePolicy on the heldout split: n tasks, frozen policy, win = verifier success.
  function evaluate(model, kind, opts) {
    opts = opts || {};
    var n = opts.n || 64, difficulty = opts.difficulty == null ? 3 : opts.difficulty;
    var tasks = heldoutTasks(n, { difficulty: difficulty, sampleSeed: opts.seed, offset: opts.offset });
    var games = tasks.map(function (t) {
      var r = play(model, kind, t.seed, 'heldout', difficulty, t.policySeed, false).result;
      return { seed: t.seed, cash: r.cash, profit: r.profit, won: r.success, expired: r.expired };
    });
    var wins = games.filter(function (g) { return g.won; }).length;
    return { wins: wins, n: n, rate: wins / n, interval: wilson(wins, n), games: games };
  }

  // ---- trainer (baselines/train.py) ----
  function mean(table, counts, key, value) {
    counts[key] = (counts[key] || 0) + 1;
    var previous = table[key] || 0;
    table[key] = previous + (value - previous) / counts[key];
  }
  function entry(map, key) { return map[key] || (map[key] = {}); }

  function train(opts) {
    var n = opts.n, offset = opts.offset || 0, difficulty = opts.difficulty == null ? 3 : opts.difficulty;
    var features = opts.features || DEFAULT_FEATURES, onProgress = opts.onProgress;
    var seeds = trainSeeds(n, offset), tick = Math.max(1, Math.ceil(n / 100));
    var greedy = {}, q = {}, counts = {}, prior = {}, priorCounts = {}, decisions = 0;
    seeds.forEach(function (seed, index) {
      if (onProgress && index % tick === 0) onProgress(index, n);
      var epsilon = Math.max(0.15, 0.7 * (1 - index / n));
      var env = Env(seed, 'train', difficulty, false), draw = seededRandom((0xAB549C93 + index * 47) >>> 0);
      var steps = [], rewards = [];
      while (env.status() === 'playing') {
        if (rewards.length >= MAX_STEPS) throw new Error('Training episode exceeded its declared limit');
        var state = stateKey(env.observe(), features), options = env.legal().map(function (a) { return a.id; });
        var pool = options;
        if (draw() >= epsilon) {
          var values = q[state] || {};
          var best = Math.max.apply(null, options.map(function (id) { return values['0:' + id] || 0; }));
          pool = options.filter(function (id) { return (values['0:' + id] || 0) === best; });
        }
        var id = pool[Math.floor(draw() * pool.length)];
        steps.push({ state: state, id: id, options: options });
        rewards.push(env.step(id));
      }
      steps.forEach(function (s, i) {
        var key = '0:' + s.id, reward = rewards[i];
        mean(entry(greedy, s.state), entry(counts, s.state), key, reward);
        mean(prior, priorCounts, key, reward);
        var target = reward, following = steps[i + 1];
        if (following) {
          var est = q[following.state] || {};
          target += GAMMA * Math.max.apply(null, following.options.map(function (id) { return est['0:' + id] || 0; }));
        }
        var row = entry(q, s.state), previous = row[key] || 0;
        row[key] = previous + ALPHA * (target - previous);
        decisions++;
      });
    });
    if (onProgress) onProgress(n, n);
    var qPrior = {}, qCounts = {};
    Object.keys(q).forEach(function (s) {
      Object.keys(q[s]).forEach(function (k) { mean(qPrior, qCounts, k, q[s][k]); });
    });
    return {
      format: 'ga.baselines.v2', game: GAME,
      training: { split: 'train', difficulty: difficulty, n: n, offset: offset, decisions: decisions, states: Object.keys(greedy).length },
      features: features,
      greedy: { states: greedy, prior: prior },
      qLearning: { states: q, prior: qPrior },
    };
  }

  var API = { VERSION: VERSION, DEFAULT_FEATURES: DEFAULT_FEATURES, seededRandom: seededRandom, trainSeeds: trainSeeds,
    heldoutTasks: heldoutTasks, train: train, evaluate: evaluate, newGame: newGame, playPolicy: playPolicy,
    wilson: wilson, stateKey: stateKey };
  root.GAEngine = API;
  if (typeof module !== 'undefined' && module.exports) module.exports = API;
})(typeof self !== 'undefined' ? self : globalThis);
