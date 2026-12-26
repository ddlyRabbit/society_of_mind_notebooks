#!/bin/bash
# Cuts the raw meeting film: close on the recorder, the long wait run by in six seconds, then the
# summary and the transcript. A second version is framed for phones. meeting-cut.sh <raw.mp4> <first second> <stop> <summary> <transcript> <out folder>
# The last three times are the marks in the capture log. It prints when each part starts.
set -e; I=$1; A=$2; S=$3; U=$4; T=$5; O=$6; W=6; K=$(echo "($U-$S)/$W" | bc -l)
cut(){ ffmpeg -loglevel error -y -i "$I" -filter_complex "[0]split=4[a][b][c][d];[a]trim=$A:$S,setpts=PTS-STARTPTS,crop=$2,$1[A];[b]trim=$S:$U,setpts=(PTS-STARTPTS)/$K,fps=20,crop=$3,$1[B];[c]trim=$U:$T,setpts=PTS-STARTPTS,crop=$4,$1[C];[d]trim=$T,setpts=PTS-STARTPTS,crop=$5,$1[D];[A][B][C][D]concat=n=4,fps=20,format=yuv420p" -an -c:v libx264 -preset slow -crf 21 -movflags +faststart "$O/$6"; }
cut "scale=1280:800:flags=lanczos,setsar=1" 832:520:48:45 1210:756:22:44 1210:756:22:44 1210:756:22:44 film-meeting.mp4
# On a phone the picture follows what is happening, and reads along the transcript.
cut "scale=720:978:flags=lanczos,pad=720:1040:0:0:0xFEFDF6,setsar=1" 556:756:64:44 "556:756:'64+568*clip((t-3)/0.8,0,1)':44" 556:756:64:44 "556:756:'64+568*clip((t-0.6)/2.4,0,1)':44" film-meeting-tall.mp4
echo "starts: 0 $(echo "$S-$A" | bc) $(echo "$S-$A+$W" | bc) $(echo "$S-$A+$W+$T-$U" | bc)"
