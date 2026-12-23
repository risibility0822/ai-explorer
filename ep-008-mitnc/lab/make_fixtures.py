"""做 10 個迷你 npm 套件：同一份 MITNC 或對照授權，配上不同的 package.json license 欄位。
用法：python3 lab/make_fixtures.py <MITNC LICENSE> <SPDX json 資料夾> <輸出資料夾>"""
import json, pathlib, sys
mitnc = pathlib.Path(sys.argv[1]).read_text(); spdx = pathlib.Path(sys.argv[2]); out = pathlib.Path(sys.argv[3])
def std(i): return json.loads((spdx / f"spdx_{i}.json").read_text())["licenseText"]
no_tag = mitnc.replace("SPDX-License-Identifier: LicenseRef-MITNC-1.0\n", "")
assert no_tag != mitnc
bare = no_tag.replace("MIT + NO CLAUDE License (MITNC-1.0)\n", "")
CASES = {  # 名稱: (LICENSE 內文, package.json 的 license 欄位；None = 沒寫)
 "a-mitnc-says-mit": (mitnc, "MIT"),
 "b-mitnc-empty-field": (mitnc, None),
 "c-mitnc-by-the-book": (mitnc, "SEE LICENSE IN LICENSE"),
 "d-mitnc-no-spdx-line": (no_tag, None),
 "e-mitnc-no-title": (bare, None),
 "f-real-mit": (std("MIT"), "MIT"),
 "g-json-license": (std("JSON"), None),
 "h-real-mit-no-field": (std("MIT"), None),
 "i-gpl-control": (std("GPL-3.0-only"), "GPL-3.0-only"),
 "j-mitnc-spdx-field": (mitnc, "LicenseRef-MITNC-1.0"),
}
root = out / "app"; nm = root / "node_modules"; nm.mkdir(parents=True, exist_ok=True)
(root / "package.json").write_text(json.dumps({"name": "app", "version": "1.0.0", "license": "ISC", "dependencies": {k: "1.0.0" for k in CASES}}, indent=1))
lock = {"name": "app", "version": "1.0.0", "lockfileVersion": 3, "packages": {"": {"name": "app", "version": "1.0.0", "dependencies": {k: "1.0.0" for k in CASES}}}}
for k, (text, field) in CASES.items():
    p = nm / k; p.mkdir(exist_ok=True)
    pkg = {"name": k, "version": "1.0.0", "main": "index.js"}
    if field: pkg["license"] = field
    (p / "package.json").write_text(json.dumps(pkg, indent=1)); (p / "LICENSE").write_text(text); (p / "index.js").write_text("module.exports=1\n")
    lock["packages"][f"node_modules/{k}"] = {"version": "1.0.0", **({"license": field} if field else {})}
(root / "package-lock.json").write_text(json.dumps(lock, indent=1))
