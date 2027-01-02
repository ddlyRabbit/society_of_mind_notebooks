#!/usr/bin/env bash
set -euo pipefail
# Qt 6.10.3 offscreen host runtime. No emulation of panel hardware or pen driver.
sdk=$(realpath "$1")
out=$(realpath -m "$2")
root=$(cd "$(dirname "$0")/.." && pwd)
host="$sdk/sysroots/x86_64-codexsdk-linux"
test -f "$out/reducers_bundle.h"
test -f "$out/original.pdf"
if [[ -z "${PYSIDE_QT_ROOT:-}" ]]; then
  python3 -m pip install --no-cache-dir --target "$out/pyside" PySide6-Essentials==6.10.3
  PYSIDE_QT_ROOT="$out/pyside/PySide6/Qt"
fi
W=$(realpath "$PYSIDE_QT_ROOT")
PDFIUM_HOST_LIB=$(realpath "${PDFIUM_HOST_LIB:-$out/pdfium/pypdfium2_raw/libpdfium.so}")
for c in inkcanvas drive linuxpen screenlock; do "$host/usr/libexec/moc" "$root/src/$c.h" -o "$out/moc_$c.cpp"; done
core=("$out"/core/*.o)
test -f "${core[0]}"
g++ -std=c++17 -fPIC -I"$host/usr/include" -I"$host/usr/include/QtCore" -I"$host/usr/include/QtGui" -I"$host/usr/include/QtQml" -I"$host/usr/include/QtQuick" -I"$host/usr/include/QtNetwork" -I"$out/pdfium-headers" -I"$root/src" -I"$out" \
 "$root/tests/ui-smoke.cpp" "$root/tests/screenlock.cpp" "${core[@]}" "$root/src/inkcanvas.cpp" "$root/src/drive.cpp" "$root/src/drivesession.cpp" -lcrypto "$root/src/linuxpen.cpp" \
 "$out/moc_inkcanvas.cpp" "$out/moc_drive.cpp" "$out/moc_linuxpen.cpp" "$root/src/screenlock.cpp" "$out/moc_screenlock.cpp" \
 "$W/lib/libQt6Core.so.6" "$W/lib/libQt6Gui.so.6" "$W/lib/libQt6Qml.so.6" "$W/lib/libQt6Quick.so.6" "$W/lib/libQt6Network.so.6" "$PDFIUM_HOST_LIB" -lz -Wl,--allow-shlib-undefined -o "$out/ui-smoke"
QT_QPA_PLATFORM=offscreen QT_QUICK_BACKEND=software QT_PLUGIN_PATH="$W/plugins" QML_IMPORT_PATH="$W/qml" LD_LIBRARY_PATH="$W/lib:$(dirname "$PDFIUM_HOST_LIB")" \
 "$out/ui-smoke" "$root/qml/Main.qml" "$out/ui.png" "$out/original.pdf"
# CPU-only regression: exact final vectors, pressure, preview cancellation and
# marker opacity. Timing is informational, never a panel/device latency claim.
g++ -std=c++17 -O2 -fPIC -I"$host/usr/include" -I"$host/usr/include/QtCore" -I"$host/usr/include/QtGui" -I"$host/usr/include/QtQml" -I"$host/usr/include/QtQuick" -I"$root/src" \
 "$root/tests/ink-preview-test.cpp" "$root/src/inkcanvas.cpp" "$out/moc_inkcanvas.cpp" "$root/src/pagepaint.cpp" "$root/src/graphite.cpp" \
 "$W/lib/libQt6Core.so.6" "$W/lib/libQt6Gui.so.6" "$W/lib/libQt6Qml.so.6" "$W/lib/libQt6Quick.so.6" -Wl,--allow-shlib-undefined -o "$out/ink-preview-test"
QT_QPA_PLATFORM=offscreen QT_QUICK_BACKEND=software QT_PLUGIN_PATH="$W/plugins" LD_LIBRARY_PATH="$W/lib" "$out/ink-preview-test"
# A notebook's PDF: the meeting where it stands in its page. It measures text, so it needs the fonts of the screen part.
g++ -std=c++17 -fPIC -I"$host/usr/include" -I"$host/usr/include/QtCore" -I"$host/usr/include/QtGui" -I"$host/usr/include/QtQml" -I"$host/usr/include/QtNetwork" -I"$out/pdfium-headers" -I"$root/src" -I"$out" \
 "$root/tests/notebook-pdf.cpp" "${core[@]}" "$W/lib/libQt6Core.so.6" "$W/lib/libQt6Gui.so.6" "$W/lib/libQt6Qml.so.6" "$W/lib/libQt6Network.so.6" "$PDFIUM_HOST_LIB" -lz -Wl,--allow-shlib-undefined -o "$out/notebook-pdf-test"
QT_QPA_PLATFORM=offscreen QT_PLUGIN_PATH="$W/plugins" LD_LIBRARY_PATH="$W/lib:$(dirname "$PDFIUM_HOST_LIB")" "$out/notebook-pdf-test"
