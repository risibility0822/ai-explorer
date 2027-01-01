"""把原型下載的標記檔（judge-labels.csv）直接餵給原版 judge-checker，跟 engine.js 的結果對答案。

用法（沙盒）：venv/bin/python lab/roundtrip.py <judge-labels.csv>
"""
import csv
import json
import subprocess
import sys
import tempfile
from pathlib import Path

sys.path.insert(0, "/work/src/judge-checker/src")
from judge_checker import correct_pass_rate, validate  # noqa: E402

JS = ("require('./engine.js');const a=JudgeEngine.analyse(JSON.parse(require('fs').readFileSync(0,'utf8')));"
      "console.log(JSON.stringify([a.fixed.value,a.fixed.low,a.fixed.high,a.kappa.value]))")


def dump(path: Path, keep: list[dict], cols: list[str]) -> Path:
    with path.open("w", newline="", encoding="utf-8") as f:
        w = csv.DictWriter(f, cols, extrasaction="ignore")
        w.writeheader()
        w.writerows(keep)
    return path


rows = list(csv.DictReader(open(sys.argv[1], encoding="utf-8-sig")))
done = [r for r in rows if r["human_label"]]
rest = [r for r in rows if not r["human_label"]]
with tempfile.TemporaryDirectory() as tmp:
    d = Path(tmp)
    labels = dump(d / "labels.csv", done, ["id", "human_label"])
    verdicts = dump(d / "verdicts.csv", done, ["id", "judge_label"])
    fixed = correct_pass_rate(labels, verdicts, dump(d / "test.csv", rest, ["id", "judge_label"]))
    kappa = validate(labels, verdicts).agreement.cohen_kappa.value
counts = [{"judge": r["judge_label"], "human": r["human_label"] or None} for r in rows]
page = json.loads(subprocess.run(["node", "-e", JS], input=json.dumps(counts),
                                 capture_output=True, text=True, check=True).stdout)
orig = [fixed.corrected.value, fixed.corrected.ci_low, fixed.corrected.ci_high, kappa]
print(json.dumps({"labelled": len(done), "unlabelled": len(rest), "original": orig, "page": page,
                  "max_difference": max(abs(a - b) for a, b in zip(orig, page))}, indent=1))
