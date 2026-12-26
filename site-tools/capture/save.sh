#!/usr/bin/env bash
# Keep the results of one part on the website-shots branch.
set -euo pipefail
part="$1"; w="$RUNNER_TEMP/shots"; git config --global user.name 'github-actions[bot]'; git config --global user.email '41898282+github-actions[bot]@users.noreply.github.com'
if git fetch -q origin website-shots; then git worktree add -q -B website-shots "$w" origin/website-shots; else git worktree add -q --detach "$w"; (cd "$w" && git checkout -q --orphan website-shots && git rm -rfq .); fi
mkdir -p "$w/$part"; rm -f "$w/$part"/*; cp "$OUT"/* "$w/$part/" 2>/dev/null || true; cp "$RUNNER_TEMP/log-$part.txt" "$w/$part/log.txt" || true
cd "$w"; git add -A; git commit -qm "Screens: $part" || exit 0
for i in 1 2 3 4 5 6; do git push -q origin HEAD:website-shots && exit 0; sleep $((RANDOM%8+3)); git fetch -q origin website-shots; git rebase -q origin/website-shots || { git rebase --abort || true; git reset -q --soft origin/website-shots; git reset -q; git checkout -q -- $(git ls-files | grep -v "^$part/" | cut -d/ -f1 | sort -u) || true; git add "$part"; git commit -qm "Screens: $part"; }; done; exit 1
