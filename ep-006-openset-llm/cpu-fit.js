/* CPU 試跑單的判斷邏輯（瀏覽器與 node 共用同一份）。
   cpuPath() 逐字移植 openset-llm 的 install.sh 的 cpu_path()（commit e817f14，v0.3.8，第 114–138 行）；
   lab/parity_cpu_path.js 用 15 組 CPU 跟原版 shell 逐字對答案。
   記憶體下限（MIN_RAM_KB）與模型大小來自 install.sh 與官方 docs/models.md。 */
(function (root) {
  'use strict';

  // ---- install.sh 的 cpu_path()：前後加空白、整字比對 ----
  function cpuPath(arch, flagsString) {
    var flags = new Set(String(flagsString || '').split(/\s+/).filter(Boolean));
    function has(w) { return flags.has(w); }
    if (arch === 'x86_64' || arch === 'amd64') {
      if (has('avx512f') && has('avx512bw') && has('avx512_vnni') && has('avx512vbmi'))
        return { kind: 'fast', text: 'AVX-512 VNNI + VBMI: full fast path' };
      if (has('avx512f') && has('avx512bw') && has('avx512_vnni'))
        return { kind: 'partial', text: 'AVX-512 VNNI without VBMI: partial fast path (slower than the full one)' };
      if (has('avx512f') && has('avx2') && has('fma') && has('f16c'))
        return { kind: 'avx2', text: 'AVX-512 without VNNI: the 256-bit kernels (not measured on this CPU class)' };
      if (has('avx2') && has('fma') && has('f16c') && has('avx_vnni'))
        return { kind: 'avx2', text: 'AVX2 + AVX-VNNI, no AVX-512: the 256-bit kernels (checked under an emulated CPU of this kind; not measured on one yet)' };
      if (has('avx2') && has('fma') && has('f16c'))
        return { kind: 'avx2', text: "AVX2, no AVX-512: the 256-bit kernels (0.7x of the AVX-512 path's plain decoding speed on an Ice Lake server with AVX-512 disabled)" };
      if (has('avx2'))
        return { kind: 'fallback', text: "AVX2 without FMA: the fork's own ternary kernel. It will run, slowly" };
      return { kind: 'fallback', text: 'no AVX2: the generic kernel. It will run, slowly' };
    }
    if (arch === 'aarch64' || arch === 'arm64')
      return { kind: 'fallback', text: "ARM: builds and runs on the fork's own kernel; not yet tuned or measured" };
    return { kind: 'unsupported', text: arch + ' is not supported' };
  }

  // ---- 模型：RAM 下限（install.sh MIN_RAM_KB）與下載量（官方 docs/models.md）----
  var MODELS = [
    { id: '27b', name: '27B', minKB: 7600000, dlGB: 7.3 },
    { id: '27b-2.5', name: '27B（2.5 版）', minKB: 7600000, dlGB: 6.2 },
    { id: '9b', name: '9B', minKB: 3500000, dlGB: 4.7 },
    { id: '4b', name: '4B', minKB: 3500000, dlGB: 2.2 },
    { id: '2b', name: '2B', minKB: 1800000, dlGB: 0.4 }
  ];

  function num(s) { var n = parseInt(s, 10); return isNaN(n) ? null : n; }

  // 取 lscpu 的一行：key 必須在行首（允許縮排），避免 "NUMA node0 CPU(s):" 被當成 "CPU(s):"
  function field(text, key) {
    var re = new RegExp('^[ \\t]*' + key.replace(/[().]/g, '\\$&') + '[ \\t]*:[ \\t]*(.*?)[ \\t]*$', 'm');
    var m = re.exec(text);
    return m ? m[1] : null;
  }

  function parse(text) {
    text = String(text || '').replace(/\r/g, '');
    var warnings = [];
    var out = { arch: null, model: null, logical: null, threadsPerCore: null, physical: null,
      flags: [], memMiB: null, source: null, warnings: warnings };

    var archL = field(text, 'Architecture');
    if (archL) {
      out.source = 'lscpu';
      out.arch = archL.trim();
      var m = field(text, 'Model name');
      out.model = (m && m !== '-') ? m : null;
      out.logical = num(field(text, 'CPU(s)'));
      out.threadsPerCore = num(field(text, 'Thread(s) per core'));
      var cps = num(field(text, 'Core(s) per socket'));
      if (cps === null) cps = num(field(text, 'Core(s) per cluster'));
      var sk = num(field(text, 'Socket(s)'));
      if (sk === null) sk = num(field(text, 'Cluster(s)'));
      if (sk === null) sk = 1;
      if (cps !== null) out.physical = cps * sk;
      else if (out.logical !== null) out.physical = Math.max(1, Math.round(out.logical / (out.threadsPerCore || 1)));
      var fl = field(text, 'Flags');
      if (fl === null) fl = field(text, 'Features');
      if (fl) out.flags = fl.split(/\s+/).filter(Boolean);
    } else {
      var fm = /^[ \t]*(flags|Features)[ \t]*:[ \t]*(.*?)[ \t]*$/m.exec(text);
      var procs = text.match(/^[ \t]*processor[ \t]*:/gm);
      if (fm || procs) {
        out.source = 'cpuinfo';
        if (fm) {
          out.flags = fm[2].split(/\s+/).filter(Boolean);
          out.arch = fm[1] === 'flags' ? 'x86_64' : 'aarch64';
        }
        var mn = /^[ \t]*model name[ \t]*:[ \t]*(.*?)[ \t]*$/m.exec(text);
        out.model = mn ? mn[1] : null;
        out.logical = procs ? procs.length : null;
        var cc = /^[ \t]*cpu cores[ \t]*:[ \t]*(\d+)/m.exec(text);
        if (cc) {
          var ids = new Set();
          var re = /^[ \t]*physical id[ \t]*:[ \t]*(\d+)/gm, mm;
          while ((mm = re.exec(text))) ids.add(mm[1]);
          out.physical = parseInt(cc[1], 10) * (ids.size || 1);
        }
        if (out.logical === null && out.physical !== null) out.logical = out.physical;
        if (out.physical === null && out.logical !== null) {
          out.physical = out.logical;
          warnings.push('/proc/cpuinfo 沒有 cpu cores，先把邏輯執行緒數當成核心數；請改貼 lscpu 才準。');
        }
        if (out.logical && out.physical) out.threadsPerCore = out.logical / out.physical;
      }
    }

    // 記憶體：free -m 的 Mem: 第一個數字（MiB），或 MemTotal: N kB
    var fm2 = /^[ \t]*Mem:[ \t]+(\d+)/m.exec(text);
    var mt = /^[ \t]*MemTotal:[ \t]*(\d+)[ \t]*kB/m.exec(text);
    if (fm2) out.memMiB = parseInt(fm2[1], 10);
    else if (mt) out.memMiB = Math.floor(parseInt(mt[1], 10) / 1024);
    else warnings.push('沒看到記憶體，模型清單先不判斷 RAM。');
    return out;
  }

  function archFamily(a) {
    a = String(a || '');
    if (a === 'x86_64' || a === 'amd64') return 'x86';
    if (a === 'aarch64' || a === 'arm64') return 'arm';
    return a;
  }

  // 從實測列裡挑「同一條路、同一個模型、同一個架構家族」的最多 3 列，依實體核心數接近程度排序。不做公式推算。
  function match(rows, cpu, model) {
    var kind = cpuPath(cpu.arch, (cpu.flags || []).join(' ')).kind;
    var fam = archFamily(cpu.arch);
    var list = (rows || []).map(function (r, i) { return { r: r, i: i }; }).filter(function (x) {
      return x.r.path === kind && x.r.model === model && archFamily(x.r.arch) === fam;
    });
    function dist(r) {
      if (r.cores === null || r.cores === undefined || cpu.physical === null || cpu.physical === undefined) return Infinity;
      return Math.abs(r.cores - cpu.physical);
    }
    list.sort(function (a, b) { return (dist(a.r) - dist(b.r)) || (a.i - b.i) || 0; });
    // Infinity - Infinity 是 NaN，|| 0 之後落到 a.i - b.i，順序穩定
    return list.slice(0, 3).map(function (x) { return x.r; });
  }

  // 是否放得下：memMiB × 1024 ≥ 下限（kB）
  function fits(memMiB, model) { return memMiB * 1024 >= model.minKB; }

  var api = { cpuPath: cpuPath, parse: parse, match: match, fits: fits, MODELS: MODELS, archFamily: archFamily };
  root.CpuFit = api;
  if (typeof module !== 'undefined' && module.exports) module.exports = api;
})(typeof globalThis !== 'undefined' ? globalThis : this);
