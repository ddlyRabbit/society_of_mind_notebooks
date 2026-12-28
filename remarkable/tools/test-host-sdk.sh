#!/usr/bin/env bash
set -euo pipefail
# Run real host-native shared reducer, WINK, folder lock and PDFium tests.
# The host PDFium wheel is a test-only dependency, not a tablet runtime.
sdk=$(realpath "$1")
out=$(realpath -m "$2");mkdir -p "$out"
root=$(cd "$(dirname "$0")/.." && pwd)
host="$sdk/sysroots/x86_64-codexsdk-linux"
target=$(find "$sdk/sysroots" -mindepth 1 -maxdepth 1 -type d -name '*remarkable-linux*' -print -quit)
[[ -f "$target/usr/include/fpdfview.h" ]]
mkdir -p "$out/pdfium-headers"; cp "$target"/usr/include/fpdf*.h "$out/pdfium-headers/"
if [[ -z "${PDFIUM_HOST_LIB:-}" ]]; then
 python3 -m pip install --no-cache-dir --target "$out/pdfium" pypdfium2==4.30.0
 PDFIUM_HOST_LIB="$out/pdfium/pypdfium2_raw/libpdfium.so"
fi
PDFIUM_HOST_LIB=$(realpath "$PDFIUM_HOST_LIB")
lib="$host/lib:$host/usr/lib:$(dirname "$PDFIUM_HOST_LIB")"
loader="$host/lib/ld-linux-x86-64.so.2"
flags=(-std=c++17 -fPIC -I"$host/usr/include" -I"$host/usr/include/QtCore" -I"$host/usr/include/QtGui" -I"$host/usr/include/QtQml" -I"$host/usr/include/QtNetwork" -I"$out/pdfium-headers" -I"$root/src" -I"$out")
libs=(-L"$host/usr/lib" -lQt6Core -lQt6Qml -lQt6Gui -lQt6Network -lz "$PDFIUM_HOST_LIB" -Wl,--allow-shlib-undefined)
bash "$root/tools/bundle-reducers.sh" "$out/reducers_bundle.h"
"$host/usr/libexec/moc" "$root/src/workspace.h" -o "$out/moc_workspace.cpp"
"$host/usr/libexec/moc" "$root/src/reducer.h" -o "$out/moc_reducer.cpp"
"$host/usr/libexec/moc" "$root/src/drive.h" -o "$out/moc_drive.cpp"
mkdir -p "$out/core"
core=()
for name in workspace notestore wire reducer pdf pagepaint graphite penmodel notebookpdf; do
  obj="$out/core/$name.o";g++ "${flags[@]}" -c "$root/src/$name.cpp" -o "$obj";core+=("$obj")
done
for name in workspace reducer; do
  obj="$out/core/moc_$name.o";g++ "${flags[@]}" -c "$out/moc_$name.cpp" -o "$obj";core+=("$obj")
done
for test in wire reducers workspace notestore starters space pencil-lines pdf-test pen-test; do
  binary="$test-test";[[ "$test" == "pdf-test" ]] && binary=pdf-test
  [[ "$test" == "pen-test" ]] && binary=pen-test
  [[ "$test" == "reducers" ]] && binary=reducer-test
  g++ "${flags[@]}" "$root/tests/$test.cpp" "${core[@]}" "${libs[@]}" -o "$out/$binary"
done
# A made-up sign-in file, built in the way a release carries the real one.
mkdir -p "$out/drive-client"
CLIENT='{"installed":{"client_id":"1-bundled.apps.googleusercontent.com","client_secret":"made-up-secret-for-tests"}}' python3 "$root/tools/drive-client.py" "$out/drive-client/device-oauth.json"
printf '<RCC><qresource prefix="/drive"><file>device-oauth.json</file></qresource></RCC>' > "$out/drive-client/client.qrc"
"$host/usr/libexec/rcc" --no-compress --name som_drive "$out/drive-client/client.qrc" -o "$out/drive-client.cpp"
g++ -DSOM_DRIVE_TEST "${flags[@]}" "$out/drive-client.cpp" "$root/tests/drive-test.cpp" "$root/src/drive.cpp" "$root/src/drivesession.cpp" -lcrypto "$out/moc_drive.cpp" "${core[@]}" "${libs[@]}" -o "$out/drive-test"
python3 "$root/tools/drive-client.py" --inside "$out/drive-test" "$out/drive-client/device-oauth.json"
"$loader" --library-path "$lib" "$out/pen-test"
"$loader" --library-path "$lib" "$out/starters-test"
"$loader" --library-path "$lib" "$out/space-test"
node "$root/tests/pencil-lines.mjs" generate "$out/pencil-lines.json"
"$loader" --library-path "$lib" "$out/pencil-lines-test" "$out/pencil-lines.json" "$out/pencil-lines-native.json"
node "$root/tests/pencil-lines.mjs" verify "$out/pencil-lines-native.json"
node "$root/tests/notebook-file.mjs" generate "$out/web.som"
"$loader" --library-path "$lib" "$out/notestore-test" "$out/web.som" "$out/tablet.som"
node "$root/tests/notebook-file.mjs" verify "$out/tablet.som"
node "$root/tests/interoperability.mjs" generate "$out/shared.wink"
"$loader" --library-path "$lib" "$out/wire-test" "$out/shared.wink" "$out/roundtrip.wink"
node "$root/tests/interoperability.mjs" verify "$out/roundtrip.wink"
node "$root/tests/reducer-fixtures.mjs" generate "$out/reducer-fixtures.json"
"$loader" --library-path "$lib" "$out/reducer-test" "$out/reducer-fixtures.json" "$out/reducer-native.json"
node "$root/tests/reducer-fixtures.mjs" verify "$out/reducer-native.json"
python3 "$root/tests/pdf-fixture.py" "$out/original.pdf"
"$loader" --library-path "$lib" "$out/pdf-test" "$out/original.pdf"
node "$root/tests/companion.mjs" generate "$out/companion.som"
"$loader" --library-path "$lib" "$out/workspace-test" "$out/original.pdf" "$out/companion.som" "$out/returned.som"
node "$root/tests/companion.mjs" verify "$out/returned.som"

node "$root/tests/companion.mjs" large "$out/large.som"
"$loader" --library-path "$lib" "$out/drive-test" "$out/original.pdf" "$out/large.som"
