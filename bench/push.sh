#!/usr/bin/env bash
# Put one finished measurement on its own small branch straight away.
d=$(mktemp -d); cp "$RESULTS/$1.json" "$d/"; cd "$d"; git init -q -b x; git config user.name 'github-actions[bot]'; git config user.email '41898282+github-actions[bot]@users.noreply.github.com'
git add -A; git commit -qm "$1"; git push -qf "https://x-access-token:$TOKEN@github.com/$GITHUB_REPOSITORY" "x:bench-out-$1"
