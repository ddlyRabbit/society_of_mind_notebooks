#!/usr/bin/env bash
# The runner has no desktop fonts. Use the one the real device would use.
mkdir -p ~/.config/fontconfig
f="$1"; { echo '<?xml version="1.0"?><!DOCTYPE fontconfig SYSTEM "fonts.dtd"><fontconfig>'; for n in system-ui sans-serif 'Segoe UI'; do echo "<match target=\"pattern\"><test name=\"family\"><string>$n</string></test><edit name=\"family\" mode=\"prepend\" binding=\"strong\"><string>$f</string></edit></match>"; done; echo '</fontconfig>'; } > ~/.config/fontconfig/fonts.conf
fc-cache -f; fc-match system-ui
