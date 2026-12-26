#!/usr/bin/env bash
# small-computer.sh <gigabytes> online|offline <journey steps>
# Runs the installed Ubuntu app as if the computer had only that much memory: the
# system reports it, and the app and everything it starts really cannot use more
# than what is left after about 1 GB for the system. For a throwaway computer only.
set -euo pipefail
gb="$1" net="$2"; shift 2; cd "$(dirname "$0")/../desktop"
awk -v kb=$((gb * 1000000000 / 1024 + 1000)) '/^(MemTotal|MemFree|MemAvailable):/{printf "%-16s%8d kB\n",$1,($1=="MemTotal:"?kb:kb-1000000);next}/^Swap/{printf "%-16s%8d kB\n",$1,0;next}{print}' /proc/meminfo > /tmp/meminfo
cat > /tmp/small-run.sh <<RUN
set -e
head -1 /proc/meminfo; node -e 'console.log("the app sees",(os.totalmem()/1e9).toFixed(1),"GB")'
if [[ $net == offline ]] && curl -sm 5 https://github.com >/dev/null; then echo still online; exit 1; fi
xvfb-run -a -s '-screen 0 1360x900x24' node tests/journey.cjs $*
RUN
flags=-m; [[ "$net" == offline ]] && flags='-m -n'
result=0
sudo systemd-run --scope --quiet --unit="small-$net" -p MemoryMax=$((gb - 1))G -p MemorySwapMax=0 unshare $flags sh -c "
  mount --bind /tmp/meminfo /proc/meminfo; ip link set lo up 2>/dev/null || true
  exec setpriv --reuid=$(id -u) --regid=$(id -g) --init-groups env 'PATH=$PATH' 'HOME=$HOME' USER='$USER' SOM_DESKTOP_EXECUTABLE='$SOM_DESKTOP_EXECUTABLE' PROFILE='$PROFILE' SHOTS='$SHOTS' AUDIO='$AUDIO' bash /tmp/small-run.sh" || result=$?
sudo dmesg | grep -iE 'out of memory|oom-kill' | tail -5 || true
exit "$result"
