// 原型的核心：頁面（worker）和 lab 的測試都用這一份。偵測、代號與還原用 @newmean-ai/pii，其他是本集加的。
import { createRedactor, createVault, escapeTags } from "@newmean-ai/pii";
export { createRedactor };

// 本集加的提醒：四種大小都常漏掉「阿明」「小美」這種稱呼，小模型也會漏「林經理」。只提醒，不自動遮。
const NOT_NAME = new Set(("小時 小心 小姐 小孩 小型 小學 小組 小事 小號 小的 小店 小吃 小費 小朋 小說 小數 小計 小鎮 小路 小巷 小腿 小聲 小氣 小看 小於 小便 小麥 小提 小包 小一 小二 小三 小四 小五 小六 小區 小睡 小額 小件 小弟 小妹 小編 小幫 小企 小工 小車 小貓 小狗 小鳥 小樹 小物 小卡 小知 小技 小問 小程 小寫 小盒 小份 小瓶 小杯 小到 小了 小很 小也 小是 小和 小有 " +
  "阿姨 阿嬤 阿公 阿伯 阿拉 阿里 阿爸 阿媽 阿根 阿富 阿聯").split(" "));
// 姓＋職稱（林經理）：小模型也會漏。姓氏同時是別的詞的一部分時（謝謝老師、上周經理、對方經理），看前一個字排除
const TITLED = /([陳林黃張李王吳劉蔡楊許鄭謝郭洪邱曾廖賴徐周葉蘇莊呂江何蕭羅高潘簡朱鍾彭游詹胡施沈余趙盧梁顏柯翁魏孫戴范方宋鄧杜傅侯曹薛丁卓馬董唐藍蔣石紀姚歐程湯田康姜汪鄒尤巫黎涂龔嚴韓袁金])(?:經理|先生|小姐|老師|醫師|醫生|律師|主任|店長|組長|課長|副理|協理|老闆|教練|同學|太太|阿姨|伯伯|董|總(?![是有會共統])|姐|哥)/g;
const NOT_SURNAME = { 謝: "謝感多致答", 周: "上下本每一兩這那四", 許: "也或允少", 何: "任為如", 張: "一這那每兩幾緊主", 高: "最很更較提身", 方: "對我雙官資校院警地買賣各他她甲乙多", 程: "工課流過製行", 金: "現獎資薪基黃", 曾: "不未", 施: "實設措", 紀: "年世", 田: "農", 石: "寶" };
export function suggest(text, spans) {
  const out = new Set();
  for (const m of text.matchAll(TITLED)) if (!(m.index && NOT_SURNAME[m[1]]?.includes(text[m.index - 1])) && !spans.some((s) => s.start < m.index + m[0].length && s.end > m.index)) out.add(m[0]);
  for (const m of text.matchAll(/[阿小][\u4e00-\u9fff]/g)) {
    const prev = text[m.index - 1] ?? "";
    if (NOT_NAME.has(m[0]) || /[大最太很較更偏縮變減從矮窄微弱細膽]/.test(prev)) continue;
    if (!spans.some((s) => s.start < m.index + 2 && s.end > m.index)) out.add(m[0]);
  }
  return [...out];
}

const occurrences = (text, value) => {
  const out = []; for (let i = text.indexOf(value); value && i >= 0; i = text.indexOf(value, i + value.length)) out.push([i, i + value.length]);
  return out;
};

/** 遮蔽。off：使用者說「這個不用遮」的值；add：使用者要多遮的詞。回傳片段、代號表和提醒。 */
export async function mask(redactor, text, { off = [], add = [] } = {}) {
  const skip = new Set(off), vault = createVault();
  const spans = [];
  const put = (start, end, label, by) => { if (end > start && !spans.some((s) => s.start < end && s.end > start)) spans.push({ start, end, label, by }); };
  for (const v of [...add].sort((a, b) => b.length - a.length)) for (const [a, b] of occurrences(text, v)) put(a, b, "PERSON", "you");
  // 模型常只遮「阿明」的「明」：前面的阿／小／老一起遮，畫面和還原都比較自然
  const found = (await redactor.detect(text)).map((s) => (/^PERSON/.test(s.label) && /^[\u4e00-\u9fff]$/.test(text.slice(s.start, s.end)) && /[阿小老]/.test(text[s.start - 1] ?? "") ? { ...s, start: s.start - 1 } : s));
  for (const s of found) {
    // 模型的範圍如果跟使用者加的詞重疊，只留下沒重疊的部分，不能整段放掉
    let cut = [[s.start, s.end]];
    for (const u of spans.filter((x) => x.by === "you")) cut = cut.flatMap(([a, b]) => (u.start >= b || u.end <= a ? [[a, b]] : [[a, u.start], [u.end, b]].filter(([x, y]) => text.slice(x, y).trim())));
    for (const [a, b] of cut) if (!skip.has(text.slice(a, b))) put(a, b, s.label, "model");
  }
  // 同一個值在別處又出現，模型沒看到也一起遮
  for (const s of [...spans]) { const v = text.slice(s.start, s.end); if (v.length >= 2) for (const [a, b] of occurrences(text, v)) put(a, b, s.label, "again"); }
  spans.sort((a, b) => a.start - b.start);
  // 先替模型找到的編號，再替使用者加的編號：多遮一個詞不會讓前面的代號換號碼
  for (const s of [...spans].sort((a, b) => (a.by === "you") - (b.by === "you"))) vault.tag(s.label, text.slice(s.start, s.end));
  const parts = []; let at = 0;
  for (const s of spans) {
    if (s.start > at) parts.push({ text: escapeTags(text.slice(at, s.start)) });
    const value = text.slice(s.start, s.end);
    parts.push({ tag: vault.tag(s.label, value), value, label: s.label, by: s.by }); at = s.end;
  }
  if (at < text.length) parts.push({ text: escapeTags(text.slice(at)) });
  const ignored = [...new Set(found.map((s) => text.slice(s.start, s.end)).filter((v) => skip.has(v)))];
  return { parts, masked: parts.map((p) => p.tag ?? p.text).join(""), entries: vault.entries(), hints: suggest(text, spans).filter((h) => !skip.has(h)), ignored };
}

/** 還原。原樣的代號交給套件的 vault；被 AI 改寫的代號（少括號、大小寫、全形…）列出來，fix 為真才換回。 */
const LOOSE = /[[［【〔(（<「{]?\s*\b(PERSON|EMAIL|PHONE|ADDRESS|ID[_ -]?NUMBER|FINANCIAL|ORG|USERNAME|URL|DATE[_ -]?OF[_ -]?BIRTH|SECRET)[_\s＿-]*(\d+)\b\s*[\]］】〕)）>」}]?/gi;
export function restore(reply, entries, { fix = false } = {}) {
  const vault = createVault(entries), parts = [], altered = [], used = new Set(); let at = 0;
  const push = (t) => { if (t) parts.push({ text: t }); };
  for (const m of reply.matchAll(LOOSE)) {
    const tag = `[${m[1].toUpperCase().replace(/[ -]/g, "_").replace("IDNUMBER", "ID_NUMBER").replace("DATEOFBIRTH", "DATE_OF_BIRTH")}_${m[2]}]`, value = vault.value(tag);
    if (value === undefined || /^\s*［.*\]\s*$/.test(m[0])) continue; // 「［PERSON_1]」是原文本來就有的字，套件特地改寫過，不能還原
    // 括號要成對才算代號的一部分：「[聯絡 PERSON_1]」的右括號不能吃掉
    const open = /^\s*[[［【〔(（<「{]/.test(m[0]), close = /[\]］】〕)）>」}]\s*$/.test(m[0]), exact = m[0].includes(tag);
    let wrote = m[0].trim(); if (close && !open) wrote = wrote.slice(0, -1).trim(); if (open && !close) wrote = wrote.slice(1).trim();
    if (exact) wrote = tag; else altered.push({ wrote, tag, value });
    used.add(tag); if (!exact && !fix) continue;
    const from = m.index + m[0].indexOf(wrote);
    push(reply.slice(at, from)); parts.push({ tag, value, fixed: !exact }); at = from + wrote.length;
  }
  push(reply.slice(at));
  return { parts, text: parts.map((p) => p.value ?? p.text).join(""), altered, unused: entries.map((e) => e.tag).filter((t) => !used.has(t)) };
}
