/**
 * 反應大賽 — 題目生成
 *
 * 題型清單：
 *   equation       加減算式（原有）
 *   complexEquation 乘法或三步加減算式（新）
 *   wordProblem    文字條件描述（新）
 *   numeralConvert 中文或羅馬數字轉換（新）
 *   noise          干擾數字矩陣（原有，擴充）
 *   sizeMismatch   大小混淆：目標縮小、干擾放大（新）
 *   colorTrap      顏色陷阱：只有特定顏色括號才是目標（新）
 *   dynamic        動態閃爍：前端每 300ms 洗牌一次（新）
 *   reverseLogic   反向邏輯：除目標外其他人舉手（新）
 *   trap           陷阱題（原有）
 *
 * 連續極速模式（rapidFire）在 generateRoundQueue 的佇列尾端插入
 * 一段含 durationOverride: 1500 的短時題組。
 */
const {
  TRAP_RATIO,
  MAX_TARGETS_PER_ROUND,
  RAPID_FIRE_MS,
  RAPID_FIRE_MIN,
  RAPID_FIRE_MAX,
  MIN_ROUNDS_PER_GROUP,
} = require("./config");

const NOISE_COLORS = ["#64748b", "#7c3aed", "#1d4ed8", "#9f1239", "#065f46", "#92400e"];
const NOISE_COUNT = 16;

// ── 洗牌 ─────────────────────────────────────────────────────────────────────

function shuffle(arr) {
  for (let i = arr.length - 1; i > 0; i--) {
    const j = Math.floor(Math.random() * (i + 1));
    [arr[i], arr[j]] = [arr[j], arr[i]];
  }
  return arr;
}

// ── 工具：建立干擾數字池 ──────────────────────────────────────────────────────

function buildDistractorPool(excludeSet, minSize) {
  const pool = [];
  for (let i = 1; i <= 99; i++) {
    if (!excludeSet.has(i)) pool.push(i);
    if (pool.length >= minSize * 3) break;
  }
  shuffle(pool);
  return pool;
}

// ── 1. 簡單算式題（單目標）───────────────────────────────────────────────────

function buildEquation(answer) {
  const style = Math.random() < 0.5 ? "add" : "sub";
  let display;
  if (style === "add") {
    const a = Math.floor(Math.random() * Math.min(answer, 50));
    const b = answer - a;
    display = `${a} + ${b} = ?`;
  } else {
    const maxB = Math.min(answer, 99 - answer);
    const b = maxB > 0 ? Math.floor(Math.random() * maxB) + 1 : 0;
    const a = answer + b;
    if (a > 99 || b === 0) {
      const fa = Math.floor(Math.random() * Math.min(answer, 50));
      display = `${fa} + ${answer - fa} = ?`;
    } else {
      display = `${a} - ${b} = ?`;
    }
  }
  return { type: "equation", display, targetNumbers: [answer] };
}

// ── 2. 複雜算式題（乘法或三步）──────────────────────────────────────────────

function buildComplexEquation(answer) {
  // 嘗試找兩個因數
  const factors = [];
  for (let i = 2; i <= Math.min(answer, 12); i++) {
    if (answer % i === 0 && answer / i <= 12) {
      factors.push([i, answer / i]);
    }
  }

  const useMultiply = factors.length > 0 && Math.random() < 0.5;

  if (useMultiply) {
    const [a, b] = factors[Math.floor(Math.random() * factors.length)];
    return { type: "complexEquation", display: `${a} × ${b} = ?`, targetNumbers: [answer] };
  }

  // 三步加減：a + b - c = ? 或 a - b + c = ?
  const c = Math.floor(Math.random() * Math.min(answer, 15)) + 1;
  const style = Math.random() < 0.5 ? "add-sub" : "sub-add";
  let display;

  if (style === "add-sub") {
    // answer = a + b - c  →  a = answer - b + c
    const b = Math.floor(Math.random() * 20) + 1;
    const a = answer - b + c;
    if (a < 1 || a > 99) return buildEquation(answer);
    display = `${a} + ${b} - ${c} = ?`;
  } else {
    // answer = a - b + c  →  a = answer + b - c
    const b = Math.floor(Math.random() * 20) + 1;
    const a = answer + b - c;
    if (a < 1 || a > 99) return buildEquation(answer);
    display = `${a} - ${b} + ${c} = ?`;
  }

  return { type: "complexEquation", display, targetNumbers: [answer] };
}

// ── 3. 文字條件描述題 ─────────────────────────────────────────────────────────

function buildWordProblem(answer) {
  const tens = Math.floor(answer / 10);
  const ones = answer % 10;
  const templates = [];

  templates.push(`比 ${answer - 1} 大 1 的數字`);
  templates.push(`比 ${answer + 1} 小 1 的數字`);

  if (tens > 0 && ones > 0) {
    templates.push(`十位數是 ${tens}，個位數是 ${ones}`);
    templates.push(`${tens * 10} 加上 ${ones}`);
  } else if (tens > 0 && ones === 0) {
    templates.push(`${tens} 的 10 倍`);
    templates.push(`${tens * 10} 加上零`);
  } else {
    templates.push(`個位數是 ${ones}，十位數是 0`);
  }

  if (answer > 2) {
    const half = answer / 2;
    if (Number.isInteger(half)) {
      templates.push(`${half} 的兩倍`);
    }
  }

  const desc = templates[Math.floor(Math.random() * templates.length)];
  return { type: "wordProblem", display: desc, targetNumbers: [answer] };
}

// ── 4. 數字轉換題（中文 / 羅馬）─────────────────────────────────────────────

const CN_UNITS = ["", "十", "百"];
const CN_DIGITS = ["零", "一", "二", "三", "四", "五", "六", "七", "八", "九"];

function toChinese(n) {
  if (n < 10) return CN_DIGITS[n];
  if (n < 20) return (n === 10 ? "十" : "十" + CN_DIGITS[n % 10]);
  const tens = Math.floor(n / 10);
  const ones = n % 10;
  return CN_DIGITS[tens] + "十" + (ones > 0 ? CN_DIGITS[ones] : "");
}

const ROMAN_VALS = [
  [50, "L"], [40, "XL"], [10, "X"], [9, "IX"],
  [5, "V"], [4, "IV"], [1, "I"],
];

function toRoman(n) {
  let result = "";
  for (const [val, sym] of ROMAN_VALS) {
    while (n >= val) { result += sym; n -= val; }
  }
  return result;
}

function buildNumeralConversion(answer) {
  const useRoman = Math.random() < 0.5;
  if (useRoman) {
    return {
      type: "numeralConvert",
      display: toRoman(answer),
      hint: "羅馬數字",
      targetNumbers: [answer],
    };
  }
  return {
    type: "numeralConvert",
    display: toChinese(answer),
    hint: "中文數字",
    targetNumbers: [answer],
  };
}

// ── 5. 干擾數字題（支援多目標，base）────────────────────────────────────────

function buildNoise(targets, usedNumbers, overrideType) {
  const targetSet = new Set(targets);
  const positions = shuffle([...Array(NOISE_COUNT).keys()]);
  const targetPositions = positions.slice(0, targets.length);
  const targetPosSet = new Set(targetPositions);

  const pool = [...new Set(usedNumbers.filter((n) => !targetSet.has(n)))];
  while (pool.length < NOISE_COUNT) {
    const r = Math.floor(Math.random() * 30) + 1;
    if (!pool.includes(r)) pool.push(r);
  }
  shuffle(pool);

  const tokens = [];
  let distractorIdx = 0;
  for (let i = 0; i < NOISE_COUNT; i++) {
    if (targetPosSet.has(i)) {
      const tNum = targets[targetPositions.indexOf(i)];
      tokens.push({ text: `( ${tNum} )`, color: "#4ade80", highlight: true });
    } else {
      const n = pool[distractorIdx % pool.length];
      distractorIdx++;
      const color = NOISE_COLORS[Math.floor(Math.random() * NOISE_COLORS.length)];
      tokens.push({ text: String(n), color, highlight: false });
    }
  }

  return {
    type: overrideType || "noise",
    tokens,
    targetNumbers: [...targets],
  };
}

// ── 6. 大小混淆題 ────────────────────────────────────────────────────────────
// 目標數字以極小字體顯示（含括號），干擾數字以極大字體顯示

function buildSizeMismatch(targets, usedNumbers) {
  const base = buildNoise(targets, usedNumbers);
  return {
    ...base,
    type: "sizeMismatch",
    hint: "找出被放得很小的目標！",
  };
}

// ── 7. 顏色陷阱題 ────────────────────────────────────────────────────────────
// 規則：只有「紅色」括號內的數字才需舉手；其他顏色的括號是陷阱

const COLOR_TRAP_PAIRS = [
  { name: "紅色", bracket: "#f87171", distract: "#4ade80" },
  { name: "藍色", bracket: "#60a5fa", distract: "#fb923c" },
  { name: "黃色", bracket: "#facc15", distract: "#a78bfa" },
];

function buildColorTrap(realTargets, usedNumbers) {
  const pair = COLOR_TRAP_PAIRS[Math.floor(Math.random() * COLOR_TRAP_PAIRS.length)];
  const realSet = new Set(realTargets);

  // 挑出不屬於真實目標的假目標（放入干擾括號）
  const fakePool = usedNumbers.filter((n) => !realSet.has(n));
  shuffle(fakePool);
  const fakeTargets = fakePool.slice(0, Math.min(realTargets.length + 1, 3));

  const allBracketNums = [...realTargets, ...fakeTargets];
  shuffle(allBracketNums);

  const positions = shuffle([...Array(NOISE_COUNT).keys()]);
  const bracketPositions = positions.slice(0, allBracketNums.length);
  const bracketPosSet = new Set(bracketPositions);

  const distractPool = [...new Set(usedNumbers.filter((n) => !new Set(allBracketNums).has(n)))];
  while (distractPool.length < NOISE_COUNT) {
    const r = Math.floor(Math.random() * 30) + 1;
    if (!distractPool.includes(r)) distractPool.push(r);
  }
  shuffle(distractPool);

  const tokens = [];
  let di = 0;
  for (let i = 0; i < NOISE_COUNT; i++) {
    if (bracketPosSet.has(i)) {
      const num = allBracketNums[bracketPositions.indexOf(i)];
      const isReal = realSet.has(num);
      tokens.push({
        text: `( ${num} )`,
        color: isReal ? pair.bracket : pair.distract,
        highlight: isReal,
        isBracket: true,
      });
    } else {
      const n = distractPool[di % distractPool.length];
      di++;
      const color = NOISE_COLORS[Math.floor(Math.random() * NOISE_COLORS.length)];
      tokens.push({ text: String(n), color, highlight: false });
    }
  }

  return {
    type: "colorTrap",
    tokens,
    targetNumbers: [...realTargets],
    colorTrapTargetNumbers: [...realTargets],
    hint: `只對【${pair.name}】括號內的數字舉手！`,
    trapColor: pair.name,
  };
}

// ── 8. 動態閃爍題 ────────────────────────────────────────────────────────────
// 基底使用 noise，加上 dynamic 旗標讓前端每 300ms 重洗一次

function buildDynamic(targets, usedNumbers) {
  const base = buildNoise(targets, usedNumbers);
  return {
    ...base,
    type: "dynamic",
    hint: "數字會跑動，注意！",
  };
}

// ── 9. 反向邏輯題 ────────────────────────────────────────────────────────────

function buildReverseLogic(excludedTargets, usedNumbers) {
  const base = buildNoise(excludedTargets, usedNumbers);
  // targetNumbers 儲存「被排除的人（不用舉手的人）」，reverseLogic 旗標告知後端反轉
  return {
    ...base,
    type: "reverseLogic",
    reverseLogic: true,
    hint: `數字 ${excludedTargets.join("、")} 的玩家不用舉，其他人都舉手！`,
    targetNumbers: [...excludedTargets],
  };
}

// ── 10. 海量數字題（幾乎所有人都舉，只有少數例外）────────────────────────────

/**
 * @param {Array<{assignedNumber: number}>} players 完整玩家陣列
 * @param {number[]} usedNumbers 所有玩家數字
 */
function buildMassRaise(players, usedNumbers) {
  if (players.length < 3) return buildNoise([players[0].assignedNumber], usedNumbers);

  const shuffled = shuffle([...players]);
  // 1~2 人豁免（例外不舉）
  const safeCount = players.length >= 6 ? 2 : 1;
  const safePlayers = shuffled.slice(0, safeCount);
  const targetPlayers = shuffled.slice(safeCount);

  const safeSet = new Set(safePlayers.map((p) => p.assignedNumber));
  const targetNums = [...new Set(targetPlayers.map((p) => p.assignedNumber))];

  // 以更大的格子（最少 20 格）展示海量數字
  const totalSlots = Math.max(20, targetNums.length + 10);
  const positions = shuffle([...Array(totalSlots).keys()]);
  const targetPositions = positions.slice(0, targetNums.length);
  const targetPosSet = new Set(targetPositions);

  // 干擾數字池（不含任何玩家數字，保持混淆）
  const distractPool = [];
  for (let i = 1; i <= 99; i++) {
    if (!new Set(usedNumbers).has(i)) distractPool.push(i);
    if (distractPool.length >= totalSlots * 2) break;
  }
  shuffle(distractPool);

  const tokens = [];
  let di = 0;
  for (let i = 0; i < totalSlots; i++) {
    if (targetPosSet.has(i)) {
      const num = targetNums[targetPositions.indexOf(i)];
      tokens.push({ text: `( ${num} )`, color: "#4ade80", highlight: true });
    } else {
      const n = distractPool[di % distractPool.length];
      di++;
      const color = NOISE_COLORS[Math.floor(Math.random() * NOISE_COLORS.length)];
      tokens.push({ text: String(n), color, highlight: false });
    }
  }

  return {
    type: "massRaise",
    tokens,
    targetNumbers: targetNums,
    safeNumbers: safePlayers.map((p) => p.assignedNumber),
    hint: `看到自己的數字就舉手！只有少數人不用舉！`,
    totalSlots,
  };
}

// ── 陷阱題 ───────────────────────────────────────────────────────────────────

function buildTrap(usedNumbers) {
  const candidates = [];
  for (let i = 51; i <= 99; i++) {
    if (!usedNumbers.includes(i)) candidates.push(i);
  }
  const trapNum = candidates.length > 0
    ? candidates[Math.floor(Math.random() * candidates.length)]
    : 99;

  const style = Math.random() < 0.5 ? "equation" : "noise";
  if (style === "equation") {
    const q = buildEquation(trapNum);
    return { ...q, type: "trap", targetNumbers: [] };
  } else {
    return buildNoise([trapNum], usedNumbers, "trap");
  }
}

// ── 單目標題型隨機選擇 ───────────────────────────────────────────────────────

const SINGLE_TARGET_BUILDERS = [
  buildEquation,
  buildEquation,          // 權重加倍（最常見）
  buildComplexEquation,
  buildWordProblem,
  buildNumeralConversion,
];

function buildSingleTarget(answer, usedNumbers) {
  const builder = SINGLE_TARGET_BUILDERS[Math.floor(Math.random() * SINGLE_TARGET_BUILDERS.length)];
  return builder(answer, usedNumbers);
}

// ── 多目標題型隨機選擇 ───────────────────────────────────────────────────────

function buildMultiTarget(targets, usedNumbers) {
  const r = Math.random();
  if (r < 0.35) return buildNoise(targets, usedNumbers);
  if (r < 0.55) return buildSizeMismatch(targets, usedNumbers);
  if (r < 0.70) return buildColorTrap(targets, usedNumbers);
  if (r < 0.85) return buildDynamic(targets, usedNumbers);
  return buildReverseLogic(targets, usedNumbers);
}

// ── 連續極速出題組插入 ───────────────────────────────────────────────────────

function buildRapidFireBurst(usedNumbers) {
  const count = RAPID_FIRE_MIN + Math.floor(Math.random() * (RAPID_FIRE_MAX - RAPID_FIRE_MIN + 1));
  const burst = [];
  for (let i = 0; i < count; i++) {
    // 隨機選一個 usedNumber 作為目標
    const target = usedNumbers[Math.floor(Math.random() * usedNumbers.length)];
    const q = buildSingleTarget(target, usedNumbers);
    burst.push({ ...q, durationOverride: RAPID_FIRE_MS, rapidFire: true });
  }
  return burst;
}

// ── 佇列生成 ─────────────────────────────────────────────────────────────────

/**
 * @param {Array<{assignedNumber: number}>} players
 * @param {{ trapRatio?: number, includeRapidFire?: boolean }} opts
 */
function generateRoundQueue(players, { trapRatio = TRAP_RATIO, includeRapidFire = true } = {}) {
  const usedNumbers = players.map((p) => p.assignedNumber);
  const uniqueNumbers = [...new Set(usedNumbers)];
  shuffle(uniqueNumbers);

  const queue = [];

  let i = 0;
  while (i < uniqueNumbers.length) {
    const maxBatch = Math.min(MAX_TARGETS_PER_ROUND, uniqueNumbers.length - i);
    const batchSize = maxBatch === 1
      ? 1
      : Math.floor(Math.random() * maxBatch) + 1;

    const targets = uniqueNumbers.slice(i, i + batchSize);
    i += batchSize;

    let question;
    if (targets.length === 1) {
      question = buildSingleTarget(targets[0], usedNumbers);
    } else {
      question = buildMultiTarget(targets, usedNumbers);
    }
    queue.push(question);
  }

  shuffle(queue);

  // ── 補題至最少回合數 ──────────────────────────────────────────────────────
  // 最少回合 = max(MIN_ROUNDS_PER_GROUP, 人數)，確保遊戲時間充足
  const minRounds = Math.max(MIN_ROUNDS_PER_GROUP, players.length);
  while (queue.length < minRounds) {
    const target = uniqueNumbers[Math.floor(Math.random() * uniqueNumbers.length)];
    queue.push(buildSingleTarget(target, usedNumbers));
  }
  // 補完後再次洗牌，讓補題均勻分布
  shuffle(queue);

  // 插入陷阱題
  const maxTraps = Math.max(0, Math.min(1, Math.floor(queue.length * trapRatio)));
  if (maxTraps >= 1) {
    const trapPos = Math.floor(Math.random() * (queue.length + 1));
    queue.splice(trapPos, 0, buildTrap(usedNumbers));
  }

  // 插入海量數字題（人數 >= 3 且機率 35%）
  if (players.length >= 3 && Math.random() < 0.35) {
    const massQ = buildMassRaise(players, usedNumbers);
    const pos = Math.floor(Math.random() * (queue.length + 1));
    queue.splice(pos, 0, massQ);
  }

  // 在尾端插入連續極速出題組（機率 40%）
  if (includeRapidFire && Math.random() < 0.4) {
    const burst = buildRapidFireBurst(usedNumbers);
    queue.push(...burst);
  }

  return queue;
}

module.exports = { generateRoundQueue };
