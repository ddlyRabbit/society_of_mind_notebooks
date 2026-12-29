#!/usr/bin/env bash
# Says every half minute what the app in the Simulator is doing, for finding out why something is slow.
while sleep 30; do
  pid="$(pgrep -f 'App.app/App$' | head -1)"; [[ -n "$pid" ]] || continue
  echo "~ $(date +%T) app $(ps -o rss=,%cpu=,time= -p "$pid" | xargs) | swap $(sysctl -n vm.swapusage | xargs) | disk $(df -h /System/Volumes/Data | tail -1 | awk '{print $4}') free | $(vm_stat | awk '/Pages free|Pageins|Pageouts|Swapins|Swapouts|occupied/{gsub(/\./,"");printf "%s ",$0}' | xargs)"
  if (( ++n % 4 == 0 )); then sample "$pid" 2 -mayDie -file /tmp/sample.txt > /dev/null 2>&1; echo "~ busiest:"; sed -n '/Sort by top of stack/,/Binary Images/p' /tmp/sample.txt | head -14; fi
done
