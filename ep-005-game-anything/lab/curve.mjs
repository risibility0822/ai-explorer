// Learning curve, feature ablation and difficulty sweep with our JS engine (frozen Q policy on heldout-64).
// Run INSIDE the sandbox:  node /work/ep5/lab/curve.mjs   (writes /work/ep5/out/curve.json)
import { createRequire } from 'node:module';
import { execFileSync } from 'node:child_process';
import { writeFileSync, mkdirSync, rmSync } from 'node:fs';
const E = createRequire(import.meta.url)('../engine.js');
const OUT = '/work/ep5/out', SRC = '/work/src/ga', PKG = 'harness/agent-api/examples/market';
mkdirSync(OUT, { recursive: true });
const F = E.DEFAULT_FEATURES, HELD = 64;
const RENTS = [10, 17, 23, 29, 35, 41, 49];   // rules.js `rents`, indexed by difficulty

function fit(n, offset, features = F, difficulty = 3) {
  const t = Date.now();
  const model = E.train({ n, offset, features, difficulty });
  return { model, ms: Date.now() - t, states: model.training.states };
}
const wins = (model, kind, difficulty = 3) => E.evaluate(model, kind, { n: HELD, difficulty }).wins;
const stats = (a) => { const s = [...a].sort((x, y) => x - y), m = s.length >> 1;
  return { min: s[0], median: s.length % 2 ? s[m] : (s[m - 1] + s[m]) / 2, max: s.at(-1), mean: a.reduce((x, y) => x + y, 0) / a.length }; };

// learning curve: 5 disjoint training slices per n
const learning = [3, 12, 48, 192, 768, 1536].map((n) => {
  const runs = [0, 1, 2, 3, 4].map((k) => {
    const { model, ms, states } = fit(n, k * n);
    return { offset: k * n, wins: wins(model, 'qLearning'), ms, states };
  });
  return { n, runs, ...stats(runs.map((r) => r.wins)), msMedian: stats(runs.map((r) => r.ms)).median };
});

// random / greedy references at n=768, offset 0
const ref = fit(768, 0).model;
const baselines = { n: 768, random: { wins: wins(null, 'random') }, greedy: { wins: wins(ref, 'greedy') },
  qLearning: { wins: wins(ref, 'qLearning') } };

// feature ablation (n=768, offset 0)
const byName = Object.fromEntries(F.map((f) => [f.field, f]));
const sets = [['none', []], ...F.map((f) => [f.field, [f]]), ['all five', F],
  ['all but forecast', F.filter((f) => f.field !== 'forecast')]];
const ablation = sets.map(([label, features]) => {
  const { model, ms, states } = fit(768, 0, features);
  return { label, features, wins: wins(model, 'qLearning'), greedyWins: wins(model, 'greedy'), states, ms };
});

// difficulty sweep (train and test at the same difficulty, n=768)
const difficulty = [0, 1, 2, 3, 4, 5, 6].map((d) => {
  const { model } = fit(768, 0, F, d);
  return { difficulty: d, rent: RENTS[d], qWins: wins(model, 'qLearning', d), randomWins: wins(null, 'random', d),
    greedyWins: wins(model, 'greedy', d) };
});

// robustness of the ablation: same feature sets over 5 disjoint training slices, n=768 and n=1536
const without = (field) => F.filter((f) => f.field !== field);
const robustSets = [['all five', F], ['none', []], ...F.map((f) => ['all but ' + f.field, without(f.field)])];
const ablationRobust = [768, 1536].map((n) => ({ n, sets: robustSets.map(([label, features]) => {
  const runs = [0, 1, 2, 3, 4].map((k) => { const { model, states } = fit(n, k * n, features);
    return { offset: k * n, wins: wins(model, 'qLearning'), states }; });
  return { label, features, runs, ...stats(runs.map((r) => r.wins)), states: stats(runs.map((r) => r.states)).median };
}) }));

// cross-check two curve points against upstream train.py + upstream arena
const crossCheck = [48, 1536].map((n) => {
  const pyPath = `${OUT}/model-py-n${n}.json`;
  rmSync(pyPath, { force: true });
  const run = (cmd, args, env = {}) => execFileSync(cmd, args, { cwd: SRC, env: { ...process.env, ...env }, encoding: 'utf8', maxBuffer: 1 << 28 });
  run('python3', ['-B', 'harness/agent-api/baselines/train.py', PKG, '--out', pyPath, '--n', String(n),
    '--features', 'forecast:2,aged:2,fresh:3,price:3,day:7']);
  const arena = JSON.parse(run('node', ['harness/cli/ga.mjs', 'arena', PKG, '--split', 'heldout', '--n', '64',
    '--policies', 'harness/agent-api/baselines/q-learning.py'], { GA_BASELINE_MODEL: pyPath }));
  const py = JSON.parse(execFileSync('cat', [pyPath], { encoding: 'utf8' }));
  const { model } = fit(n, 0);
  return { n, jsWins: wins(model, 'qLearning'), pyArenaWins: arena.table[0].wins, jsStates: model.training.states,
    pyStates: py.training.states, jsDecisions: model.training.decisions, pyDecisions: py.training.decisions };
});

const result = { meta: { upstreamCommit: E.VERSION.upstreamCommit, difficulty: 3, features: F, heldoutN: HELD },
  learning, baselines, ablation, difficulty, crossCheck, ablationRobust };
writeFileSync(OUT + '/curve.json', JSON.stringify(result, null, 1) + '\n');
console.log(JSON.stringify({ learning: learning.map(({ n, runs, ...s }) => ({ n, wins: runs.map((r) => r.wins), ...s })),
  baselines, ablation: ablation.map(({ label, wins, greedyWins, states }) => ({ label, wins, greedyWins, states })),
  difficulty, crossCheck,
  ablationRobust: ablationRobust.map(({ n, sets }) => ({ n, sets: sets.map(({ label, runs, min, median, max, states }) =>
    ({ label, wins: runs.map((r) => r.wins), min, median, max, states })) })) }, null, 1));
