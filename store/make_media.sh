#!/bin/bash
# DVR-style substreams: H.264, 640x360, 15 fps, ~0.5 Mbps, keyframe every second, no B-frames (WebRTC can't use them)
cd "$(dirname "$0")"; mkdir -p media
for d in "$(cygpath "$LOCALAPPDATA")"/Microsoft/WinGet/Packages/Gyan.FFmpeg*/*/bin; do PATH="$d:$PATH"; done
command -v ffmpeg >/dev/null || { echo "ffmpeg not found"; exit 1; }
enc(){ ffmpeg -hide_banner -loglevel error -y -i "../test-media/$1.mp4" -an -threads 2 -vf "scale=640:360,setsar=1,fps=15" -c:v libx264 -preset medium -profile:v main -pix_fmt yuv420p -bf 0 -g 15 -keyint_min 15 -sc_threshold 0 -b:v 500k -maxrate 600k -bufsize 600k -movflags +faststart "media/$2.mp4"; }
enc person-bicycle-car-detection street & enc people-detection walkway & wait
enc store-aisle-detection store_aisle & enc worker-zone-detection worker_zone & wait
for f in media/*.mp4; do echo "$f $(ffprobe -v error -select_streams v:0 -show_entries stream=codec_name,profile,width,height,r_frame_rate,has_b_frames,bit_rate -of csv=p=0 "$f") $(ffprobe -v error -show_entries format=duration -of csv=p=0 "$f")s"; done
