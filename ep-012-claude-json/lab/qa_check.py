"""互動測試：真的操作原型和「切一刀」，檢查分堆、下載、修正 schema。"""
import csv
import io
import json


def _read(page, button):
    with page.expect_download() as d:
        page.click(button)
    with open(d.value.path(), encoding="utf-8-sig") as f:
        return f.read()


def _fill(page, schema, records):
    page.fill("#jiSchema", json.dumps(schema))
    page.fill("#jiData", "\n".join(r if isinstance(r, str) else json.dumps(r) for r in records))
    page.wait_for_function("n => document.getElementById('jiDataSay').textContent.includes('讀到 ' + n + ' 筆')", arg=len(records))


def _counts(page):
    return [int(t) for t in page.locator("#jiSum b").all_text_contents()]


def check(page):
    log = []
    page.wait_for_selector("#jiTrays .demo-slip")
    assert _counts(page) == [21, 3, 0], f"實跑範例應為 21/3/0，實際 {_counts(page)}"
    good = [json.loads(x) for x in _read(page, "#jiSaveUse").strip().split("\n")]
    assert len(good) == 21 and all(set(g) == {"id", "data"} for g in good), "可用檔筆數或欄位不對"
    log.append("實跑範例：21 可用、3 重送，下載筆數相同")

    page.click("[data-sample=claude]")
    assert _counts(page) == [2, 3, 3], f"Claude 格式示意分堆不對：{_counts(page)}"
    page.click("#jiTrays .demo-slip.trap >> nth=0")
    assert "會混過格式檢查" in page.inner_text("#jiDetail"), "沒有示警硬補陷阱"
    assert "US$" in page.inner_text("#jiCost"), "沒有算出花費"
    log.append("Claude 批次示意：2/3/3，硬補陷阱有示警")

    schema = {"type": "object", "properties": {"sku": {"type": "string"}, "qty": {"type": "integer"}}, "required": ["sku"], "additionalProperties": False}
    msg = lambda i, stop, text: {"id": i, "type": "message", "role": "assistant", "model": "claude-sonnet-5-6", "content": [{"type": "text", "text": text}], "stop_reason": stop, "usage": {"input_tokens": 1000, "output_tokens": 100}}
    _fill(page, schema, [msg("a", "end_turn", '{"sku":"A1","qty":2}'), msg("b", "schema_enforcement_failed", '{"sku":"B'), msg("=c", "refusal", "no"), msg("d", "end_turn", '{"sku":"D","qty":"two"}'), '{"sku":"E","qty":1}'])
    assert _counts(page) == [1, 2, 2], f"自己的資料分堆不對：{_counts(page)}"
    assert json.loads(_read(page, "#jiSaveUse")) == {"id": "a", "data": {"sku": "A1", "qty": 2}}
    rows = list(csv.reader(io.StringIO(_read(page, "#jiSaveBad"))))
    assert len(rows) == 5 and rows[2][0] == "'=c", f"名單不對：{rows}"
    assert "0.0090" in page.inner_text("#jiCost"), page.inner_text("#jiCost")
    log.append("自己的資料：1/2/2，兩種下載都對，試算表公式已擋")

    page.fill("#jiSchema", "{oops")
    page.wait_for_function("document.getElementById('jiSchemaSay').dataset.kind === 'err'")
    assert page.is_hidden("#jiOut"), "schema 壞掉時不該還顯示舊結果"
    log.append("schema 壞掉會說明，舊結果收起來")

    page.click("[data-view=before]")
    page.click("[data-sample=messy]")
    assert "會被退" in page.inner_text("#jiLint")
    assert page.locator("#jiFields label", has_text="note").locator("input").is_checked(), "選填欄位應預先勾好"
    page.locator("#jiFields label", has_text="sku").locator("input").check()
    fixed = json.loads(_read(page, "#jiSaveFix"))
    assert fixed["additionalProperties"] is False and "minimum" not in fixed["properties"]["total"]
    assert fixed["properties"]["items"]["items"]["properties"]["sku"]["type"] == ["string", "null"], "勾了沒改成可留空"
    assert "自己決定" in page.inner_text("#jiLeft"), "比對式改不了，應該提醒"
    log.append("修正 schema：會退的改掉、勾選的欄位可留空、改不了的有提醒")

    def knife(v):
        page.eval_on_selector("#knife", "(e, v) => { e.value = v; e.dispatchEvent(new Event('input', {bubbles: true})); }", v)
        return page.get_attribute("#knifeSay", "data-b")
    assert knife(38) == "bad" and knife(3) == "stop", "切一刀的判定不對"
    log.append("切一刀：斷在信箱中間會過關但內容錯，斷在開頭會被擋")

    page.click("[data-view=after]")
    page.click("#jiClear")
    assert page.is_hidden("#jiOut") and "三堆" in page.inner_text("#jiEmpty")
    page.click("[data-sample=real]")
    log.append("清空後有引導文字")
    return log
