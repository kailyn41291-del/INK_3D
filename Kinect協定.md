# Kinect v2 → 3D 場景 的資料格式

3D 場景是網頁，用 WebSocket 收骨架。Windows 那端（TouchDesigner 或小程式）當伺服器，每一格送一包 JSON。

## 開法

```
http://localhost:8810/?ws=ws://127.0.0.1:9980
```

- 沒加 `?ws=` 就用鍵盤滑鼠模擬
- 連不上時面板會顯示「模擬（Kinect 重新連線中）」，每 2 秒自動重連

## 每一格的 JSON

```json
{
  "bodies": [
    {
      "id": 72057594037931101,
      "handLeft": "open",
      "handRight": "closed",
      "joints": {
        "SpineBase": [0.02, -0.31, 2.48],
        "KneeLeft":  [-0.10, -0.76, 2.45]
      }
    }
  ]
}
```

- 座標用 Kinect 的 Camera Space（公尺）：x = 觀眾的右邊、y = 上、z = 離感應器多遠
- 關節名稱用 Kinect SDK 的 JointType：SpineBase、SpineMid、Neck、Head、ShoulderLeft、ElbowLeft、WristLeft、HandLeft、ShoulderRight、ElbowRight、WristRight、HandRight、HipLeft、KneeLeft、AnkleLeft、FootLeft、HipRight、KneeRight、AnkleRight、FootRight、SpineShoulder
- 每個關節可以是 `[x, y, z]` 或 `{"x":..,"y":..,"z":..}`
- `handLeft` / `handRight`：`open`、`closed`、`lasso`、`unknown`、`notTracked`
- 沒有人時送 `{"bodies": []}`
- 多人時場景會鎖定同一個 id；換人時挑站最中間、離感應器約 2.5 公尺的那位

## 用到的關節

| 功能 | 關節 |
|---|---|
| 原地踏步 | SpineBase、KneeLeft/Right、AnkleLeft/Right |
| 踩點 | SpineBase |
| 轉向 | ShoulderLeft、ShoulderRight |
| 手游標、寫字 | HandLeft/Right、ShoulderLeft/Right、SpineMid、handLeft/handRight |

送出端是 Windows 上的小程式 `kinect/KinectSender.exe`（C#，直接用 Kinect SDK 2.0），場景在 Mac mini 上用 `?ws=ws://筆電IP:9980` 連。設定方法見 `kinect/說明.md`。舊的 TouchDesigner 做法留在 `kinect/TouchDesigner備案/`。
