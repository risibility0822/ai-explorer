// core.mjs 的測試：遮了再還原要一字不差、改寫過的代號、使用者加減、原文本來就有的代號、提醒規則救回多少。
// 用法：node core_test.mjs <模型資料夾> <names.json> <testset.txt> <輸出.json>
import { readFileSync, writeFileSync } from "node:fs";
import assert from "node:assert/strict";
import { createRedactor, mask, restore, suggest } from "./core.mjs";
const [, , dir, namesFile, setFile, outFile] = process.argv;
const mk = (size) => createRedactor({ size, modelUrl: `file://${dir}/${size}/`, cache: false, fetch: async (u) => new Response(readFileSync(new URL(u).pathname)) });
const rows = readFileSync(setFile, "utf8").split("\n").filter((l) => l && !l.startsWith("#")).map((l) => l.split("\t")).map(([id, lang, t]) => ({ id, lang, text: t.replace(/«\w+\|([^»]+)»/g, "$1") }));
const out = { roundtrip: {}, hints: {} };
for (const size of ["nano", "large"]) {
  const r = await mk(size); let n = 0;
  for (const x of rows) { const m = await mask(r, x.text); assert.equal(restore(m.masked, m.entries).text, x.text); assert.ok(m.entries.every((e) => e.value.length < 2 || !m.masked.includes(e.value)), x.text); n++; }
  out.roundtrip[size] = `${n}/${rows.length}`;
  const all = "老王說阿明明天到。電話 0912-345-678，王小姐收。[PERSON_1] 是範本文字。";
  const m = await mask(r, all, { add: ["阿明"] });
  assert.ok(!m.masked.includes("阿明") && m.masked.includes("［PERSON_1]"), m.masked);
  assert.equal(restore(m.masked, m.entries).text, all.replace("[PERSON_1]", "［PERSON_1]"));
  assert.equal(restore(m.masked, m.entries, { fix: true }).text, all.replace("[PERSON_1]", "［PERSON_1]"));
  const m2 = await mask(r, all, { off: ["0912-345-678"] });
  assert.ok(m2.masked.includes("0912-345-678") && m2.ignored.includes("0912-345-678"));
}
const E = [{ tag: "[PERSON_1]", label: "PERSON", value: "陳怡君" }, { tag: "[ID_NUMBER_1]", label: "ID_NUMBER", value: "A123" }];
for (const w of ["[Person_1]", "PERSON_1", "［PERSON_1］", "【PERSON_1】", "[PERSON 1]", "(person_1)", "**PERSON_1**"]) {
  const a = restore(`您好 ${w}，謝謝`, E); assert.equal(a.altered.length, 1, w); assert.ok(!a.text.includes("陳怡君"));
  assert.ok(restore(`您好 ${w}，謝謝`, E, { fix: true }).text.includes("您好") && restore(`您好 ${w}，謝謝`, E, { fix: true }).text.includes("陳怡君"), w);
}
assert.equal(restore("[Contact Details for PERSON_1] (PERSON_1", E, { fix: true }).text, "[Contact Details for 陳怡君] (陳怡君"); // 小模型真的寫過這種
assert.equal(restore("[[PERSON_1]](mailto) [PERSON_1][ID_NUMBER_1]", E).text, "[陳怡君](mailto) 陳怡君A123");
assert.equal(restore("[ID NUMBER 1]", E, { fix: true }).text, "A123"); assert.equal(restore("[PERSON_9] PERSON_12", E, { fix: true }).text, "[PERSON_9] PERSON_12");
assert.deepEqual(restore("您好 [PERSON_1]", E).unused, ["[ID_NUMBER_1]"]);
// 提醒規則：綽號漏掉的句子裡，提醒會點名幾句（A 組寫規則時看過，B 組也看過；乾淨句另外算誤報）
const names = JSON.parse(readFileSync(namesFile, "utf8"));
for (const [size, g] of Object.entries(names)) { const miss = [...g["zh 綽號"].missed, ...g["zh 綽號 B"].missed]; out.hints[size] = { titled: { missed: g["zh 姓＋稱謂"].missed.length, hinted: g["zh 姓＋稱謂"].missed.filter((t) => suggest(t, []).length).length }, missed: miss.length, hinted: miss.filter((t) => suggest(t, []).length).length }; }
out.hints.falseOnClean = rows.filter((x) => x.lang === "CLEAN-zh").map((x) => suggest(x.text, [])).flat();
assert.deepEqual(suggest("任何老師都可以，總經理和班主任也是。小陳經理說林經理到了", []), ["陳經理", "林經理", "小陳"]);
assert.deepEqual(suggest("謝謝老師的幫忙。上周經理說要改時間，也許老師知道，對方經理和最高主任、工程經理都在。", []), []);
assert.deepEqual(suggest("昨天高經理打來，麻煩你明天跟方經理確認，謝老師也會到。", []), ["高經理", "方經理", "謝老師"]);
writeFileSync(outFile, JSON.stringify(out, null, 1)); console.log("全部通過", JSON.stringify(out));
