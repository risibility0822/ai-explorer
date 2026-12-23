#!/bin/bash
# 原型匯出的 clarifications.json 真的能讓 license-checker-rseidelsohn 擋下 MITNC 嗎？（沙盒裡跑）
cd /work/fx/app; B=/work/npmtools/node_modules/.bin/license-checker-rseidelsohn; K='a-mitnc-says-mit@1.0.0;f-real-mit@1.0.0;j-mitnc-spdx-field@1.0.0'
echo '{"a-mitnc-says-mit@1.0.0":{"licenses":"LicenseRef-NEEDS-REVIEW"},"j-mitnc-spdx-field@1.0.0":{"licenses":"LicenseRef-NEEDS-REVIEW"}}' > /tmp/c.json
$B --includePackages "$K" --onlyAllow 'MIT;ISC;Apache-2.0' >/dev/null 2>&1; echo "不加 clarifications：exit $?"
$B --includePackages "$K" --onlyAllow 'MIT;ISC;Apache-2.0' --clarificationsFile /tmp/c.json 2>&1 | tail -1; $B --includePackages "$K" --onlyAllow 'MIT;ISC;Apache-2.0' --clarificationsFile /tmp/c.json >/dev/null 2>&1; echo "加上 clarifications：exit $?"
$B --includePackages 'f-real-mit@1.0.0' --onlyAllow 'MIT;ISC;Apache-2.0' --clarificationsFile /tmp/c.json >/dev/null 2>&1; echo "只看真 MIT：exit $?"
