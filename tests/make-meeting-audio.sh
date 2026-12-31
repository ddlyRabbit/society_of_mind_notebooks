#!/usr/bin/env bash
# An invented meeting of an invented cafe, spoken by a computer voice.
set -euo pipefail
out="$1"; dir="$(mktemp -d)"
say(){ espeak-ng -v "$1" -s 145 -g 4 -w "$dir/$2.wav" "$3"; }
say en-us 1 "Good morning everyone. This is the weekly meeting of the Harbor cafe. We decided to open the second shop on the fourth of May."
say en-gb 2 "That is good news. Maya will call the bank about the loan by Friday."
say en-us 3 "Tom will send the new menu to the printer tomorrow."
say en-gb 4 "The oven is still broken. Nobody has found a repair company for the oven yet."
say en-us 5 "Should we close on Mondays during the winter? We have not decided that yet. We will talk about it next week. Thank you all."
for i in 1 2 3 4 5; do echo "file '$dir/$i.wav'"; done > "$dir/list.txt"
ffmpeg -v error -y -f concat -safe 0 -i "$dir/list.txt" -ar 16000 -ac 1 "$out"
# The same meeting for a moment in two languages, beside it: the menu, then a sentence in Hindi by a person, then the oven.
ffmpeg -v error -y -i "$dir/3.wav" -i "$(dirname "$0")/fixtures/hindi.ogg" -i "$dir/4.wav" -filter_complex '[0:a]aresample=16000,apad=pad_dur=0.6[a];[1:a]aresample=16000,apad=pad_dur=0.6[b];[2:a]aresample=16000[c];[a][b][c]concat=n=3:v=0:a=1' -ar 16000 -ac 1 "${out%.wav}-two-languages.wav"
ffprobe -v error -show_entries format=duration -of csv=p=0 "$out"
