/**
 * 燙手山芋 — 遊戲模組
 *
 * 教學 → playing → game_over
 * 空手持續加分；持炸彈停分；空手晃動扣分；爆炸大扣分
 */
const {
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
} = require("./config");

const meta = {
  id: "hot-potato",
  name: "燙手山芋",
  minPlayers: 2,
};

let _bombIdSeq = 0;

function nextBombId() {
  _bombIdSeq += 1;
  return "bomb-" + _bombIdSeq;
}

function clampBombCount(n) {
  return Math.max(MIN_BOMB_COUNT, Math.min(MAX_BOMB_COUNT, Math.floor(Number(n) || DEFAULT_BOMB_COUNT)));
}

function clampDurationS(n) {
  const allowed = DURATION_OPTIONS.map((o) => o.seconds);
  const v = Math.floor(Number(n) || DEFAULT_DURATION_S);
  return allowed.includes(v) ? v : DEFAULT_DURATION_S;
}

function allPlayers(room) {
  return Array.from(room.players.values());
}

function playerHoldsBomb(gs, playerId) {
  return gs.bombs.some((b) => b.holderId === playerId);
}

function buildBombPayload(b, now, gameEndsAt) {
  const remainingMs = Math.max(0, b.explodesAt - now);
  const hideTimer =
    b.isFinal && remainingMs > 0 && remainingMs <= FINAL_BOMB_HIDE_MS;
  return {
    id: b.id,
    holderId: b.holderId,
    remainingMs,
    isFinal: !!b.isFinal,
    hideTimer,
    passCount: b.passCount || 0,
  };
}

function buildStateSnapshot(room, gs) {
  const now = Date.now();
  const players = allPlayers(room).map((p) => ({
    id: p.id,
    name: p.name,
    avatarEmoji: p.avatarEmoji,
    avatarColor: p.avatarColor,
    score: p.score || 0,
    holdingBomb: playerHoldsBomb(gs, p.id),
  }));

  return {
    state: gs.state,
    gameEndsAt: gs.gameEndsAt,
    gameRemainingMs: Math.max(0, gs.gameEndsAt - now),
    bombs: gs.bombs.map((b) => buildBombPayload(b, now, gs.gameEndsAt)),
    players,
    bombsSpawned: gs.bombsSpawned,
    bombsTotal: gs.bombCount,
    scorePerInterval: SCORE_PER_INTERVAL,
    scoreIntervalMs: SCORE_INTERVAL_MS,
  };
}

function emitState(io, room, gs) {
  io.to(room.id).emit("hotpotato:state", buildStateSnapshot(room, gs));
}

function buildRanking(room) {
  const players = allPlayers(room);
  players.sort((a, b) => (b.score || 0) - (a.score || 0));
  return players.map((p, idx) => ({
    id: p.id,
    name: p.name,
    avatarEmoji: p.avatarEmoji,
    avatarColor: p.avatarColor,
    rank: idx + 1,
    totalScore: p.score || 0,
  }));
}

function clearGameTimers(gs) {
  if (gs._timer) {
    clearTimeout(gs._timer);
    gs._timer = null;
  }
  if (gs._tickInterval) {
    clearInterval(gs._tickInterval);
    gs._tickInterval = null;
  }
  if (gs._spawnTimers) {
    gs._spawnTimers.forEach((t) => clearTimeout(t));
    gs._spawnTimers = [];
  }
}

function initPlayerFields(room) {
  for (const p of room.players.values()) {
    p.score = 0;
    p.shakeThreshold = 15;
    p.calibrated = false;
    p.lastPanicAt = 0;
  }
}

function buildSpawnSchedule(gameDurationMs, bombCount) {
  const schedules = [];
  const finalLead =
    FINAL_BOMB_LEAD_MIN_MS +
    Math.random() * (FINAL_BOMB_LEAD_MAX_MS - FINAL_BOMB_LEAD_MIN_MS);
  const finalSpawnAt = Math.max(5000, gameDurationMs - finalLead);

  const regularCount = Math.max(0, bombCount - 1);
  const earliest = 2000;
  const latestRegular = Math.max(earliest + 1000, finalSpawnAt - 5000);
  const spawnWindow = Math.max(1000, latestRegular - earliest);

  if (regularCount > 0) {
    const minGap = Math.max(300, Math.floor(spawnWindow / regularCount));
    for (let i = 0; i < regularCount; i++) {
      const base = earliest + ((i + 0.5) * spawnWindow) / regularCount;
      const jitter = (Math.random() - 0.5) * minGap * 0.35;
      let spawnAt = Math.round(base + jitter);
      spawnAt = Math.max(earliest, Math.min(latestRegular, spawnAt));
      schedules.push({ spawnAtMs: spawnAt, isFinal: false });
    }
    schedules.sort((a, b) => a.spawnAtMs - b.spawnAtMs);

    let last = 0;
    for (const s of schedules) {
      if (s.spawnAtMs <= last + minGap) s.spawnAtMs = last + minGap;
      if (s.spawnAtMs > latestRegular) s.spawnAtMs = latestRegular;
      last = s.spawnAtMs;
    }
  }

  schedules.push({ spawnAtMs: finalSpawnAt, isFinal: true });
  return schedules;
}

function pickRandomHolder(room, excludeId) {
  const candidates = allPlayers(room).filter((p) => p.id !== excludeId);
  if (candidates.length === 0) return allPlayers(room)[0] || null;
  return candidates[Math.floor(Math.random() * candidates.length)];
}

function calcPassBonus(passCount) {
  const bonus = PASS_ADD_BASE_MS * Math.pow(PASS_ADD_DECAY, passCount || 0);
  return Math.max(MIN_PASS_ADD_MS, Math.floor(bonus));
}

function spawnBomb(io, room, gs, isFinal) {
  const players = allPlayers(room);
  if (players.length === 0) return;

  const holder = players[Math.floor(Math.random() * players.length)];
  const now = Date.now();
  let explodesAt;

  if (isFinal) {
    explodesAt = gs.gameEndsAt;
  } else {
    explodesAt = now + INITIAL_FUSE_MS;
  }

  const bomb = {
    id: nextBombId(),
    holderId: holder.id,
    explodesAt,
    isFinal: !!isFinal,
    passCount: 0,
    lastPassAt: 0,
    spawnedAt: now,
  };

  gs.bombs.push(bomb);
  gs.bombsSpawned += 1;

  io.to(room.id).emit("hotpotato:spawn", {
    bomb: buildBombPayload(bomb, now, gs.gameEndsAt),
    holderName: holder.name,
    isFinal: !!isFinal,
  });

  emitState(io, room, gs);
}

function scheduleBombSpawns(io, room, gs) {
  gs._spawnTimers = [];
  const gameStart = gs.gameStartedAt;

  gs.spawnSchedule.forEach((entry) => {
    const delay = Math.max(0, entry.spawnAtMs);
    const timer = setTimeout(() => {
      if (!room.gameState || room.gameState !== gs || gs.state !== "playing") return;
      spawnBomb(io, room, gs, entry.isFinal);
    }, delay);
    gs._spawnTimers.push(timer);
  });
}

function explodeBomb(io, room, gs, bomb) {
  const holder = room.players.get(bomb.holderId);
  if (holder) {
    holder.score = (holder.score || 0) - EXPLOSION_PENALTY;
    const sock = io.sockets.sockets.get(holder.socketId);
    if (sock) {
      sock.emit("hotpotato:exploded", {
        penalty: EXPLOSION_PENALTY,
        score: holder.score,
      });
    }
  }

  gs.bombs = gs.bombs.filter((b) => b.id !== bomb.id);

  io.to(room.id).emit("hotpotato:explosion", {
    bombId: bomb.id,
    holderId: bomb.holderId,
    holderName: holder ? holder.name : "?",
    isFinal: !!bomb.isFinal,
    penalty: EXPLOSION_PENALTY,
  });

  emitState(io, room, gs);
}

function tickBombs(io, room, gs) {
  const now = Date.now();
  const toExplode = gs.bombs.filter((b) => b.explodesAt <= now);
  toExplode.forEach((b) => explodeBomb(io, room, gs, b));
}

function tickScores(room, gs) {
  const now = Date.now();
  const last = gs.lastScoreTickAt != null ? gs.lastScoreTickAt : now;
  const deltaMs = Math.max(0, now - last);
  gs.lastScoreTickAt = now;
  if (deltaMs === 0) return;

  const gain =
    Math.floor(deltaMs / SCORE_INTERVAL_MS) * SCORE_PER_INTERVAL;
  for (const p of room.players.values()) {
    if (!playerHoldsBomb(gs, p.id)) {
      p.score = (p.score || 0) + gain;
    }
  }
}

function startGameLoop(io, room, gs) {
  gs._tickInterval = setInterval(() => {
    if (!room.gameState || room.gameState !== gs || gs.state !== "playing") return;

    const now = Date.now();
    tickScores(room, gs);
    tickBombs(io, room, gs);

    if (now >= gs.gameEndsAt) {
      gs.bombs.forEach((b) => explodeBomb(io, room, gs, b));
      return enterGameOver(io, room, gs);
    }

    emitState(io, room, gs);
  }, SCORE_TICK_MS);

  const msLeft = Math.max(0, gs.gameEndsAt - Date.now());
  gs._timer = setTimeout(() => {
    if (!room.gameState || room.gameState !== gs) return;
    if (gs.state !== "playing") return;
    gs.bombs.forEach((b) => explodeBomb(io, room, gs, b));
    enterGameOver(io, room, gs);
  }, msLeft + 200);
}

// ── Tutorial ─────────────────────────────────────────────

function startTutorial(io, room, gs) {
  gs.state = "tutorial_intro";
  gs.calibratedCount = 0;

  io.to(room.id).emit("hotpotato:tutorial_start", {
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
  io.to(room.id).emit("hotpotato:tutorial_countdown", { value: n });

  if (n > 0) {
    gs._timer = setTimeout(
      () => runTutorialCountdown(io, room, gs, n - 1),
      TUTORIAL_TICK_MS
    );
  } else {
    gs.state = "tutorial_shake";
    io.to(room.id).emit("hotpotato:tutorial_shake", {});

    gs._timer = setTimeout(() => {
      if (gs.state === "tutorial_shake") endTutorialShakeWindow(io, room, gs);
    }, TUTORIAL_SHAKE_WINDOW_MS);
  }
}

function endTutorialShakeWindow(io, room, gs) {
  clearTimeout(gs._timer);
  gs._timer = null;
  gs.state = "tutorial_ready";

  io.to(room.id).emit("hotpotato:tutorial_ready", {
    calibratedCount: gs.calibratedCount || 0,
    totalPlayers: room.players.size,
  });
}

function handleCalibration(io, room, playerId, peak) {
  const gs = room.gameState;
  if (!gs || !["tutorial_shake", "tutorial_countdown", "tutorial_ready"].includes(gs.state)) {
    return;
  }
  const p = room.players.get(playerId);
  if (!p || p.calibrated) return;

  p.shakeThreshold = Math.max(
    CALIBRATION_MIN,
    Math.min(CALIBRATION_MAX, peak * CALIBRATION_FACTOR)
  );
  p.calibrated = true;
  gs.calibratedCount = (gs.calibratedCount || 0) + 1;

  io.to(room.id).emit("hotpotato:calibration_progress", {
    calibratedCount: gs.calibratedCount,
    totalPlayers: allPlayers(room).length,
    playerId,
  });

  if (gs.state === "tutorial_shake" && gs.calibratedCount >= allPlayers(room).length) {
    endTutorialShakeWindow(io, room, gs);
  }
}

function handleConfirmStart(io, room) {
  const gs = room.gameState;
  if (!gs) return false;
  const valid = ["tutorial_intro", "tutorial_countdown", "tutorial_shake", "tutorial_ready"];
  if (!valid.includes(gs.state)) return false;

  clearGameTimers(gs);
  enterPlaying(io, room, gs);
  return true;
}

function enterPlaying(io, room, gs) {
  gs.state = "playing";
  gs.gameStartedAt = Date.now();
  gs.gameEndsAt = gs.gameStartedAt + gs.gameDurationMs;
  gs.lastScoreTickAt = gs.gameStartedAt;
  gs.bombs = [];
  gs.bombsSpawned = 0;

  io.to(room.id).emit("hotpotato:game_start", {
    gameEndsAt: gs.gameEndsAt,
    bombCount: gs.bombCount,
    durationMs: gs.gameDurationMs,
  });

  scheduleBombSpawns(io, room, gs);
  startGameLoop(io, room, gs);
  emitState(io, room, gs);
}

function handleShake(io, room, playerId) {
  const gs = room.gameState;
  if (!gs || gs.state !== "playing") return;

  const p = room.players.get(playerId);
  if (!p) return;

  const held = gs.bombs.find((b) => b.holderId === playerId);

  if (!held) {
    const now = Date.now();
    if (now - (p.lastPanicAt || 0) < PANIC_COOLDOWN_MS) return;
    p.lastPanicAt = now;
    p.score = (p.score || 0) - PANIC_PENALTY;

    const sock = io.sockets.sockets.get(p.socketId);
    if (sock) {
      sock.emit("hotpotato:penalty", {
        penalty: PANIC_PENALTY,
        reason: "empty_shake",
        score: p.score,
        message: "沒有炸彈別亂晃！",
      });
    }

    io.to(room.id).emit("hotpotato:panic", {
      playerId,
      name: p.name,
      penalty: PANIC_PENALTY,
      score: p.score,
    });

    emitState(io, room, gs);
    return;
  }

  const now = Date.now();
  if (now - (held.lastPassAt || 0) < PASS_COOLDOWN_MS) return;

  const target = pickRandomHolder(room, playerId);
  if (!target) return;

  const fromId = playerId;
  const toId = target.id;
  held.holderId = toId;
  held.passCount = (held.passCount || 0) + 1;
  held.lastPassAt = now;

  if (!held.isFinal) {
    const bonus = calcPassBonus(held.passCount);
    held.explodesAt = Math.max(held.explodesAt, now) + bonus;
    const maxCap = gs.gameEndsAt - 3000;
    if (held.explodesAt > maxCap) held.explodesAt = maxCap;
  }

  io.to(room.id).emit("hotpotato:bomb_passed", {
    bombId: held.id,
    fromId,
    toId,
    fromName: p.name,
    toName: target.name,
    isFinal: !!held.isFinal,
  });

  emitState(io, room, gs);
}

function enterGameOver(io, room, gs) {
  if (gs.state === "game_over") return;
  clearGameTimers(gs);
  gs.state = "game_over";

  const ranking = buildRanking(room);

  io.to(room.id).emit("game:settlement", {
    gameId: meta.id,
    ranking,
    message: "燙手山芋結束！分數最高者勝利。",
  });
}

function startGame(io, room, options) {
  if (room.phase === "in_game") return;
  if (room.players.size < 1) return;

  const durationS =
    options && options.durationSeconds != null
      ? options.durationSeconds
      : room.lobbyHotPotatoDurationS != null
        ? room.lobbyHotPotatoDurationS
        : DEFAULT_DURATION_S;

  const bombCount =
    options && options.bombCount != null
      ? options.bombCount
      : room.lobbyHotPotatoBombCount != null
        ? room.lobbyHotPotatoBombCount
        : DEFAULT_BOMB_COUNT;

  const gameDurationMs = clampDurationS(durationS) * 1000;
  const bombs = clampBombCount(bombCount);

  initPlayerFields(room);

  const gs = {
    state: "tutorial_intro",
    gameDurationMs,
    bombCount: bombs,
    spawnSchedule: buildSpawnSchedule(gameDurationMs, bombs),
    bombs: [],
    bombsSpawned: 0,
    gameStartedAt: 0,
    gameEndsAt: 0,
    calibratedCount: 0,
    _timer: null,
    _tickInterval: null,
    _spawnTimers: [],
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
  if (!gs || gs.state !== "playing") return;

  const held = gs.bombs.filter((b) => b.holderId === playerId);
  held.forEach((b) => {
    const target = pickRandomHolder(room, playerId);
    if (target) b.holderId = target.id;
    else explodeBomb(io, room, gs, b);
  });
  emitState(io, room, gs);
}

function setLobbyConfig(room, payload) {
  if (payload && payload.durationSeconds != null) {
    room.lobbyHotPotatoDurationS = clampDurationS(payload.durationSeconds);
  }
  if (payload && payload.bombCount != null) {
    room.lobbyHotPotatoBombCount = clampBombCount(payload.bombCount);
  }
}

module.exports = {
  meta,
  DURATION_OPTIONS,
  DEFAULT_DURATION_S,
  DEFAULT_BOMB_COUNT,
  MIN_BOMB_COUNT,
  MAX_BOMB_COUNT,
  startGame,
  handleCalibration,
  handleStartTutorialCountdown,
  handleConfirmStart,
  handleShake,
  handleEndGame,
  onPlayerDisconnectDuringGame,
  setLobbyConfig,
};
