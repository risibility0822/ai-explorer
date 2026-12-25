// 內建範例：人名、電話、地址、號碼全是虛構的。reply 是真的模型輸出（Qwen3.5-4B，見 lab/llm_reply.mjs）
window.EXAMPLES = {
  mail: { text: `您好，我是陳怡君，上週在你們網站買的藍牙耳機左耳沒有聲音。
訂單上的手機是 0912-345-678，信箱 yijun.chen@example.com。
如果要換貨，請寄到新北市板橋區文化路一段188號7樓，收件人寫我先生林志豪。
退款的話請匯 012-3456-7890123，謝謝。` },
  chat: { text: `老王：阿明昨天說耳機那批貨少了一箱，誰去問？
小美：我問過林經理了，他說找倉庫的阿豪，電話 0987-654-321。
老王：好，那請小美跟阿明約週五下午去倉庫點貨，結果寄到 stock@example.org。` },
  en: { text: `Hi, this is Emily Carter. The headphones I ordered last week have no sound on the left side.
You can reach me at 415-555-0132 or emily.carter@example.com.
Please ship the replacement to 1880 Maple Avenue, Apt 7, Springfield, IL 62704, attention Daniel Brooks.
Johnny from your store said it would be free. Is that right?` },
};
// reply:start（由 lab/out/llm_reply.json 帶入，一字未改；代號都對得上時才會用）
for (const [k, v] of Object.entries({
 "mail": {
  "reply": "您好，[PERSON_1]：\n\n關於您上週購買的藍牙耳機左耳無聲問題，我們非常抱歉給您帶來不便。我們已同意為您安排換貨，請您放心。\n\n為確保順利處理，請您確認以下資訊是否正確：\n*   收件人：[PERSON_2]\n*   寄件地址：[ADDRESS_1]\n*   聯絡電話：[PHONE_2]\n\n若上述資料無誤，我們將盡快為您安排寄送。如有任何疑問，歡迎隨時與我們聯繫。\n\n謝謝您的理解與配合。\n\n客服團隊 敬上",
  "tags": [
   [
    "[PERSON_1]",
    "陳怡君"
   ],
   [
    "[PHONE_1]",
    "0912-345-678"
   ],
   [
    "[EMAIL_1]",
    "yijun.chen@example.com"
   ],
   [
    "[ADDRESS_1]",
    "新北市板橋區文化路一段188號7樓"
   ],
   [
    "[PERSON_2]",
    "林志豪"
   ],
   [
    "[PHONE_2]",
    "012-3456-7890123"
   ]
  ]
 },
 "chat": {
  "reply": "- 跟倉庫的 [PERSON_4] 確認耳機少一箱的事，電話聯絡 [PHONE_1]（由 [PERSON_3] 負責）\n- 跟 [PERSON_2] 預約週五下午去倉庫點貨，結果寄到 [EMAIL_1]（由 [PERSON_3] 負責）",
  "tags": [
   [
    "[PERSON_1]",
    "老王"
   ],
   [
    "[PERSON_2]",
    "阿明"
   ],
   [
    "[PERSON_3]",
    "小美"
   ],
   [
    "[PERSON_4]",
    "阿豪"
   ],
   [
    "[PHONE_1]",
    "0987-654-321"
   ],
   [
    "[EMAIL_1]",
    "stock@example.org"
   ]
  ]
 },
 "en": {
  "reply": "Hi [PERSON_1],\n\nThank you for contacting us. We agree to replace your headphones immediately.\n\nPlease confirm the following details before we proceed:\n*   **Name:** [PERSON_2]\n*   **Phone:** [PHONE_1]\n*   **Email:** [EMAIL_1]\n*   **Shipping Address:** [ADDRESS_1]\n\nRegarding your question, yes, [PERSON_3] from our store was correct; the replacement will be free of charge.\n\nWe look forward to hearing from you to finalize this.",
  "tags": [
   [
    "[PERSON_1]",
    "Emily Carter"
   ],
   [
    "[PHONE_1]",
    "415-555-0132"
   ],
   [
    "[EMAIL_1]",
    "emily.carter@example.com"
   ],
   [
    "[ADDRESS_1]",
    "1880 Maple Avenue, Apt 7, Springfield, IL 62704"
   ],
   [
    "[PERSON_2]",
    "Daniel Brooks"
   ],
   [
    "[PERSON_3]",
    "Johnny"
   ]
  ]
 }
})) Object.assign(window.EXAMPLES[k], v);
