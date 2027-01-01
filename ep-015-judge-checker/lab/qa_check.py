"""互動測試：範例、換評審、自己改題、自己的檔案（CSV／JSONL）、錯誤訊息、下載、接著改。"""
import csv
import io


def _head(page) -> str:
    return page.inner_text("#jcHead").replace("\n", "")


def _save(page, button: str) -> str:
    with page.expect_download() as d:
        page.click(button)
    with open(d.value.path(), encoding="utf-8-sig") as f:
        return f.read()


def _mine(page, text: str) -> None:
    if page.is_hidden("#jcPaste"):
        page.click("#jcMine")
    page.fill("#jcText", text)
    page.click("#jcGo")


def check(page) -> list[str]:
    log = []
    page.click("#jcSample")
    assert "只看人改的 40 題" in page.inner_text("#jcMeLab")
    first = _head(page)
    assert first.startswith("AI 給 ") and "實際大約" in first, first
    assert page.is_hidden("#jcFixRow") and "太不準" in page.inner_text("#jcNoFix"), "沒給答案的小模型分不出對錯，不該給修正值"
    page.click("#jcWhich button:nth-child(2)")
    assert "–" in page.inner_text("#jcFixOut") and _head(page) != first, "換評審要重算"
    assert "只看人改的 40 題" in page.inner_text("#jcMeLab"), "換評審不該丟掉改過的題目"
    log.append("範例：兩種評審結論不同，改過的 40 題保留")

    page.click("#jcAuto")
    assert "60 題" in page.inner_text("#jcMeLab")
    q = page.inner_text("#jcQ")
    page.click("#jcNo")
    assert "61 題" in page.inner_text("#jcMeLab") and "上一題" in page.inner_text("#jcLast")
    page.click("#jcUndo")
    assert "60 題" in page.inner_text("#jcMeLab") and page.inner_text("#jcQ") == q, "撤銷要回到同一題"
    log.append("自動改 20 題、按錯、撤銷都正確")

    # 自己的檔案：100 題，AI 全放行；真的錯的是編號 4 的倍數（25 題）
    rows = ["編號,AI判定,問題,回答"] + [f'{i},通過,"第 {i} 題，含逗號",回答 {i}' for i in range(1, 101)]
    _mine(page, "\n".join(rows))
    assert "讀到 100 題" in page.inner_text("#jcSay"), page.inner_text("#jcSay")
    assert _head(page) == "先自己改 10 題" and page.is_disabled("#jcReport")
    wrong = 0
    for _ in range(40):
        n = int(page.inner_text("#jcQ").split()[1])
        wrong += n % 4 == 0
        page.click("#jcNo" if n % 4 == 0 else "#jcOk")
    assert "AI 給 100 分" in _head(page), _head(page)
    assert f"你改成錯的 {wrong} 題，AI 放行了 {wrong} 題" in page.inner_text("#jcBlind")
    assert "分不出對錯" in page.inner_text("#jcUse")
    report = _save(page, "#jcReport")
    assert f"| 人說錯 | {wrong} | 0 |" in report and "人工改了：40 題" in report, report
    table = _save(page, "#jcCsv")
    got = list(csv.DictReader(io.StringIO(table)))
    assert len(got) == 100 and sum(r["human_label"] == "fail" for r in got) == wrong
    assert got[0]["question"] == "第 1 題，含逗號"
    log.append(f"自己的 CSV：改 40 題（{wrong} 題錯），報告和標記檔內容正確")

    _mine(page, table)
    assert "已有人工標記" in page.inner_text("#jcSay") and "40 題" in page.inner_text("#jcMeLab"), "標記檔要能接著改"
    log.append("把標記檔貼回來，接著改")

    for text, want in [("", "還沒有資料"), ("id,score\n1,5", "找不到 AI 判定"), ("id,judge_label\n1,4\n2,5", "1–5 分"),
                       ("id,judge_label\n1,pass", "不到 20 題"), ('{"id":1,"judge_label":"pa', "JSON 讀不懂")]:
        _mine(page, text)
        assert want in page.inner_text("#jcSay"), (text, page.inner_text("#jcSay"))
    _mine(page, "\n".join(f'{{"id":{i},"judge_label":{str(i % 3 > 0).lower()}}}' for i in range(60)))
    assert "讀到 60 題" in page.inner_text("#jcSay")
    log.append("五種錯誤都說得出原因；JSONL 也能讀")
    # 全部改完：評審全對，不能說它分不出對錯
    _mine(page, "id,judge_label,human_label\n" + "\n".join(f"{i},{v},{v}" for i in range(30) for v in ["pass" if i % 3 else "fail"]))
    assert "不需要修正" in page.inner_text("#jcUse") and "分不出" not in page.inner_text("#demo")
    assert "不需要，全部都由人改完了" in _save(page, "#jcReport")
    _mine(page, "id,judge_label,human_label\n" + "\n".join(f"{i},pass,pass" for i in range(30)))
    assert "沒有錯的回答" in page.inner_text("#jcBlind") and "再多改" not in page.inner_text("#jcBlind")
    _mine(page, "id,judge_label,human_label\n" + "\n".join(f"{i},pass,{'fail' if i < 3 else 'pass'}" for i in range(30)))
    assert "AI 多給了 10 分" in page.inner_text("#jcBlind"), page.inner_text("#jcBlind")
    # 只改 12 題、錯的很少：說題目太少，不下重話
    _mine(page, "id,judge_label,human_label\n" + "\n".join(f"{i},{'fail' if i in (1, 2) else 'pass'},{('fail' if i < 4 and i else 'pass') if i < 12 else ''}" for i in range(60)))
    assert "還太少" in page.inner_text("#jcUse"), page.inner_text("#jcUse")
    log.append("全部改完、題數太少，兩種結論都正確")
    page.click("#jcMine") if page.is_hidden("#jcPaste") else None
    page.click("#jcFill")
    page.click("#jcGo")
    assert "讀到 30 題" in page.inner_text("#jcSay")
    page.click("#jcOk")
    page.click("#jcSample")
    assert "再按一次" in page.inner_text("#jcSample"), "有自己改的題目時要先問"
    page.click("#jcSample")
    assert _head(page) == first, "重新載入範例要回到一開始"
    return log
