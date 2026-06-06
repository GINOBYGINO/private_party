/** 燙手山芋 — 設定常數 */

const DURATION_OPTIONS = [
  { seconds: 45, label: "45 秒" },
  { seconds: 60, label: "60 秒" },
  { seconds: 90, label: "90 秒" },
  { seconds: 120, label: "120 秒" },
];

const DEFAULT_DURATION_S = 60;
const DEFAULT_BOMB_COUNT = 5;
const MIN_BOMB_COUNT = 1;
const MAX_BOMB_COUNT = 50;

/** 空手每 0.5 秒加分 */
const SCORE_INTERVAL_MS = 500;
const SCORE_PER_INTERVAL = 10;

/** 計分迴圈間隔（毫秒） */
const SCORE_TICK_MS = 500;

/** 空手亂晃扣分 */
const PANIC_PENALTY = 50;
/** 空手懲罰冷卻（毫秒） */
const PANIC_COOLDOWN_MS = 2000;

/** 炸彈爆炸扣分 */
const EXPLOSION_PENALTY = 100;

/** 新炸彈初始引信（毫秒） */
const INITIAL_FUSE_MS = 8000;

/** 傳遞後補充時間基礎值 */
const PASS_ADD_BASE_MS = 3000;
/** 每傳遞一次，補充時間乘以此係數 */
const PASS_ADD_DECAY = 0.85;
const MIN_PASS_ADD_MS = 400;

/** 同一顆炸彈兩次傳遞間隔 */
const PASS_COOLDOWN_MS = 600;

/** 死神炸彈：剩餘時間低於此值時隱藏倒數 */
const FINAL_BOMB_HIDE_MS = 5000;

/** 最後一顆炸彈提前投放窗口（毫秒） */
const FINAL_BOMB_LEAD_MIN_MS = 10000;
const FINAL_BOMB_LEAD_MAX_MS = 16000;

/** 校準（與反應大賽相同） */
const CALIBRATION_FACTOR = 0.6;
const CALIBRATION_MIN = 8;
const CALIBRATION_MAX = 25;

const TUTORIAL_COUNTDOWN_START = 3;
const TUTORIAL_SHAKE_WINDOW_MS = 4000;
const TUTORIAL_TICK_MS = 1000;
const TUTORIAL_INTRO_DELAY_MS = 2500;

module.exports = {
  DURATION_OPTIONS,
  DEFAULT_DURATION_S,
  DEFAULT_BOMB_COUNT,
  MIN_BOMB_COUNT,
  MAX_BOMB_COUNT,
  SCORE_INTERVAL_MS,
  SCORE_PER_INTERVAL,
  SCORE_TICK_MS,
  PANIC_PENALTY,
  PANIC_COOLDOWN_MS,
  EXPLOSION_PENALTY,
  INITIAL_FUSE_MS,
  PASS_ADD_BASE_MS,
  PASS_ADD_DECAY,
  MIN_PASS_ADD_MS,
  PASS_COOLDOWN_MS,
  FINAL_BOMB_HIDE_MS,
  FINAL_BOMB_LEAD_MIN_MS,
  FINAL_BOMB_LEAD_MAX_MS,
  CALIBRATION_FACTOR,
  CALIBRATION_MIN,
  CALIBRATION_MAX,
  TUTORIAL_COUNTDOWN_START,
  TUTORIAL_SHAKE_WINDOW_MS,
  TUTORIAL_TICK_MS,
  TUTORIAL_INTRO_DELAY_MS,
};
