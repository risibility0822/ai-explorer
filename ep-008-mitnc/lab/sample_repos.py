"""抽樣：GitHub 程式碼搜尋找到的 MITNC repo，根目錄 LICENSE 與 package.json / pyproject.toml / Cargo.toml 各寫什麼。
用法：python3 lab/sample_repos.py <搜尋結果.json>... > lab/out/sample.json（只讀公開檔案，不執行）"""
import json, re, sys, tomllib, urllib.request
from concurrent.futures import ThreadPoolExecutor

def get(repo, path):
    try:
        with urllib.request.urlopen(f"https://raw.githubusercontent.com/{repo}/HEAD/{path}", timeout=12) as r:
            return r.read(400_000).decode("utf-8", "replace")
    except Exception as e:
        return None if "404" in str(e) else f"ERR {e}"

def look(repo):
    row = {"repo": repo, "license_file": None, "is_mitnc": False, "meta": {}}
    for p in ("LICENSE", "LICENSE.md", "LICENSE.txt"):
        t = get(repo, p)
        if t:
            row["license_file"] = p
            row["is_mitnc"] = "Excluded Party" in t and "MITNC" in t
            break
    t = get(repo, "package.json")
    if t:
        try:
            d = json.loads(t); row["meta"]["package.json"] = d.get("license"); row["private"] = bool(d.get("private")); row["npm_name"] = d.get("name")
        except Exception as e: row["meta"]["package.json"] = f"PARSE {e}"
    t = get(repo, "Cargo.toml")
    if t:
        try:
            d = tomllib.loads(t); p = d.get("package") or d.get("workspace", {}).get("package") or {}
            row["meta"]["Cargo.toml"] = p.get("license") or (f"file:{p['license-file']}" if p.get("license-file") else None)
        except Exception as e: row["meta"]["Cargo.toml"] = f"PARSE {e}"
    t = get(repo, "pyproject.toml")
    if t:
        try:
            p = tomllib.loads(t).get("project", {}); row["meta"]["pyproject.toml"] = p.get("license"); row["classifiers"] = [c for c in p.get("classifiers", []) if "License" in c]
        except Exception as e: row["meta"]["pyproject.toml"] = f"PARSE {e}"
    return row

repos = sorted({i["repository"]["full_name"] for f in sys.argv[1:] for i in json.load(open(f))["items"] if re.fullmatch(r"LICENSE(\.md|\.txt)?", i["path"])})
with ThreadPoolExecutor(16) as ex: rows = list(ex.map(look, repos))
json.dump(rows, sys.stdout, ensure_ascii=False, indent=1)
