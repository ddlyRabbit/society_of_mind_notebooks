#!/usr/bin/env bash
# Lighthouse on every page, as a mid-range phone.
set -u;cd "$(dirname "$0")";mkdir -p "$OUT";PORT=4173 node serve.cjs & sleep 2;export CHROME_PATH="$(node -p "require('playwright').chromium.executablePath()")"
for p in "" how-it-works privacy download sign-up source-code remarkable android linux meeting-notes import-notes;do n="${p:-home}";npx lighthouse "http://127.0.0.1:4173/$p" --quiet --chrome-flags="--headless=new --no-sandbox" --output=json --output-path="/tmp/$n.json" >/dev/null 2>&1
node -e 'const r=require(process.argv[1]),c=r.categories,a=r.audits;console.log(process.argv[2],Object.values(c).map(x=>x.title+" "+Math.round(x.score*100)).join(", "),"| LCP",a["largest-contentful-paint"].displayValue,"CLS",a["cumulative-layout-shift"].displayValue,"TBT",a["total-blocking-time"].displayValue,"size",a["total-byte-weight"].displayValue);for(const x of Object.values(c))for(const q of x.auditRefs)if(q.weight&&a[q.id].score!==null&&a[q.id].score<.9)console.log("   ",q.id,a[q.id].displayValue||"",JSON.stringify(a[q.id].details?.items?.slice(0,3)||"").slice(0,300))' "/tmp/$n.json" "$n";done | tee "$OUT/speed.txt"
kill %1
