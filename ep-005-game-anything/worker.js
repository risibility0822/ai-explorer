// 訓練與考試都在背景執行緒跑，頁面不會卡住。engine.js 跟頁面用的是同一份。
importScripts('engine.js');
self.onmessage = (e) => {
  const { job, n, difficulty, features } = e.data;
  try {
    const t0 = performance.now();
    const model = GAEngine.train({ n, difficulty, features, onProgress: (i, total) => self.postMessage({ type: 'progress', job, i, n: total }) });
    const secs = (performance.now() - t0) / 1000;
    const opts = { n: 64, difficulty };
    const exam = {
      q: GAEngine.evaluate(model, 'qLearning', opts),
      r: GAEngine.evaluate(null, 'random', opts),
      g: GAEngine.evaluate(model, 'greedy', opts),
    };
    self.postMessage({ type: 'done', job, model, secs, exam });
  } catch (err) {
    self.postMessage({ type: 'error', job, message: String((err && err.message) || err) });
  }
};
