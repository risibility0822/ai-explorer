"""範例資料 → examples.js。用法：python3 lab/make_examples.py <MITNC LICENSE> <SPDX json 資料夾> > examples.js
MITNC 全文原樣放入（the-shop/mitnc commit c60939f），著作權與條款行都保留。"""
import json, pathlib, sys
mitnc = pathlib.Path(sys.argv[1]).read_text(); spdx = pathlib.Path(sys.argv[2])
std = lambda i: json.loads((spdx / f"spdx_{i}.json").read_text())["licenseText"]
mit = std("MIT").replace("<year> <copyright holders>", "2026 Example Author")
js = std("JSON")
pkg = lambda name, text, field: {"name": name, "version": "1.0.0", **({"license": field} if field else {}), "files": {"LICENSE": text}}
ex = {
 "mitnc": {"name": "MITNC（照官方說明寫）", "field": "SEE LICENSE IN LICENSE", "text": mitnc},
 "mit": {"name": "真正的 MIT", "field": "MIT", "text": mit},
 "json": {"name": "JSON 授權（2002 年的老例子）", "field": "", "text": js},
 "pack": [
  pkg("real-mit", mit, "MIT"),
  pkg("mitnc-by-the-readme", mitnc, "SEE LICENSE IN LICENSE"),
  pkg("mitnc-exact-label", mitnc, "LicenseRef-MITNC-1.0"),
  pkg("mitnc-old-label", mitnc, "MIT"),
  pkg("json-license", js, None),
  pkg("gpl-package", std("GPL-3.0-only"), "GPL-3.0-only"),
 ],
}
print("/* 範例授權，由 lab/make_examples.py 產生。MITNC 全文：github.com/the-shop/mitnc commit c60939f；其他取自 SPDX License List */")
print("window.EXAMPLES=" + json.dumps(ex, ensure_ascii=False).replace("</", "<\\/") + ";")
