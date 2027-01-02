#!/usr/bin/env bash
# The signed source that Ubuntu installs and updates Notebooks from.
#   ubuntu-source.sh fetch  <dir>        the packages of the newest public releases, into <dir>/pool
#   ubuntu-source.sh build  <dir> <key>  a signed list of what is in <dir>/pool, into <dir>/assets
#   ubuntu-source.sh upload <dir>        that list onto the release named notebooks-apt
# The packages stay on their releases: the one of all apps (scripts/one-release.py), or Ubuntu's own earlier ones. The site sends apt to both (site-src/build.mjs).
set -euo pipefail
repo="${GITHUB_REPOSITORY:-ddlyRabbit/society_of_mind_notebooks}" channel=notebooks-apt package=som-notebooks
url="${SOURCE_URL:-https://notebooks.societyofmind.co/apt}" what="$1" dir="$(realpath -m "${2:-.}")"
fail(){ echo "::error::$*" >&2; exit 1; }
fingerprint(){ gpg --batch --quiet --with-colons --show-keys "$1" | awk -F: '$1=="fpr"{print $10; exit}'; }
sums(){ sha256sum "$1" | cut -d' ' -f1; }

newest(){ sort -k1,1Vr -k2,2r | awk '!seen[$1]++' | head -3; }

fetch(){
  mkdir -p "$dir/pool"
  # "version tag" of every public package. Where a version is on two releases, Ubuntu's own comes first.
  gh api "repos/$repo/releases?per_page=100" --jq '.[] | select(.draft or .prerelease | not) | .tag_name as $tag | select($tag | test("^notebooks-((ubuntu|android)-)?[0-9]+[.][0-9]+[.][0-9]+$")) | .assets[].name | capture("^Notebooks-(?<v>[0-9]+[.][0-9]+[.][0-9]+)-ubuntu-amd64[.]deb$") | "\(.v) \($tag)"' | newest > "$dir/tags"
  [ -s "$dir/tags" ] || fail 'No public Ubuntu release found'
  while read -r version tag; do
    gh release download "$tag" --repo "$repo" --dir "$dir/pool/$tag" --pattern "Notebooks-$version-ubuntu-amd64.deb" --pattern SHA256SUMS
    (cd "$dir/pool/$tag" && grep -E "^[0-9a-f]{64} [ *]Notebooks-$version-ubuntu-amd64[.]deb\$" SHA256SUMS | sha256sum -c - && rm SHA256SUMS)
  done < "$dir/tags"
}

build(){
  local key="$1" out="$dir/assets" list hash deb tag version
  mkdir -p "$out"; list="$out/Packages"; : > "$list"
  for deb in "$dir"/pool/*/*.deb; do
    tag="$(basename "$(dirname "$deb")")" version="$(dpkg-deb -f "$deb" Version)"
    [ "$(dpkg-deb -f "$deb" Package)" = "$package" ] && [ "$(dpkg-deb -f "$deb" Architecture)" = amd64 ] && [ "$(basename "$deb")" = "Notebooks-$version-ubuntu-amd64.deb" ] && grep -qE '^notebooks-((ubuntu|android)-)?[0-9]+[.][0-9]+[.][0-9]+$' <<< "$tag" || fail "$deb is not the package its release says"
    dpkg-deb -f "$deb" | sed '/^$/d' >> "$list"
    printf 'Filename: pool/%s/%s\nSize: %s\nSHA256: %s\n\n' "$tag" "$(basename "$deb")" "$(stat -c %s "$deb")" "$(sums "$deb")" >> "$list"
  done
  # apt asks for the list by its own checksum, so an update never meets half of one.
  hash="$(sums "$list")"; cp "$list" "$out/Packages-$hash"
  cat > "$dir/Release" <<END
Origin: Society of Mind
Label: Notebooks
Suite: stable
Codename: stable
Date: $(LC_ALL=C date -Ru)
Architectures: amd64
Components: main
Description: Notebooks for Ubuntu
Acquire-By-Hash: yes
SHA256:
 $hash $(stat -c %s "$list") main/binary-amd64/Packages
END
  gpg --batch --yes --quiet --local-user "$key!" --digest-algo SHA512 --clearsign --output "$out/InRelease" "$dir/Release"
  gpg --batch --quiet --armor --export "$key" > "$out/notebooks.asc"
  # One file for the person's computer: the address, and the one key it may be signed with.
  { printf 'Types: deb\nURIs: %s\nSuites: stable\nComponents: main\nArchitectures: amd64\nSigned-By:\n' "$url"; sed 's/^$/./; s/^/ /' "$out/notebooks.asc"; } > "$out/notebooks.sources"
  gpg --batch --yes --quiet --dearmor --output "$dir/public.gpg" "$out/notebooks.asc"
  gpgv --quiet --keyring "$dir/public.gpg" "$out/InRelease"
}

upload(){
  local out="$dir/assets" id old new
  if gh release view "$channel" --repo "$repo" >/dev/null 2>&1; then
    # A changed key would stop every computer that already has the old one.
    if gh release download "$channel" --repo "$repo" --pattern notebooks.asc --output "$dir/current.asc" --clobber 2>/dev/null; then
      [ "$(fingerprint "$dir/current.asc")" = "$(fingerprint "$out/notebooks.asc")" ] || fail 'This is not the key people already have. Nothing was changed.'
    fi
  else
    gh release create "$channel" --repo "$repo" --prerelease --latest=false --title 'Notebooks for Ubuntu: update list' --notes 'Ubuntu reads this to install and update Notebooks. To install, see https://notebooks.societyofmind.co/download'
  fi
  gh release upload "$channel" --repo "$repo" --clobber "$out"/Packages "$out"/Packages-* "$out/notebooks.asc" "$out/notebooks.sources"
  # The signed list last, and swapped by name, so it is missing for a moment at most.
  id="$(gh api "repos/$repo/releases/tags/$channel" --jq .id)"
  asset(){ gh api "repos/$repo/releases/$id/assets?per_page=100" --jq ".[] | select(.name==\"$1\") | .id"; }
  new="$(asset InRelease.new)"; [ -z "$new" ] || gh api -X DELETE "repos/$repo/releases/assets/$new"
  cp "$out/InRelease" "$dir/InRelease.new"; gh release upload "$channel" --repo "$repo" "$dir/InRelease.new"
  old="$(asset InRelease)"; new="$(asset InRelease.new)"; [ -n "$new" ] || fail 'The signed list did not arrive'
  [ -z "$old" ] || gh api -X DELETE "repos/$repo/releases/assets/$old"
  gh api -X PATCH "repos/$repo/releases/assets/$new" -f name=InRelease --jq .name
}

case "$what" in fetch) fetch;; build) build "${3:?Which key?}";; upload) upload;; newest) newest;; *) fail "What is $what?";; esac
