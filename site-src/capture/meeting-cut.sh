#!/bin/bash
# Cuts the raw meeting film: the meeting being added to the page, the recording, the long wait run by in five
# seconds, then the summary. A second version is framed for phones.
# meeting-cut.sh <raw.mp4> <record> <stop> <summary> <end> <out folder> [blank frame]
# The times are the marks in the capture log. It prints when each part starts.
set -e; I=$1; R=$2; S=$3; U=$4; T=$5; O=$6; B=${7:--1}; W=5; K=$(echo "($U-$S)/$W" | bc -l)
# The app can draw one empty frame while it makes room for the meeting; its number is left out here.
cut(){ ffmpeg -loglevel error -y -i "$I" -filter_complex "[0]select=not(eq(n\,$B)),fps=12,split=3[a][b][c];[a]trim=0:$S,setpts=PTS-STARTPTS,$2[A];[b]trim=$S:$U,setpts=(PTS-STARTPTS)/$K,fps=16,$2[B];[c]trim=$U:$T,setpts=PTS-STARTPTS,$2[C];[A][B][C]concat=n=3,fps=16,format=yuv420p" -an -c:v libx264 -preset slow -crf 21 -movflags +faststart "$O/$3"; }
cut "" "crop=1280:800:0:0,setsar=1" film-meeting.mp4
# On a phone: the page, over to the press of Add meeting on the right, then back to the words.
ffmpeg -loglevel error -y -i "$O/film-meeting.mp4" -vf "crop=640:800:'640*(clip((t-1.4)/0.6,0,1)-clip((t-3.2)/0.6,0,1))':0,scale=720:900:flags=lanczos,setsar=1" -an -c:v libx264 -preset slow -crf 22 -movflags +faststart "$O/film-meeting-tall.mp4"
echo "starts: 0 $R $S $(echo "$S+$W" | bc)"
