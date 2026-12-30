#!/usr/bin/env bash
# Builds what presses Share in Safari on a simulated iPhone or iPad. tests/ios-journey.cjs runs it in its step "share".
set -euo pipefail
cd "$(dirname "$0")/ios-share"
xcodebuild -quiet -project Share.xcodeproj -scheme Share -destination 'generic/platform=iOS Simulator' -derivedDataPath /tmp/share-ui CODE_SIGN_IDENTITY=- EXCLUDED_ARCHS=x86_64 build-for-testing
ls /tmp/share-ui/Build/Products/*.xctestrun
