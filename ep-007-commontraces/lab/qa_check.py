"""互動測試：`ai.py qa`（本機）與 `ai.py live`（線上）都會呼叫 check(page)。

1. 只開規則：載入範例 → 規則換掉 Email、金鑰、IP；「請你看一眼」列出內網主機名 db-03.corp.acme.io（只列一次） → 按「加入必藏」→ 主機名被換掉
2. 取消勾選一個值 → 預覽放回原值
3. 下載清洗後的檔案：每行都是合法 JSON、不含範例裡的 Email；下載報告：不含任何原值
4. 自己的資料（不是範例）：貼上一段純文字，必藏字詞生效
5. 開 AI 模型（第一次從 Hugging Face 下載約 95 MB）：人名、帳號被換掉
"""
import json
import re

SAMPLE_EMAIL = "maria.gonzalez@fastmail.com"


def wait_done(page, timeout=30000):
    page.wait_for_function("() => /體檢完成|失敗|先選/.test(document.getElementById('ctStatus').textContent)", timeout=timeout)
    s = page.locator("#ctStatus").inner_text()
    assert "體檢完成" in s, f"體檢沒有完成：{s}"


def check(page):
    log = []
    page.evaluate("() => window.__qaReady")
    page.evaluate("() => { localStorage.removeItem('ep007-hide-words'); }")
    page.fill("#ctWords", "")
    # 1. 只開規則
    if page.is_checked("#ctModel"):
        page.uncheck("#ctModel")
    page.click("#ctSample")
    wait_done(page)
    prev = page.locator("#ctPreview").inner_text()
    assert SAMPLE_EMAIL not in prev and "[EMAIL_1]" in prev, "規則沒有換掉 Email"
    assert "34.120.18.77" not in prev, "規則沒有換掉公開 IP"
    n_rules = int(page.locator("#ctNRules").inner_text())
    assert n_rules >= 5, f"規則只換掉 {n_rules} 個"
    log.append(f"只開規則：換掉 {n_rules} 個值")
    look = page.locator("#ctLook li")
    texts = [look.nth(i).inner_text() for i in range(look.count())]
    host = next((t for t in texts if t.startswith("db-03.corp.acme.io")), None)
    assert host, f"漏網提示沒有列出 db-03.corp.acme.io：{texts}"
    assert not any(t.startswith("db-03.corp\n") for t in texts), "同一個主機名被列了兩次"
    idx = texts.index(host)
    look.nth(idx).locator("button").click()
    wait_done(page)
    assert "db-03.corp.acme.io" in page.input_value("#ctWords"), "加入必藏後字詞框沒有更新"
    prev = page.locator("#ctPreview").inner_text()
    assert "db-03.corp.acme.io" not in prev and "[PRIVATE_" in prev, "加入必藏後主機名還在"
    log.append("漏網提示 db-03.corp.acme.io → 加入必藏 → 已換掉")
    # 2. 取消勾選放回原值
    rows = page.locator("#ctList tr")
    row = next(i for i in range(rows.count()) if "[EMAIL_1]" in rows.nth(i).inner_text())
    rows.nth(row).locator("input[type=checkbox]").uncheck()
    wait_done(page)
    assert SAMPLE_EMAIL in page.locator("#ctPreview").inner_text(), "取消勾選後 Email 沒有放回"
    page.locator("#ctList tr").nth(row).locator("input[type=checkbox]").check()
    wait_done(page)
    assert SAMPLE_EMAIL not in page.locator("#ctPreview").inner_text(), "重新勾選後 Email 沒有再換掉"
    log.append("取消勾選 → 放回原值 → 重新勾選 → 再換掉")
    # 3. 下載
    with page.expect_download() as dl:
        page.click("#ctDl")
    body = open(dl.value.path(), encoding="utf-8").read()
    lines = [ln for ln in body.split("\n") if ln.strip()]
    assert len(lines) == 9, f"下載的檔案有 {len(lines)} 行，範例是 9 行"
    for ln in lines: json.loads(ln)
    assert SAMPLE_EMAIL not in body and "db-03.corp.acme.io" not in body, "下載的檔案還有 Email 或主機名"
    assert dl.value.suggested_filename.endswith(".cleaned.jsonl"), dl.value.suggested_filename
    with page.expect_download() as dl2:
        page.click("#ctReport")
    rep = open(dl2.value.path(), encoding="utf-8").read()
    assert "[EMAIL_1]" in rep and SAMPLE_EMAIL not in rep and "db-03.corp" not in rep, "報告不該有原值"
    log.append(f"下載 {dl.value.suggested_filename}：9 行都是合法 JSON、沒有原值；報告沒有原值")
    # 4. 自己的資料：純文字
    page.fill("#ctPaste", "deploy notes by kwan-yu for Hydra-7\nssh root@10.1.2.3, contact kwan.yu@example.org or kevin.lin@hey.com\n")
    page.fill("#ctWords", "Hydra-7\nkwan-yu")
    page.dispatch_event("#ctWords", "change")
    page.click("#ctRun")
    wait_done(page)
    prev = page.locator("#ctPreview").inner_text()
    assert "Hydra-7" not in prev and "kwan-yu" not in prev and "kevin.lin@hey.com" not in prev, f"純文字的清洗不對：{prev}"
    log.append("自己的純文字：必藏字詞與 Email 都換掉了")
    # 5. AI 模型
    page.fill("#ctWords", "")
    page.dispatch_event("#ctWords", "change")
    page.check("#ctModel")
    page.click("#ctSample")
    wait_done(page, timeout=300000)
    prev = page.locator("#ctPreview").inner_text()
    n_model = int(page.locator("#ctNModel").inner_text())
    assert n_model >= 3, f"模型只換掉 {n_model} 個"
    assert "Maria Gonzalez" not in prev, "模型沒有換掉人名 Maria Gonzalez"
    assert "陳怡君" not in prev, "模型沒有換掉中文姓名"
    look = page.locator("#ctLook li .demo-val")
    vals = [look.nth(i).inner_text() for i in range(look.count())]
    assert not [v for v in vals if re.fullmatch(r"\[?[A-Z][A-Z_]*_\d+\]?", v)], f"「請你看一眼」列出了佔位符：{vals}"
    log.append(f"AI 模型：再換掉 {n_model} 個（人名、中文姓名都不見了）")
    return log
