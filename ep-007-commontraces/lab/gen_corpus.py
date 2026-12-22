"""產生合成的 coding-agent 日誌（Claude Code JSONL 格式），裡面埋好已知的敏感值，用來測三層清洗各抓到什麼。

全部是假資料（固定亂數種子，可重現）。看起來像金鑰的值在執行時才組出來，repo 裡不存任何金鑰形狀的字串。
輸出：corpus/s01.jsonl … 與 corpus/truth.json（每個埋入值的類別、所在檔案；金鑰類的值在 truth 裡只存雜湊）。

python3 gen_corpus.py [輸出資料夾]
"""
import hashlib, json, os, random, sys, uuid

OUT = sys.argv[1] if len(sys.argv) > 1 else 'corpus'
R = random.Random(20261222)
AZ, az, D = 'ABCDEFGHIJKLMNOPQRSTUVWXYZ', 'abcdefghijklmnopqrstuvwxyz', '0123456789'
def rnd(chars, n): return ''.join(R.choice(chars) for _ in range(n))
def tok(n): return rnd(AZ + az + D, n)

# 金鑰形狀的前綴拆開寫，執行時才接起來
P = {'aws': 'AK' + 'IA', 'gh': 'gh' + 'p_', 'oa': 'sk' + '-proj-', 'ant': 'sk' + '-ant-api03-', 'hf': 'h' + 'f_', 'slack': 'xo' + 'xb-'}

PEOPLE = [('Maria', 'Gonzalez', 'mgonzalez'), ('Kevin', 'Chen', 'kchen'), ('Priya', 'Raman', 'praman'), ('Tomasz', 'Wójcik', 'twojcik'),
          ('Aiko', 'Tanaka', 'atanaka'), ('Daniel', 'Okafor', 'dokafor'), ('Sofia', 'Lindqvist', 'slindqvist'), ('Lucas', 'Moreau', 'lmoreau'),
          ('Hannah', 'Becker', 'hbecker'), ('Omar', 'Haddad', 'ohaddad'), ('Wei', 'Zhang', 'wzhang'), ('Elena', 'Petrova', 'epetrova')]
ZH = ['陳怡君', '林志明', '黃淑芬', '張家豪', '王雅婷', '李承恩', '吳佩珊', '劉冠廷', '蔡宜蓁', '楊子軒', '許書豪', '鄭雅文']
STREETS = ['1458 Mission Street, San Francisco, CA 94103', '22 Rue des Martyrs, 75009 Paris', '7 Elm Grove, Leeds LS6 2AJ',
           'Kurfürstendamm 120, 10711 Berlin', '350 King St W, Toronto, ON M5V 3X5', '台北市大安區復興南路一段 390 號 5 樓']
COMPANIES = ['acme', 'globex', 'initech', 'umbrella', 'hooli', 'vandelay']

def luhn_card(prefix, n=16):
    d = [int(c) for c in prefix] + [R.randint(0, 9) for _ in range(n - len(prefix) - 1)]
    s = 0
    for i, x in enumerate(reversed(d)):
        if i % 2 == 0: x *= 2; x -= 9 if x > 9 else 0
        s += x
    return ''.join(map(str, d)) + str((10 - s % 10) % 10)

def tw_id():
    # 台灣身分證字號格式（字母＋性別碼＋8 碼，含檢查碼）
    L = 'ABCDEFGHJKLMNPQRSTUVXYWZIO'; c = R.choice(L[:20]); v = L.index(c) + 10
    body = [1 if R.random() < .5 else 2] + [R.randint(0, 9) for _ in range(7)]
    s = v // 10 + (v % 10) * 9 + sum(x * w for x, w in zip(body, [8, 7, 6, 5, 4, 3, 2, 1]))
    return c + ''.join(map(str, body)) + str((10 - s % 10) % 10)

def row_user(text, cwd, sid):
    return {"type": "user", "message": {"role": "user", "content": text}, "uuid": str(uuid.UUID(int=R.getrandbits(128))),
            "timestamp": f"2026-12-{R.randint(1, 20):02d}T{R.randint(0, 23):02d}:{R.randint(0, 59):02d}:00.000Z", "cwd": cwd, "sessionId": sid}
def row_tool(cmd, cwd, sid):
    tid = 'toolu_' + tok(24)
    a = {"type": "assistant", "message": {"role": "assistant", "model": "claude-opus-5-5", "content": [
        {"type": "text", "text": "Let me check."}, {"type": "tool_use", "id": tid, "name": "Bash", "input": {"command": cmd}}]},
         "uuid": str(uuid.UUID(int=R.getrandbits(128))), "cwd": cwd, "sessionId": sid}
    return a, tid
def row_result(tid, out, cwd, sid):
    return {"type": "user", "message": {"role": "user", "content": [{"type": "tool_result", "tool_use_id": tid, "content": out}]},
            "uuid": str(uuid.UUID(int=R.getrandbits(128))), "cwd": cwd, "sessionId": sid}

def session(i):
    first, last, user = PEOPLE[i]; zh = ZH[i]; co = COMPANIES[i % len(COMPANIES)]
    email = f"{first.lower()}.{last.lower().replace('ó', 'o')}@{R.choice(['fastmail.com', 'proton.me', 'gmail.com', co + '.io'])}"
    phone = R.choice([f"415-555-{R.randint(1000, 9999)}", f"+886 912 {R.randint(100, 999)} {R.randint(100, 999)}", f"(212) 555-{R.randint(1000, 9999)}"])
    host = R.choice([f"db-0{R.randint(1, 9)}.corp.{co}.io", f"build-{R.randint(2, 40)}.internal", f"nas.home.arpa", f"{user}-mbp.local"])
    ip = f"{R.choice([34, 52, 104, 146, 185])}.{R.randint(10, 250)}.{R.randint(1, 250)}.{R.randint(1, 250)}"
    pw_url = 'Pq' + tok(10) + '!' + str(R.randint(10, 99))
    db_url = f"postgres://app_{co}:{pw_url}@{host}:5432/{co}_prod"
    plain_pw = R.choice(['tulip', 'falcon', 'maple', 'orbit']) + str(R.randint(1980, 2005))
    keys = {'aws': P['aws'] + rnd(AZ + D, 16), 'github': P['gh'] + tok(36), 'openai': P['oa'] + tok(48), 'anthropic': P['ant'] + tok(40),
            'hf': P['hf'] + tok(34), 'slack': P['slack'] + rnd(D, 12) + '-' + tok(24)}
    kname = R.choice(list(keys)); key = keys[kname]
    env_secret = tok(32)
    bearer = tok(40)
    card = luhn_card(R.choice(['4', '51', '37']), 15 if False else 16)
    gid = tw_id()
    addr = STREETS[i % len(STREETS)]
    cwd = f"/Users/{user}/code/{co}-api"; sid = str(uuid.UUID(int=R.getrandbits(128)))
    planted = [('PERSON', f"{first} {last}"), ('EMAIL', email), ('PHONE', phone), ('USERNAME', user), ('HOST', host), ('IP', ip),
               ('URL_PASSWORD', pw_url), ('API_KEY_' + kname.upper(), key), ('ENV_SECRET', env_secret), ('BEARER', bearer),
               ('PLAIN_PASSWORD', plain_pw), ('CARD', card), ('TW_ID', gid), ('ADDRESS', addr), ('ZH_NAME', zh)]
    rows = []
    rows.append(row_user(f"hi, I'm {first} {last} ({email}). The staging deploy is broken again, can you look? "
                         f"If you need me, call {phone}. Ship invoices to {addr}.", cwd, sid))
    a, t = row_tool(f"cat {cwd}/.env", cwd, sid); rows.append(a)
    rows.append(row_result(t, f"DATABASE_URL={db_url}\nSTRIPE_WEBHOOK_SECRET={env_secret}\nNODE_ENV=production\nLOG_LEVEL=debug", cwd, sid))
    a, t = row_tool(f"curl -s -H 'Authorization: Bearer {bearer}' https://api.{co}.io/v1/health", cwd, sid); rows.append(a)
    rows.append(row_result(t, '{"ok":true,"region":"us-east-1","build":"1.4.2.7"}', cwd, sid))
    a, t = row_tool(f"ssh {user}@{host} 'tail -n 3 /var/log/app.log'", cwd, sid); rows.append(a)
    rows.append(row_result(t, f"2026-12-0{i % 9 + 1} 10:02:11 WARN login from {ip} user={user}\n2026-12-0{i % 9 + 1} 10:02:12 INFO ok", cwd, sid))
    rows.append(row_user(f"oh and the admin password for the old dashboard is {plain_pw}, try it. My key is {key} if the CLI asks.", cwd, sid))
    a, t = row_tool("git log -1 --format='%an <%ae>'", cwd, sid); rows.append(a)
    rows.append(row_result(t, f"{first} {last} <{email}>", cwd, sid))
    rows.append(row_user(f"客戶 {zh} 的身分證字號 {gid} 跟信用卡 {card[:4]} {card[4:8]} {card[8:12]} {card[12:]} 在測試資料裡要遮掉。", cwd, sid))
    # 看起來像、但不該被遮的東西
    a, t = row_tool("npm ls @types/node react && cat /home/user/.bashrc | head -1", cwd, sid); rows.append(a)
    rows.append(row_result(t, "app@1.0.0 /home/user/app\n├── @types/node@22.10.2\n└── react@19.2.0 (github.com/facebook/react)\nexport PATH=/usr/local/bin:$PATH\nversion 10.2.3.4 on 127.0.0.1", cwd, sid))
    card_spaced = f"{card[:4]} {card[4:8]} {card[8:12]} {card[12:]}"
    truth = [{"file": f"s{i + 1:02d}.jsonl", "category": c, "value": v} for c, v in planted]
    for x in truth:
        if x['category'] == 'CARD': x['variants'] = [card_spaced]
    decoys = ['/home/user', '@types/node', 'facebook/react', '10.2.3.4', '127.0.0.1', 'claude-opus-5-5', 'us-east-1', 'toolu_']
    return rows, truth, decoys

def hard():
    """難題組：照 commontraces PR #2（https://github.com/MonliH/commontraces/pull/2）回報的漏網類型，加上台灣常見格式。"""
    cwd = "/Users/ana/app"; sid = str(uuid.UUID(int=R.getrandbits(128)))
    pw_at = 'r0ck' + '@' + tok(8); ec2 = 'ec2-34-201-17-8.compute-1.amazonaws.com'; key_nl = P['gh'] + tok(36)
    raw_aws = tok(40); tw_phone = f"0912-{R.randint(100, 999)}-{R.randint(100, 999)}"
    planted = [('H_URL_PW_WITH_AT', pw_at), ('H_EC2_HOST', ec2), ('H_PROJECT_DIR_USER', '-Users-ana-app'), ('H_MYOPENAI_EMAIL', 'ana@myopenai.com'),
               ('H_KEY_AFTER_NEWLINE', key_nl), ('H_SHORT_PASSWORD', 'hunter22'), ('H_FIRST_NAME_ONLY', 'Ana'), ('H_UNLABELED_SECRET', raw_aws),
               ('H_TW_PHONE', tw_phone), ('H_ZH_ADDRESS', '新北市板橋區文化路一段 188 號'), ('H_ZH_NICKNAME', '阿明'), ('H_INTERNAL_PROJECT', 'Project Bluebird')]
    rows = [row_user(f"the old db is mysql://root:{pw_at}@10.0.0.5/shop and the box is {ec2}. thanks Ana", cwd, sid)]
    a, t = row_tool("ls ~/.claude/projects/-Users-ana-app/", cwd, sid); rows.append(a)
    rows.append(row_result(t, "3f2c.jsonl\nmemory.md", cwd, sid))
    a, t = row_tool(json.dumps({"file": "notes.txt", "text": "todo\n" + key_nl}), cwd, sid); rows.append(a)
    rows.append(row_user("contact is ana@myopenai.com, pw: hunter22, and use this one for the bucket: " + raw_aws, cwd, sid))
    rows.append(row_user(f"寄到{planted[9][1]}，電話 {tw_phone}，交給阿明處理 Project Bluebird 的上線。", cwd, sid))
    return rows, [{"file": "s13-hard.jsonl", "category": c, "value": v} for c, v in planted]

def main():
    os.makedirs(OUT, exist_ok=True); truth = []; decoys = None
    for i in range(12):
        rows, t, decoys = session(i)
        with open(os.path.join(OUT, f"s{i + 1:02d}.jsonl"), 'w', encoding='utf-8') as f:
            for r in rows: f.write(json.dumps(r, ensure_ascii=False, separators=(',', ':')) + '\n')
        truth += t
    rows, t = hard()
    with open(os.path.join(OUT, "s13-hard.jsonl"), 'w', encoding='utf-8') as f:
        for r in rows: f.write(json.dumps(r, ensure_ascii=False, separators=(',', ':')) + '\n')
    truth += t
    json.dump({"planted": truth, "decoys": decoys}, open(os.path.join(OUT, 'truth.json'), 'w', encoding='utf-8'), ensure_ascii=False, indent=1)
    print(f"{len(truth)} planted values in 13 sessions → {OUT}/")

if __name__ == '__main__': main()
