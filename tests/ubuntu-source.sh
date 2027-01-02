#!/usr/bin/env bash
# Installs a stand-in Notebooks from a signed source, updates it, and checks that apt
# refuses a source or a package that somebody changed. Needs root, on Ubuntu.
# The key is made here and thrown away. The addresses are the site's own _redirects.
set -euo pipefail
here="$(cd "$(dirname "$0")/.." && pwd)" t="$(mktemp -d)" port=8931; chmod 755 "$t"
export GNUPGHOME="$t/gnupg" SOURCE_URL="http://127.0.0.1:$port/apt"; mkdir -m 700 "$GNUPGHOME"
list=/etc/apt/sources.list.d/notebooks.sources
if dpkg -s som-notebooks >/dev/null 2>&1 || [ -e "$list" ]; then echo 'Notebooks is already on this computer; this test would replace it'; exit 1; fi
trap 'kill $server 2>/dev/null || true; rm -f "$list"; apt-get purge -y som-notebooks >/dev/null 2>&1 || true; gpgconf --kill all; rm -rf "$t"; apt-get update >/dev/null 2>&1 || true' EXIT
pass(){ echo "pass $*"; }; die(){ echo "FAIL $*"; cat "$t/log" 2>/dev/null || true; exit 1; }
key(){ gpg --batch --quiet --passphrase '' --pinentry-mode loopback --quick-gen-key "$1" ed25519 sign never 2>/dev/null; gpg --batch --with-colons --list-keys "=$1" | awk -F: '$1=="fpr"{print $10; exit}'; }
package(){ local d="$t/make/$1" out="$t/repo/pool/${2:-notebooks-ubuntu-$1}"; mkdir -p "$d/DEBIAN" "$d/opt/notebooks-test" "$out"; echo "$1" > "$d/opt/notebooks-test/version"
  printf 'Package: som-notebooks\nVersion: %s\nArchitecture: amd64\nMaintainer: Test <test@example.com>\nDescription: Stand-in\n A second line.\n' "$1" > "$d/DEBIAN/control"; dpkg-deb --root-owner-group -b "$d" "$out/Notebooks-$1-ubuntu-amd64.deb" >/dev/null; }
build(){ rm -rf "$t/repo/assets"; bash "$here/scripts/ubuntu-source.sh" build "$t/repo" "$1"; rm -rf "$t/web/notebooks-apt"; cp -r "$t/repo/assets" "$t/web/notebooks-apt"; }
update(){ apt-get update -o Dir::Etc::sourcelist="$list" -o Dir::Etc::sourceparts=- -o APT::Get::List-Cleanup=0 -o APT::Update::Error-Mode=any > "$t/log" 2>&1; }
refused(){ if update; then die "$1 was accepted"; fi; grep -qE "$2" "$t/log" || die "$1: refused for another reason"; pass "$1 is refused"; }
forget(){ rm -f /var/lib/apt/lists/*127.0.0.1* /var/lib/apt/lists/partial/*127.0.0.1*; }

mkdir -p "$t/web"; ln -s "$t/repo/pool"/ "$t/pool"
node "$here/tests/ubuntu-source-server.cjs" "$here/site/_redirects" "$t/web" "$t/repo/pool" "$port" & server=$!
mine="$(key 'Test key')" other="$(key 'Other key')"
package 0.0.1; build "$mine"; for _ in $(seq 50); do curl -fso /dev/null "$SOURCE_URL/notebooks.sources" && break; sleep .1; done
wget -qO "$list" "$SOURCE_URL/notebooks.sources"
update || die 'first list'; apt-get install -y som-notebooks > "$t/log" 2>&1 || die install
[ "$(cat /opt/notebooks-test/version)" = 0.0.1 ] || die 'first version'; pass 'installed from the source'
package 0.0.2 notebooks-android-0.0.1; build "$mine"; update || die 'second list'
apt list --upgradable 2>/dev/null | grep -q '^som-notebooks/stable 0.0.2' || die 'the update is not offered'
# Only from our source: the computer's other updates come from servers that can be busy.
apt-get upgrade -y -o Dir::Etc::sourcelist="$list" -o Dir::Etc::sourceparts=- > "$t/log" 2>&1 || die upgrade; [ "$(cat /opt/notebooks-test/version)" = 0.0.2 ] || die 'second version'; pass 'updated with an ordinary upgrade'

cd "$t/web/notebooks-apt"; good="$t/good"; cp -r . "$good"; back(){ cp "$good"/* .; forget; }
forget; for f in Packages*; do sed -i 's/^Version: 0.0.2/Version: 0.0.9/' "$f"; done; refused 'A changed package list' 'Hash Sum|unexpected size'; back
sed -i 's/^Label: Notebooks/Label: Notebookz/' InRelease; refused 'A changed signed list' 'BADSIG|invalid|not signed'; back
cp ../../repo/Release InRelease; refused 'A list without a signature' 'not signed|NOSPLIT|InRelease|Clearsigned'; back
gpg --batch --yes --quiet --local-user "$other" --clearsign --output InRelease "$t/repo/Release"; refused 'A list signed by somebody else' 'NO_PUBKEY|not signed|Missing key'; back
update || die 'the good list again'
apt-get purge -y som-notebooks >/dev/null 2>&1; apt-get clean
deb="$t/repo/pool/notebooks-android-0.0.1/Notebooks-0.0.2-ubuntu-amd64.deb"; printf x | dd of="$deb" bs=1 seek=200 conv=notrunc status=none
if apt-get install -y som-notebooks > "$t/log" 2>&1; then die 'A changed package was installed'; fi; grep -q 'Hash Sum' "$t/log" || die 'changed package: refused for another reason'; pass 'A changed package is refused'
if bash "$here/scripts/ubuntu-source.sh" build <(:) "$mine" 2>/dev/null; then die 'an empty folder was signed'; fi
[ "$(printf '1.0.9 notebooks-ubuntu-1.0.9\n1.0.17 notebooks-android-1.0.13\n1.0.17 notebooks-ubuntu-1.0.17\n1.0.18 notebooks-android-1.0.14\n1.0.18 notebooks-1.0.19\n' | bash "$here/scripts/ubuntu-source.sh" newest | tr '\n' ' ')" = '1.0.18 notebooks-android-1.0.14 1.0.17 notebooks-ubuntu-1.0.17 1.0.9 notebooks-ubuntu-1.0.9 ' ] || die 'the newest three'; pass 'the newest three, each version once'
echo 'All passed'
