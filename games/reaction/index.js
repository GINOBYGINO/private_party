/**
 * 反應大賽 — 遊戲模組
 *
 * 教學流程（不計入遊戲時間）：
 *   tutorial_intro → tutorial_countdown(3→0) → tutorial_shake → tutorial_ready
 *   主機點「開始遊戲」或「跳過」→ 全域計時器啟動 → assign_numbers → …
 *
 * 遊戲狀態機：
 *   assign_numbers → round_active → round_eval
 *     round_eval → round_active (佇列未空)
 *     round_eval → assign_numbers (本組完成且還有組數)
 *     round_eval → game_over
 */
const { connectedPlayers } = require("../../core/roomManager");
const { generateRoundQueue } = require("./questions");
const {
  CONFIGS,
  DEFAULT_PRESET,
  MEMORIZE_MS,
  ROUND_MS,
  MIN_ROUND_MS,
  ROUND_DECREMENT_MS,
  CALIBRATION_FACTOR,
  CALIBRATION_MIN,
  CALIBRATION_MAX,
  MAX_TARGETS_PER_ROUND,
} = require("./config");

const meta = {
  id: "reaction",
  name: "反應大賽",
  minPlayers: 2,
};

// 教學倒數起始值
const TUTORIAL_COUNTDOWN_START = 3;
// "0!" 之後開放晃動的視窗長度（毫秒）
const TUTORIAL_SHAKE_WINDOW_MS = 4000;
// 每一格倒數的間隔（毫秒）
const TUTORIAL_TICK_MS = 1000;

// ─────────────────────────────────────────────
// 工具函式
// ─────────────────────────────────────────────

function resolveConfig(preset) {
  return CONFIGS[preset] || CONFIGS[DEFAULT_PRESET];
}

function allPlayers(room) {
  return Array.from(room.players.values());
}

/** 建立給主機看的玩家狀態列表 */
function buildPlayerStatusList(room) {
  return Array.from(room.players.values()).map((p) => ({
    id: p.id,
    name: p.name,
    avatarEmoji: p.avatarEmoji,
    avatarColor: p.avatarColor,
    raised: p.raisedThisRound,
    correct: p.correctRaises || 0,
    calibrated: p.calibrated || false,
  }));
}

/** 結算用排名（依正確舉手次數降冪） */
function buildRanking(room) {
  const players = Array.from(room.players.values());
  players.sort((a, b) => (b.correctRaises || 0) - (a.correctRaises || 0));
  return players.map((p, idx) => ({
    id: p.id,
    name: p.name,
    avatarEmoji: p.avatarEmoji,
    avatarColor: p.avatarColor,
    rank: idx + 1,
    totalScore: p.correctRaises || 0,
  }));
}

function clearGameTimers(gs) {
  if (gs._timer) { clearTimeout(gs._timer); gs._timer = null; }
}

// ─────────────────────────────────────────────
// 玩家欄位初始化
// ─────────────────────────────────────────────

function initPlayerFields(room) {
  for (const p of room.players.values()) {
    p.assignedNumber = null;
    p.shakeThreshold = 15;
    p.raisedThisRound = false;
    p.correctRaises = 0;   // 累計正確舉手次數（結算依據）
    p.coveredInGroup = false;
    p.calibrated = false;
  }
}

function resetRound(room) {
  for (const p of room.players.values()) {
    p.raisedThisRound = false;
  }
}

function resetGroup(room) {
  for (const p of room.players.values()) {
    p.coveredInGroup = false;
    p.assignedNumber = null;
  }
}

// ─────────────────────────────────────────────
// 狀態：Tutorial（教學）
// ─────────────────────────────────────────────

function startTutorial(io, room, gs) {
  gs.state = "tutorial_intro";
  gs.calibratedCount = 0;

  // 玩家看到引導畫面（帶數字「0」）
  io.to(room.id).emit("reaction:tutorial_start", {
    totalPlayers: room.players.size,
  });
}

function handleStartTutorialCountdown(io, room) {
  const gs = room.gameState;
  if (!gs || gs.state !== "tutorial_intro") return false;
  runTutorialCountdown(io, room, gs, TUTORIAL_COUNTDOWN_START);
  return true;
}

function runTutorialCountdown(io, room, gs, n) {
  if (!room.gameState || room.gameState !== gs) return;

  gs.state = "tutorial_countdown";
  io.to(room.id).emit("reaction:tutorial_countdown", { value: n });

  if (n > 0) {
    gs._timer = setTimeout(() => runTutorialCountdown(io, room, gs, n - 1), TUTORIAL_TICK_MS);
  } else {
    // 0! — 開放晃動視窗
    gs.state = "tutorial_shake";
    io.to(room.id).emit("reaction:tutorial_shake", {});

    gs._timer = setTimeout(() => {
      if (gs.state === "tutorial_shake") {
        endTutorialShakeWindow(io, room, gs);
      }
    }, TUTORIAL_SHAKE_WINDOW_MS);
  }
}

function endTutorialShakeWindow(io, room, gs) {
  clearTimeout(gs._timer);
  gs._timer = null;
  gs.state = "tutorial_ready";

  io.to(room.id).emit("reaction:tutorial_ready", {
    calibratedCount: gs.calibratedCount || 0,
    totalPlayers: room.players.size,
    players: buildPlayerStatusList(room),
  });
}

/**
 * 收到玩家晃動校準資料（只在 tutorial_shake 期間有效）
 */
function handleCalibration(io, room, playerId, peak) {
  const gs = room.gameState;
  if (!gs || !["tutorial_shake", "tutorial_countdown", "tutorial_ready"].includes(gs.state)) return;
  const p = room.players.get(playerId);
  if (!p || p.calibrated) return;

  const threshold = Math.max(CALIBRATION_MIN, Math.min(CALIBRATION_MAX, peak * CALIBRATION_FACTOR));
  p.shakeThreshold = threshold;
  p.calibrated = true;
  gs.calibratedCount = (gs.calibratedCount || 0) + 1;

  const totalAlive = allPlayers(room).length;
  io.to(room.id).emit("reaction:calibration_progress", {
    calibratedCount: gs.calibratedCount,
    totalPlayers: totalAlive,
    playerId,
    players: buildPlayerStatusList(room),
  });

  // 全員校準且已在 tutorial_shake → 直接進入 tutorial_ready
  if (gs.state === "tutorial_shake" && gs.calibratedCount >= totalAlive) {
    endTutorialShakeWindow(io, room, gs);
  }
}

/**
 * 主機確認開始遊戲（教學完成後）
 * 此時才啟動全域計時器
 */
function handleConfirmStart(io, room) {
  const gs = room.gameState;
  if (!gs) return false;
  const validStates = ["tutorial_intro", "tutorial_countdown", "tutorial_shake", "tutorial_ready"];
  if (!validStates.includes(gs.state)) return false;

  clearGameTimers(gs);
  enterAssignNumbers(io, room, gs);
  return true;
}

// ─────────────────────────────────────────────
// 狀態：Assign Numbers（發牌）
// ─────────────────────────────────────────────

function enterAssignNumbers(io, room, gs) {
  const players = Array.from(room.players.values());
  if (players.length === 0 || gs.groupIndex >= gs.config.groups) {
    return enterGameOver(io, room, gs);
  }

  gs.state = "assign_numbers";
  gs.groupIndex += 1;
  resetGroup(room);

  const poolMax = Math.max(20, players.length * 2);
  for (const p of players) {
    p.assignedNumber = Math.floor(Math.random() * poolMax) + 1;
  }

  gs.roundQueue = generateRoundQueue(players);
  gs.roundIndex = 0;

  const memorizeEndsAt = Date.now() + MEMORIZE_MS;

  for (const p of players) {
    const sock = io.sockets.sockets.get(p.socketId);
    if (sock) {
      sock.emit("reaction:numbers_assign", {
        group: gs.groupIndex,
        totalGroups: gs.config.groups,
        myNumber: p.assignedNumber,
        memorizeEndsAt,
      });
    }
  }

  const numbersMap = {};
  for (const p of players) numbersMap[p.id] = p.assignedNumber;
  io.to(room.id).emit("reaction:numbers_assign_host", {
    group: gs.groupIndex,
    totalGroups: gs.config.groups,
    numbers: numbersMap,
    memorizeEndsAt,
    players: buildPlayerStatusList(room),
  });

  gs._timer = setTimeout(() => enterRoundActive(io, room, gs), MEMORIZE_MS);
}

// ─────────────────────────────────────────────
// 狀態：Round Active（出題計時）
// ─────────────────────────────────────────────

function enterRoundActive(io, room, gs) {
  if (gs.roundQueue.length === 0) return checkGroupEnd(io, room, gs);

  gs.state = "round_active";
  resetRound(room);

  const question = gs.roundQueue.shift();
  gs.currentQuestion = question;
  gs.roundIndex += 1;
  gs.globalRoundIndex += 1;  // 跨組累計，不隨換組重置

  // 若題目有自訂時限（如極速模式），使用之；否則依全局回合遞減難度
  const dynamicMs = Math.max(MIN_ROUND_MS, ROUND_MS - (gs.globalRoundIndex - 1) * ROUND_DECREMENT_MS);
  const roundMs = question.durationOverride != null ? question.durationOverride : dynamicMs;

  const endsAt = Date.now() + roundMs;
  gs.roundEndsAt = endsAt;

  // 傳給各玩家：僅計時資訊（答案只顯示在主機螢幕）
  for (const p of room.players.values()) {
    const sock = io.sockets.sockets.get(p.socketId);
    if (sock) {
      sock.emit("reaction:round_start", { endsAt });
    }
  }

  // 傳給主機：含完整題面
  const hostSock = io.sockets.sockets.get(room.hostSocketId);
  if (hostSock) {
    hostSock.emit("reaction:round_start", {
      roundIndex: gs.roundIndex,
      question,
      endsAt,
      roundMs,
      groupIndex: gs.groupIndex,
      totalGroups: gs.config.groups,
      players: buildPlayerStatusList(room),
    });
  }

  gs._timer = setTimeout(() => enterRoundEval(io, room, gs), roundMs);
}

// ─────────────────────────────────────────────
// 舉手事件
// ─────────────────────────────────────────────

function handleRaiseHand(io, room, playerId) {
  const gs = room.gameState;
  if (!gs || gs.state !== "round_active") return;
  const p = room.players.get(playerId);
  if (!p || p.raisedThisRound) return;

  p.raisedThisRound = true;

  io.to(room.id).emit("reaction:player_status", {
    playerId,
    raised: true,
    name: p.name,
  });
}

// ─────────────────────────────────────────────
// 狀態：Round Eval（計分，無淘汰）
// ─────────────────────────────────────────────

function enterRoundEval(io, room, gs) {
  gs.state = "round_eval";
  clearTimeout(gs._timer);
  gs._timer = null;

  const question = gs.currentQuestion;
  const targetSet = new Set(question.targetNumbers || []);
  const isTrap = question.type === "trap";
  // reverseLogic：「除了目標之外的人都要舉手」
  const isReverse = !!question.reverseLogic;
  // colorTrap：只有特定顏色括號包圍的數字才是真正目標
  const colorTrapTarget = question.colorTrapTargetNumbers
    ? new Set(question.colorTrapTargetNumbers)
    : null;

  // 結果：每題每個玩家都有機會得分
  //   shouldRaise && raised    → correct（+1）
  //   !shouldRaise && !raised  → correct（+1，不舉手是對的）
  //   shouldRaise && !raised   → miss（沒得分）
  //   !shouldRaise && raised   → wrong（誤舉，沒得分）
  const results = [];

  for (const p of room.players.values()) {
    let shouldRaise;
    if (colorTrapTarget) {
      // 顏色陷阱：只有 colorTrapTargetNumbers 中的才真正需要舉手
      shouldRaise = colorTrapTarget.has(p.assignedNumber);
    } else if (isReverse) {
      // 反向邏輯：不在 targetSet 中的人才需要舉手
      shouldRaise = !targetSet.has(p.assignedNumber);
    } else {
      shouldRaise = targetSet.has(p.assignedNumber);
    }

    const raised = p.raisedThisRound;
    let outcome;

    if (shouldRaise && raised) {
      outcome = "correct";
      p.correctRaises += 1;
      p.coveredInGroup = true;
    } else if (!shouldRaise && !raised) {
      outcome = "correct";
      p.correctRaises += 1;
    } else if (shouldRaise && !raised) {
      outcome = "miss";
      p.coveredInGroup = true;
    } else {
      outcome = "wrong";
    }

    results.push({
      id: p.id,
      name: p.name,
      outcome,
      correctRaises: p.correctRaises,
    });
  }

  io.to(room.id).emit("reaction:round_result", {
    results,
    targetNumbers: [...targetSet],
    wasTrap: isTrap,
    players: buildPlayerStatusList(room),
  });

  // 通知各玩家本題結果
  for (const r of results) {
    const p = room.players.get(r.id);
    if (!p) continue;
    const sock = io.sockets.sockets.get(p.socketId);
    if (sock) {
      sock.emit("reaction:round_feedback", {
        outcome: r.outcome,
        correctRaises: r.correctRaises,
      });
    }
  }

  const delay = 2000;
  gs._timer = setTimeout(() => {
    if (gs.roundQueue.length > 0) return enterRoundActive(io, room, gs);
    checkGroupEnd(io, room, gs);
  }, delay);
}

function checkGroupEnd(io, room, gs) {
  const players = Array.from(room.players.values());
  const uncovered = players.filter((p) => !p.coveredInGroup);

  // 若有玩家本組數字從未成功出現過，補題讓其覆蓋
  if (uncovered.length > 0) {
    const extraQueue = generateRoundQueue(uncovered, { trapRatio: 0 });
    gs.roundQueue.push(...extraQueue);
    return enterRoundActive(io, room, gs);
  }

  if (gs.groupIndex < gs.config.groups) {
    enterAssignNumbers(io, room, gs);
  } else {
    enterGameOver(io, room, gs);
  }
}

// ─────────────────────────────────────────────
// 狀態：Game Over（結算）
// ─────────────────────────────────────────────

function enterGameOver(io, room, gs) {
  clearGameTimers(gs);
  gs.state = "game_over";

  const ranking = buildRanking(room);

  io.to(room.id).emit("game:settlement", {
    gameId: meta.id,
    ranking,
    message: "遊戲結束！感謝遊玩反應大賽。",
  });
}


// ─────────────────────────────────────────────
// 主入口
// ─────────────────────────────────────────────

function startGame(io, room, options) {
  if (room.phase === "in_game") return;
  if (room.players.size < 1) return;

  const preset = (options && options.preset) || room.lobbyReactionPreset || DEFAULT_PRESET;
  const config = resolveConfig(preset);

  initPlayerFields(room);

  const gs = {
    state: "tutorial_intro",
    config,
    groupIndex: 0,
    roundIndex: 0,
    globalRoundIndex: 0,  // 跨整場遊戲累計，用於難度遞減
    roundQueue: [],
    currentQuestion: null,
    roundEndsAt: 0,
    calibratedCount: 0,
    _timer: null,
    cleanup() {
      clearGameTimers(this);
    },
  };

  room.phase = "in_game";
  room.activeGameId = meta.id;
  room.gameState = gs;

  startTutorial(io, room, gs);
}

function handleEndGame(io, room) {
  const gs = room.gameState;
  if (!gs || gs.state !== "game_over") return false;
  gs.state = "ended";
  room.phase = "lobby";
  room.activeGameId = null;
  gs.cleanup();
  room.gameState = null;
  io.to(room.id).emit("party:return_lobby", {
    message: "已回到派對大廳，可再選遊戲開始。",
  });
  const { emitLobby } = require("../../core/lobby");
  emitLobby(io, room);
  return true;
}

function onPlayerDisconnectDuringGame(io, room, playerId) {
  const gs = room.gameState;
  if (!gs) return;
  const p = room.players.get(playerId);
  if (!p || !p.alive) return;

  io.to(room.id).emit("reaction:player_status", {
    playerId,
    raised: false,
    name: p ? p.name : playerId,
    disconnected: true,
  });
}

function setLobbyPreset(room, preset) {
  room.lobbyReactionPreset = CONFIGS[preset] ? preset : DEFAULT_PRESET;
}

module.exports = {
  meta,
  CONFIGS,
  startGame,
  handleCalibration,
  handleStartTutorialCountdown,
  handleConfirmStart,
  handleRaiseHand,
  handleEndGame,
  onPlayerDisconnectDuringGame,
  setLobbyPreset,
};
