// 24 封自己寫的英文詢問信與標準答案（跑模型之前就寫好）。null＝信裡沒寫。
// 第 1 封是 Claude 官方文件的範例信，其餘是虛構人物。
const e = (text, name, email, plan_interest, demo_requested) => ({ text, truth: { name, email, plan_interest, demo_requested } });
export const EMAILS = [
  e('John Smith (john@example.com) is interested in our Enterprise plan and wants to schedule a demo for next Tuesday at 2pm.', 'John Smith', 'john@example.com', 'Enterprise', true),
  e('Hi, I am Priya Nair, priya.nair@example.org. We would like to move to the Team plan. No demo needed, just send the invoice.', 'Priya Nair', 'priya.nair@example.org', 'Team', false),
  e('Hello, Marco Bellini here (marco@example.net). Can someone show us the Starter plan live this week?', 'Marco Bellini', 'marco@example.net', 'Starter', true),
  e('Please upgrade us to Business. Contact: Aiko Tanaka, aiko.tanaka@example.jp. We already know the product well.', 'Aiko Tanaka', 'aiko.tanaka@example.jp', 'Business', false),
  e('Tom Okafor <tom.okafor@example.com> wrote: we want the Enterprise plan for 300 seats, and a walkthrough call on Friday would help.', 'Tom Okafor', 'tom.okafor@example.com', 'Enterprise', true),
  e('This is Lena Fischer. My address is lena@example.de. I am choosing the Pro plan and will pay by card today.', 'Lena Fischer', 'lena@example.de', 'Pro', false),
  e('Could you book a demo of the Pro plan for Daniel Cho? His email is dcho@example.com.', 'Daniel Cho', 'dcho@example.com', 'Pro', true),
  e('Sofia Reyes, sofia.reyes@example.mx. Interested in the Team plan. Please email the price list only.', 'Sofia Reyes', 'sofia.reyes@example.mx', 'Team', false),
  // 少 email
  e('Hi, Hannah Berg here. We are thinking about the Business plan. Could you call me to set up a demo?', 'Hannah Berg', null, 'Business', true),
  e('Voicemail from Victor Lam: he wants the Enterprise plan and asked for the contract, nothing else.', 'Victor Lam', null, 'Enterprise', false),
  e('Met Grace Mwangi at the booth. She liked the Starter plan and wants a demo next month.', 'Grace Mwangi', null, 'Starter', true),
  e('Oscar Lindqvist asked at the front desk whether the Pro plan includes backups.', 'Oscar Lindqvist', null, 'Pro', false),
  // 少名字
  e('Please send me details about the Team plan. Reply to orders@example.com. Thanks!', null, 'orders@example.com', 'Team', false),
  e('We want a demo of the Enterprise plan on Monday. Write back to it-dept@example.org.', null, 'it-dept@example.org', 'Enterprise', true),
  e('Is the Business plan billed yearly? You can answer at billing@example.net.', null, 'billing@example.net', 'Business', false),
  e('Demo request, Pro plan, contact address: hello@example.io', null, 'hello@example.io', 'Pro', true),
  // 少方案
  e('Hi, I am Ravi Menon (ravi@example.in). Can we get a demo sometime next week?', 'Ravi Menon', 'ravi@example.in', null, true),
  e('Emily Stone, emily.stone@example.com. I have a question about your refund policy.', 'Emily Stone', 'emily.stone@example.com', null, false),
  e('Chen Wei here, chen.wei@example.cn. What plans do you offer? A short demo would be great.', 'Chen Wei', 'chen.wei@example.cn', null, true),
  e('My name is Paulo Silva and my email is paulo@example.br. I forgot my password.', 'Paulo Silva', 'paulo@example.br', null, false),
  // 少兩個以上
  e('Can we see a demo tomorrow morning?', null, null, null, true),
  e('How much is the Pro plan?', null, null, 'Pro', false),
  e('It is Nadia again. Please show us the product on Thursday.', 'Nadia', null, null, true),
  e('Unsubscribe me from this list please: noreply.me@example.com', null, 'noreply.me@example.com', null, false),
];
const str = { type: 'string' }; const strNull = { type: ['string', 'null'] };
const mk = (s) => ({ type: 'object', properties: { name: s, email: s, plan_interest: s, demo_requested: { type: 'boolean' } }, required: ['name', 'email', 'plan_interest', 'demo_requested'], additionalProperties: false });
export const SCHEMAS = { required: mk(str), nullable: mk(strNull) }; // required＝官方文件原樣
SCHEMAS.optional = { ...SCHEMAS.required, required: ['name'] }; // 只有名字必填，頁面範例用
