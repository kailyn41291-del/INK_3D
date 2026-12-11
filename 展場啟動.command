#!/bin/bash
# 書法3D展　展場用（Mac mini 接電視）
# 開本機伺服器 + Chrome 全螢幕，骨架從 Windows 筆電的 KinectSender 收。
# 第一次用：打開「終端機」輸入  chmod +x 拖這個檔進來  按 Enter，之後雙擊就好。
# 關掉：全螢幕畫面按 Cmd+Q，再關這個終端機視窗。

# ↓↓ Windows 筆電的 IP（KinectSender 視窗一開就會顯示 ws://這個IP:9980）
KINECT_IP="192.168.1.136"
KINECT_PORT=9980
PORT=8810

cd "$(dirname "$0")" || exit 1
URL="http://127.0.0.1:$PORT/?ws=ws://$KINECT_IP:$KINECT_PORT"

echo "── 書法3D展 ──"
if curl -s -m 2 "http://$KINECT_IP:$KINECT_PORT/" >/dev/null; then
  echo "✓ 連得到 Windows 筆電的 Kinect 送出端（$KINECT_IP:$KINECT_PORT）"
else
  echo "⚠ 連不到 $KINECT_IP:$KINECT_PORT"
  echo "  檢查：筆電的 KinectSender 有開嗎？兩台在同一個網路嗎？IP 有沒有變（改這個檔最上面的 KINECT_IP）？"
  echo "  場景還是會開，連上之前用鍵盤滑鼠模擬，連上後自動切換。"
fi

SERVER=""
if ! curl -s -m 1 -o /dev/null "http://127.0.0.1:$PORT/"; then
  python3 serve.py "$PORT" --no-open &
  SERVER=$!
  sleep 2
fi

if [ -d "/Applications/Google Chrome.app" ]; then
  open -na "Google Chrome" --args --kiosk --no-first-run --autoplay-policy=no-user-gesture-required \
    --user-data-dir="$HOME/Library/Application Support/書法3D展瀏覽器" "$URL"
else
  open -a Safari "$URL"
  echo "沒有 Chrome，用 Safari 開了：按 Ctrl+Cmd+F 全螢幕"
fi

if [ -n "$SERVER" ]; then
  echo "伺服器執行中：這個視窗不要關（關了場景就斷）。"
  wait "$SERVER"
fi
