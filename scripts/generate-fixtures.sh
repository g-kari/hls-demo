#!/usr/bin/env bash
set -euo pipefail
root=$(cd "$(dirname "$0")/.." && pwd)
cd "$root"
mkdir -p media
# Synthetic fixtures only. 12 seconds, 2-second segments; no downloaded media.
for i in 0 1; do
  size=160x90
  if [ "$i" = 1 ]; then size=320x180; fi
  ffmpeg -hide_banner -loglevel error -y -f lavfi -i "testsrc2=size=$size:rate=15" -t 12 \
    -c:v libx264 -profile:v baseline -level:v 3.0 -pix_fmt yuv420p -crf 29 -g 30 -sc_threshold 0 \
    -an -f hls -hls_time 2 -hls_playlist_type vod -hls_segment_type fmp4 \
    -hls_fmp4_init_filename "video-$i-init.mp4" -hls_segment_filename "media/video-$i-%d.m4s" "media/video-$i.m3u8"
done
for hz in 440 550 660; do
  ffmpeg -hide_banner -loglevel error -y -f lavfi -i "sine=frequency=$hz:sample_rate=48000" -t 12 \
    -af volume=0.25 -c:a aac -b:a 32k -f hls -hls_time 2 -hls_playlist_type vod -hls_segment_type fmp4 \
    -hls_fmp4_init_filename "audio-$hz-init.mp4" -hls_segment_filename "media/audio-$hz-%d.m4s" "media/audio-$hz.m3u8"
done
ffmpeg -hide_banner -loglevel error -y -f lavfi -i 'testsrc2=size=160x90:rate=15' \
  -f lavfi -i 'sine=frequency=440:sample_rate=48000' -t 1.5 -c:v libx264 -profile:v baseline \
  -pix_fmt yuv420p -c:a aac -b:a 32k -af 'volume=0.15,afade=t=in:d=0.1' -movflags +faststart media/probe.mp4
ffmpeg -hide_banner -loglevel error -y -f lavfi -i 'sine=frequency=440:sample_rate=48000' \
  -t 1.5 -af 'volume=0.15,afade=t=in:d=0.1' -c:a aac -b:a 32k -movflags +faststart media/probe.m4a
ffmpeg -hide_banner -loglevel error -y -f lavfi -i 'sine=frequency=440:sample_rate=48000' \
  -t 12 -af volume=0.10 -c:a aac -b:a 32k -movflags +faststart media/parallel-audio.m4a
