/**
 * 反應大賽 — 設定常數
 */

const CONFIGS = {
  test:   { groups: 1,  label: "1 組（測試）" },
  short:  { groups: 3,  label: "3 組" },
  normal: { groups: 5,  label: "5 組" },
  long:   { groups: 10, label: "10 組" },
};

const DEFAULT_PRESET = "normal";

/** 看牌（記住自己數字）的時間 */
const MEMORIZE_MS = 5_000;

/** 每一題的起始答題時間 */
const ROUND_MS = 4_500;

/** 每一題的最短答題時間（動態遞減下限） */
const MIN_ROUND_MS = 600;

/** 每道題遞減的毫秒數（依累計回合索引） */
const ROUND_DECREMENT_MS = 150;

/** 每組題目佇列中陷阱題上限比例（0~1） */
const TRAP_RATIO = 0.1;

/** 校準峰值折扣係數 */
const CALIBRATION_FACTOR = 0.6;

/** 校準後閾值最小/最大限制 */
const CALIBRATION_MIN = 8;
const CALIBRATION_MAX = 25;

/** 每題最多同時出現幾個目標數字（多目標同步出題） */
const MAX_TARGETS_PER_ROUND = 3;

/** 連續極速模式每題時間（毫秒） */
const RAPID_FIRE_MS = 1500;

/** 連續極速模式連續題數範圍 */
const RAPID_FIRE_MIN = 3;
const RAPID_FIRE_MAX = 5;

/**
 * 每組題目的最少回合數下限（不含極速補題）
 * 實際值 = max(MIN_ROUNDS_PER_GROUP, players.length)
 */
const MIN_ROUNDS_PER_GROUP = 5;

module.exports = {
  CONFIGS,
  DEFAULT_PRESET,
  MEMORIZE_MS,
  ROUND_MS,
  MIN_ROUND_MS,
  ROUND_DECREMENT_MS,
  TRAP_RATIO,
  CALIBRATION_FACTOR,
  CALIBRATION_MIN,
  CALIBRATION_MAX,
  MAX_TARGETS_PER_ROUND,
  RAPID_FIRE_MS,
  RAPID_FIRE_MIN,
  RAPID_FIRE_MAX,
  MIN_ROUNDS_PER_GROUP,
};
