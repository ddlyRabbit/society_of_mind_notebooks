#!/usr/bin/env bash
# On a Mac server: a microphone that hears a meeting, over and over. Before the Simulator starts, which does not
# find a microphone that comes later. For a throwaway Mac only: it changes which sound devices the Mac uses.
set -euo pipefail
cd "$(dirname "$0")/.."
brew install espeak-ng ffmpeg blackhole-2ch switchaudio-osx > /dev/null 2>&1
bash tests/make-meeting-audio.sh /tmp/meeting.wav
sudo killall coreaudiod; sleep 3
SwitchAudioSource -t output -s 'BlackHole 2ch'; SwitchAudioSource -t input -s 'BlackHole 2ch'
nohup bash -c 'while true; do afplay /tmp/meeting.wav; done' > /dev/null 2>&1 &
sleep 3; ffmpeg -hide_banner -loglevel error -f avfoundation -i ':0' -t 4 -y /tmp/heard.wav
ffmpeg -hide_banner -i /tmp/heard.wav -af volumedetect -f null - 2>&1 | grep max_volume
