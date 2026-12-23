"""SPDX 授權清單（JSON）→ spdx-texts.js。用法：python3 lab/make_templates.py <SPDX json 資料夾> > spdx-texts.js"""
import json, pathlib, sys
IDS = ["MIT", "ISC", "BSD-2-Clause", "BSD-3-Clause", "Apache-2.0", "0BSD", "MIT-0", "Zlib", "JSON", "BlueOak-1.0.0", "Unlicense"]
d = {i: json.loads((pathlib.Path(sys.argv[1]) / f"spdx_{i}.json").read_text())["licenseText"] for i in IDS}
print("/* 標準授權全文，取自 SPDX License List（github.com/spdx/license-list-data），由 lab/make_templates.py 產生 */")
print("globalThis.SPDX_TEXTS=" + json.dumps(d, ensure_ascii=False).replace("</", "<\\/") + ";")
