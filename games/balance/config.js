/** 平衡挑戰 — 設定常數 */

const DURATION_OPTIONS = [
  { seconds: 45, label: "45 秒" },
  { seconds: 60, label: "60 秒" },
  { seconds: 90, label: "90 秒" },
  { seconds: 120, label: "120 秒" },
];

const DEFAULT_DURATION_S = 90;

/** 模擬 tick（毫秒） */
const TICK_MS = 50;

/** 傾斜輸入過期（毫秒） */
const TILT_STALE_MS = 300;

/** 玩家 tilt 對應最大傾角（度），客戶端應一致 */
const MAX_TILT_DEG = 25;

const ACCEL = 2.8;
const FRICTION = 0.88;
const MAX_SPEED = 0.55;

const ZONE_INITIAL_R = 0.92;
const ZONE_MIN_R = 0.18;
const SHRINK_PER_SEC = 0.012;
const ZONE_DRIFT_RANGE = 0.35;
const DRIFT_SPEED = 0.35;

const PLAYER_RADIUS = 0.04;
const COLLISION_RESTITUTION = 0.65;

const MAP_BOUND = 1.25;

const TUTORIAL_COUNTDOWN_START = 3;
const TUTORIAL_LEVEL_WINDOW_MS = 45000;
const TUTORIAL_TICK_MS = 1000;

/** 校準：手持穩定判定（保留供日後調參，邏輯在玩家端 orientation） */
const FLAT_MAX_DEG = 18;

/** 開局倒數（秒）：讓玩家有時間拿起手機 */
const PLAY_COUNTDOWN_START = 3;
const PLAY_COUNTDOWN_TICK_MS = 1000;

/** 倒數結束後額外保護（毫秒）：仍不計 tilt / 不淘汰 */
const PLAY_GRACE_MS = 2000;

module.exports = {
  DURATION_OPTIONS,
  DEFAULT_DURATION_S,
  TICK_MS,
  TILT_STALE_MS,
  MAX_TILT_DEG,
  ACCEL,
  FRICTION,
  MAX_SPEED,
  ZONE_INITIAL_R,
  ZONE_MIN_R,
  SHRINK_PER_SEC,
  ZONE_DRIFT_RANGE,
  DRIFT_SPEED,
  PLAYER_RADIUS,
  COLLISION_RESTITUTION,
  MAP_BOUND,
  TUTORIAL_COUNTDOWN_START,
  TUTORIAL_LEVEL_WINDOW_MS,
  TUTORIAL_TICK_MS,
  FLAT_MAX_DEG,
  PLAY_COUNTDOWN_START,
  PLAY_COUNTDOWN_TICK_MS,
  PLAY_GRACE_MS,
};
