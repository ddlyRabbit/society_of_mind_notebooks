#!/usr/bin/env bash
# Says every half minute what the app in the Simulator is doing, for finding out why something is slow.
last=0
while sleep 30; do
  pid="$(pgrep -f 'App.app/App$' | head -1)"; [[ -n "$pid" ]] || continue
  now="$(vm_stat | awk '/Pageins/{gsub(/\./,"");print $2}')"
  echo "~ $(date +%T) app $(ps -o rss=,%cpu=,time= -p "$pid" | xargs) | read from disk $(( (now-last)*16/1024 )) MB | swap $(sysctl -n vm.swapusage | xargs) | $(vm_stat | awk '/Pages free|File-backed|Anonymous|occupied/{gsub(/\./,"");printf "%s ",$0}' | xargs)"; last=$now
  if (( ++n % 4 == 0 )); then
    footprint -p "$pid" 2>/dev/null | head -22 | cut -c1-110; top -l 1 -o mem -n 16 -stats command,mem,cmprs | sed -n '/^COMMAND/,$p'
  fi
done
