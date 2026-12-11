// 手感參數（現場用 Kinect 測試時主要調這裡）
export const CFG = {
  // 原地踏步
  stepUp: 0.07,        // 膝蓋＋腳踝平均抬高超過幾公尺算抬腳
  stepDown: 0.035,     // 放回低於幾公尺才能算下一步
  stepsToStart: 2,     // 連續幾步才開始走（避免晃一下就前進）
  stepTimeout: 0.9,    // 幾秒沒踏下一步就停
  metersPerStep: 0.75, // 每秒一步 ≈ 走幾公尺
  minSpeed: 0.6,
  maxSpeed: 1.8,
  baseDown: 8,         // 基準線往下跟的速度
  baseUp: 0.15,        // 基準線往上飄的速度

  // 踩點
  zoneRadius: 0.3,     // 圓圈半徑（公尺），跨出去才算
  zoneForward: 1.3,
  zoneBack: 0.6,

  // 加減速
  goEase: 3,
  stopEase: 5,

  // 轉肩膀
  turnDead: 10,        // 度，轉不到這麼多不算
  turnFull: 25,        // 再多轉幾度到最快
  turnMax: 75,         // 每秒最多轉幾度

  // 手
  handForward: 0.22,   // 手比身體前面多少公尺才算舉手
  cursorEase: 22,
  fistOnFrames: 3,
  fistOffFrames: 4,

  // 鏡頭
  eyeHeight: 1.6,
  playerRadius: 0.3,
};
