// 「載入範例」用的合成日誌（Claude Code 的 JSONL 格式）。人名、帳號、主機、金鑰全是假的；
// 看起來像金鑰的值在這裡才組出來（前綴拆開寫），網站原始碼裡沒有任何金鑰形狀的字串。
(function () {
  "use strict";
  const pick = (n, seed) => { let s = seed, out = ""; const A = "ABCDEFGHIJKLMNOPQRSTUVWXYZabcdefghijklmnopqrstuvwxyz0123456789";
    for (let i = 0; i < n; i++) { s = (s * 1103515245 + 12345) % 2147483648; out += A[s % A.length]; } return out; };
  function sample() {
    const gh = "gh" + "p_" + pick(36, 7), sid = "5f0c1a2e-8d7b-4c3f-9a10-2b6e4d8c7f31", cwd = "/Users/mgonzalez/code/acme-api";
    const db = "postgres://app_acme:Pq" + pick(10, 3) + "!42@db-03.corp.acme.io:5432/acme_prod";
    const rows = [
      { type: "user", message: { role: "user", content: "hi, I'm Maria Gonzalez (maria.gonzalez@fastmail.com). Staging is broken again, can you look? Call me at 415-555-0142 if needed." }, cwd, sessionId: sid, timestamp: "2026-12-18T09:12:00.000Z" },
      { type: "assistant", message: { role: "assistant", model: "claude-opus-5-5", content: [{ type: "text", text: "Let me read the env file." }, { type: "tool_use", id: "toolu_01SampleA", name: "Bash", input: { command: "cat " + cwd + "/.env" } }] }, cwd, sessionId: sid },
      { type: "user", message: { role: "user", content: [{ type: "tool_result", tool_use_id: "toolu_01SampleA", content: "DATABASE_URL=" + db + "\nSTRIPE_WEBHOOK_SECRET=" + pick(32, 11) + "\nNODE_ENV=production" }] }, cwd, sessionId: sid },
      { type: "assistant", message: { role: "assistant", model: "claude-opus-5-5", content: [{ type: "tool_use", id: "toolu_01SampleB", name: "Bash", input: { command: "ssh mgonzalez@build-7.internal 'tail -n 2 /var/log/app.log'" } }] }, cwd, sessionId: sid },
      { type: "user", message: { role: "user", content: [{ type: "tool_result", tool_use_id: "toolu_01SampleB", content: "10:02:11 WARN login from 34.120.18.77 user=mgonzalez\n10:02:12 INFO ok" }] }, cwd, sessionId: sid },
      { type: "user", message: { role: "user", content: "old dashboard password is tulip1984. my token is " + gh + " if the CLI asks. Project Bluebird ships Friday." }, cwd, sessionId: sid },
      { type: "user", message: { role: "user", content: "客戶陳怡君的電話 0912-345-678，地址台北市大安區復興南路一段 390 號 5 樓，交給阿明處理。" }, cwd, sessionId: sid },
      { type: "assistant", message: { role: "assistant", model: "claude-opus-5-5", content: [{ type: "tool_use", id: "toolu_01SampleC", name: "Bash", input: { command: "ls ~/.claude/projects/-Users-mgonzalez-code-acme-api/ && npm ls @types/node" } }] }, cwd, sessionId: sid },
      { type: "user", message: { role: "user", content: [{ type: "tool_result", tool_use_id: "toolu_01SampleC", content: "3f2c.jsonl\napp@1.0.0 /home/user/app\n└── @types/node@22.10.2" }] }, cwd, sessionId: sid },
    ];
    return rows.map((r) => JSON.stringify(r)).join("\n") + "\n";
  }
  window.CTSample = sample;
})();
