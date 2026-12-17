// Parity check: our JS engine vs upstream Python trainer + upstream `ga arena`.
// Run INSIDE the sandbox (it executes the upstream clone):  node /work/ep5/lab/parity.mjs
// Layout in /work: ep5/engine.js, ep5/lab/parity.mjs, src/ga (upstream clone), ep5/out (results)
import { createRequire } from 'node:module';
import { execFileSync } from 'node:child_process';
import { readFileSync, writeFileSync, mkdirSync, rmSync } from 'node:fs';
const E = createRequire(import.meta.url)('../engine.js');
const SRC = '/work/src/ga', OUT = '/work/ep5/out', PKG = 'harness/agent-api/examples/market';
const FEATURES = 'forecast:2,aged:2,fresh:3,price:3,day:7';
mkdirSync(OUT, { recursive: true });
const sh = (cmd, args, env = {}) => execFileSync(cmd, args, { cwd: SRC, env: { ...process.env, ...env },
  encoding: 'utf8', maxBuffer: 1 << 28 });

// a) train both
const pyPath = OUT + '/model-py.json', jsPath = OUT + '/model-js.json';
rmSync(pyPath, { force: true });
let t = Date.now();
sh('python3', ['-B', 'harness/agent-api/baselines/train.py', PKG, '--out', pyPath, '--n', '768', '--features', FEATURES]);
const pyMs = Date.now() - t;
t = Date.now();
const js = E.train({ n: 768 });
const jsMs = Date.now() - t;
writeFileSync(jsPath, JSON.stringify(js) + '\n');
const py = JSON.parse(readFileSync(pyPath, 'utf8'));

const IDS = ['crate-half', 'crate-full', 'discount', 'premium', 'open'].map((id) => '0:' + id);
function compare(kind) {
  const a = py[kind], b = js[kind];
  const sa = new Set(Object.keys(a.states)), sb = new Set(Object.keys(b.states));
  const both = [...sa].filter((s) => sb.has(s));
  let entriesPy = 0, entriesJs = 0, entriesCommon = 0, maxAbs = 0;
  for (const s of new Set([...sa, ...sb])) {
    const x = a.states[s] || {}, y = b.states[s] || {};
    entriesPy += Object.keys(x).length; entriesJs += Object.keys(y).length;
    for (const k of Object.keys(x)) if (k in y) { entriesCommon++; maxAbs = Math.max(maxAbs, Math.abs(x[k] - y[k])); }
  }
  let priorDiff = 0;
  for (const k of new Set([...Object.keys(a.prior), ...Object.keys(b.prior)])) {
    priorDiff = Math.max(priorDiff, Math.abs((a.prior[k] ?? NaN) - (b.prior[k] ?? NaN)));
  }
  // decision = set of best keys among all 5 actions with prior fallback (what policy.py would tie-break over)
  const best = (table, s) => {
    const v = IDS.map((k) => table.states[s]?.[k] ?? table.prior[k] ?? 0), m = Math.max(...v);
    return IDS.filter((_, i) => v[i] === m).join();
  };
  const union = [...new Set([...sa, ...sb])];
  const same = union.filter((s) => best(a, s) === best(b, s)).length;
  return { statesPy: sa.size, statesJs: sb.size, statesCommon: both.length, entriesPy, entriesJs, entriesCommon,
    maxAbsDiffValues: maxAbs, maxAbsDiffPrior: priorDiff, decisionsIdentical: same, decisionsTotal: union.length };
}
const tables = { trainMs: { python: pyMs, js: jsMs }, trainingPy: py.training, trainingJs: js.training,
  q: compare('qLearning'), greedy: compare('greedy') };

// b) upstream arena on both models (random + greedy + q-learning policies)
const base = 'harness/agent-api/baselines/';
const policies = ['random-policy.py', 'greedy.py', 'q-learning.py'].map((p) => base + p).join(',');
function arena(tag, model) {
  const trace = `${OUT}/trace-${tag}.json`;
  rmSync(trace, { force: true });
  const out = sh('node', ['harness/cli/ga.mjs', 'arena', PKG, '--split', 'heldout', '--n', '64', '--policies', policies,
    '--trace', trace], { GA_BASELINE_MODEL: model });
  writeFileSync(`${OUT}/arena-${tag}.json`, out);
  const stdout = JSON.parse(out), full = JSON.parse(readFileSync(trace, 'utf8'));
  const per = {};
  for (const row of full.table) {
    per[row.policy.split('/').pop().replace('.py', '')] = {
      wins: row.wins, n: row.n,
      won: row.episodes.map((e) => Object.values(e.outcomes)[0].success),
      score: row.episodes.map((e) => Object.values(e.outcomes)[0].score),
      seeds: row.episodes.map((e) => e.task.seed),
    };
  }
  return { stdoutSeeds: stdout.tasks.map((x) => x.seed), per };
}
const aJs = arena('js', jsPath), aPy = arena('py', pyPath);

// c) JS evaluate on both models, per-game comparison against the arena
const jsSeeds = E.heldoutTasks(64).map((x) => x.seed);
const sameSeeds = JSON.stringify(jsSeeds) === JSON.stringify(aJs.stdoutSeeds)
  && JSON.stringify(jsSeeds) === JSON.stringify(aPy.stdoutSeeds);
const slim = (r) => ({ wins: r.wins, n: r.n, rate: r.rate, interval: r.interval });
function vs(arenaRun, name, r) {
  const a = arenaRun.per[name];
  const gameDiffs = r.games.filter((g, i) => g.won !== a.won[i] || g.seed !== a.seeds[i]).length;
  return { engine: slim(r), arena: { wins: a.wins, n: a.n }, gamesDisagreeing: gameDiffs };
}
const jsModel = {
  qLearning: vs(aJs, 'q-learning', E.evaluate(js, 'qLearning')),
  greedy: vs(aJs, 'greedy', E.evaluate(js, 'greedy')),
  random: vs(aJs, 'random-policy', E.evaluate(null, 'random')),
};
const pyModel = {
  qLearning: vs(aPy, 'q-learning', E.evaluate(py, 'qLearning')),
  greedy: vs(aPy, 'greedy', E.evaluate(py, 'greedy')),
};
const result = {
  meta: { upstreamCommit: E.VERSION.upstreamCommit, n: 768, difficulty: 3, features: FEATURES, heldoutN: 64 },
  tables, seeds: { sameAsArena: sameSeeds, count: jsSeeds.length, first5: jsSeeds.slice(0, 5) },
  arena: { jsModel: Object.fromEntries(Object.entries(aJs.per).map(([k, v]) => [k, { wins: v.wins, n: v.n }])),
    pyModel: Object.fromEntries(Object.entries(aPy.per).map(([k, v]) => [k, { wins: v.wins, n: v.n }])) },
  engine: { jsModel, pyModel },
  perGame: { seeds: jsSeeds, arenaQ_jsModel: aJs.per['q-learning'].won, arenaQ_pyModel: aPy.per['q-learning'].won },
};
writeFileSync(OUT + '/parity.json', JSON.stringify(result, null, 1) + '\n');
console.log(JSON.stringify({ tables, seeds: result.seeds, arena: result.arena,
  engine: JSON.parse(JSON.stringify(result.engine, (k, v) => (k === 'interval' ? undefined : v))) }, null, 1));
