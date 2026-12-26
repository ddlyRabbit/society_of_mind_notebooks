#!/usr/bin/env bash
set -euo pipefail
cd "$RUNNER_TEMP"; python3 -m venv pv; pv/bin/pip -q install piper-tts
B=https://huggingface.co/rhasspy/piper-voices/resolve/v1.0.0/en
get(){ curl -sSfL --retry 3 -o "$1.onnx" "$B/$2.onnx"; curl -sSfL --retry 3 -o "$1.onnx.json" "$B/$2.onnx.json"; }
get A en_US/amy/medium/en_US-amy-medium; get B en_US/ryan/medium/en_US-ryan-medium; get C en_GB/alba/medium/en_GB-alba-medium
n=0; : > list.txt
while IFS='|' read -r v t; do n=$((n+1)); echo "$t" | pv/bin/piper -m "$v.onnx" -f "l$n.wav"
 ffmpeg -nostdin -loglevel error -y -i "l$n.wav" -af "apad=pad_dur=0.55" -ar 48000 -ac 1 "p$n.wav"; echo "file 'p$n.wav'" >> list.txt; done < "$1"
ffmpeg -nostdin -loglevel error -y -f concat -i list.txt -af "adelay=1200" -ar 48000 -ac 1 -c:a pcm_s16le talk.wav; ffprobe -v error -show_entries format=duration -of csv=p=0 talk.wav
