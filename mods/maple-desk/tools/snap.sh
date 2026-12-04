#!/bin/zsh
# 截 Claude 桌面版窗口：snap.sh <输出.png> [pane]
# pane：只保留右侧面板（窗口右 34%）
set -e
out=${1:-/tmp/claude-window.png}
dir=${0:A:h}
id=$("$dir/winid")
screencapture -x -o -l "$id" "$out"
if [[ "$2" == pane ]]; then
  w=$(sips -g pixelWidth "$out" | awk '/pixelWidth/{print $2}')
  h=$(sips -g pixelHeight "$out" | awk '/pixelHeight/{print $2}')
  pw=$(( w * 34 / 100 ))
  sips --cropOffset 0 $(( w - pw )) -c "$h" "$pw" "$out" >/dev/null
fi
echo "$out"
