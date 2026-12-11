#!/usr/bin/env python3
"""PreToolUse hook（Bash）：第三方程式不准在 Mac 主機上跑，只能用 `ai.py sandbox run` 在 Colima 裡跑。

主人 2026-12-11 指定：這台 Mac 有 SSH 金鑰、gh 登入、Azure 正式環境與 Claude 憑證。
主角的 clone、npm／pip 安裝、npx、建置、模型下載一律進沙盒。這個 hook 擋住在主機上直接做這些事的指令。
`ai.py` 自己（preflight 裝流程工具、sandbox run）不受影響：被擋的只有 agent 直接打的指令。
"""
import json, os, re, shlex, sys

try:
    payload = json.load(sys.stdin)
except Exception:
    sys.exit(0)
if payload.get("tool_name") != "Bash":
    sys.exit(0)
cmd = str((payload.get("tool_input") or {}).get("command") or "")

SANDBOX = os.environ.get("AI_SANDBOX_DIR", "/Users/Shared/ai-explorer-sandbox")
OPS = {";", "&&", "||", "|", "&", "|&", "(", ")", "\n"}
WRAPPERS = {"sudo", "env", "time", "nice", "nohup", "command", "exec", "xargs", "timeout", "caffeinate"}
PKG_SUB = {"install", "i", "ci", "add", "exec", "x", "dlx", "run", "run-script", "start", "test", "t", "rebuild", "create", "init", "update", "up", "upgrade", "link"}
RUNNERS = {"npx", "pnpx", "bunx", "uvx", "pipx", "deno", "bun", "cargo", "rustup", "rustc", "go", "make", "cmake", "ninja", "gradle", "mvn",
           "swift", "huggingface-cli", "hf", "ollama", "conda", "mamba", "gcc", "g++", "clang"}


def why_blocked(seg: list[str]) -> str | None:
    i = 0
    while i < len(seg) and (re.fullmatch(r"[A-Za-z_][A-Za-z0-9_]*=.*", seg[i]) or seg[i] in WRAPPERS or seg[i].startswith("-") and i > 0 and seg[i - 1] in WRAPPERS):
        i += 1
    if i >= len(seg):
        return None
    w = seg[i]; base = os.path.basename(w); rest = seg[i + 1:]
    sub = next((x for x in rest if not x.startswith("-")), "")
    joined = " ".join(seg)
    if "ops/bin/ai.py" in joined and re.match(r"python3?(\.\d+)?$|.*/python3?(\.\d+)?$", base):
        return None   # 流程工具自己（sandbox run 的內容在容器裡跑）
    if base in ("npm", "pnpm", "yarn") and (sub in PKG_SUB or not sub and base == "yarn"):
        return f"{base} {sub}"
    if base in RUNNERS:
        if base == "go" and sub in ("version", "env", "doc"): return None
        if base == "cargo" and sub in ("--version", "search", "info"): return None
        if base == "hf" and sub not in ("download", "upload", "repo", "jobs"): return None
        return base
    if re.fullmatch(r"pip3?(\.\d+)?|uv", base) and sub in ("install", "download", "sync", "add", "run", "tool", "pip", "wheel"):
        return f"{base} {sub}"
    if re.fullmatch(r"python3?(\.\d+)?", base):
        if re.search(r"-m\s+(pip|uv|ensurepip)\b.*\b(install|download|sync)\b", joined): return "python -m pip install"
        if any(SANDBOX in x or x.startswith("/work") for x in rest): return "在主機上執行沙盒裡的程式"
    if base in ("node", "bash", "sh", "zsh") and any(SANDBOX in x and not x.endswith((".md", ".json", ".txt", ".log")) for x in rest):
        return "在主機上執行沙盒裡的程式"
    if base == "git" and sub in ("clone", "submodule") or base == "git" and "lfs" in rest:
        return f"git {sub}"
    if base == "brew" and sub in ("install", "upgrade", "reinstall", "tap"):
        return f"brew {sub}"
    if base == "docker" and sub in ("run", "build", "exec", "create", "compose", "start", "buildx", "container"):
        return f"docker {sub}（要用 ai.py sandbox run，才會套用固定的安全設定）"
    if base == "colima" and sub in ("start", "ssh", "delete", "prune"):
        return f"colima {sub}（ai.py preflight／sandbox up 會用固定的掛載設定啟動）"
    if base == "playwright" and sub == "install" or "playwright install" in joined and "ops/bin/ai.py" not in joined:
        return "playwright install"
    return None


def segments(command: str):
    try:
        lex = shlex.shlex(command, posix=True, punctuation_chars=";&|()\n")
        lex.whitespace_split = True; lex.commenters = ""
        toks = list(lex)
    except ValueError:
        toks = command.split()
    seg = []
    for t in toks:
        if t in OPS or set(t) <= set(";&|()\n"):
            if seg: yield seg
            seg = []
        else:
            seg.append(t)
    if seg: yield seg


reasons = []
if re.search(r"\b(curl|wget)\b[^|;&]*\|\s*(sudo\s+)?(ba|z)?sh\b", cmd):
    reasons.append("curl | sh")
for s in segments(cmd):
    r = why_blocked(s)
    if r: reasons.append(r)
    # bash -c '…' / sh -c '…'：檢查裡面的指令
    if len(s) >= 3 and os.path.basename(s[0]) in ("bash", "sh", "zsh") and s[1] in ("-c", "-lc"):
        reasons += [x for x in (why_blocked(t) for t in segments(s[2])) if x]

if reasons:
    msg = ("[沙盒規則] 第三方程式不能在 Mac 主機上跑（" + "、".join(dict.fromkeys(reasons)) + "）。"
           "改成：python3 ops/bin/ai.py sandbox run -- '<指令>'（在 Colima 容器的 /work 裡跑，"
           "工作資料夾在 `ai.py sandbox path`），結果用 `ai.py sandbox pull <沙盒路徑> <本集路徑>` 帶回。見 CLAUDE.md 鐵律 6。")
    print(json.dumps({"hookSpecificOutput": {"hookEventName": "PreToolUse", "permissionDecision": "deny", "permissionDecisionReason": msg}}, ensure_ascii=False))
sys.exit(0)
