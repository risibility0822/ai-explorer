#!/usr/bin/env python3
"""AI 探索誌 流程工具。

把流程中「可以寫死的部分」交給程式，讓 agent 專心在研究、Demo 與寫作。
每個子指令成功時 exit 0，失敗時 exit 1 並印出要修正的項目。

  preflight            環境與 repo 健康檢查（推送權限、流程工具、Colima 沙盒）
  sandbox up|run|pull|path  Colima 沙盒：所有第三方程式（主角的原始碼、npm、pip、模型、Demo 建置）只能在這裡跑
  status               狀態摘要（SessionStart hook 會自動印出）
  plan [--force]       解析 feedback.md、決定本集編號/格式/層級/主鏡頭/領域排序，開始一次 run
  new <slug>           依骨架建立 ep-NNN-<slug>/
  check [ep]           結構、資料、連結、大小、禁用項驗證
  qa [ep]              Playwright：桌機/手機/深色截圖、錯誤、溢出、互動測試、無障礙、主線字數與收合、impeccable 設計偵測、縮圖
  register [ep]        把 ep/meta.json 寫進 data/*.json（可重複執行，結果一樣）
  build                產生 feed.xml、sitemap.xml、README 總覽表
  finish               寫入執行紀錄 data/runs.json（狀態 ok）
  publish              commit + push（自動 rebase 與重試；失敗則推到 wip 分支）
  live [--played ...]  等 Pages 部署完成，到線上網址用真瀏覽器檢查與探索；親手玩過後用 --played 記錄
  abort --reason ...   記錄失敗、保存半成品到 wip 分支
  gate                 判斷這次 run 是否真的完成（Stop hook 使用）
  lesson "..."         追加一條經驗到 ops/LESSONS.md

流程工具本身（Playwright＋Chromium、axe-core、html-validate、impeccable、jsonschema、Pillow）
裝在 repo 的 .venv 與 ops/node_modules（版本鎖定，主人 2026-12-11 同意在主機上跑）。
主角的程式碼一律在 Colima 沙盒裡跑（`ai.py sandbox run`），見 CLAUDE.md 鐵律 6。
"""
from __future__ import annotations

import argparse, datetime as dt, functools, hashlib, html, http.server, json, os, re, shutil
import platform, socketserver, subprocess, sys, threading, time
from pathlib import Path
from zoneinfo import ZoneInfo

ROOT = Path(__file__).resolve().parents[2]
OPS = ROOT / "ops"
DATA = ROOT / "data"
RUN = ROOT / ".run"
CUR = RUN / "current.json"
TPE = ZoneInfo("Asia/Taipei")
SITE = "https://risibility0822.github.io/ai-explorer/"
REPO_URL = "https://github.com/risibility0822/ai-explorer"
DOMAINS = ["模型", "Agent 與框架", "寫程式的 AI", "語音・影像・影片", "推論與基礎設施", "評測與安全", "AI 產品", "AI 新聞與政策"]
GIT_ID = ["-c", "user.name=Claude (ai-explorer)", "-c", "user.email=noreply@anthropic.com"]   # 本站的 commit 作者（不要用主人的個人信箱）
COAUTHOR = "Co-Authored-By: Claude Opus 5.5 <noreply@anthropic.com>"
# Colima 沙盒（主人 2026-12-11 指定）：第三方程式只在這裡跑；VM 只掛載這個暫存資料夾，不掛家目錄、不帶任何憑證
SANDBOX = Path(os.environ.get("AI_SANDBOX_DIR", "/Users/Shared/ai-explorer-sandbox"))
COLIMA_PROFILE = "ai-explorer"
DOCKER_CTX = f"colima-{COLIMA_PROFILE}"
COLIMA_START = ["colima", "start", COLIMA_PROFILE, "--cpu", "4", "--memory", "6", "--disk", "40", "--vm-type", "vz",
                "--mount-type", "virtiofs", "--mount", f"{SANDBOX}:w"]
BOX_IMAGE = "ai-explorer-box:2"   # ops/sandbox/Dockerfile
# 一律用 VM 原生架構：主人的 shell 設了 DOCKER_DEFAULT_PLATFORM=linux/amd64，沒寫死的話映像會變成 x86、在 M2 上用 qemu 模擬（WASM 慢 10 倍以上、Chromium 直接當掉）
BOX_PLATFORM = "linux/arm64" if platform.machine() in ("arm64", "aarch64") else "linux/amd64"
BOX_MEM, BOX_CPUS = "5g", "4"
FORMATS, TIERS, LENSES = ["單品", "組合技"], ["巨星", "寶石", "新星"], ["厲害", "好玩", "商業潛力"]
RULES_SINCE = "2026-12-01"   # AI 探索誌從第 1 集起就套用所有規則（配色、新穎、版型、原型）
PALETTE_SINCE = NOVELTY_SINCE = RULES_SINCE
# 新在哪：開源專案／重大版本／模型／資料，加上閉源產品發布與 AI 新聞（天數＝主角日期到出刊日的上限）
NOVELTY_DAYS = {"new-project": 120, "major-release": 45, "new-model": 60, "new-data": 60, "product-release": 30, "news": 14}
LAB_FEEDS = [   # 2026-12-11 從這台 Mac 實測可讀；Mistral、Meta AI、DeepSeek 沒有可用的 RSS（WebSearch 補）
    ("OpenAI", "https://openai.com/news/rss.xml"), ("Anthropic", "https://www.anthropic.com/sitemap.xml"),
    ("Google DeepMind", "https://deepmind.google/blog/rss.xml"), ("Google AI", "https://blog.google/technology/ai/rss/"),
    ("Google Research", "https://research.google/blog/rss/"), ("Hugging Face", "https://huggingface.co/blog/feed.xml"),
    ("Microsoft Research", "https://www.microsoft.com/en-us/research/feed/"), ("NVIDIA", "https://blogs.nvidia.com/feed/"),
    ("Qwen", "https://qwenlm.github.io/blog/index.xml")]
CLOSED_KINDS = {"product-release", "news"}   # 這兩種通常沒有原始碼可跑：meta.demoSource 必填
DEMO_SOURCES = {"vendor-example": "官方公開範例", "free-web": "免費網頁版實測", "side-by-side": "並排比較"}   # 頁面上一定要出現這個標示
TREND_DAYS = (0, 3)   # 週一、週四是熱門話題日（主人 2026-11-26 指定：每週兩天、分散）
# 版型：主線（30 秒卡 → Demo → 三個發現 → 點子）一眼看完；其餘全部收在 <details> 裡，想深入再展開
# 2026-12-04 起「外框固定、內頁自由」：只檢查一定要有的要素，段落順序與數量由每期自己決定
SECTIONS = ["header", "demo", "run", "sources"]
FOLDED = ["run", "sources"]   # 必須包在 <details> 裡（預設收合）
MIN_MAIN_FIGURES = 2   # 主線至少 2 張 <figure>，每張都要有 <figcaption> 寫一句結論
LAYOUT_SINCE = PROTO_SINCE = RULES_SINCE   # 主要 Demo 是「產品原型」，而且要先做網路調查（meta.prototype）
PROTO_EV_TYPES = ["issue", "discussion", "forum", "review", "competitor", "search", "article", "dependents", "other"]
PROTO_VOICE = {"issue", "discussion", "forum", "review"}   # 真實使用者的聲音
LAYOUT_KINDS = ["product", "data-story", "toy", "comparison", "explainer", "timeline", "visual", "essay", "custom"]
MAIN_TEXT_MAX = 1500   # 主線（<details> 與 Demo 以外）可見文字的上限（字元）
MAX_EP_BYTES, MAX_FILE_BYTES = 20 * 1024 * 1024, 45 * 1024 * 1024


# ───────────────────────── 小工具 ─────────────────────────
def now() -> dt.datetime: return dt.datetime.now(TPE)
def today() -> str: return now().strftime("%Y-%m-%d")
def iso() -> str: return now().isoformat(timespec="seconds")
def load(p: Path, default=None):
    try: return json.loads(p.read_text("utf-8"))
    except FileNotFoundError: return default
def save(p: Path, obj):
    p.parent.mkdir(parents=True, exist_ok=True)
    tmp = p.with_suffix(p.suffix + ".tmp"); tmp.write_text(json.dumps(obj, ensure_ascii=False, indent=1) + "\n", "utf-8"); tmp.replace(p)
def sh(*cmd, cwd=ROOT, check=False, timeout=600) -> subprocess.CompletedProcess:
    return subprocess.run(cmd, cwd=cwd, text=True, capture_output=True, check=check, timeout=timeout)
def ok(m): print(f"  ✅ {m}")
def bad(m): print(f"  ❌ {m}")
def warn(m): print(f"  ⚠️  {m}")
def die(m, code=1): print(f"\n✖ {m}"); sys.exit(code)
def pad(n): return f"{int(n):03d}"
def cur() -> dict: return load(CUR, {}) or {}
def set_cur(**kw):
    c = cur(); c.update(kw); c["updatedAt"] = iso(); save(CUR, c); return c
def step(name, status, **kw):
    c = cur()
    if not c: return
    c.setdefault("steps", {})[name] = {"status": status, "at": iso(), **kw}; c["updatedAt"] = iso(); save(CUR, c)
def ep_dir(arg=None) -> Path:
    slug = arg or cur().get("slug")
    if not slug: die("沒有指定集數資料夾，也沒有進行中的 run。用法：ai.py <cmd> ep-NNN-slug")
    p = ROOT / slug.strip("/")
    if not p.is_dir(): die(f"找不到資料夾 {p}")
    return p
def data_files():
    return load(DATA / "episodes.json", []), load(DATA / "ideas.json", []), load(DATA / "state.json", {}), load(DATA / "runs.json", [])


# ───────────────────────── schema ─────────────────────────
def validate_schema(obj, name) -> list[str]:
    try:
        import jsonschema
    except ImportError:
        return ["缺少 jsonschema：先跑 `python3 ops/bin/ai.py preflight`（會把流程工具裝進 repo 的 .venv）"]
    schema = load(OPS / "schema" / f"{name}.schema.json")
    v = jsonschema.Draft202012Validator(schema)
    return [f"{name}: {'/'.join(map(str, e.absolute_path)) or '(root)'} → {e.message}" for e in sorted(v.iter_errors(obj), key=str)]


# ───────────────────────── 流程工具（主機）─────────────────────────
# 主人 2026-12-11 同意：流程工具在主機上跑，但版本鎖定、只裝進 repo 的 .venv 與 ops/node_modules，
# 絕不用 --break-system-packages、絕不裝到系統 Python。主角的程式碼不在這裡跑（見下面的沙盒）。
VENV = ROOT / ".venv"
VPY = VENV / "bin" / "python"
REQS = OPS / "requirements.txt"

def _in_venv() -> bool:
    return Path(sys.prefix).resolve() == VENV.resolve()

def ensure_tools() -> list[str]:
    """建立／更新 .venv（ops/requirements.txt）與 ops/node_modules（package-lock.json，--ignore-scripts）。回傳問題清單。"""
    probs = []
    stamp = VENV / ".reqs-sha"; want = hashlib.sha256(REQS.read_bytes()).hexdigest()
    if not VPY.exists():
        r = sh(sys.executable if not _in_venv() else "python3", "-m", "venv", str(VENV), timeout=300)
        if r.returncode: return [f"建立 .venv 失敗：{r.stderr.strip()[-200:]}"]
    if not stamp.exists() or stamp.read_text().strip() != want:
        r = sh(str(VPY), "-m", "pip", "install", "-q", "--require-virtualenv", "--disable-pip-version-check", "-r", str(REQS), timeout=900)
        if r.returncode: probs.append(f"安裝流程工具（.venv）失敗：{(r.stderr or r.stdout).strip()[-300:]}")
        else: stamp.write_text(want)
    lock = OPS / "package-lock.json"; nstamp = OPS / "node_modules" / ".lock-sha"
    nwant = hashlib.sha256(lock.read_bytes()).hexdigest()
    if not nstamp.exists() or nstamp.read_text().strip() != nwant:
        r = sh("npm", "ci", "--ignore-scripts", "--no-audit", "--no-fund", "--prefix", str(OPS), timeout=600)
        if r.returncode: probs.append(f"npm ci（ops 工具）失敗：{r.stderr.strip()[-300:]}")
        else: nstamp.write_text(nwant)
    launch = "from playwright.sync_api import sync_playwright as s\nwith s() as p: b=p.chromium.launch(); b.close()"
    r = sh(str(VPY), "-c", launch, timeout=120)
    if r.returncode:   # Playwright 自己的 Chromium（跟套件版本綁定）
        sh(str(VPY), "-m", "playwright", "install", "chromium", timeout=900)
        r = sh(str(VPY), "-c", launch, timeout=120)
        if r.returncode: probs.append(f"Chromium 啟動失敗（qa 無法執行）：{(r.stderr or r.stdout).strip()[-300:]}")
    return probs


# ───────────────────────── Colima 沙盒 ─────────────────────────
# 主人 2026-12-11 指定：第三方程式（主角的 clone、npm、pip、模型權重、Demo 建置、會 import 第三方套件的 lab 腳本）
# 只在 Colima 容器裡跑。這台 Mac 有主人的 SSH 金鑰、gh 登入、Azure 正式環境與 Claude 憑證。
# - 專用 profile ai-explorer：VM 只掛載 SANDBOX（不在家目錄裡），不轉送 SSH agent
# - 容器只掛載這次 run 的工作資料夾，不帶任何環境變數或憑證，不掛 docker socket，不掛 repo
# - 結果只能用 `ai.py sandbox pull` 帶回本集資料夾（拒絕符號連結與特殊檔案）
def box_workdir(c=None) -> Path:
    c = c or cur()
    return SANDBOX / "work" / (c.get("runId") or "manual")

def _colima_running() -> bool:
    return sh("colima", "status", COLIMA_PROFILE, cwd="/", timeout=60).returncode == 0

def sandbox_up(verbose=True) -> list[str]:
    """確認（必要時啟動）Colima profile，驗證掛載與映像。回傳問題清單；空的＝可以用。"""
    say = ok if verbose else (lambda m: None)
    if not (shutil.which("colima") and shutil.which("docker")): return ["找不到 colima 或 docker（brew install colima docker）"]
    SANDBOX.mkdir(parents=True, exist_ok=True); os.chmod(SANDBOX, 0o700)
    home = Path.home().resolve()
    if SANDBOX.resolve() == home or home in SANDBOX.resolve().parents: return [f"沙盒資料夾 {SANDBOX} 在家目錄裡：VM 不可以掛載家目錄的任何部分"]
    if not _colima_running():
        prev = sh("docker", "context", "show", cwd="/").stdout.strip() or "default"
        print(f"  … Colima（{COLIMA_PROFILE}）沒在跑，啟動中：{' '.join(COLIMA_START)}")
        r = sh(*COLIMA_START, cwd="/", timeout=900)
        sh("docker", "context", "use", prev, cwd="/")   # colima start 會改掉主人的預設 docker context，改回來
        if r.returncode or not _colima_running(): return [f"colima start 失敗：{(r.stderr or r.stdout).strip()[-300:]}"]
        say(f"已啟動 Colima（{COLIMA_PROFILE}）")
    else: say(f"Colima（{COLIMA_PROFILE}）在跑")
    probs = []
    cfg = Path.home() / ".colima" / COLIMA_PROFILE / "colima.yaml"
    ct = cfg.read_text("utf-8") if cfg.exists() else ""
    if not re.search(r"^forwardAgent:\s*false", ct, re.M): probs.append(f"{cfg} 的 forwardAgent 不是 false：沙盒不能拿到 SSH agent")
    # VM 裡實際的掛載：只能有沙盒資料夾（可寫）與 Colima 自己的快取（唯讀）
    r = sh("colima", "ssh", "-p", COLIMA_PROFILE, "--", "sh", "-c", "mount -t virtiofs,fuse.sshfs,9p; echo SSH_AUTH_SOCK=$SSH_AUTH_SOCK", cwd="/", timeout=60)
    if r.returncode: probs.append(f"無法檢查 VM 掛載：{r.stderr.strip()[-200:]}")
    allowed = {str(SANDBOX): "rw", str(home / "Library" / "Caches" / "colima"): "ro"}
    for line in r.stdout.splitlines():
        m = re.match(r"\S+ on (\S+) type \S+ \(([^)]*)\)", line)
        if not m: continue
        mp, opts = m.group(1), m.group(2).split(",")
        if mp not in allowed: probs.append(f"VM 掛載了不允許的主機資料夾：{mp}（只能掛 {SANDBOX}）。修法：colima delete {COLIMA_PROFILE} 後重跑 preflight")
        elif allowed[mp] == "ro" and "ro" not in opts: probs.append(f"{mp} 應該是唯讀")
    if re.search(r"SSH_AUTH_SOCK=\S", r.stdout): probs.append("VM 裡有 SSH_AUTH_SOCK：SSH agent 被轉送進去了")
    if probs: return probs
    say(f"VM 只掛載 {SANDBOX}（家目錄、SSH agent 都不在裡面）")
    arch = sh("docker", "--context", DOCKER_CTX, "image", "inspect", BOX_IMAGE, "--format", "{{.Os}}/{{.Architecture}}", cwd="/", timeout=60)
    if arch.returncode or arch.stdout.strip() != BOX_PLATFORM:
        print(f"  … 建置沙盒映像 {BOX_IMAGE}（{BOX_PLATFORM}，ops/sandbox/Dockerfile，第一次約 10 分鐘）")
        r = sh("docker", "--context", DOCKER_CTX, "build", "--platform", BOX_PLATFORM, "-q", "-t", BOX_IMAGE, str(OPS / "sandbox"), cwd="/", timeout=1800)
        if r.returncode: return [f"沙盒映像建置失敗：{(r.stderr or r.stdout).strip()[-300:]}"]
    probe = SANDBOX / "work" / "_probe"; probe.mkdir(parents=True, exist_ok=True)
    r = sh(*box_argv(probe, "uname -m"), cwd="/", timeout=120)
    if r.stdout.strip() != platform.machine().replace("arm64", "aarch64"):
        return [f"沙盒容器不是原生架構（{r.stdout.strip() or r.stderr.strip()[-120:]}），會被 qemu 模擬到極慢：刪掉映像 {BOX_IMAGE} 後重跑 preflight"]
    r = sh(*box_argv(probe, "test ! -e /Users && test ! -S /var/run/docker.sock && env | grep -ciE 'token|secret|passw|api_?key|ssh_auth' || true"), cwd="/", timeout=300)
    if r.returncode or r.stdout.strip() not in ("0",): return [f"沙盒容器自我檢查失敗（看得到主機資料夾、docker socket 或憑證）：{(r.stdout + r.stderr).strip()[-200:]}"]
    say(f"沙盒容器 {BOX_IMAGE} 可用（不帶憑證、看不到主機）")
    return []

def box_argv(workdir: Path, cmd: str, net=True) -> list[str]:
    """唯一一種啟動沙盒容器的方式：固定的安全旗標。不要加 -e、--env-file、-v 其他路徑、--privileged、docker socket。"""
    return ["docker", "--context", DOCKER_CTX, "run", "--rm", "--init",
            "--cap-drop", "ALL", "--security-opt", "no-new-privileges", "--pids-limit", "4096",
            "--platform", BOX_PLATFORM, "--memory", BOX_MEM, "--memory-swap", BOX_MEM, "--cpus", BOX_CPUS, "--network", "bridge" if net else "none",
            "-v", f"{workdir}:/work", "-w", "/work", BOX_IMAGE, "bash", "-lc", cmd]

def _box_log(entry: dict):
    RUN.mkdir(exist_ok=True)
    with open(RUN / "sandbox.jsonl", "a", encoding="utf-8") as f: f.write(json.dumps(entry, ensure_ascii=False) + "\n")
    c = cur(); slug = c.get("slug")
    if slug and (ROOT / slug).is_dir():
        lab = ROOT / slug / "lab"; lab.mkdir(exist_ok=True)
        with open(lab / "sandbox.log", "a", encoding="utf-8") as f:
            f.write(f"[{entry['at'][:16].replace('T', ' ')}] exit {entry['exit']}（{entry['sec']} 秒，{BOX_IMAGE}，網路{'開' if entry['net'] else '關'}）$ {entry['cmd']}\n")

def cmd_sandbox(a):
    if a.action == "up":
        probs = sandbox_up()
        for p_ in probs: bad(p_)
        if probs: die("沙盒不可用：修好之前不能跑任何第三方程式（不要改在主機上跑）")
        print(f"\n✔ 沙盒可用。工作資料夾：{box_workdir()}"); return
    if a.action == "path":
        print(box_workdir()); return
    if a.action == "run":
        rest = list(a.args)   # argparse 的 REMAINDER 會把 action 後面的選項也收進來：自己解析到 -- 為止
        while rest and rest[0] != "--":
            x = rest.pop(0)
            if x == "--no-net": a.no_net = True
            elif x == "--timeout" and rest: a.timeout = int(rest.pop(0))
            elif x.startswith("--timeout="): a.timeout = int(x.split("=", 1)[1])
            else: rest.insert(0, x); break
        if rest and rest[0] == "--": rest.pop(0)
        cmd = " ".join(rest).strip()
        if not cmd: die("用法：ai.py sandbox run [--no-net] [--timeout 秒] -- '<在容器裡執行的指令>'")
        probs = sandbox_up(verbose=False)
        if probs: [bad(p_) for p_ in probs]; die("沙盒不可用：修好之前不能跑任何第三方程式（不要改在主機上跑）")
        wd = box_workdir(); wd.mkdir(parents=True, exist_ok=True)
        print(f"▶ 沙盒（{wd} → /work）：{cmd}", flush=True)
        t0 = time.time(); code = 124
        try: code = subprocess.run(box_argv(wd, cmd, net=not a.no_net), cwd="/", timeout=a.timeout).returncode
        except subprocess.TimeoutExpired: print(f"\n✖ 超過 {a.timeout} 秒，已中止")
        _box_log({"at": iso(), "runId": cur().get("runId"), "cmd": cmd[:500], "exit": code, "sec": int(time.time() - t0), "net": not a.no_net})
        sys.exit(code)
    if a.action == "pull":
        if len(a.args) != 2: die("用法：ai.py sandbox pull <工作資料夾裡的路徑> <本集資料夾裡的目的地｜vendor/<名稱-版本>/…>")
        wd = box_workdir().resolve(); src = (wd / a.args[0]).resolve()
        ep = ep_dir()
        # 共用引擎（附 LICENSE）可以帶回 repo 的 vendor/<名稱-版本>/；其他一律只能進本集資料夾
        to_vendor = re.match(r"vendor/[a-z0-9][a-z0-9._-]*-\d[\w.]*/", a.args[1]) is not None
        dest = ((ROOT if to_vendor else ep) / a.args[1]).resolve()
        if wd not in src.parents and src != wd: die(f"來源要在沙盒工作資料夾 {wd} 裡面")
        base = (ROOT / "vendor").resolve() if to_vendor else ep.resolve()
        if base not in dest.parents and dest != base: die(f"目的地要在本集資料夾 {ep.name}/ 或 vendor/<名稱-版本>/ 裡面")
        if (ep / a.args[0].split("/")[0]).name in (".git", ".claude"): die("不能寫進 .git 或 .claude")
        n = 0
        def copy_one(s: Path, d: Path):
            nonlocal n
            st = os.lstat(s)
            import stat as S
            if S.S_ISLNK(st.st_mode): die(f"拒絕符號連結：{s}（沙盒裡的程式可能用它指向主機的檔案）")
            if not S.S_ISREG(st.st_mode): die(f"拒絕特殊檔案：{s}")
            if st.st_size > MAX_FILE_BYTES: die(f"檔案太大（{st.st_size // 2**20} MB）：{s}")
            fd = os.open(s, os.O_RDONLY | os.O_NOFOLLOW)
            d.parent.mkdir(parents=True, exist_ok=True)
            with os.fdopen(fd, "rb") as fi, open(d, "wb") as fo: shutil.copyfileobj(fi, fo)
            n += 1
        if os.path.islink(wd / a.args[0]): die("拒絕符號連結")
        if src.is_dir():
            for dp, dns, fns in os.walk(src, followlinks=False):
                dns[:] = [x for x in dns if x not in ("node_modules", ".git", "__pycache__", ".venv")]
                for x in dns:
                    if os.path.islink(Path(dp) / x): die(f"拒絕符號連結：{Path(dp) / x}")
                for fn in fns: copy_one(Path(dp) / fn, dest / Path(dp).relative_to(src) / fn)
        else: copy_one(src, dest)
        ok(f"已從沙盒帶回 {n} 個檔案 → {dest.relative_to(ROOT)}"); return


# ───────────────────────── preflight ─────────────────────────
def cmd_preflight(a):
    print("Preflight 環境檢查"); fatal = 0
    def need(cond, good, badmsg, is_fatal=True):
        nonlocal fatal
        if cond: ok(good)
        else: (bad if is_fatal else warn)(badmsg); fatal += 1 if is_fatal else 0
    need(sys.version_info >= (3, 10), f"Python {sys.version.split()[0]}", "Python 需要 3.10+")
    for tool in ["git", "node", "npm", "colima", "docker"]:
        need(shutil.which(tool), f"{tool} 可用", f"找不到 {tool}")
    probs = ensure_tools()
    for p_ in probs: bad(p_)
    fatal += len(probs)
    if not probs: ok("流程工具已就緒（.venv：Playwright、jsonschema、Pillow；ops/node_modules：axe-core、html-validate、impeccable）")
    r = sh("git", "remote", "get-url", "origin"); need("risibility0822/ai-explorer" in r.stdout or os.environ.get("AI_TEST_ORIGIN"), "origin 指向 risibility0822/ai-explorer", f"origin 不對：{r.stdout.strip()}")
    r = sh("git", "fetch", "--depth=50", "origin", "main", timeout=180)
    need(r.returncode == 0, "可以 fetch origin", f"fetch 失敗：{r.stderr.strip()[:200]}")
    if r.returncode == 0:
        # Orca 的工作區是 git worktree（分支名不一定是 main）：只要求 HEAD 包含 origin/main，推送時用 HEAD:main 快轉
        behind = sh("git", "rev-list", "--count", "HEAD..origin/main").stdout.strip()
        if behind not in ("", "0"):
            m = sh("git", "merge", "--ff-only", "origin/main"); need(m.returncode == 0, f"已快轉到最新（落後 {behind} 個 commit）", f"無法快轉：{m.stderr.strip()[:200]}")
        else: ok("包含 origin/main 的最新內容")
    dirty = [l for l in sh("git", "status", "--porcelain").stdout.splitlines() if l and not l[3:].startswith(".run")]
    need(not dirty, "工作區乾淨", f"工作區有未提交變更：{dirty[:5]}（若是上次中斷的半成品，先決定保留或刪掉）", is_fatal=False)
    r = sh("git", "push", "--dry-run", "origin", "HEAD:main", timeout=120)
    need(r.returncode == 0, "推送權限 OK（dry-run）", f"推送權限檢查失敗：{(r.stderr or r.stdout).strip()[:300]}")
    for name in ["episodes", "ideas", "state", "runs"]:
        obj = load(DATA / f"{name}.json")
        if obj is None: bad(f"data/{name}.json 不存在或無法解析"); fatal += 1; continue
        errs = validate_schema(obj, name)
        need(not errs, f"data/{name}.json 格式正確", "；".join(errs[:3]))
    r = sh("git", "ls-remote", "https://github.com/octocat/Hello-World", "HEAD", timeout=60)
    need(r.returncode == 0, "連得到 GitHub", "無法連到 github.com（git）")
    probs = sandbox_up()
    for p_ in probs: bad(p_)
    fatal += len(probs)
    try:
        import urllib.request; urllib.request.urlopen(SITE, timeout=20); ok("連得到網站（發布後的線上檢查可以做）")
    except Exception as e:
        warn(f"連不到 {SITE}（{str(e)[:80]}）：發布後的線上檢查會降級成本機檢查，最後訊息要加 ⚠️")
    free = shutil.disk_usage(SANDBOX if SANDBOX.exists() else ROOT).free // 2**30; need(free >= 15, f"磁碟剩 {free} GB", f"磁碟只剩 {free} GB（模型與建置需要空間）", is_fatal=False)
    RUN.mkdir(exist_ok=True); save(RUN / "preflight.json", {"at": iso(), "fatal": fatal})
    if fatal: die(f"Preflight 有 {fatal} 個致命問題。先處理；處理不了就 `ai.py abort --reason ...`")
    print("\n✔ Preflight 通過")


# ───────────────────────── feedback.md ─────────────────────────
def parse_feedback() -> dict:
    p = ROOT / "feedback.md"
    if not p.exists(): return {"wishes": [], "ratings": {}, "stars": []}
    sec, out = None, {"wishes": [], "ratings": {}, "stars": []}
    for raw in p.read_text("utf-8").splitlines():
        line = raw.strip()
        if line.startswith("## "):
            t = line[3:]
            sec = "wishes" if t.startswith("許願") else "ratings" if t.startswith("評分") else "stars" if t.startswith("收藏") else "done" if t.startswith("已處理") else None
            continue
        if not line.startswith(("-", "*")) or sec in (None, "done"): continue
        item = line.lstrip("-* ").strip()
        if not item: continue
        if sec == "wishes": out["wishes"].append(item)
        elif sec == "stars": out["stars"].append(item)
        elif sec == "ratings":
            m = re.match(r"(ep-?\s*0*(\d+))\s*[：:]\s*(.*)", item, re.I)
            if not m: continue
            rest = m.group(3); rm = re.search(r"([1-5])\s*(分|/5)?", rest)
            if not rest.strip(): continue
            out["ratings"][f"ep-{pad(m.group(2))}"] = {"rating": int(rm.group(1)) if rm else None, "deeper": "想深入" in rest, "note": rest.strip()}
    return out

def wish_id(text): return "w-" + hashlib.sha1(text.strip().encode()).hexdigest()[:8]

def apply_feedback(state, ideas) -> dict:
    fb = parse_feedback(); known = {w["id"] for w in state.setdefault("wishes", [])}; added = []
    for t in fb["wishes"]:
        wid = wish_id(t)
        if wid not in known:
            state["wishes"].append({"id": wid, "text": t, "status": "open", "createdAt": iso()}); added.append(t); known.add(wid)
    state["feedback"] = fb["ratings"]
    starred = 0
    for idea in ideas:
        hit = any(s and (s in idea["title"] or idea["title"] in s or s == idea["id"]) for s in fb["stars"])
        if hit and not idea.get("starred"): starred += 1
        idea["starred"] = bool(hit) or bool(idea.get("starred") and idea.get("starredBy") == "manual")
    unmatched = [s for s in fb["stars"] if not any(s in i["title"] or i["title"] in s or s == i["id"] for i in ideas)]
    state["starNotes"] = unmatched
    return {"newWishes": added, "ratings": fb["ratings"], "newStars": starred, "unmatchedStars": unmatched}


# ───────────────────────── plan ─────────────────────────
def domain_ranking(episodes, state):
    counts = {d: 0 for d in DOMAINS}
    for e in episodes: counts[e["domain"]] = counts.get(e["domain"], 0) + 1
    recent = [e["domain"] for e in sorted(episodes, key=lambda e: e["no"])[-6:]]
    recent3 = recent[-3:]
    ratings = {}
    for epid, fb in (state.get("feedback") or {}).items():
        e = next((x for x in episodes if x["id"] == epid), None)
        if e and fb.get("rating"): ratings.setdefault(e["domain"], []).append(fb["rating"])
    deeper = {next((x["domain"] for x in episodes if x["id"] == k), None) for k, v in (state.get("feedback") or {}).items() if v.get("deeper")}
    rows = []
    for d in DOMAINS:
        avg = sum(ratings.get(d, [])) / len(ratings[d]) if ratings.get(d) else None
        liked = (avg is not None and avg >= 4) or d in deeper
        eligible = d not in recent3          # 領域只用來避開最近 3 集，不再強迫輪完 14 個（2026-12-02）
        score = counts[d] * 10 + (5 if avg is not None and avg <= 2 else 0) - (3 if liked else 0)
        why = []
        if not eligible: why.append("最近才去過")
        if liked: why.append("你評價高／想深入")
        if avg is not None and avg <= 2: why.append("評分偏低，往後排")
        rows.append({"domain": d, "count": counts[d], "eligible": eligible, "score": score, "avgRating": avg, "note": "、".join(why)})
    last = {d: max([e["no"] for e in episodes if e["domain"] == d], default=0) for d in DOMAINS}
    rows.sort(key=lambda r: (not r["eligible"], last[r["domain"]], DOMAINS.index(r["domain"])))
    return rows

def cmd_plan(a):
    episodes, ideas, state, runs = data_files()
    if cur().get("phase") not in (None, "published", "aborted", "skipped") and not a.force:
        print(json.dumps(cur(), ensure_ascii=False, indent=1)); die("已有進行中的 run（上面）。接著做下一步，或用 --force 重新規劃。", 2)
    pf = load(RUN / "preflight.json", {})
    if not pf or pf.get("fatal"): die("請先成功執行 `ai.py preflight`")
    redo = None
    if a.redo:
        rid = f"ep-{pad(a.redo)}"; old = next((e for e in episodes if e["id"] == rid), None)
        if not old: die(f"找不到要重做的 {rid}")
        redo = {"id": rid, "path": old["path"].strip("/"), "resources": [r["url"] for r in old["resources"]]}
        # 以「這一集還不存在」的狀態規劃：之後的集數照常保留
        episodes = [e for e in episodes if e["id"] != rid]
    if any(e["date"] == today() for e in episodes) and not a.force and not redo:
        set_cur(phase="skipped", reason="今天已出刊"); print("今天已經出刊過了（data/episodes.json 有今天的集數）。最後訊息請寫「今天已出刊」。"); sys.exit(3)
    fb = apply_feedback(state, ideas)
    save(DATA / "state.json", state); save(DATA / "ideas.json", ideas)
    if redo: state = {**state, "covered": [u for u in state.get("covered", []) if u not in redo["resources"]]}
    n = int(a.redo) if redo else max([e["no"] for e in episodes], default=0) + 1
    fmt = "組合技" if n % 3 == 0 else "單品"
    tier = "新星"   # 2026-12-02 起一律選「新」的：近期誕生、剛發重大版本、新模型或新資料
    lens = {1: "厲害", 2: "好玩", 0: "商業潛力"}[n % 3]
    ranking = domain_ranking(episodes, state)
    wishes = [w for w in state.get("wishes", []) if w["status"] == "open"]
    starred = [{"id": i["id"], "title": i["title"]} for i in ideas if i.get("starred")]
    # 熱門話題日：每週一、四（分散在一週兩天），或許願裡寫了「熱門／趨勢」
    trend_day = now().weekday() in TREND_DAYS or any(re.search(r"熱門|趨勢|話題", w.get("text", "")) for w in wishes[:1])
    plan = {"runId": now().strftime("%Y%m%d-%H%M"), "startedAt": iso(), "phase": "planned", "no": n, "id": f"ep-{pad(n)}",
            "date": today(), "format": fmt, "tier": tier, "lens": lens, "trendDay": bool(trend_day and not redo),
            "wishFirst": wishes[0] if wishes else None, "openWishes": wishes,
            "domainTop": [r["domain"] for r in ranking if r["eligible"]][:4], "domainRanking": ranking,
            "covered": state.get("covered", []), "pool": state.get("pool", [])[:15], "starredIdeas": starred,
            "feedback": fb, "previous": [{"id": e["id"], "title": e["title"], "path": e["path"], "domain": e["domain"]} for e in episodes],
            "redo": redo,
            "steps": {}, "updatedAt": iso()}
    save(CUR, plan)
    print(f"本集：#{pad(n)}（{fmt}・{tier}・主鏡頭「{lens}」）" + (f"　← 重做，完成後取代舊的 {redo['path']}" if redo else ""))
    if plan["wishFirst"]: print(f"★ 許願優先：{plan['wishFirst']['text']}（id {plan['wishFirst']['id']}）")
    if plan["trendDay"]: print("★ 今天是熱門話題日：主題要接上趨勢雷達（大眾話題或開發者圈），meta.json 的 trend 必填。先跑 `ai.py radar`")
    else: print("今天不是熱門話題日：照常選題；雷達上的熱門關鍵字可以加分。先跑 `ai.py radar`")
    print("領域建議（依序）：" + " ＞ ".join(plan["domainTop"]))
    if starred: print("你收藏的點子：" + "；".join(s["title"] for s in starred))
    if fb["newWishes"]: print("新許願：" + "；".join(fb["newWishes"]))
    if fb["unmatchedStars"]: print("對不上的收藏：" + "；".join(fb["unmatchedStars"]))
    print(f"\n已寫入 {CUR.relative_to(ROOT)}。下一步：發掘候選 → 選定後 `ai.py new <slug>`")


# ───────────────────────── new ─────────────────────────
def cmd_new(a):
    c = cur()
    if c.get("phase") != "planned" and not a.force: die("請先 `ai.py plan`（或已經建立過了；加 --force 重建）")
    slug = a.slug.lower().strip()
    if not re.fullmatch(r"[a-z0-9][a-z0-9-]{1,40}", slug): die("slug 只能用英文小寫、數字與連字號，2–41 字")
    name = f"{c['id']}-{slug}"; dest = ROOT / name
    if dest.exists() and not a.force: die(f"{name} 已存在")
    tpl = OPS / "templates" / "episode"
    shutil.copytree(tpl, dest, dirs_exist_ok=True)
    for f in dest.rglob("*"):
        if f.is_file() and f.suffix in (".html", ".json", ".md", ".py"):
            t = f.read_text("utf-8").replace("{{NNN}}", pad(c["no"])).replace("{{NO}}", str(c["no"])).replace("{{ID}}", c["id"]) \
                .replace("{{SLUG}}", name).replace("{{DATE}}", c["date"]).replace("{{FORMAT}}", c["format"]).replace("{{TIER}}", c["tier"]) \
                .replace("{{LENS}}", c["lens"]).replace("{{SITE}}", SITE).replace("{{REPO}}", REPO_URL)
            f.write_text(t, "utf-8")
    set_cur(phase="building", slug=name)
    print(f"已建立 {name}/：index.html（骨架）、meta.json、lab/README.md、lab/qa_check.py\n下一步：研究 → 實作 Demo → 寫頁面 → `ai.py check` → `ai.py qa`")




# ───────────────────────── 趨勢雷達 ─────────────────────────
def _get(url, timeout=25, accept="application/json"):
    import urllib.request
    req = urllib.request.Request(url, headers={"User-Agent": "ai-explorer-radar", "Accept": accept, "Cache-Control": "no-cache"})
    r = urllib.request.urlopen(req, timeout=timeout); body = r.read()
    if r.headers.get("Content-Encoding") == "gzip" or body[:2] == b"\x1f\x8b":   # 有些網站不管 Accept-Encoding 都回 gzip（DeepMind）
        import gzip; body = gzip.decompress(body)
    return body

def _traffic(t):
    m = re.match(r"\s*([\d,.]+)\s*([KkMm萬]?)", str(t or "")); 
    if not m: return 0
    v = float(m.group(1).replace(",", "")); return int(v * {"k": 1e3, "K": 1e3, "m": 1e6, "M": 1e6, "萬": 1e4}.get(m.group(2), 1))

def _gtrends(geo, label, file=None):
    """Google Trends 每日熱搜 RSS。連不到時可以用 --gtrends-<geo> 檔案（每行「關鍵字 | 搜尋量 | 日期」，用 WebFetch 讀 RSS 後存下來）。"""
    url = f"https://trends.google.com/trending/rss?geo={geo}"
    src = {"name": f"Google Trends {label}每日熱搜", "url": f"https://trends.google.com/trending?geo={geo}", "fetchedAt": iso()}
    items = []
    try:
        import xml.etree.ElementTree as ET
        root = ET.fromstring(_get(url + f"&v={now().strftime('%Y%m%d%H')}", accept="application/rss+xml"))
        ns = {"ht": "https://trends.google.com/trending/rss"}
        for it in root.iter("item"):
            news = [{"title": (n.findtext("ht:news_item_title", "", ns) or "").strip(), "url": n.findtext("ht:news_item_url", "", ns),
                     "source": n.findtext("ht:news_item_source", "", ns)} for n in it.findall("ht:news_item", ns)][:2]
            items.append({"title": (it.findtext("title") or "").strip(), "traffic": it.findtext("ht:approx_traffic", "", ns),
                          "pubDate": it.findtext("pubDate"), "news": news})
        src["via"] = "RSS"
    except Exception as e:
        if file and Path(file).exists():
            for line in Path(file).read_text("utf-8").splitlines():
                parts = [x.strip() for x in line.split("|")]
                if len(parts) >= 2 and parts[0]: items.append({"title": parts[0], "traffic": parts[1], "pubDate": parts[2] if len(parts) > 2 else "", "news": []})
            src["via"] = f"WebFetch 存檔（shell 連不到：{type(e).__name__}）"
        else:
            src["error"] = f"連不到 {url}：{e}"; return src, []
    for x in items:
        x["title"] = re.sub(r"(?<=[\u3400-\u9fff])\s+(?=[\u3400-\u9fff])", "", x["title"])   # Google 會把中文詞切開（伺服 器）
        x["n"] = _traffic(x["traffic"]); x["stock"] = bool(re.fullmatch(r"\d{4,6}[A-Z]?(\s*\S{0,6})?", x["title"]))
    items.sort(key=lambda x: -x["n"])
    return src, items

def cmd_radar(a):
    from collections import Counter
    from datetime import timedelta
    prev = load(DATA / "trends.json", {}) or {}
    hist = (prev.get("history") or {}).get("repoStars", {})
    out = {"updatedAt": iso(), "public": {}, "dev": {}, "history": {}}
    problems = []
    for geo, label, f in (("TW", "台灣", a.gtrends_tw), ("US", "美國", a.gtrends_us)):
        src, items = _gtrends(geo, label, f)
        out["public"][geo] = {"source": src, "items": items[:25]}
        if src.get("error"): problems.append(src["error"])
    # 社群：Bluesky 公開的熱門話題（不用登入）。PTT（robots 擋）、Reddit（擋）、Dcard（擋）、X／Threads／IG（要登入）都不能用
    bsky_src = {"name": "Bluesky 熱門話題", "url": "https://bsky.app/search", "fetchedAt": iso()}
    try:
        js = json.loads(_get("https://public.api.bsky.app/xrpc/app.bsky.unspecced.getTrendingTopics?limit=15"))
        topics_ = [{"title": t.get("displayName") or t.get("topic"), "url": "https://bsky.app" + t["link"] if str(t.get("link", "")).startswith("/") else t.get("link")} for t in js.get("topics", [])]
        bsky_src["via"] = "API"
    except Exception as e:
        topics_ = []
        if a.bsky_file and Path(a.bsky_file).exists():
            for line in Path(a.bsky_file).read_text("utf-8").splitlines():
                parts = [x.strip() for x in line.split("|")]
                if parts and parts[0]: topics_.append({"title": parts[0], "url": ("https://bsky.app" + parts[1]) if len(parts) > 1 and parts[1].startswith("/") else None})
            bsky_src["via"] = f"WebFetch 存檔（shell 連不到：{type(e).__name__}）"
        else:
            bsky_src["error"] = f"連不到 Bluesky：{e}"; problems.append(bsky_src["error"])
    out["social"] = {"bluesky": {"source": bsky_src, "items": topics_[:15]}}
    # 開發者圈：Hacker News（首頁裡跟 AI 有關的＋近 3 天 AI 熱門討論，Algolia API）
    import urllib.parse
    AIRE = re.compile(r"\b(AI|LLMs?|GPT|Claude|Gemini|Llama|Qwen|DeepSeek|Mistral|agents?|agentic|models?|inference|diffusion|transformer|neural|OpenAI|Anthropic|DeepMind|Hugging ?Face|MCP|RAG|embedding|fine-?tun\w*|benchmark|tokens?|voice|TTS|speech)\b", re.I)
    try:
        ids = json.loads(_get("https://hacker-news.firebaseio.com/v0/topstories.json"))[:40]
        hn = []
        for i in ids:
            it = json.loads(_get(f"https://hacker-news.firebaseio.com/v0/item/{i}.json"))
            if it and it.get("title") and AIRE.search(it["title"]):
                hn.append({"title": it["title"], "url": f"https://news.ycombinator.com/item?id={i}", "link": it.get("url"), "score": it.get("score"), "comments": it.get("descendants")})
        since3 = int((now() - timedelta(days=3)).timestamp())
        q = urllib.parse.urlencode({"query": "AI", "tags": "story", "numericFilters": f"created_at_i>{since3},points>80", "hitsPerPage": 30})
        seen = {x["url"] for x in hn}
        for h in json.loads(_get(f"https://hn.algolia.com/api/v1/search?{q}")).get("hits", []):
            u = f"https://news.ycombinator.com/item?id={h['objectID']}"
            if u not in seen and AIRE.search(h.get("title") or ""):
                hn.append({"title": h["title"], "url": u, "link": h.get("url"), "score": h.get("points"), "comments": h.get("num_comments")}); seen.add(u)
        hn.sort(key=lambda x: -(x.get("score") or 0))
        out["dev"]["hn"] = {"source": {"name": "Hacker News：首頁與近 3 天的 AI 討論", "url": "https://news.ycombinator.com/", "fetchedAt": iso()}, "items": hn[:20]}
    except Exception as e:
        problems.append(f"Hacker News 連不到：{e}")
    # 開發者圈：GitHub 近 30 天 AI 新專案（關鍵字＋星數排序；未登入的搜尋 API 一分鐘只能 10 次，所以只查一次）＋主題標籤＋7 天漲幅
    since = (now() - timedelta(days=30)).strftime("%Y-%m-%d")
    try:
        q = urllib.parse.quote("llm OR agent OR ai OR model OR mcp") + f"+created:%3E{since}+stars:%3E150"   # 搜尋最多 5 個 OR／AND
        js = json.loads(_get(f"https://api.github.com/search/repositories?q={q}&sort=stars&order=desc&per_page=40"))
        repos = []
        for r in js.get("items", []):
            name = r["full_name"]; h = hist.get(name, [])
            old = next((st for d, st in h if d <= (now() - timedelta(days=7)).strftime("%Y-%m-%d")), None)
            repos.append({"name": name, "url": r["html_url"], "stars": r["stargazers_count"], "created": r["created_at"][:10],
                          "lang": r.get("language"), "desc": (r.get("description") or "")[:140], "topics": r.get("topics", [])[:8],
                          "delta7": r["stargazers_count"] - old if old is not None else None})
            hist[name] = ([[today(), r["stargazers_count"]]] + [x for x in h if x[0] != today()])[:30]
        topics = Counter(t for r in repos for t in r["topics"] if t not in ("hacktoberfest",))
        out["dev"]["github"] = {"source": {"name": f"GitHub 近 30 天 AI 新專案（{since} 之後建立、依星數）", "url": f"https://github.com/search?q=llm+OR+agent+OR+ai+OR+model+OR+mcp+created%3A%3E{since}&s=stars&o=desc&type=repositories", "fetchedAt": iso()},
                                "repos": repos, "topics": [{"name": k, "count": v} for k, v in topics.most_common(15)]}
    except Exception as e:
        problems.append(f"GitHub 搜尋失敗：{e}")
    # Hugging Face：熱門模型、熱門 Spaces（線上 Demo）、每日論文（依按讚數）
    try:
        ms = json.loads(_get("https://huggingface.co/api/models?sort=trendingScore&direction=-1&limit=20"))
        out["dev"]["hf"] = {"source": {"name": "Hugging Face 熱門模型", "url": "https://huggingface.co/models?sort=trending", "fetchedAt": iso()},
                            "models": [{"id": m["id"], "url": f"https://huggingface.co/{m['id']}", "likes": m.get("likes"), "downloads": m.get("downloads"), "task": m.get("pipeline_tag"),
                                        "created": str(m.get("createdAt") or "")[:10], "license": next((t[8:] for t in m.get("tags", []) if t.startswith("license:")), None)} for m in ms]}
    except Exception as e:
        problems.append(f"Hugging Face 模型連不到：{e}")
    try:
        sp_ = json.loads(_get("https://huggingface.co/api/spaces?sort=trendingScore&direction=-1&limit=15"))
        out["dev"]["hfSpaces"] = {"source": {"name": "Hugging Face 熱門 Spaces", "url": "https://huggingface.co/spaces?sort=trending", "fetchedAt": iso()},
                                  "items": [{"id": s["id"], "url": f"https://huggingface.co/spaces/{s['id']}", "likes": s.get("likes")} for s in sp_]}
    except Exception as e:
        problems.append(f"Hugging Face Spaces 連不到：{e}")
    try:
        ps = json.loads(_get("https://huggingface.co/api/daily_papers?limit=50"))
        ps = sorted(ps, key=lambda x: -((x.get("paper") or {}).get("upvotes") or 0))[:15]
        out["dev"]["papers"] = {"source": {"name": "Hugging Face 每日論文（依按讚數）", "url": "https://huggingface.co/papers/trending", "fetchedAt": iso()},
                                "items": [{"title": (x["paper"].get("title") or "").strip(), "url": f"https://huggingface.co/papers/{x['paper']['id']}", "upvotes": x["paper"].get("upvotes"),
                                           "date": str(x.get("publishedAt") or "")[:10]} for x in ps if x.get("paper")]}
    except Exception as e:
        problems.append(f"Hugging Face 論文連不到：{e}")
    # 大型 AI 實驗室與公司的官方部落格（RSS／Atom；Anthropic 沒有 RSS，改讀 sitemap 的 /news/ 與 lastmod）
    import xml.etree.ElementTree as ET
    from email.utils import parsedate_to_datetime
    def _date(s):
        s = (s or "").strip()
        try: return parsedate_to_datetime(s).astimezone(TPE).strftime("%Y-%m-%d")
        except Exception: return s[:10]
    labs, cutoff14 = [], (now() - timedelta(days=14)).strftime("%Y-%m-%d")
    for lab_name, url in LAB_FEEDS:
        try:
            raw = _get(url, timeout=30, accept="application/rss+xml, application/atom+xml, application/xml, text/xml")
            root = ET.fromstring(raw); got = []
            if url.endswith("sitemap.xml"):
                ns = {"s": "http://www.sitemaps.org/schemas/sitemap/0.9"}
                for u in root.findall("s:url", ns):
                    loc = u.findtext("s:loc", "", ns)
                    if "/news/" in loc: got.append({"title": loc.rsplit("/", 1)[-1].replace("-", " "), "url": loc, "date": u.findtext("s:lastmod", "", ns)[:10], "dateKind": "lastmod"})
            else:
                for it in root.iter():
                    tag = it.tag.rsplit("}", 1)[-1]
                    if tag not in ("item", "entry"): continue
                    kid = {c.tag.rsplit("}", 1)[-1]: c for c in it}
                    link = kid.get("link"); href = (link.get("href") or link.text or "").strip() if link is not None else ""
                    d = next((kid[k].text for k in ("pubDate", "published", "updated", "date") if k in kid and kid[k].text), "")
                    got.append({"title": (kid["title"].text or "").strip() if "title" in kid else "", "url": href, "date": _date(d)})
            got = sorted([g for g in got if g["date"] >= cutoff14 and g["url"].startswith("https://")], key=lambda g: g["date"], reverse=True)[:6]
            labs += [{"lab": lab_name, **g} for g in got]
        except Exception as e:
            problems.append(f"{lab_name} 部落格讀不到（{url}）：{str(e)[:80]}")
    out["dev"]["labs"] = {"source": {"name": "AI 實驗室與公司的官方消息（近 14 天）", "url": "", "fetchedAt": iso()},
                          "items": sorted(labs, key=lambda g: g["date"], reverse=True)}
    cutoff = (now() - timedelta(days=45)).strftime("%Y-%m-%d")
    out["history"]["repoStars"] = {k: v for k, v in hist.items() if v and v[0][0] >= cutoff}
    out["problems"] = problems
    save(DATA / "trends.json", out)
    tw = [x for x in out["public"].get("TW", {}).get("items", []) if not x["stock"]]
    print("大眾話題（Google Trends 台灣）：" + "、".join(f"{x['title']}（{x['traffic']}）" for x in tw[:10]) or "（沒有資料）")
    us = out["public"].get("US", {}).get("items", [])
    print("大眾話題（Google Trends 美國）：" + "、".join(f"{x['title']}（{x['traffic']}）" for x in us[:8]) or "（沒有資料）")
    print("社群（Bluesky 熱門話題）：" + ("、".join(x["title"] for x in out["social"]["bluesky"]["items"][:8]) or "（沒有資料）"))
    print("Hacker News（AI）：" + ("、".join(x["title"] for x in out["dev"].get("hn", {}).get("items", [])[:6]) or "（沒有資料）"))
    print("Hugging Face 熱門模型：" + ("、".join(m["id"] for m in out["dev"].get("hf", {}).get("models", [])[:8]) or "（沒有資料）"))
    print("Hugging Face 熱門 Spaces：" + ("、".join(s["id"] for s in out["dev"].get("hfSpaces", {}).get("items", [])[:6]) or "（沒有資料）"))
    print("熱門論文：" + ("、".join(f"{x['title'][:40]}（▲{x['upvotes']}）" for x in out["dev"].get("papers", {}).get("items", [])[:5]) or "（沒有資料）"))
    print("AI 實驗室官方消息（近 14 天）：")
    for g in out["dev"].get("labs", {}).get("items", [])[:15]: print(f"    {g['date']} {g['lab']}：{g['title'][:70]}  {g['url']}")
    gh = out["dev"].get("github", {})
    print("開發者圈主題：" + "、".join(f"{t['name']}×{t['count']}" for t in gh.get("topics", [])[:10]))
    print("AI 新專案漲最快：" + "、".join(f"{r['name']}（★{r['stars']:,}）" for r in gh.get("repos", [])[:8]))
    for p_ in problems: warn(p_)
    step("radar", "partial" if problems else "pass", problems=len(problems))
    ok("已寫入 data/trends.json（首頁「AI 雷達」會顯示）" + ("；有來源連不到，最後訊息要加 ⚠️" if problems else ""))

# ───────────────────────── 本集主角卡 ─────────────────────────
CARD_RE = re.compile(r"<!-- subject:start -->.*?<!-- subject:end -->", re.S)

def subject_card(meta) -> str:
    """從 meta.json 的 resources 產生「本集主角」卡（HTML）。主角＝role 為 main 的第一筆，其餘列在「搭配」。
    每筆可填 title（顯示名）、what（一句白話：它是什麼）、commercial（能不能商用的結論）。"""
    import html as H
    e = lambda v: H.escape(str(v or ""), quote=True)
    res = meta.get("resources") or []
    main = next((r for r in res if r.get("role") == "main"), res[0] if res else None)
    if not main: return ""
    def name(r):
        n = str(r.get("name") or ""); return r.get("title") or n.rsplit("/", 1)[-1]
    def stars(r):
        m = re.match(r"\s*([0-9.,]+)\s*([kK萬]?)[^（(]*[（(]?([^）)]*)", str(r.get("stars") or ""))
        if not m: return None, None
        v = float(m.group(1).replace(",", "")) * (1000 if m.group(2) in "kK" and m.group(2) else 10000 if m.group(2) == "萬" else 1)
        approx = bool(m.group(2))   # 2.2k 這種寫法只是近似值，不要顯示成看起來精確的 2,200
        txt = f"{v/10000:.1f} 萬".replace(".0 萬", " 萬") if v >= 10000 else (f"約 {int(round(v, -2)):,}" if approx else f"{int(v):,}")
        return txt, (m.group(3) or "").strip()
    PERMISSIVE = ("MIT", "Apache", "BSD", "ISC", "Unlicense", "Zlib", "0BSD", "CC0")
    def use(r):
        lic = str(r.get("license") or "")
        if r.get("commercial"): lic = re.sub(r"[（(].*?[）)]", "", lic).strip(); return f"{lic}：{r['commercial']}" if lic else r["commercial"]
        return f"{lic}：可免費商用" if lic.startswith(PERMISSIVE) and "（" not in lic and "(" not in lic else lic
    st, day = stars(main) if not main.get("closed") else (None, None)
    facts = []
    if main.get("closed"): facts.append('<span><b>閉源</b> 沒有公開原始碼</span>')
    elif st: facts.append(f'<span><b>★ {e(st)}</b> GitHub 星</span>')
    if use(main) and not (main.get("closed") and not main.get("commercial")): facts.append(f'<span>{e(use(main))}</span>')
    url = str(main.get("url") or "")
    btn = "看原始碼" if "github.com/" in url else "打開官網" if main.get("closed") else "打開來源"
    also = []
    for r in res:
        if r is main: continue
        s2, _ = stars(r)
        bits = [b for b in (r.get("what") or (f"★ {s2}" if s2 else ""),) if b]   # 配角只寫它做什麼，細節在深入區
        link = f'<a href="{e(r.get("url"))}">{e(name(r))}</a>' if str(r.get("url", "")).startswith("https://") else e(name(r))
        also.append(link + (f"（{e('，'.join(bits))}）" if bits else ""))
    return ("<!-- subject:start -->\n      <aside class=\"subject\" aria-label=\"本集主角\">\n"
            f"        <p class=\"nm\"><span class=\"lab\">本集主角</span>{e(name(main))}</p>"
            + (f"<a class=\"open\" href=\"{e(url)}\">{btn}</a>" if url.startswith("https://") else "") + "\n"
            + (f"        <p class=\"what\">{e(main['what'])}</p>\n" if main.get("what") else "")
            + f"        <p class=\"facts\">{''.join(facts)}</p>\n"            + f"        <p class=\"src\">{e(main.get('name'))}{f'（星數 {e(day)} 查）' if day else ''}</p>\n"
            + (f"        <p class=\"also\">搭配：{'、'.join(also)}</p>\n" if also else "")            + (f"        <p class=\"why\"><b>為什麼是現在</b>{e(meta['trend']['why'])}（{e(meta['trend']['source'])}，{e(meta['trend']['date'])}）</p>\n" if meta.get("trend")
               else f"        <p class=\"why\"><b>新在哪</b>{e(meta['novelty']['why'])}（{e(meta['novelty']['date'])}）</p>\n" if meta.get("novelty") else "")
            + "      </aside>\n      <!-- subject:end -->")

def cmd_card(a):
    ep = ep_dir(a.ep); meta = json.loads((ep / "meta.json").read_text("utf-8")); page = ep / "index.html"
    text = CARD_RE.sub("", page.read_text("utf-8")); card = subject_card(meta)
    text = re.sub(r"\n[ \t]*\n([ \t]*<nav class=\"toc\")", r"\n\1", text)
    m = re.search(r'([ \t]*)<nav class="toc"', text)
    mc = re.search(r'<div class="cover">\s*<div>(?:(?!<div).)*?</div>', text, re.S)   # 沒有目錄：放成封面的右欄（.cover 的直接子元素）
    if m: text = text[:m.start()] + "    " + card + "\n" + text[m.start():]
    elif mc: text = text[:mc.end()] + "\n    " + card + text[mc.end():]
    else:
        m = re.search(r'(<p class="dek">.*?</p>)', text, re.S)
        if not m: die("找不到 <nav class=\"toc\"> 或 <p class=\"dek\">，不知道卡片要放哪裡（照模板的 header）")
        text = text[:m.end()] + "\n      " + card + text[m.end():]
    page.write_text(text, "utf-8"); ok(f"已從 meta.json 產生本集主角卡：{ep.name}/index.html")

# ───────────────────────── palette ─────────────────────────
PAL_RE = re.compile(r"[ \t]*/\* palette:start.*?/\* palette:end \*/\n?", re.S)

def _recent_hues(exclude=None, n=3):
    import palette as P
    eps = sorted([e for e in load(DATA / "episodes.json", []) if e["id"] != exclude], key=lambda e: -e["no"])[:n]
    out = []
    for e in eps:
        d = ROOT / e["path"].strip("/"); m = load(d / "meta.json", {}) or {}
        if m.get("palette"):
            pal = m["palette"]; out.append((e["id"], P.hue_of(pal["colors"][pal["accent"] - 1]))); continue
        mm = re.search(r"--accent:\s*light-dark\((#[0-9a-fA-F]{6})", (d / "index.html").read_text("utf-8") if (d / "index.html").exists() else "")
        if mm: out.append((e["id"], P.hue_of(mm.group(1))))
    return out

def _palette_home(a, P):
    if not a.pick: die("首頁用法：ai.py palette --home --pick N [--source …] [--accent …] [--stage …]")
    source = a.source or P.DEFAULT_SOURCE
    d = P.derive(a.pick, a.accent, a.stage, source)
    page = ROOT / "index.html"; text = PAL_RE.sub("", page.read_text("utf-8"))
    m = re.search(r"<style>\n?", text)
    if not m: die("首頁沒有 <style>")
    text = text[:m.end()] + d["css"] + "\n" + text[m.end():]
    page.write_text(text, "utf-8"); ok(f"首頁已套用{d['label']}第 {d['combo']} 組")

def cmd_palette(a):
    import palette as P
    if a.home: return _palette_home(a, P)
    ep = ep_dir(a.ep); meta_p = ep / "meta.json"; meta = load(meta_p, {}) or {}
    source = a.source or (meta.get("palette") or {}).get("source") or P.DEFAULT_SOURCE
    if not a.pick:
        recent = _recent_hues(meta.get("id"))
        hue = None
        if a.hue is not None: hue = P.HUES.get(a.hue, None) if not str(a.hue).lstrip("-").isdigit() else int(a.hue)
        if a.hue is not None and hue is None: die(f"--hue 用角度（0–359）或 {', '.join(k for k in P.HUES if k.isascii())}")
        cands = P.candidates(hue=hue, avoid=[h for _, h in recent], seed=(cur().get("runId") or today()) + str(a.hue), k=a.k, source=source)
        print(f"配色來源：{P.SOURCES[source]['label']}（--source {'/'.join(P.SOURCES)}）")
        if recent: print("避開最近幾集的重點色相：" + "、".join(f"{i} {round(h)}°" for i, h in recent))
        if not cands: die("沒有符合的組合：放寬 --hue，或不指定")
        for c in cands:
            print(f"  #{c['combo']:<3} 重點色＝第 {c['accent']} 色（色相 {c['hue']}°）  " + "  ".join(f"{x['name']} {x['hex']}" for x in c["colors"]))
        RUN.mkdir(exist_ok=True)
        try: print(f"\n預覽圖：{P.preview_png(cands, RUN / 'palettes.png').relative_to(ROOT)}（每列：原色｜亮色版｜暗色版；用 Read 看）")
        except Exception as ex: warn(f"預覽圖畫不出來（{ex}），只看色碼")
        print("\n選定後：ai.py palette --pick <組號> [--accent <第幾色>] [--stage <第幾色>] --why \"為什麼這組配這個主題（≤60 字）\"")
        step("palette", "listed", candidates=[c["combo"] for c in cands]); return
    why = a.why or (meta.get("palette") or {}).get("why")
    if not why: die("要用 --why 寫一句為什麼這組配色適合這個主題（≤60 字）")
    if len(why) > 60: die(f"--why 太長（{len(why)} 字，上限 60）")
    try: d = P.derive(a.pick, a.accent, a.stage, source)
    except ValueError as ex: die(str(ex))
    page = ep / "index.html"; text = PAL_RE.sub("", page.read_text("utf-8"))
    m = re.search(r"<style>\n?", text)
    if not m: die("頁面沒有 <style>，不知道配色要放哪裡")
    text = text[:m.end()] + d["css"] + "\n" + text[m.end():]
    page.write_text(text, "utf-8")
    meta["palette"] = {"source": source, "combo": d["combo"], "accent": d["accent"], "stage": d["stage"], "colors": d["colors"], "names": d["names"], "why": why,
                       "url": d["url"]}
    meta_p.write_text(json.dumps(meta, ensure_ascii=False, indent=1) + "\n", "utf-8")
    ok(f"已套用{d['label']}第 {d['combo']} 組：" + "、".join(f"{n} {h}" for n, h in zip(d["names"], d["colors"])))
    for mode in ("light", "dark"):
        v = d["values"][mode]; print(f"  {mode:5} " + "  ".join(f"{k}={v[k]}" for k in P.TOKENS) + "  " + " ".join(v[f"--pal-{i}"] for i in range(1, len(d["colors"]) + 1)))
    print("頁面的 <style> 只能用 var(--accent…)／var(--pal-N…)／系列的中性色；不要自己再寫色碼。")
    step("palette", "pass", combo=d["combo"])

# ───────────────────────── check ─────────────────────────
class _Collector:
    def __init__(self): self.sections, self.links, self.srcs, self.ids, self.meta, self.scripts = [], [], [], set(), {}, []

def parse_page(text):
    from html.parser import HTMLParser
    col = _Collector()
    class P(HTMLParser):
        def __init__(s): super().__init__(convert_charrefs=True); s.in_script = False; s.buf = []
        def handle_starttag(s, tag, attrs):
            d = dict(attrs)
            if "data-section" in d: col.sections.append(d["data-section"])
            if "id" in d: col.ids.add(d["id"])
            if tag == "a" and d.get("href"): col.links.append(d["href"])
            if tag in ("script", "img", "link", "source", "video", "audio", "iframe"):
                u = d.get("src") or (d.get("href") if tag == "link" else None)
                if u: col.srcs.append((tag, u))
            if tag == "meta":
                k = d.get("name") or d.get("property")
                if k: col.meta[k] = d.get("content", "")
            if tag == "script" and not d.get("src") and d.get("type", "text/javascript") in ("text/javascript", "module", ""): s.in_script = True; s.buf = []
        def handle_endtag(s, tag):
            if tag == "script" and s.in_script: col.scripts.append("".join(s.buf)); s.in_script = False
        def handle_data(s, data):
            if s.in_script: s.buf.append(data)
    P().feed(text)
    return col

def cmd_check(a):
    ep = ep_dir(a.ep); errs, warns = [], []
    page = ep / "index.html"; meta_p = ep / "meta.json"
    if not page.exists(): die("缺 index.html")
    text = page.read_text("utf-8"); col = parse_page(text)
    # 1. 骨架殘留
    for pat, why, fl in [(r"\{\{[^}\n]{1,80}\}\}", "骨架佔位符沒換掉", 0), (r"\bTODO\b|\bFIXME\b|待補|（待確認）", "還有 TODO／待補文字", 0), (r"lorem ipsum", "還有假文", re.I), (r"__[A-Z_]{3,}__", "還有 __PLACEHOLDER__", 0)]:
        m = re.search(pat, text, fl)
        if m: errs.append(f"{why}：「{m.group(0)}」")
    # 2. 必備區塊
    missing = [s for s in SECTIONS if s not in col.sections]
    if missing: errs.append(f"缺少區塊 data-section：{', '.join(missing)}")
    # 3. head
    if "viewport" not in col.meta: errs.append("缺 <meta name=viewport>")
    for k in ("og:title", "og:description", "og:image"):
        if not col.meta.get(k): errs.append(f"缺 {k}")
    if not re.search(r"prefers-color-scheme:\s*dark|light-dark\(", text): errs.append("沒有深色模式（prefers-color-scheme 或 light-dark()）")
    # 4. 連結與資源
    site_links = [l for l in col.links if not l.startswith(("http://", "https://", "#", "mailto:"))]
    for l in site_links:
        target = (ep / l.split("#")[0].split("?")[0]).resolve()
        if l.split("#")[0] and not (target.exists() or (target / "index.html").exists()):
            errs.append(f"站內連結指到不存在的檔案：{l}")
    for tag, u in col.srcs:
        if u.startswith("http://"): errs.append(f"不安全的 http 資源：{u}")
        elif u.startswith("https://"):
            if not re.match(r"https://fonts\.(googleapis|gstatic)\.com", u): warns.append(f"外部資源（網站上可用，但工作區測不到）：{u}")
        elif u in ("../feed.xml",): pass  # build 產生
        elif not (ep / u.split("?")[0]).exists(): errs.append(f"<{tag}> 指到不存在的檔案：{u}")
    # 雜誌骨架：刊頭、目錄（每列＝該區 h2 的結論）、章節頭
    if 'class="mast"' not in text: errs.append("缺少刊頭 .mast（照模板的 header）")
    # 目錄是選用的；有目錄的話，每一列要照抄目標區塊的 h2
    strip = lambda x: re.sub(r"<[^>]+>", "", x).strip()
    for sid, label in re.findall(r'<li><a href="#([\w-]+)"><i>\d+</i><span>(.*?)</span>', text):
        mh = re.search(r'<(?:section|div|article)[^>]*\bid="' + re.escape(sid) + r'"[^>]*>.*?<h2[^>]*>(.*?)</h2>', text, re.S)
        if not mh: errs.append(f"目錄的 #{sid} 找不到對應的區塊（或區塊裡沒有 h2）")
        elif strip(label) != strip(mh.group(1)): errs.append(f"目錄 #{sid} 寫「{strip(label)}」，但該區 h2 是「{strip(mh.group(1))}」：目錄要照抄 h2")
    # 系列骨架：一定要引用 ../assets/series.css，而且本集的 <style> 不能覆寫骨架的版面與字型
    if not re.search(r'<link[^>]+href="\.\./assets/series\.css"', text): errs.append('沒有引用系列骨架 <link rel="stylesheet" href="../assets/series.css">')
    for css in re.findall(r"<style[^>]*>(.*?)</style>", text, re.S):
        css = re.sub(r"/\*.*?\*/", "", css, flags=re.S)
        # 外框元件不能改；字型家族不能換（內頁版面可以自由排）
        # 只能調整外框元件在版面裡的位置（grid-column、order…），不能改它們的樣式
        PLACE = {"grid-column", "grid-row", "grid-area", "order", "align-self", "justify-self"}
        bad_sel = sorted(set(m.group(2) for m in re.finditer(r"(^|[}\s,])(\.mast|\.spine|\.folio|\.subject)(?=[\s{.:,\[>])[^{}]*\{([^}]*)\}", css)
                             if {d.split(":")[0].strip() for d in m.group(3).split(";") if ":" in d} - PLACE))
        if bad_sel: errs.append(f"本集的 <style> 改了外框元件 {bad_sel}：刊頭、書背、頁尾、主角卡全刊一致，不能改")
        if re.search(r"font-family\s*:(?![^;}]*var\(--(font|head|disp|it|mast|mono)\))", re.sub(r"#demo[^{]*\{[^}]*\}|\.demo-[^{]*\{[^}]*\}", "", css)):
            errs.append("本集的 <style> 在 Demo 以外換了字型家族：標題、內文、數字的字型全刊固定（用 var(--head) 等變數）")
    if "../" not in col.links: errs.append("缺「回到首頁」連結 href=\"../\"")
    if not any("feedback.md" in l for l in col.links): errs.append("缺 feedback.md 評分連結")
    if not any(f"/tree/main/{ep.name}/lab" in l for l in col.links): errs.append(f"Demo 區缺 lab/ 連結（{REPO_URL}/tree/main/{ep.name}/lab）")
    ext = [l for l in col.links if l.startswith("https://")]
    if len(set(ext)) < 6: errs.append(f"外部連結太少（{len(set(ext))}），來源至少 5 個")
    for s in col.scripts:
        for m in re.finditer(r"fetch\(\s*['\"](https?://[^'\"]+)", s):
            warns.append(f"頁面在執行期抓外部資料（{m.group(1)}）：資料最好放進本集資料夾")
    # 5. JS 語法
    for i, s in enumerate(col.scripts):
        f = RUN / f"_check_{i}.js"; RUN.mkdir(exist_ok=True); f.write_text(s, "utf-8")
        r = sh("node", "--check", str(f))
        if r.returncode:
            lines = r.stderr.strip().splitlines(); msg = next((l for l in lines if "Error" in l), lines[-1] if lines else "")
            loc = next((l.rsplit(":", 1)[-1] for l in lines if str(f) in l), "")
            errs.append(f"第 {i+1} 段 <script> 語法錯誤（該段第 {loc} 行）：{msg.strip()}")
        f.unlink(missing_ok=True)
    # 6. html-validate（只取嚴重問題）
    hv = OPS / "node_modules" / ".bin" / "html-validate"
    if hv.exists():
        r = sh(str(hv), "--config", str(OPS / "htmlvalidate.json"), "--formatter", "json", str(page))
        try:
            for res in json.loads(r.stdout or "[]"):
                for msg in res.get("messages", []):
                    (errs if msg.get("severity") == 2 else warns).append(f"HTML（{msg.get('ruleId')}，第 {msg.get('line')} 行）：{msg.get('message')}")
        except json.JSONDecodeError: warns.append("html-validate 輸出無法解析")
    # 7. 大小、符號連結、看起來像金鑰的字串
    total = 0
    SECRET = re.compile(r"\b(sk-(?:ant-|proj-)?[A-Za-z0-9_-]{20,}|hf_[A-Za-z0-9]{30,}|gh[pousr]_[A-Za-z0-9]{30,}|AKIA[0-9A-Z]{16}|AIza[0-9A-Za-z_-]{35})")
    for f in ep.rglob("*"):
        if f.is_symlink(): errs.append(f"本集資料夾裡有符號連結（不允許，可能指向主機檔案）：{f.relative_to(ROOT)}"); continue
        if f.is_file() and f.stat().st_size < 2 * 2**20 and f.suffix in (".html", ".js", ".json", ".md", ".py", ".txt", ".log", ".sh", ".mjs", ".csv"):
            m_ = SECRET.search(f.read_text("utf-8", errors="ignore"))
            if m_: errs.append(f"{f.relative_to(ROOT)} 有看起來像 API 金鑰／token 的字串（{m_.group(0)[:8]}…）：本站不用任何金鑰，刪掉")
        if f.is_file():
            total += f.stat().st_size
            if f.stat().st_size > MAX_FILE_BYTES: errs.append(f"檔案太大（{f.stat().st_size//2**20} MB）：{f.relative_to(ROOT)}")
            if f.name in ("node_modules", ".env") or "node_modules" in f.parts: errs.append(f"不該提交：{f.relative_to(ROOT)}")
    if total > MAX_EP_BYTES: errs.append(f"整集 {total/2**20:.1f} MB，超過 20 MB")
    # 8. lab
    lab = ep / "lab"
    if not (lab / "README.md").exists(): errs.append("缺 lab/README.md")
    elif "{{" in (lab / "README.md").read_text("utf-8"): errs.append("lab/README.md 還是骨架")
    lab_files = [f for f in lab.rglob("*") if f.is_file() and f.name not in ("README.md", "qa_check.py")] if lab.exists() else []
    if not lab_files: errs.append("lab/ 沒有任何實驗腳本或輸出（Demo 必須真的跑過，腳本要留下）")
    qc = lab / "qa_check.py"
    if not qc.exists(): errs.append("缺 lab/qa_check.py（互動測試）")
    elif "TODO(本集)" in qc.read_text("utf-8"): errs.append("lab/qa_check.py 還是骨架：請寫真正操作 Demo 的測試")
    # 9. meta.json
    meta = load(meta_p)
    if meta is None: errs.append("meta.json 不存在或不是合法 JSON")
    else:
        errs += validate_schema(meta, "meta")
        c = cur()
        if c.get("id") and meta.get("id") != c["id"]: errs.append(f"meta.id={meta.get('id')}，但本次 run 是 {c['id']}")
        if meta.get("slug") != ep.name: errs.append(f"meta.slug 應為 {ep.name}")
        mainr = next((r for r in meta.get("resources") or [] if r.get("role") == "main"), (meta.get("resources") or [None])[0])
        if mainr:
            nm_ = (mainr.get("title") or str(mainr.get("name", "")).rsplit("/", 1)[-1]).lower()
            if nm_ and nm_ not in str(meta.get("title", "")).lower(): errs.append(f"meta.title 要有主角的名字（例如結尾加「（{mainr.get('title') or nm_}）」）：首頁、推播、分享預覽都只看得到標題")
            if not mainr.get("what"): warns.append("meta.resources 主角缺 what（一句白話：它是什麼），卡片會少一行說明")
        # 發現區：figcaption 寫怎麼量的／出處／但書，h3 寫結論，不要說同一句話（2026-12-02）
        fsec = re.search(r'data-section="findings".*?</section>', text, re.S)
        if fsec:
            plain = lambda x: re.sub(r"\s+", "", re.sub(r"<[^>]+>", "", x))
            bi = lambda x: {x[i:i + 2] for i in range(len(x) - 1)}
            caps = re.findall(r"<figcaption[^>]*>(.*?)</figcaption>", fsec.group(0), re.S)
            h3s = re.findall(r"<h3[^>]*>(.*?)</h3>", fsec.group(0), re.S)
            for i, (cp, hh) in enumerate(zip(caps, h3s), 1):
                bc, bh = bi(plain(cp)), bi(plain(hh))
                nums = lambda x: set(re.findall(r"\d+(?:\.\d+)?", plain(x).replace(",", "")))
                same = nums(cp) & nums(hh)
                if (bh and len(bc & bh) / len(bh) > 0.6) or len(same) >= 2:
                    warns.append(f"發現 {i}：圖說和 h3 在講同一件事（同樣的數字 {'、'.join(sorted(same)) or '—'}）。h3 寫結論，圖說改寫怎麼量的、出處、但書")
        # 版型：每期依內容選（meta.layout），2026-12-04 起必填
        lay = meta.get("layout")
        if not lay and str(meta.get("date", "")) >= LAYOUT_SINCE:
            errs.append(f"meta.layout 必填：{{\"kind\": \"{'|'.join(LAYOUT_KINDS)}\", \"why\": \"為什麼這期用這個版型（≤60 字）\"}}（見 design.md「外框固定、內頁自由」）")
        if lay:
            if lay.get("kind") not in LAYOUT_KINDS: errs.append(f"meta.layout.kind 要是 {', '.join(LAYOUT_KINDS)}")
            if not lay.get("why") or len(lay["why"]) > 60: errs.append("meta.layout.why 要用一句話（≤60 字）寫為什麼用這個版型")
        # 「要注意」要在主線看得到（不能只藏在收合區）
        main_txt = re.sub(r"<details.*?</details>", "", text, flags=re.S)
        if str(meta.get("date", "")) >= LAYOUT_SINCE and not re.search(r"要注意|限制|不公平|沒實測|做不到", re.sub(r"<[^>]+>", "", main_txt)):
            errs.append("主線上看不到「要注意」：限制、不公平的地方、沒實測的部分至少寫一句在收合區外面")
        # 新穎：近期誕生、剛發重大版本、新模型或新資料（世界範圍）
        nov = meta.get("novelty")
        if not nov and str(meta.get("date", "")) >= NOVELTY_SINCE:
            errs.append("meta.novelty 必填（kind: new-project|major-release|new-model|new-data、date、evidence、why）：主角要是「新」的")
        if nov:
            k = nov.get("kind"); lim = NOVELTY_DAYS.get(k)
            if not lim: errs.append(f"meta.novelty.kind 要是 {', '.join(NOVELTY_DAYS)}")
            try:
                age = (dt.date.fromisoformat(str(meta.get("date"))) - dt.date.fromisoformat(str(nov.get("date")))).days
                if lim and not (0 <= age <= lim): errs.append(f"meta.novelty：{k} 要在 {lim} 天內（現在是 {age} 天前），不夠新就換題")
            except ValueError: errs.append("meta.novelty.date 要是 YYYY-MM-DD")
            if not str(nov.get("evidence", "")).startswith("http"): errs.append("meta.novelty.evidence 要放證據網址（release 頁、repo 建立日的 API、公告）")
            if len(nov.get("why", "")) > 60 or not nov.get("why"): errs.append("meta.novelty.why 要用一句話（≤60 字）寫新在哪")
        # 閉源產品與 AI 新聞：不用 API 金鑰、不開新帳號；Demo 素材只能來自官方公開範例、免費網頁版或並排比較，頁面上要標出來
        closed = (nov or {}).get("kind") in CLOSED_KINDS or bool(mainr and mainr.get("closed"))
        ds = meta.get("demoSource")
        if closed and not ds:
            errs.append(f"主角是閉源產品或新聞：meta.demoSource 必填（kind: {'|'.join(DEMO_SOURCES)}、url、note），頁面上要標「{'／'.join(DEMO_SOURCES.values())}」其中一個")
        if ds:
            lab_ = DEMO_SOURCES.get(ds.get("kind"))
            if not lab_: errs.append(f"meta.demoSource.kind 要是 {', '.join(DEMO_SOURCES)}")
            elif lab_ not in re.sub(r"<[^>]+>", "", re.sub(r"<details.*?</details>", "", text, flags=re.S)):
                errs.append(f"Demo 素材的標示「{lab_}」要在主線看得到（Demo 旁邊），讓讀者知道這些結果從哪來")
            if ds.get("url") and ds["url"] not in text: errs.append("頁面上要連到 meta.demoSource.url（範例或網頁版的出處）")
        # 第三方程式只在 Colima 沙盒跑：lab/sandbox.log 由 `ai.py sandbox run` 自動寫入
        sbl = ep / "lab" / "sandbox.log"
        if not (sbl.exists() and sbl.read_text("utf-8").strip()) and not (meta.get("sandbox") or {}).get("none"):
            errs.append("lab/sandbox.log 是空的：主角的程式碼、套件安裝、建置都要用 `ai.py sandbox run` 在 Colima 裡跑（會自動記錄）；"
                        "這集真的沒有任何第三方程式要跑，就在 meta.sandbox.none 寫原因")
        # 產品原型：先調查（真實來源）→ 三個構想 → 挑一個做成可用的原型（2026-12-12 起）
        pt = meta.get("prototype")
        if not pt and str(meta.get("date", "")) >= PROTO_SINCE:
            errs.append("meta.prototype 必填：先做網路調查（lab/research/prototype.md），再決定原型（見 SKILL.md「原型調查」）")
        if pt:
            ev = pt.get("evidence") or []; ids = {x.get("id") for x in ev}
            types = {x.get("type") for x in ev}
            if len(ev) < 6: errs.append(f"meta.prototype.evidence 至少 6 個真實來源（現在 {len(ev)} 個）")
            if len(types) < 3: errs.append("meta.prototype.evidence 至少 3 種來源（issue／討論區／競品／搜尋…），不要全是同一種")
            if not types & PROTO_VOICE: errs.append("meta.prototype.evidence 至少要有一個真實使用者的聲音（issue、discussion、forum、review）")
            if "competitor" not in types: errs.append("meta.prototype.evidence 至少要有一個競品或現有做法（type=competitor）")
            for x in ev:
                if x.get("type") not in PROTO_EV_TYPES: errs.append(f"evidence {x.get('id')}: type 要是 {', '.join(PROTO_EV_TYPES)}")
                if not str(x.get("url", "")).startswith("http"): errs.append(f"evidence {x.get('id')}: 要有網址")
                if not re.fullmatch(r"\d{4}-\d{2}-\d{2}", str(x.get("date", ""))): errs.append(f"evidence {x.get('id')}: date 要是 YYYY-MM-DD（來源的日期，查不到就寫查詢日）")
                if not x.get("signal") or len(x["signal"]) > 80: errs.append(f"evidence {x.get('id')}: signal 用自己的話一句（≤80 字）寫它說明了什麼需求")
            rp = ep / "lab" / "research" / "prototype.md"
            if not rp.exists(): errs.append("缺 lab/research/prototype.md（原型調查紀錄：來源、需求整理、三個構想、為什麼選這個）")
            else:
                rtxt = rp.read_text("utf-8")
                miss = [x.get("id") for x in ev if x.get("url") and x["url"] not in rtxt]
                if miss: errs.append(f"lab/research/prototype.md 沒有列出這些來源的網址：{', '.join(map(str, miss))}")
            cands = pt.get("candidates") or []
            if len(cands) < 3: errs.append("meta.prototype.candidates 要有 3 個構想（每個都引用調查來源）")
            for cd in cands:
                if len(set(cd.get("evidence") or []) & ids) < 2: errs.append(f"構想「{cd.get('name')}」至少要引用 2 個調查來源（evidence 的 id）")
            picked = [cd for cd in cands if cd.get("picked")]
            down = pt.get("downgraded")
            if down:
                if not down.get("reason"): errs.append("meta.prototype.downgraded.reason：寫為什麼這期做不成原型")
                try:
                    wk = dt.date.fromisoformat(str(meta.get("date"))).isocalendar()[:2]
                    others = [x for x in load(DATA / "episodes.json", []) if x.get("id") != meta.get("id") and (x.get("prototype") or {}).get("downgraded")
                              and dt.date.fromisoformat(str(x.get("date"))).isocalendar()[:2] == wk]
                    if others: errs.append(f"這週已經降級過一次（{others[0].get('path')}）：一週最多一次，請換題或做成原型")
                except ValueError: pass
            else:
                if len(picked) != 1: errs.append("meta.prototype.candidates 要剛好有一個 picked: true")
                for k_ in ("name", "pitch", "who", "job", "why"):
                    if not pt.get(k_): errs.append(f"meta.prototype.{k_} 必填")
                if len(pt.get("pitch", "")) > 40: errs.append("meta.prototype.pitch 一句話（≤40 字）：給誰用來做什麼")
                if len(pt.get("flow") or []) != 3: errs.append("meta.prototype.flow 要三步：輸入什麼 → 看到什麼結果 → 帶走什麼")
                if not (1 <= len(pt.get("gaps") or []) <= 3): errs.append("meta.prototype.gaps 寫 1–3 個「離真正的產品還差什麼」")
                if not pt.get("notDone"): errs.append("meta.prototype.notDone：列出原型沒做的部分（頁面上要標「原型未做」）")
                elif "原型未做" not in text: errs.append("頁面上看不到「原型未做」：沒做的功能要在原型裡直接標出來")
                if pt.get("name") and pt["name"] not in re.sub(r"<[^>]+>", "", main_txt): errs.append(f"主線看不到原型名稱「{pt['name']}」")
                outs = pt.get("output") or []
                if not outs: errs.append("meta.prototype.output：使用者能帶走什麼（download、copy、share-link、print）")
                if "download" in outs and qc.exists() and "expect_download" not in qc.read_text("utf-8"):
                    errs.append("原型能下載，但 lab/qa_check.py 沒有測下載（用 page.expect_download()）")
        if c.get("trendDay") and meta.get("id") == c.get("id") and not meta.get("trend"):
            errs.append("今天是熱門話題日：meta.json 要填 trend（kind、topic、source、date、why），說明這集接上哪個熱門話題")
        # 本集主角卡：名字、連結、星數、授權一定要在第一屏，內容必須跟 meta.json 一致
        mc = CARD_RE.search(text)
        if not mc: errs.append(f"缺少本集主角卡：跑 `ai.py card {ep.name}`（從 meta.json 產生）")
        elif mc.group(0) != subject_card(meta): errs.append(f"本集主角卡跟 meta.json 不一致：改完 meta 後再跑一次 `ai.py card {ep.name}`")
        elif mc.start() > text.find('data-section="demo"'): errs.append("本集主角卡要放在 header 裡、Demo 之前")
        # 主題色：SlideHelper 精選配色（ai.py palette 產生的區塊必須跟 meta.palette 一致）
        pal = meta.get("palette")
        if not pal and str(meta.get("date", "")) >= PALETTE_SINCE:
            errs.append(f"主題色要來自 SlideHelper 精選配色：跑 `ai.py palette {ep.name}` 看候選，再用 --pick 套用")
        if pal:
            import palette as P
            mp = PAL_RE.search(text)
            if not mp: errs.append(f"meta.palette 有填，但頁面沒有配色區塊：跑 `ai.py palette {ep.name} --pick {pal['combo']}`")
            else:
                if pal.get("source") not in P.SOURCES: errs.append(f"配色來源 {pal.get('source')} 已停用：全面改用 SlideHelper，重跑 `ai.py palette {ep.name}` 挑一組")
                exp = P.derive(pal["combo"], pal.get("accent"), pal.get("stage"), pal["source"]) if pal.get("source") in P.SOURCES else {"css": "", "colors": None}
                if mp.group(0).strip() != exp["css"].strip() or pal.get("colors") != exp["colors"]:
                    errs.append(f"配色區塊被手改過或跟 meta.palette 不一致：重跑 `ai.py palette {ep.name} --pick {pal['combo']}`")
                rest = PAL_RE.sub("", text)
                own = "".join(re.findall(r"<style>(.*?)</style>", rest, re.S))
                redef = sorted(set(re.findall(r"(--accent(?:-ink|-soft)?|--stage|--pal-\d(?:-soft)?)\s*:", own)))
                if redef: errs.append(f"配色區塊以外又定義了 {', '.join(redef)}：主題色只能由 ai.py palette 產生")
                hexes = sorted(set(h.lower() for h in re.findall(r"#[0-9a-fA-F]{6}\b|#[0-9a-fA-F]{3}\b(?![0-9a-fA-F])", re.sub(r"/\*.*?\*/", "", own, flags=re.S))) - {"#fff", "#ffffff", "#000", "#000000"})
                if hexes: warns.append(f"本集 <style> 還有自訂色碼 {', '.join(hexes[:8])}：改用 var(--pal-N…) 或系列中性色（--ink、--mute、--line、--tint、--ok、--warn、--risk）")
                if "SlideHelper" not in re.sub(r"<style>.*?</style>", "", text, flags=re.S):
                    warns.append("頁面上（例如資料來源）沒寫配色出處：「配色：參考 SlideHelper 配色第 N 組」")
        if c.get("format") and meta.get("format") != c["format"]: warns.append(f"meta.format={meta.get('format')}，規劃是 {c['format']}（若有理由請在頁面說明）")
        title = re.search(r"<title>(.*?)</title>", text, re.S)
        if title and meta.get("title") and meta["title"].split("：")[0] not in title.group(1): warns.append("<title> 跟 meta.title 對不太起來")
        covered = set(load(DATA / "state.json", {}).get("covered", [])) - set((c.get("redo") or {}).get("resources", []))
        mains = [r["url"] for r in meta.get("resources", []) if r.get("role") == "main"]
        dup = [u for u in mains if u in covered and not (load(DATA / "episodes.json", []) and any(e["id"] == meta.get("id") for e in load(DATA / "episodes.json", [])))]
        if dup: errs.append(f"主角已經介紹過：{dup}")
        miss_ideas = [i.get("title", "") for i in meta.get("ideas", []) if i.get("title") and i["title"] not in text]
        if miss_ideas: warns.append(f"meta.ideas 有、頁面上找不到的點子：{miss_ideas}（兩邊要一致）")
    # 結果
    for w in warns: warn(w)
    for e in errs: bad(e)
    step("check", "fail" if errs else "pass", errors=len(errs), warnings=len(warns))
    if errs: die(f"check 未通過：{len(errs)} 個錯誤")
    print(f"\n✔ check 通過（{len(warns)} 個提醒）")


# ───────────────────────── qa（Playwright）─────────────────────────
class _Quiet(http.server.SimpleHTTPRequestHandler):
    """本機測試伺服器。支援 Range 分段讀取（GitHub Pages 也支援；ep-013 unkernel 的磁碟映像靠它，2026-12-10）。"""
    def log_message(self, *a): pass
    def send_head(self):
        rng, path = self.headers.get("Range"), self.translate_path(self.path)
        m = re.match(r"bytes=(\d+)-(\d*)$", rng or "")
        if not m or not os.path.isfile(path): return super().send_head()
        size = os.path.getsize(path); s = int(m.group(1)); e = min(int(m.group(2)) if m.group(2) else size - 1, size - 1)
        if s >= size:
            self.send_response(416); self.send_header("Content-Range", f"bytes */{size}"); self.end_headers(); return None
        f = open(path, "rb"); f.seek(s)
        self.send_response(206); self.send_header("Content-Type", self.guess_type(path)); self.send_header("Accept-Ranges", "bytes")
        self.send_header("Content-Range", f"bytes {s}-{e}/{size}"); self.send_header("Content-Length", str(e - s + 1)); self.end_headers()
        try: self.wfile.write(f.read(e - s + 1))
        finally: f.close()
        return None

def serve():
    handler = functools.partial(_Quiet, directory=str(ROOT))
    srv = socketserver.ThreadingTCPServer(("127.0.0.1", 0), handler); srv.daemon_threads = True
    threading.Thread(target=srv.serve_forever, daemon=True).start()
    return srv, f"http://127.0.0.1:{srv.server_address[1]}/"

def cmd_qa(a):
    home = a.ep in (".", "home")
    ep = ROOT if home else ep_dir(a.ep); label = "home" if home else ep.name
    out = RUN / "qa" / label; out.mkdir(parents=True, exist_ok=True)
    from playwright.sync_api import sync_playwright
    srv, base = serve(); url = base if home else f"{base}{ep.name}/"; errs, warns, report = [], [], {}
    axe = OPS / "node_modules" / "axe-core" / "axe.min.js"
    views = [("desktop", {"width": 1280, "height": 900}, "light"), ("mobile", {"width": 360, "height": 780}, "light"), ("mobile-dark", {"width": 360, "height": 780}, "dark")]
    try:
        with sync_playwright() as p:
            b = p.chromium.launch()
            for name, vp, scheme in views:
                ctx = b.new_context(viewport=vp, color_scheme=scheme, device_scale_factor=1)
                pg = ctx.new_page(); perr, cerr, rfail = [], [], []
                pg.on("pageerror", lambda e: perr.append(str(e)))
                pg.on("console", lambda m: cerr.append(m.text) if m.type == "error" else None)
                pg.on("requestfailed", lambda r: rfail.append(r.url))
                t0 = time.time(); pg.goto(url, wait_until="load", timeout=45000); pg.wait_for_timeout(800)
                pg.evaluate("()=>Promise.race([window.__qaReady||null,new Promise(r=>setTimeout(r,60000))])")  # 頁面可設 window.__qaReady（Promise）：等 Demo 載完再截圖（2026-11-30，ep-005）
                info = pg.evaluate("""() => {
                  const de=document.documentElement, over=de.scrollWidth-window.innerWidth;
                  const wide=[...document.querySelectorAll('body *')].filter(e=>{const r=e.getBoundingClientRect();return r.width>0&&r.right>window.innerWidth+2&&getComputedStyle(e).position!=='fixed'&&!e.closest('pre,.scroll,table,[data-allow-overflow]')}).slice(0,5).map(e=>e.tagName.toLowerCase()+(e.id?'#'+e.id:'')+(e.className&&typeof e.className==='string'?'.'+e.className.split(' ')[0]:''));
                  const small=[...document.querySelectorAll('button,a.btn,[role=button],input[type=checkbox],select')].filter(e=>{const r=e.getBoundingClientRect();return r.width>0&&(r.height<32||r.width<32)}).length;
                  const sections=[...document.querySelectorAll('[data-section]')].map(e=>e.dataset.section);
                  const imgsBroken=[...document.images].filter(i=>i.complete&&i.naturalWidth===0).map(i=>i.src).slice(0,5);
                  return {over, wide, small, sections, imgsBroken, title:document.title, h1:document.querySelector('h1')?.textContent?.trim()};
                }""")
                pg.screenshot(path=str(out / f"{name}.png"), full_page=False)
                if name == "desktop":
                    pg.screenshot(path=str(out / "desktop-full.png"), full_page=True)
                    # 縮圖＝Demo 本身（作品就是封面照）；沒有 #demo 才用頁面頂端
                    pg.set_viewport_size({"width": 1200, "height": 630}); pg.wait_for_timeout(300)
                    pg.evaluate("(()=>{const d=document.getElementById('demo');if(d){d.scrollIntoView();window.scrollBy(0,(parseFloat(getComputedStyle(d).paddingTop)||0)-12)}})()"); pg.wait_for_timeout(300)
                    pg.screenshot(path=str(out / "og.png")); pg.evaluate("window.scrollTo(0,0)"); pg.set_viewport_size(vp)
                if axe.exists() and name == "desktop":
                    pg.add_script_tag(path=str(axe))
                    res = pg.evaluate("async()=>{const r=await axe.run(document,{runOnly:['wcag2a','wcag2aa']});return r.violations.map(v=>({id:v.id,impact:v.impact,n:v.nodes.length,help:v.help}))}")
                    report["axe"] = res
                    for v in res:
                        if v["impact"] in ("critical",): errs.append(f"無障礙嚴重問題：{v['id']}（{v['n']} 處）{v['help']}")
                        elif v["impact"] == "serious": warns.append(f"無障礙：{v['id']}（{v['n']} 處）{v['help']}")
                # 互動測試
                if name == "desktop" and (ep / "lab" / "qa_check.py").exists():
                    import importlib.util
                    spec = importlib.util.spec_from_file_location("qa_check", ep / "lab" / "qa_check.py"); mod = importlib.util.module_from_spec(spec)
                    try:
                        spec.loader.exec_module(mod)
                        if hasattr(mod, "check"):
                            pg.reload(wait_until="load"); pg.wait_for_timeout(500)
                            msgs = mod.check(pg) or []
                            report["interaction"] = msgs; print("  互動測試：" + ("；".join(map(str, msgs)) if msgs else "通過"))
                        else: errs.append("lab/qa_check.py 沒有 check(page) 函式")
                    except AssertionError as e: errs.append(f"互動測試失敗：{e}")
                    except Exception as e: errs.append(f"互動測試出錯：{type(e).__name__}: {e}")
                if name == "desktop" and not home:
                    lay = pg.evaluate("""([folded]) => {
                      const skip = e => e.closest('details,[data-section=demo],script,style,svg,noscript,.sec,.sec-zh,.toc,.mast,.spine,.folio,.subject');   // 刊頭、章節頭、目錄是導覽，不算主線文字
                      const w = document.createTreeWalker(document.body, NodeFilter.SHOW_TEXT); let n = 0, t;
                      while (t = w.nextNode()) { const p = t.parentElement; if (!p || skip(p)) continue; const st = getComputedStyle(p); if (st.display === 'none' || st.visibility === 'hidden') continue; n += t.textContent.replace(/\\s+/g, '').length; }
                      const notFolded = folded.filter(s => { const e = document.querySelector(`[data-section="${s}"]`); return e && !e.closest('details'); });
                      const openByDefault = [...document.querySelectorAll('details[open]')].length;
                      const figs = [...document.querySelectorAll('figure')].filter(f => !f.closest('details,[data-section=demo]') && !f.parentElement.closest('figure'));
                      const noCap = figs.filter(f => !(f.querySelector(':scope > figcaption')?.textContent.trim().length > 6)).map(f => (f.closest('[data-section]')?.dataset.section || '?') + ':' + (f.querySelector('img,svg')?.getAttribute('aria-label') || f.textContent.trim().slice(0, 20)));
                      const how = document.querySelector('[data-section=how]'); const howFig = !!(how && how.querySelector('figure svg, figure canvas, figure img'));
                      return {mainChars: n, notFolded, openByDefault, mainFigures: figs.length, noCaption: noCap, howFigure: howFig, hasHow: !!how};
                    }""", [FOLDED]); report["layout"] = lay
                    print(f"  主線文字：{lay['mainChars']} 字（上限 {MAIN_TEXT_MAX}）")
                    if lay["mainChars"] > MAIN_TEXT_MAX: errs.append(f"主線文字 {lay['mainChars']} 字，超過 {MAIN_TEXT_MAX}：把細節移進 <details>，或刪掉讀者會跳過的句子")
                    if lay["notFolded"]: errs.append(f"這些區塊必須收在 <details> 裡：{lay['notFolded']}")
                    if lay["openByDefault"]: warns.append(f"有 {lay['openByDefault']} 個 <details> 預設展開；深入內容應該預設收合")
                    print(f"  主線圖：{lay['mainFigures']} 張（至少 {MIN_MAIN_FIGURES}）")
                    if lay["mainFigures"] < MIN_MAIN_FIGURES: errs.append(f"主線只有 {lay['mainFigures']} 張 <figure>，至少 {MIN_MAIN_FIGURES} 張：用圖解釋，文字只當標籤（見 visual-explainer）")
                    if lay["noCaption"]: errs.append(f"這些圖沒有 <figcaption>（要用一句話寫出這張圖的結論）：{lay['noCaption'][:4]}")
                    if document_has_how := lay.get("hasHow"):
                        if not lay["howFigure"]: errs.append("「怎麼運作」區塊要有一張機制圖（<figure> 裡的 SVG／canvas／圖片），畫出機制而不是寫名詞")
                    pg.reload(wait_until="load"); pg.wait_for_timeout(1500)
                    elog, esus = explore(pg, label="[desktop] "); report["explore"] = elog
                    for s_ in esus: warns.append("可疑（qa 會在線上再檢查一次）：" + s_)
                ext_fail = [u for u in rfail if not re.match(r"https://fonts\.(googleapis|gstatic)\.com/", u)]
                report[name] = {**info, "loadSec": round(time.time() - t0, 2), "pageErrors": perr, "consoleErrors": cerr, "failedRequests": ext_fail}
                if perr: errs.append(f"[{name}] JavaScript 錯誤：{perr[:2]}")
                cerr2 = [e for e in cerr if "fonts.g" not in e and "ERR_" not in e]
                if cerr2: errs.append(f"[{name}] console error：{cerr2[:2]}")
                local_fail = [u for u in ext_fail if u.startswith(base)]
                if local_fail: errs.append(f"[{name}] 檔案載入失敗：{local_fail[:3]}")
                elif ext_fail: warns.append(f"[{name}] 外部資源在工作區載入失敗（網站上可能正常）：{ext_fail[:3]}")
                if info["over"] > 2: errs.append(f"[{name}] 版面橫向溢出 {info['over']}px：{info['wide']}")
                if info["imgsBroken"]: errs.append(f"[{name}] 圖片壞掉：{info['imgsBroken']}")
                if name == "mobile" and info["small"] > 3: warns.append(f"[mobile] 有 {info['small']} 個按鈕/控制項小於 32px")
                ctx.close()
            b.close()
    finally:
        srv.shutdown()
    # impeccable：設計反模式偵測（AI 生成感、擁擠、對比…）。slop 類是錯誤，其他是提醒
    imp = OPS / "node_modules" / "impeccable" / "cli" / "bin" / "cli.js"
    if not home and imp.exists():
        r = sh("node", str(imp), "detect", "--json", str(ep / "index.html"), timeout=180)
        try:
            found = json.loads(r.stdout or "[]"); report["impeccable"] = found
            from collections import Counter
            for (rule, name, cat), k in Counter((f.get("antipattern"), f.get("name"), f.get("category")) for f in found).items():
                msg = f"impeccable：{name}（{rule}）× {k}"
                (errs if cat == "slop" else warns).append(msg + ("：AI 生成感的典型特徵，請改掉" if cat == "slop" else ""))
            print(f"  impeccable：{len(found)} 個發現" if found else "  impeccable：沒有發現設計反模式")
        except json.JSONDecodeError: warns.append(f"impeccable 輸出無法解析：{(r.stderr or r.stdout)[:200]}")
    elif not home: warns.append("沒有安裝 impeccable（npm ci --prefix ops）")
    # 縮圖
    try:
        from PIL import Image
        im = Image.open(out / "og.png").convert("RGB"); im.save(ep / "og.jpg", quality=78, optimize=True, progressive=True)
        ok(f"已產生縮圖 {(ep/'og.jpg').relative_to(ROOT)}（{(ep/'og.jpg').stat().st_size//1024} KB）")
    except Exception as e: warns.append(f"縮圖產生失敗：{e}")
    save(out / "report.json", report)
    for w in warns: warn(w)
    for e in errs: bad(e)
    if not home: pass
    print(f"\n截圖：{out.relative_to(ROOT)}/desktop.png、mobile.png、mobile-dark.png、desktop-full.png（請用 Read 打開來看）")
    if not home: step("qa", "fail" if errs else "pass", errors=len(errs), warnings=len(warns))
    if errs: die(f"qa 未通過：{len(errs)} 個錯誤")
    print("✔ qa 通過")


# ───────────────────────── 像使用者一樣玩：找「看起來能用、其實沒反應」的控制項 ─────────────────────────
_EXPLORE_MARK = r"""(scope) => {
  const root = document.querySelector(scope) || document.body, out = [];
  const vis = e => { const r = e.getBoundingClientRect(), s = getComputedStyle(e); return r.width > 4 && r.height > 4 && s.visibility !== 'hidden' && s.display !== 'none'; };
  const nameOf = e => (e.getAttribute('aria-label') || e.textContent || e.title || e.id || e.tagName).trim().replace(/\s+/g, ' ').slice(0, 40);
  let i = 0;
  for (const e of root.querySelectorAll('button,[role=button],input[type=range],select')) {
    if (!vis(e) || e.disabled || e.closest('[data-qa-skip]')) continue;
    e.dataset.liveIdx = i; out.push({i: i++, kind: e.tagName === 'SELECT' ? 'select' : (e.type === 'range' ? 'range' : 'click'), name: nameOf(e), pressed: e.getAttribute('aria-pressed') === 'true'});
  }
  for (const e of root.querySelectorAll('*')) {   // 游標暗示可以拖的東西
    if (e.dataset.liveIdx || e.closest('button,a,input,label,select,textarea,[data-qa-skip]') || !vis(e)) continue;
    const c = getComputedStyle(e).cursor;
    if (!/^(grab|ew-resize|col-resize|ns-resize|row-resize|move)$/.test(c)) continue;
    if (e.parentElement && getComputedStyle(e.parentElement).cursor === c) continue;  // 只取最外層
    e.dataset.liveIdx = i; out.push({i: i++, kind: 'drag', name: nameOf(e) + `（cursor:${c}）`});
  }
  return out;
}"""
_EXPLORE_ARM = r"""() => {
  const sample = () => [...document.querySelectorAll('canvas')].map(c => { try { const g = c.getContext('2d', {willReadFrequently: true}); if (!g || !c.width) return ''; let s = '';
      for (let y = 0; y < 6; y++) for (let x = 0; x < 6; x++) s += g.getImageData(Math.floor((x + .5) * c.width / 6), Math.floor((y + .5) * c.height / 6), 1, 1).data.join(','); return s; } catch (e) { return ''; } }).join('|');
  window.__live = {n: 0, before: sample(), sample};
  window.__liveMo && window.__liveMo.disconnect();
  window.__liveMo = new MutationObserver(ms => { for (const m of ms) if (m.attributeName !== 'data-live-idx') window.__live.n++; });
  window.__liveMo.observe(document.documentElement, {subtree: true, childList: true, attributes: true, characterData: true});
}"""
_EXPLORE_READ = "() => { const L = window.__live; return {n: L.n, canvas: L.sample() !== L.before}; }"

def explore(pg, scope="[data-section=demo]", label="") -> tuple[list[str], list[str]]:
    """點每個按鈕、拖每個游標暗示能拖的東西、調每個滑桿，看畫面有沒有任何反應。回傳 (紀錄, 可疑項目)。"""
    log, sus = [], []
    try: items = pg.evaluate(_EXPLORE_MARK, scope)
    except Exception as e: return [f"探索失敗：{e}"], []
    downloads = []; pg.on("download", lambda d: downloads.append(d.suggested_filename))
    for it in items:
        loc = pg.locator(f'[data-live-idx="{it["i"]}"]')
        try:
            loc.scroll_into_view_if_needed(timeout=3000); pg.evaluate(_EXPLORE_ARM); nd = len(downloads)
            if it["kind"] == "click": loc.click(timeout=4000)
            elif it["kind"] == "range": loc.focus(); pg.keyboard.press("ArrowRight", delay=30); pg.keyboard.press("ArrowRight"); pg.keyboard.press("ArrowRight")
            elif it["kind"] == "select":
                opts = loc.evaluate("e => [...e.options].map(o => o.value).filter(v => v !== e.value)")
                if opts: loc.select_option(opts[0])
            else:
                b = loc.bounding_box(); y = b["y"] + b["height"] / 2
                pg.mouse.move(b["x"] + b["width"] * 0.55, y); pg.mouse.down(); pg.mouse.move(b["x"] + b["width"] * 0.25, y, steps=6); pg.mouse.up()
            pg.wait_for_timeout(1500)
            r = pg.evaluate(_EXPLORE_READ); fx = r["n"] > 0 or r["canvas"] or len(downloads) > nd
            log.append(f"{it['kind']}「{it['name']}」→ {'有反應' if fx else '沒反應'}")
            if not fx and not (it["kind"] == "click" and it.get("pressed")):
                sus.append(f"{label}{'看起來能拖、但拖了沒反應' if it['kind'] == 'drag' else '操作後畫面沒有任何變化'}：{it['kind']}「{it['name']}」")
        except Exception as e:
            sus.append(f"{label}無法操作 {it['kind']}「{it['name']}」：{type(e).__name__}: {str(e)[:80]}")
    return log, sus


# ───────────────────────── live：發布後到線上網址親自檢查 ─────────────────────────
def _proxy():
    px = os.environ.get("HTTPS_PROXY") or os.environ.get("https_proxy")
    return {"server": px} if px and not os.environ.get("AI_LIVE_BASE") else None

def wait_deploy(index_url, expect: bytes, rid, timeout_s=600):
    """輪詢線上的 index.html，直到內容跟 git HEAD 一模一樣。回傳 (True/False/None, 說明)；None＝網路不通。"""
    import urllib.request, urllib.error
    t0, n, last = time.time(), 0, ""
    while time.time() - t0 < timeout_s:
        n += 1
        try:
            req = urllib.request.Request(f"{index_url}?v={rid}-{n}", headers={"Cache-Control": "no-cache"})
            body = urllib.request.urlopen(req, timeout=25).read()
            if body == expect: return True, f"等了 {int(time.time() - t0)} 秒，線上 index.html 已與 HEAD 完全相同"
            last = "線上還是舊版本"
        except urllib.error.HTTPError as e: last = f"HTTP {e.code}"
        except Exception as e:
            last = str(e)
            if "Tunnel connection failed" in last or "403" in last or "Name or service not known" in last:
                return None, f"工作區網路連不到網站：{last[:160]}"
        if n == 1: print(f"  等待 GitHub Pages 部署…（{last}）")
        time.sleep(15)
    return False, f"等了 {timeout_s} 秒線上仍不是最新版：{last}"

def cmd_live(a):
    c = cur(); slug = a.ep or c.get("slug")
    if a.played is not None:
        st = (c.get("steps") or {}).get("live", {}).get("status")
        if st not in ("pass", "fallback"): die("請先跑 `ai.py live`（自動的線上檢查），再記錄親手實玩的結果")
        if len(a.played.strip()) < 40: die("實玩紀錄太短：寫出你在線上版做了哪些操作（桌機與手機）、發現什麼、修了什麼")
        step("played", "pass", note=a.played.strip()[:400])
        runs = load(DATA / "runs.json", [])
        for r in runs:
            if r["runId"] == c.get("runId"):
                r.setdefault("steps", {}).update({"live": st, "played": "pass"})
                if st == "fallback" and "⚠️" not in (r.get("note") or ""): r["note"] = ((r.get("note") or "") + " ⚠️ 線上檢查降級為本機檢查").strip()[:300]
        save(DATA / "runs.json", runs)
        sh("git", "add", "data/runs.json")
        if sh("git", "diff", "--cached", "--quiet").returncode:
            sh("git", *GIT_ID, "commit", "-q", "-m", f"執行紀錄：{c.get('id')} 線上檢查與實玩完成", "-m", COAUTHOR)
            okp, why = git_push("main")
            if not okp: die(f"推送執行紀錄失敗：{why}")
        ok("已記錄線上實玩結果"); return
    if not slug: die("沒有指定集數，也沒有進行中的 run")
    if c.get("phase") != "published" and not a.ep: die("請先 `ai.py publish`")
    ep = ROOT / slug; rid = c.get("runId") or now().strftime("%Y%m%d-%H%M")
    out = RUN / "live" / slug; out.mkdir(parents=True, exist_ok=True)
    base = os.environ.get("AI_LIVE_BASE") or SITE; mode = "live"
    expect = subprocess.run(["git", "show", f"HEAD:{slug}/index.html"], cwd=ROOT, capture_output=True).stdout
    if not expect: die(f"git HEAD 裡沒有 {slug}/index.html，是不是還沒 publish？")
    okd, why = wait_deploy(f"{base}{slug}/index.html", expect, rid, a.timeout)
    srv = None
    if okd is None:
        warn(why); warn("改在本機用 HEAD 的檔案跑同樣的檢查（降級）。另外請用 WebFetch 打開線上網址確認內容，並在最後訊息加 ⚠️。")
        srv, base = serve(); mode = "fallback"
    elif okd is False:
        step("live", "fail", note=why); die(why + "。可能 Pages 部署失敗或很慢：稍後再跑一次 `ai.py live`。")
    else: ok(why)
    from playwright.sync_api import sync_playwright
    url = f"{base}{slug}/?v={rid}-live"; errs, sus, report = [], [], {"mode": mode, "url": url}
    origin = re.match(r"https?://[^/]+", base).group(0)
    views = [("desktop", {"width": 1280, "height": 900}, "light"), ("mobile", {"width": 360, "height": 780}, "light"), ("mobile-dark", {"width": 360, "height": 780}, "dark")]
    try:
        with sync_playwright() as p:
            b = p.chromium.launch(proxy=_proxy() if mode == "live" else None)
            for name, vp, scheme in views:
                ctx = b.new_context(viewport=vp, color_scheme=scheme, device_scale_factor=1, is_mobile=name != "desktop", has_touch=name != "desktop", accept_downloads=True)
                pg = ctx.new_page(); perr, cerr, rfail = [], [], []
                pg.on("pageerror", lambda e: perr.append(str(e)))
                pg.on("console", lambda m: cerr.append(m.text) if m.type == "error" else None)
                pg.on("requestfailed", lambda r: rfail.append(r.url))
                t0 = time.time(); resp = pg.goto(url, wait_until="load", timeout=60000); pg.wait_for_timeout(2500)
                pg.evaluate("()=>Promise.race([window.__qaReady||null,new Promise(r=>setTimeout(r,60000))])")
                if not resp or resp.status >= 400: errs.append(f"[{name}] 網址回應 {resp.status if resp else '無'}")
                pg.screenshot(path=str(out / f"{name}.png"))
                v = {"loadSec": round(time.time() - t0, 2), "over": pg.evaluate("document.documentElement.scrollWidth - innerWidth")}
                if name == "desktop":
                    pg.screenshot(path=str(out / "desktop-full.png"), full_page=True)
                    if (ep / "lab" / "qa_check.py").exists():
                        import importlib.util
                        spec = importlib.util.spec_from_file_location("qa_check_live", ep / "lab" / "qa_check.py"); mod = importlib.util.module_from_spec(spec)
                        try:
                            spec.loader.exec_module(mod); pg.reload(wait_until="load"); pg.wait_for_timeout(800)
                            msgs = mod.check(pg) or []; v["interaction"] = msgs; print("  線上互動測試：" + ("；".join(map(str, msgs)) or "通過"))
                        except AssertionError as e: errs.append(f"線上互動測試失敗：{e}")
                        except Exception as e: errs.append(f"線上互動測試出錯：{type(e).__name__}: {e}")
                if name in ("desktop", "mobile"):
                    pg.goto(url + "x", wait_until="load", timeout=60000); pg.wait_for_timeout(2500)
                    elog, esus = explore(pg, label=f"[{name}] "); v["explore"] = elog; sus += esus
                    pg.screenshot(path=str(out / f"{name}-after-play.png"))
                own_fail = [u for u in rfail if u.startswith(origin)]
                if perr: errs.append(f"[{name}] JavaScript 錯誤：{perr[:2]}")
                if own_fail: errs.append(f"[{name}] 網站自己的檔案載入失敗：{own_fail[:3]}")
                cerr2 = [e for e in cerr if "fonts.g" not in e and "ERR_" not in e and "favicon" not in e]
                if cerr2: errs.append(f"[{name}] console error：{cerr2[:2]}")
                if v["over"] > 2: errs.append(f"[{name}] 版面橫向溢出 {v['over']}px")
                v.update(pageErrors=perr, consoleErrors=cerr, failedRequests=rfail[:10]); report[name] = v; ctx.close()
            # 首頁與 RSS 有沒有這一集
            ctx = b.new_context(); pg = ctx.new_page()
            pg.goto(f"{base}?v={rid}-home", wait_until="load", timeout=60000); pg.wait_for_timeout(2000)
            home = pg.evaluate("s => ({link: !!document.querySelector(`a[href*='${s}']`), thumbs: [...document.images].filter(i => i.src.includes(s)).map(i => i.complete && i.naturalWidth > 0)})", slug)
            if not home["link"]: errs.append("線上首頁找不到這一集的連結")
            if home["thumbs"] and not all(home["thumbs"]): errs.append("線上首頁這一集的縮圖壞掉")
            pg.goto(f"{base}feed.xml?v={rid}", timeout=60000)
            if slug not in pg.content(): errs.append("線上 feed.xml 沒有這一集")
            report["home"] = home; ctx.close(); b.close()
    finally:
        if srv: srv.shutdown()
    report.update(errors=errs, suspicious=sus); save(out / "report.json", report)
    for s_ in sus: warn("可疑：" + s_)
    for e in errs: bad(e)
    shots = "、".join(f"{x}.png" for x in ["desktop", "mobile", "mobile-dark", "desktop-full", "desktop-after-play", "mobile-after-play"])
    print(f"\n線上截圖：{out.relative_to(ROOT)}/ 下的 {shots}（用 Read 全部打開來看）")
    step("live", "fail" if errs else ("fallback" if mode == "fallback" else "pass"), errors=len(errs), suspicious=len(sus), mode=mode)
    if errs: die(f"線上檢查有 {len(errs)} 個錯誤：修正 → `ai.py publish --force` → 再跑 `ai.py live`")
    print(("✔ 線上自動檢查通過" if mode == "live" else "⚠️ 線上檢查降級為本機檢查（已通過）") + "。下一步：像第一次來的讀者一樣親手玩線上版（桌機和手機），"
          "逐一處理上面的「可疑」項目，然後 `ai.py live --played \"做了哪些操作、發現什麼、修了什麼\"`")


# ───────────────────────── register / build ─────────────────────────
def cmd_register(a):
    ep = ep_dir(a.ep); meta = load(ep / "meta.json")
    if meta is None: die("meta.json 無法讀取")
    e = validate_schema(meta, "meta")
    if e: [bad(x) for x in e]; die("meta.json 格式不對")
    episodes, ideas, state, runs = data_files()
    redo = cur().get("redo")
    if redo and redo["id"] == meta["id"]:
        state["covered"] = [u for u in state.get("covered", []) if u not in redo["resources"]]
        if redo["path"] != ep.name and (ROOT / redo["path"]).exists():
            sh("git", "rm", "-r", "-q", "--", redo["path"]); shutil.rmtree(ROOT / redo["path"], ignore_errors=True)
            ok(f"重做：已移除舊的 {redo['path']}/（仍保留在 git 歷史中）")
    entry = {k: meta[k] for k in ("no", "id", "date", "title", "oneliner", "domain", "format", "tier", "lens", "resources", "demo", "highlights", "tags")}
    if meta.get("trend"): entry["trend"] = meta["trend"]
    if meta.get("novelty"): entry["novelty"] = meta["novelty"]
    if meta.get("prototype"): entry["prototype"] = {k: meta["prototype"][k] for k in ("name", "pitch", "downgraded") if meta["prototype"].get(k)}
    entry.update(path=f"{ep.name}/", lab=f"{ep.name}/lab", thumb=f"{ep.name}/og.jpg" if (ep / "og.jpg").exists() else None,
                 createdAt=meta.get("createdAt") or (None if (redo and redo["id"] == meta["id"]) else next((x.get("createdAt") for x in episodes if x["id"] == meta["id"]), None)) or iso())   # 重新登錄不改原本的時間；重做才更新
    episodes = [x for x in episodes if x["id"] != meta["id"]] + [entry]; episodes.sort(key=lambda x: x["no"])
    ideas = [i for i in ideas if i["episode"] != meta["id"]]
    starred_titles = parse_feedback()["stars"]
    for k, it in enumerate(meta["ideas"], 1):
        iid = f"{meta['id']}-{k}"
        ideas.append({"id": iid, "episode": meta["id"], "no": meta["no"], "title": it["title"], "pitch": it["pitch"], "effort": it["effort"], "value": it["value"],
                      "starred": any(s and (s in it["title"] or it["title"] in s or s == iid) for s in starred_titles)})
    # 狀態一律從 episodes 推導（可重複執行）
    state["episodeCount"] = max(x["no"] for x in episodes)
    counts = {}
    for x in episodes: counts[x["domain"]] = counts.get(x["domain"], 0) + 1
    state["domainCounts"] = counts
    state["recentDomains"] = [x["domain"] for x in episodes[-6:]]
    cov = list(dict.fromkeys(state.get("covered", []) + [r["url"] for x in episodes for r in x["resources"] if r.get("role", "main") == "main"]))
    state["covered"] = cov
    pool = [p for p in state.get("pool", []) if p["url"] not in cov]
    for p in meta.get("poolAdd", []):
        if p["url"] not in cov and all(p["url"] != q["url"] for q in pool): pool.append(p)
    state["pool"] = pool[-40:]
    if meta.get("wish"):
        for w in state.get("wishes", []):
            if w["id"] == meta["wish"]["id"]: w.update(status=meta["wish"].get("status", "done"), reply=meta["wish"]["reply"], doneIn=meta["id"])
    for w in meta.get("wishUpdates", []):
        for x in state.get("wishes", []):
            if x["id"] == w["id"]: x.update({k: v for k, v in w.items() if k != "id"})
    state["lastRunAt"] = iso()
    if meta["no"] >= max([e["no"] for e in episodes], default=0):   # 重做舊集數時不要蓋掉最新一集的預告
        state["nextHint"] = meta.get("nextHint", state.get("nextHint", ""))
    for name, obj in (("episodes", episodes), ("ideas", ideas), ("state", state)):
        errs = validate_schema(obj, name)
        if errs: [bad(x) for x in errs]; die(f"寫入後的 data/{name}.json 不符合 schema，未儲存")
    save(DATA / "episodes.json", episodes); save(DATA / "ideas.json", ideas); save(DATA / "state.json", state)
    step("register", "pass")
    if cur() and cur().get("id") == meta["id"] and cur().get("phase") not in ("published",): set_cur(phase="registered")   # 重新登錄別的集數（或已發布的這集）不改本次進度
    ok(f"已登錄 {meta['id']}：episodes {len(episodes)} 集、ideas {len(ideas)} 個、pool {len(state['pool'])} 筆")

def move_done_wishes(state):
    p = ROOT / "feedback.md"
    if not p.exists(): return
    lines = p.read_text("utf-8").splitlines(); done = {w["id"]: w for w in state.get("wishes", []) if w["status"] in ("done", "blocked")}
    keep, moved, sec = [], [], None
    for line in lines:
        s = line.strip()
        if s.startswith("## "): sec = s[3:]
        if sec and sec.startswith("許願") and s.startswith(("-", "*")) and s.lstrip("-* ").strip():
            w = done.get(wish_id(s.lstrip("-* ").strip()))
            if w: moved.append(f"- {s.lstrip('-* ').strip()}（→ {w.get('doneIn') or '做不到'}：{w.get('reply','')}）"); continue
        keep.append(line)
    if moved:
        text = "\n".join(keep).rstrip() + "\n" + "\n".join(moved) + "\n"
        p.write_text(text, "utf-8"); ok(f"feedback.md：{len(moved)} 則許願移到「已處理」")
    return bool(moved)

def cmd_build(a):
    episodes, ideas, state, runs = data_files()
    eps = sorted(episodes, key=lambda e: e["no"], reverse=True)
    def x(s): return html.escape(str(s or ""), quote=True)
    updated = (eps[0]["createdAt"] if eps else iso())
    entries = "".join(f"""
  <entry>
    <title>#{pad(e['no'])}｜{x(e['title'])}</title>
    <link href="{SITE}{x(e['path'])}"/>
    <id>{SITE}{x(e['path'])}</id>
    <updated>{x(e['createdAt'])}</updated>
    <category term="{x(e['domain'])}"/>
    <summary>{x(e['oneliner'])}</summary>
  </entry>""" for e in eps[:50])
    feed = f"""<?xml version="1.0" encoding="utf-8"?>
<feed xmlns="http://www.w3.org/2005/Atom">
  <title>AI 探索誌</title>
  <subtitle>每週一到週五自動出刊：一件全世界正在討論的 AI 新東西，真的跑過或對照過，附可玩的原型。</subtitle>
  <link href="{SITE}"/>
  <link rel="self" href="{SITE}feed.xml"/>
  <id>{SITE}</id>
  <updated>{x(updated)}</updated>
  <author><name>AI 探索誌</name></author>{entries}
</feed>
"""
    (ROOT / "feed.xml").write_text(feed, "utf-8")
    urls = [SITE] + [SITE + e["path"] for e in eps]
    (ROOT / "sitemap.xml").write_text('<?xml version="1.0" encoding="utf-8"?>\n<urlset xmlns="http://www.sitemaps.org/schemas/sitemap/0.9">\n' + "".join(f"  <url><loc>{x(u)}</loc></url>\n" for u in urls) + "</urlset>\n", "utf-8")
    rd = ROOT / "README.md"; t = rd.read_text("utf-8") if rd.exists() else ""
    table = "| 集數 | 日期 | 主題 | 領域 |\n|---|---|---|---|\n" + "".join(f"| [{pad(e['no'])}]({e['path']}) | {e['date']} | {e['title']} | {e['domain']} |\n" for e in sorted(episodes, key=lambda e: e["no"]))
    block = f"<!-- EPISODES:START -->\n{table}<!-- EPISODES:END -->"
    t = re.sub(r"<!-- EPISODES:START -->.*?<!-- EPISODES:END -->", block, t, flags=re.S) if "EPISODES:START" in t else t.rstrip() + "\n\n" + block + "\n"
    rd.write_text(t, "utf-8")
    step("build", "pass"); ok(f"feed.xml（{len(eps)} 集）、sitemap.xml、README 總覽表已更新")


# ───────────────────────── runs / publish / gate ─────────────────────────
# ───────────────────────── review ─────────────────────────
def _review_path(c=None):
    c = c or cur()
    return ROOT / c["slug"] / "lab" / "review.json" if c.get("slug") else None

def cmd_review(a):
    """把審查員回傳的 JSON 存進 ep/lab/review.json（每一輪都留），finish 會讀它。"""
    c = cur(); p = _review_path(c)
    if not p: die("還沒有本集資料夾（先 `ai.py new`）")
    raw = Path(a.file).read_text("utf-8") if a.file != "-" else sys.stdin.read()
    m = re.search(r"\{.*\}", raw, re.S)
    if not m: die("檔案裡找不到 JSON")
    try: rep_ = json.loads(m.group(0))
    except json.JSONDecodeError as ex: die(f"JSON 解析失敗：{ex}")
    if rep_.get("verdict") not in ("pass", "revise") or not isinstance(rep_.get("scores"), dict): die("審查 JSON 要有 verdict（pass/revise）和 scores")
    data = load(p, {}) or {}
    rounds = data.setdefault(a.kind, [])
    if a.fixed and rounds and all(rounds[-1].get(f) == rep_.get(f, [] if f != "verdict" else None) for f in ("verdict", "must_fix", "should_fix")):
        last = rounds[-1]; last["fixed"] = last.get("fixed", []) + a.fixed; last["fixedAt"] = iso(); save(p, data)
        return ok(f"已在 {a.kind} 第 {len(rounds)} 輪記下 {len(a.fixed)} 條修正（共 {len(last['fixed'])} 條；must_fix {len(last['must_fix'])} 條）")
    rounds.append({"round": len(rounds) + 1, "at": iso(), "verdict": rep_["verdict"], "scores": rep_["scores"],
                   "must_fix": rep_.get("must_fix", []), "should_fix": rep_.get("should_fix", []), "fixed": a.fixed or []})
    if rep_.get("plan_check"): rounds[-1]["plan_check"] = rep_["plan_check"]
    p.parent.mkdir(parents=True, exist_ok=True); save(p, data)
    ok(f"已存 {p.relative_to(ROOT)}：{a.kind} 第 {len(rounds)} 輪 {rep_['verdict']}（{'、'.join(f'{k} {v}' for k, v in rep_['scores'].items())}）")
    if (rep_["verdict"] == "revise" or rep_.get("must_fix")) and not a.fixed: print("修完 must_fix 後：`ai.py review " + a.kind + " <同一份 JSON> --fixed \"修了什麼\" …`（每條 must_fix 各一條），或再審一輪後存新的 JSON")

def _review_summary(c):
    p = _review_path(c); d = load(p, {}) if p and p.exists() else {}
    out = {}
    for k in ("content", "design"):
        if d.get(k):
            last = d[k][-1]; out[k] = {"verdict": last["verdict"], "scores": last["scores"], "rounds": len(d[k]),
                                       "mustFix": len(last.get("must_fix", [])), "shouldFix": len(last.get("should_fix", [])), "fixed": len(last.get("fixed", []))}
    return out

def record_run(status, note=""):
    runs = load(DATA / "runs.json", []); c = cur()
    rec = {"runId": c.get("runId") or now().strftime("%Y%m%d-%H%M"), "startedAt": c.get("startedAt") or iso(), "endedAt": iso(),
           "status": status, "episode": c.get("id") if status == "ok" else None, "note": note[:300],
           "steps": {k: v.get("status") for k, v in (c.get("steps") or {}).items()}}
    rv = _review_summary(c) if c.get("slug") else {}
    if rv: rec["review"] = rv
    runs = [r for r in runs if r["runId"] != rec["runId"]] + [rec]
    save(DATA / "runs.json", runs[-60:])
    return rec

def cmd_finish(a):
    c = cur(); need = ["check", "qa", "register", "build"]
    missing = [s for s in need if (c.get("steps") or {}).get(s, {}).get("status") != "pass"]
    # 審查結果要存在 lab/review.json（ai.py review），不能只有一段摘要（2026-12-02 起）
    rv = _review_summary(c)
    for k, label in (("content", "內容審查"), ("design", "設計審查")):
        r = rv.get(k)
        if not r: missing.append(f"{label}（把審查員的 JSON 存進來：`ai.py review {k} <檔案>`）"); continue
        if r["verdict"] == "revise" and not r["fixed"]: missing.append(f"{label}是 revise：修完 must_fix 後用 `ai.py review {k} <檔案> --fixed \"…\"` 記錄修了什麼（或再審一輪）")
        if r["verdict"] == "revise" and 0 < r["fixed"] < r["mustFix"]: missing.append(f"{label}最後一輪有 {r['mustFix']} 條 must_fix，--fixed 只記了 {r['fixed']} 條：每條 must_fix 各寫一條（沒修的寫「未修：原因」）")
        step("review" if k == "content" else "design", "pass", note=((a.review if k == "content" else a.design) or "")[:200] or json.dumps(r, ensure_ascii=False)[:200])
    if missing and not a.force: die("還有步驟沒通過：" + "、".join(missing))
    record_run("ok", a.note or ""); set_cur(phase="finished"); ok("已寫入 data/runs.json。下一步：`ai.py publish`")

def git_push(branch="main", attempts=3) -> tuple[bool, str]:
    last = ""
    for i in range(attempts):
        r = sh("git", "-c", "push.negotiate=true", "push", "origin", f"HEAD:{branch}", timeout=300)
        if r.returncode == 0: return True, ""
        last = (r.stderr or r.stdout).strip()
        if "rejected" in last or "fetch first" in last or "non-fast-forward" in last:
            sh("git", "fetch", "--depth=50", "origin", branch, timeout=180)
            rb = sh("git", *GIT_ID, "rebase", f"origin/{branch}")
            if rb.returncode:
                sh("git", "rebase", "--abort")
                return False, "rebase 衝突（通常是 feedback.md 被同時修改）：" + rb.stdout[-300:]
        elif "429" in last: time.sleep(5)
        else: time.sleep(3 * (i + 1))
    return False, last[-400:]

def cmd_publish(a):
    c = cur()
    if c.get("phase") not in ("finished", "published") and not a.force: die("請先 `ai.py finish`（或 abort）")
    # 主人可能同時在 GitHub 上改 feedback.md：本集的 commit 一律不碰它，避免衝突
    sh("git", "checkout", "--", "feedback.md")
    sh("git", "add", "-A"); sh("git", "reset", "-q", "--", "feedback.md")
    if sh("git", "diff", "--cached", "--quiet").returncode:
        title = f"第 {pad(c['no'])} 集：{(load(ROOT / c['slug'] / 'meta.json', {}) or {}).get('title', c.get('slug'))}" if c.get("slug") else "更新"
        r = sh("git", *GIT_ID, "commit", "-q", "-m", title, "-m", COAUTHOR)
        if r.returncode: die(f"commit 失敗：{r.stderr}")
    okp, why = git_push("main")
    if not okp:
        wip = f"wip/{c.get('id','run')}-{c.get('runId','')}"; okw, _ = git_push(wip)
        step("publish", "fail", note=why)
        die(f"推送 main 失敗：{why}\n半成品{'已推到 ' + wip if okw else '也無法推到 wip 分支'}。可以再跑一次 publish；仍失敗就在最後訊息加 ⚠️ 說明。")
    head = sh("git", "rev-parse", "HEAD").stdout.strip(); remote = sh("git", "ls-remote", "origin", "refs/heads/main", timeout=60).stdout.split()[:1]
    if remote and remote[0] != head: die(f"推送後遠端 main={remote[0][:8]}，本地 HEAD={head[:8]}，不一致")
    step("publish", "pass", commit=head[:10]); set_cur(phase="published", commit=head)
    ok(f"已推送 {head[:10]}")
    # 已處理的許願：在最新的 feedback.md 上整理（主人的修改不會被覆蓋）
    state = load(DATA / "state.json", {})
    for attempt in range(3):
        sh("git", "fetch", "--depth=20", "origin", "main", timeout=180); sh("git", "merge", "--ff-only", "-q", "origin/main")
        if not move_done_wishes(state): break
        sh("git", "add", "feedback.md"); sh("git", *GIT_ID, "commit", "-q", "-m", "feedback.md：已處理的許願移到「已處理」", "-m", COAUTHOR)
        if sh("git", "-c", "push.negotiate=true", "push", "origin", "HEAD:main", timeout=300).returncode == 0: break
        sh("git", "reset", "-q", "--hard", "HEAD~1")
    else: warn("feedback.md 整理三次都撞到主人同時修改，下次執行再整理")
    set_cur(commit=sh("git", "rev-parse", "HEAD").stdout.strip())
    url = f"{SITE}{c.get('slug','')}/"
    print(f"網站會在 1–3 分鐘內更新：{url}")
    print("下一步：`ai.py live`（等部署完成、到線上網址實際檢查與探索），然後親手玩一次並 `ai.py live --played \"…\"`。")

def cmd_abort(a):
    c = cur(); record_run("failed", a.reason)
    slug = c.get("slug"); wip_msg = ""
    if slug and (ROOT / slug).exists():
        # 不切分支、不用 git stash（Orca 的 worktree 共用 stash）：用暫存 index 把半成品做成一個 commit，推到 wip 分支
        wip = f"wip/{c.get('id')}-{c.get('runId')}"
        env = {**os.environ, "GIT_INDEX_FILE": str(RUN / "wip.index")}
        g = lambda *x: subprocess.run(["git", *GIT_ID, *x], cwd=ROOT, env=env, text=True, capture_output=True)
        g("read-tree", "HEAD"); g("add", "-A", "--", slug)
        tree = g("write-tree").stdout.strip()
        commit = g("commit-tree", tree, "-p", "HEAD", "-m", f"WIP {slug}（未完成：{a.reason[:60]}）").stdout.strip() if tree else ""
        (RUN / "wip.index").unlink(missing_ok=True)
        if commit:
            sh("git", "update-ref", f"refs/wip/{c.get('id')}-{c.get('runId')}", commit)   # 本機也留一份
            r = sh("git", "push", "origin", f"{commit}:refs/heads/{wip}", timeout=300)
            wip_msg = f"半成品{'已推到 ' + wip if r.returncode == 0 else '推送失敗（本機 refs/wip/ 有一份）'}"
            if r.returncode == 0: shutil.rmtree(ROOT / slug, ignore_errors=True)   # 工作區還原乾淨，下一次 publish 不會誤收
        else: wip_msg = "半成品沒能做成 commit，資料夾留在工作區"
    sh("git", "add", "data/runs.json"); sh("git", *GIT_ID, "commit", "-q", "-m", f"執行紀錄：失敗（{a.reason[:60]}）", "-m", COAUTHOR)
    okm, why = git_push("main")
    set_cur(phase="aborted", reason=a.reason)
    print(f"已記錄失敗。{wip_msg}。main {'已更新執行紀錄' if okm else '推送失敗：' + why}")

def gate_status() -> tuple[bool, str]:
    c = cur()
    if not c or c.get("phase") in ("skipped",): return True, "沒有進行中的 run"
    phase = c.get("phase")
    if phase == "aborted": return True, "本次 run 已記錄為失敗"
    if phase != "published":
        nxt = {"planned": "發掘候選 → `ai.py new <slug>`", "building": "完成頁面與 Demo → `ai.py check` → `ai.py qa` → 審查 → `ai.py register` → `ai.py build` → `ai.py finish` → `ai.py publish`",
               "registered": "`ai.py build` → `ai.py finish` → `ai.py publish`", "finished": "`ai.py publish`"}.get(phase, "依 CLAUDE.md 繼續")
        return False, f"本集 {c.get('id')} 還沒完成（目前階段：{phase}）。下一步：{nxt}。真的做不下去就 `ai.py abort --reason \"原因\"`。"
    steps = c.get("steps") or {}
    if steps.get("live", {}).get("status") not in ("pass", "fallback"):
        return False, f"{c.get('id')} 已推送，但還沒做線上檢查。下一步：`ai.py live`（有錯就修 → `ai.py publish --force` → 再 live）。"
    if steps.get("played", {}).get("status") != "pass":
        return False, f"{c.get('id')} 線上自動檢查已過，但還沒親手玩過線上版。看 .run/live/ 的截圖、處理可疑項目、親手玩，然後 `ai.py live --played \"…\"`。"
    if sh("git", "status", "--porcelain").stdout.strip().replace(".run", "").strip():
        st = [l for l in sh("git", "status", "--porcelain").stdout.splitlines() if ".run" not in l]
        if st: return False, f"已發布，但還有未提交的變更：{st[:5]}。再跑一次 `ai.py publish --force`。"
    return True, "已發布"

def cmd_gate(a):
    passed, msg = gate_status()
    print(("PASS：" if passed else "FAIL：") + msg); sys.exit(0 if passed else 1)

def cmd_status(a):
    episodes, ideas, state, runs = data_files(); c = cur()
    last = episodes[-1] if episodes else None; lr = runs[-1] if runs else None
    print("【AI 探索誌 狀態】")
    print(f"- 已出刊 {len(episodes)} 集；最新：{('#'+pad(last['no'])+' '+last['title']+'（'+last['date']+'）') if last else '無'}")
    print(f"- 上次執行：{(lr['endedAt'][:16]+' '+lr['status']+('：'+lr['note'] if lr.get('note') else '')) if lr else '無紀錄'}")
    print(f"- 開放中的許願：{sum(1 for w in state.get('wishes', []) if w['status']=='open')}；收藏點子：{sum(1 for i in ideas if i.get('starred'))}；候選池：{len(state.get('pool', []))}")
    if state.get("nextHint"): print(f"- 上次預告：{state['nextHint']}")
    if c and c.get("phase") not in ("published", "aborted", "skipped"):
        print(f"- ⚠️ 有未完成的 run：{c.get('id')} 階段 {c.get('phase')}（{c.get('updatedAt','')[:16]}）→ 先 `python3 ops/bin/ai.py gate` 看下一步")
    print("- 出刊流程：讀 CLAUDE.md，使用 ai-episode skill。第一步 `python3 ops/bin/ai.py preflight`。")

def cmd_lesson(a):
    p = OPS / "LESSONS.md"; t = p.read_text("utf-8") if p.exists() else "# 經驗累積\n"
    text = re.sub(r"^(\d{4}-\d{2}-\d{2}[：:]\s*)+", "", a.text.strip())  # 已經自帶日期就不要再加一次
    line = f"- {today()}：{text}"
    if text[:30] in t: print("類似的經驗已經記過了"); return
    p.write_text(t.rstrip() + "\n" + line + "\n", "utf-8"); ok("已追加到 ops/LESSONS.md")


def main():
    ap = argparse.ArgumentParser(prog="ai.py", description=__doc__, formatter_class=argparse.RawDescriptionHelpFormatter)
    sp = ap.add_subparsers(dest="cmd", required=True)
    sp.add_parser("preflight").set_defaults(f=cmd_preflight)
    p = sp.add_parser("sandbox", help="Colima 沙盒：up（檢查／啟動）、run -- '<指令>'、pull <沙盒路徑> <本集路徑>、path")
    p.add_argument("action", choices=["up", "run", "pull", "path"]); p.add_argument("--no-net", action="store_true", help="容器不給網路（跑來路不明的程式時用）")
    p.add_argument("--timeout", type=int, default=3600); p.add_argument("args", nargs=argparse.REMAINDER); p.set_defaults(f=cmd_sandbox)
    sp.add_parser("status").set_defaults(f=cmd_status)
    p = sp.add_parser("plan"); p.add_argument("--force", action="store_true"); p.add_argument("--redo", type=int, help="重做第 N 集（從選題開始），完成後取代舊的"); p.set_defaults(f=cmd_plan)
    p = sp.add_parser("radar", help="AI 雷達：GitHub AI 新專案、Hacker News AI 討論、Hugging Face 模型／Spaces／論文、AI 實驗室官方消息，加上 Google Trends、Bluesky（大眾參考）→ data/trends.json"); p.add_argument("--gtrends-tw"); p.add_argument("--gtrends-us"); p.add_argument("--bsky-file"); p.set_defaults(f=cmd_radar)
    p = sp.add_parser("palette", help="主題色：從 SlideHelper 精選配色挑候選（--hue）或套用（--pick）"); p.add_argument("ep", nargs="?"); p.add_argument("--hue"); p.add_argument("--pick", type=int); p.add_argument("--accent", type=int); p.add_argument("--stage", type=int); p.add_argument("--why"); p.add_argument("--k", type=int, default=10); p.add_argument("--source", choices=["slidehelper"]); p.add_argument("--home", action="store_true", help="套用到首頁"); p.set_defaults(f=cmd_palette)
    p = sp.add_parser("card", help="從 meta.json 產生／更新本集主角卡"); p.add_argument("ep", nargs="?"); p.set_defaults(f=cmd_card)
    p = sp.add_parser("new"); p.add_argument("slug"); p.add_argument("--force", action="store_true"); p.set_defaults(f=cmd_new)
    for name, fn in (("check", cmd_check), ("qa", cmd_qa), ("register", cmd_register)):
        p = sp.add_parser(name); p.add_argument("ep", nargs="?"); p.set_defaults(f=fn)
    sp.add_parser("build").set_defaults(f=cmd_build)
    p = sp.add_parser("review", help="把審查員回傳的 JSON 存進 lab/review.json"); p.add_argument("kind", choices=["content", "design"]); p.add_argument("file", help="JSON 檔（- 代表 stdin）"); p.add_argument("--fixed", nargs="*", help="每條 must_fix 各寫一條修了什麼（照順序；沒修的寫「未修：原因」），should_fix 另寫"); p.set_defaults(f=cmd_review)
    p = sp.add_parser("finish"); p.add_argument("--note"); p.add_argument("--review"); p.add_argument("--design", help="設計審查員（ai-design-reviewer）通過的摘要"); p.add_argument("--force", action="store_true"); p.set_defaults(f=cmd_finish)
    p = sp.add_parser("publish"); p.add_argument("--force", action="store_true"); p.set_defaults(f=cmd_publish)
    p = sp.add_parser("abort"); p.add_argument("--reason", required=True); p.set_defaults(f=cmd_abort)
    p = sp.add_parser("live"); p.add_argument("ep", nargs="?"); p.add_argument("--played", help="記錄親手實玩線上版的結果"); p.add_argument("--timeout", type=int, default=600); p.set_defaults(f=cmd_live)
    sp.add_parser("gate").set_defaults(f=cmd_gate)
    p = sp.add_parser("lesson"); p.add_argument("text"); p.set_defaults(f=cmd_lesson)
    a = ap.parse_args(); os.chdir(ROOT)
    # 所有指令都在 repo 的 .venv 裡跑（流程工具裝在那裡）；第一次或 preflight 時先建好
    if not _in_venv():
        if not VPY.exists() or a.cmd == "preflight":
            probs = ensure_tools()
            if probs and not VPY.exists(): [bad(x) for x in probs]; die("流程工具裝不起來")
        os.execv(str(VPY), [str(VPY), str(Path(__file__).resolve()), *sys.argv[1:]])
    a.f(a)

if __name__ == "__main__":
    main()
