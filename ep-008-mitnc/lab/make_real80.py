"""把 sample.json 裡「根目錄有 package.json」的真實 repo 做成 node_modules：只下載它們自己的 package.json 與 LICENSE（改名避免重複），不裝、不執行任何程式碼。
用法：python3 lab/make_real80.py lab/out/sample.json <輸出資料夾>"""
import json, pathlib, sys, urllib.request
from concurrent.futures import ThreadPoolExecutor
rows = [r for r in json.load(open(sys.argv[1])) if "package.json" in r["meta"]]
root = pathlib.Path(sys.argv[2]); nm = root / "node_modules"; nm.mkdir(parents=True, exist_ok=True)
def get(repo, p):
    with urllib.request.urlopen(f"https://raw.githubusercontent.com/{repo}/HEAD/{p}", timeout=12) as r: return r.read(400_000)
def one(ir):
    i, r = ir; name = f"p{i:03d}"; d = nm / name; d.mkdir(exist_ok=True)
    field = json.loads(get(r["repo"], "package.json")).get("license")
    pkg = {"name": name, "version": "1.0.0", "repository": r["repo"]}
    if field is not None: pkg["license"] = field
    (d / "package.json").write_text(json.dumps(pkg)); (d / r["license_file"]).write_bytes(get(r["repo"], r["license_file"]))
    return name, r["repo"], field
with ThreadPoolExecutor(12) as ex: idx = list(ex.map(one, enumerate(rows)))
(root / "package.json").write_text(json.dumps({"name": "app", "version": "1.0.0", "license": "ISC", "dependencies": {n: "1.0.0" for n, _, _ in idx}}))
(root / "index.json").write_text(json.dumps(idx, ensure_ascii=False, indent=1)); print(len(idx))
