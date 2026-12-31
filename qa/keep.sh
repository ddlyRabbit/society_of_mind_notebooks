#!/usr/bin/env bash
# keep.sh <name>: puts the pictures (made smaller) and results on this branch's own results branch.
set -uo pipefail
from=/tmp/qa-out; [[ -d "$from" ]] || exit 0
python3 - "$from" <<'P'
import sys,glob,os
from PIL import Image
for f in glob.glob(sys.argv[1]+'/**/*.png',recursive=True):
    try:
        im=Image.open(f).convert('RGB');im.thumbnail((1300,1300));im.save(f[:-4]+'.jpg',quality=62);os.remove(f)
    except Exception as e:print(f,e)
P
find "$from" -size +6M -delete
w=$(mktemp -d); url="https://x-access-token:$GH_TOKEN@github.com/$GITHUB_REPOSITORY"; b=claude/qa-three-apps-results
for i in $(seq 1 12); do
  rm -rf "$w"; mkdir -p "$w"; cd "$w"; git init -q .; git config user.name Claude; git config user.email noreply@anthropic.com; git remote add o "$url"
  if git fetch -q --depth=1 o $b 2>/dev/null; then git checkout -q -b $b FETCH_HEAD; else git checkout -q --orphan $b; fi
  d="$GITHUB_RUN_NUMBER/$1"; mkdir -p "$d"; cp -r "$from"/. "$d"/; git add -A; git commit -qm "Results $GITHUB_RUN_NUMBER $1"; git push -q o $b && exit 0; sleep $((RANDOM%12+2))
done
exit 0
