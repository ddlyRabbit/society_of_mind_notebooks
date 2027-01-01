#!/bin/sh
# Builds the OneNote reader and puts it where the app loads it from.
# The same source gives the same file with the toolchain in rust-toolchain.toml.
set -eu
cd "$(dirname "$0")"
here=$(pwd)
export RUSTFLAGS="--remap-path-prefix=$here=onenote --remap-path-prefix=${CARGO_HOME:-$HOME/.cargo}=cargo"
cargo build --release --locked --target wasm32-unknown-unknown --target-dir "${CARGO_TARGET_DIR:-$here/target}"
mkdir -p ../../web/vendor/onenote
cp "${CARGO_TARGET_DIR:-$here/target}/wasm32-unknown-unknown/release/som_onenote_reader.wasm" ../../web/vendor/onenote/onenote-reader.wasm
