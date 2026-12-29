#!/usr/bin/env bash
# GitHub's Macs have 7 GB, and Gemma alone takes most of that on the simulated iPhone's processor. When it does not
# fit, the Mac reads it from the disk again for every word, and nothing finishes. So what the test does not need goes.
# Only for a test server that is thrown away afterwards.
[[ "${GITHUB_ACTIONS:-}" == true ]] || { echo "Only on GitHub's test Macs"; exit 1; }
sudo mdutil -a -i off > /dev/null 2>&1
who(){ top -l 1 -o mem -n "$1" -stats command,mem,cmprs | sed -n '/^COMMAND/,$p'; sysctl -n vm.swapusage; }
echo "Before:"; who 25
# The build is over, and nobody looks at this Mac's own desktop.
for name in Xcode XCBBuildService SourceKitService SwiftBuildService clangd ibtoold Simulator mds mds_stores mdworker_shared mdbulkimport photoanalysisd photolibraryd mediaanalysisd suggestd knowledge-agent \
  Spotlight siriknowledged assistantd intelligenceplatformd "Google Chrome" Safari Finder Dock NotificationCenter ControlCenter WallpaperAgent softwareupdated appstoreagent; do sudo killall -9 "$name" > /dev/null 2>&1; done
sudo purge; sleep 3; echo "After:"; who 14
exit 0
