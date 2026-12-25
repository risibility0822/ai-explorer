import { createRedactor, createVault } from "@newmean-ai/pii";
const redactor = await createRedactor({ size: "nano" });   // 第一次會下載約 3.4 MB
const vault = createVault();                               // 每個使用者一個，不要共用
const { text } = await redactor.redact("我是陳怡君，請打 0912-345-678。", { vault });
console.log(text);
console.log(vault.restore("[PERSON_1] 您好，稍後會撥打 [PHONE_1]。"));
