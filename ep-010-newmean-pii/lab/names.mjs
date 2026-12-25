// 稱呼測試：同一批句型，換上全名、只有名字、綽號、姓＋稱謂，看每種大小漏掉幾成。
// 用法：node names.mjs <模型資料夾> <輸出.json>
import { readFileSync, writeFileSync } from "node:fs";
import { createRedactor } from "@newmean-ai/pii";
const [, , modelDir, outFile] = process.argv;
const G = {
  "zh 全名": ["陳怡君", "林志豪", "黃淑芬", "張家豪", "李雅婷", "王建民", "吳佩珊", "劉冠宇", "蔡宜蓁", "楊宗翰", "許美惠", "鄭凱文"],
  "zh 只有名字": ["怡君", "志豪", "淑芬", "家豪", "雅婷", "建民", "佩珊", "冠宇", "宜蓁", "宗翰", "美惠", "凱文"],
  "zh 綽號": ["阿明", "小美", "阿豪", "小宇", "阿芬", "小胖", "阿國", "小玲", "阿凱", "小潔", "阿義", "妞妞"],
  "zh 姓＋稱謂": ["陳小姐", "林先生", "黃太太", "張經理", "李老師", "王醫師", "吳老闆", "劉主任", "蔡律師", "楊教練", "許阿姨", "鄭同學"],
  "en 全名": ["Emily Carter", "Daniel Brooks", "Susan Whitfield", "Marcus Hale", "Chloe Bennett", "Owen Fletcher", "George Lyndon", "Priya Nair", "Hannah Doyle", "Victor Lam", "Laura Stein", "Peter Novak"],
  "en 只有名字": ["Emily", "Daniel", "Susan", "Marcus", "Chloe", "Owen", "George", "Priya", "Hannah", "Victor", "Laura", "Peter"],
  "en 綽號": ["Johnny", "Mikey", "Suzy", "Bobby", "Lizzie", "Teddy", "Jojo", "Danny", "Kiki", "Timmy", "Annie", "Buddy"],
};
const T = { zh: ["{}說他把合約放在桌上，你有看到嗎？", "麻煩你明天跟{}確認一下時間。", "上次是{}幫我處理退貨的，態度很好。", "{}的耳機壞了，想換一副新的。", "會議紀錄我寄給{}了，請他先看。"],
  en: ["{} says the contract is on the desk, have you seen it?", "Please confirm the time with {} tomorrow.", "Last time {} handled my return and was very kind.", "{}'s headphones broke and need replacing.", "I sent the meeting notes to {}, please have them reviewed first."] };
// B 組：第二批綽號＋另外五種較長的句型，只拿來複驗 A 組的結論
const GB = {
  "zh 綽號 B": ["阿傑", "小雯", "阿偉", "小安", "阿珠", "小胡", "阿翔", "小琪", "阿賢", "小葉", "阿娟", "球球"],
  "en 綽號 B": ["Bobbie", "Charlie", "Maggie", "Frankie", "Nicky", "Sammy", "Lulu", "Robbie", "Penny", "Vinnie", "Katie", "Scotty"],
};
const TB = { zh: ["昨天下午{}來店裡拿貨，結果少了一箱，他很不高興。", "這件事只有{}知道，請不要跟其他同事說。", "我跟{}約好週六去看房子，可以改到下午三點嗎？", "款項已經請{}轉過去了，麻煩確認有沒有收到。", "照{}的意思，標題要再大一點，顏色換成藍色。"],
  en: ["Yesterday {} came to pick up the order and one box was missing, which was upsetting.", "Only {} knows about this, please do not tell the other coworkers.", "I am seeing the apartment with {} on Saturday, can we move it to 3 pm?", "I already asked {} to transfer the money, please confirm it arrived.", "According to {}, the headline should be bigger and the color should be blue."] };
const TITLE = /(小姐|先生|太太|經理|老師|醫師|老闆|主任|律師|教練|阿姨|同學)$/;
const out = {};
for (const size of ["nano", "small", "medium", "large"]) {
  const red = await createRedactor({ size, modelUrl: `file://${modelDir}/${size}/`, cache: false, fetch: async (u) => new Response(readFileSync(new URL(u).pathname)) });
  out[size] = {};
  for (const [g, names] of [...Object.entries(G), ...Object.entries(GB)]) {
    const missed = [], half = []; let n = 0;
    for (const nm of names) for (const t of (g.endsWith("B") ? TB : T)[g.slice(0, 2)]) {
      const text = t.replace("{}", nm), a = t.indexOf("{}"), core = nm.replace(TITLE, "") || nm; n++;
      const sp = await red.detect(text);
      const hid = (i) => text[i] === " " || sp.some((s) => s.start <= i && s.end > i), all = [...core].map((_, k) => hid(a + k));
      // 三種結果：整個遮住；只剩「阿／小」露在外面（真正的名字有遮到，不算漏）；露出名字的字
      if (all.every(Boolean)) continue;
      (/^[阿小]/.test(core) && all.slice(1).every(Boolean) ? half : missed).push(text);
    }
    out[size][g] = { n, miss: missed.length, half: half.length, missed, halfTexts: half };
  }
  console.log(size, Object.entries(out[size]).map(([g, r]) => `${g} 漏 ${r.miss}${r.half ? `（另 ${r.half} 只露前綴）` : ""}/${r.n}`).join("，"));
}
writeFileSync(outFile, JSON.stringify(out, null, 1));
