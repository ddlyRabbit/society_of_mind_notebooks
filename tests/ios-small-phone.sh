#!/usr/bin/env bash
# A small iPhone for the steps with Gemma: its screen takes the test server 300 MB less than a Pro's, and Gemma needs them.
set -euo pipefail
runtime="$(xcrun simctl list runtimes available -j | python3 -c 'import json,sys;print([r for r in json.load(sys.stdin)["runtimes"] if r["platform"]=="iOS"][-1]["identifier"])')"
for kind in iPhone-SE-3rd-generation iPhone-13-mini iPhone-16e; do
  xcrun simctl create "Small iPhone" "com.apple.CoreSimulator.SimDeviceType.$kind" "$runtime" 2> /dev/null && exit 0
done
exit 1
