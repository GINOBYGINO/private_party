/**
 * 平衡挑戰 — 陀螺儀控制、縮圈大逃殺
 */
const {
  DURATION_OPTIONS,
  DEFAULT_DURATION_S,
  TICK_MS,
  TILT_STALE_MS,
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
  PLAY_COUNTDOWN_START,
  PLAY_COUNTDOWN_TICK_MS,
  PLAY_GRACE_MS,
} = require("./config");

const meta = {
  id: "balance",
  name: "平衡挑戰",
  minPlayers: 2,
};

function allPlayers(room) {
  return Array.from(room.players.values());
}

function clampDurationS(n) {
  const allowed = DURATION_OPTIONS.map((o) => o.seconds);
  const v = Math.floor(Number(n) || DEFAULT_DURATION_S);
  return allowed.includes(v) ? v : DEFAULT_DURATION_S;
}

function clamp(n, lo, hi) {
  return Math.max(lo, Math.min(hi, n));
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
}

function initPlayerFields(room) {
  for (const p of allPlayers(room)) {
    p.x = 0;
    p.y = 0;
    p.vx = 0;
    p.vy = 0;
    p.alive = true;
    p.tiltZero = null;
    p.calibrated = false;
    p.survivalMs = 0;
    p.bonusScore = 0;
    p.eliminatedAt = null;
    p.lastTiltAt = 0;
    p.lastTiltX = 0;
    p.lastTiltY = 0;
  }
}

function assignSpawnPositions(room) {
  const players = allPlayers(room);
  const n = players.length;
  if (n === 0) return;
  const spawnR = ZONE_INITIAL_R * 0.42;
  players.forEach((p, i) => {
    const angle = (i / n) * Math.PI * 2 - Math.PI / 2;
    p.x = Math.cos(angle) * spawnR;
    p.y = Math.sin(angle) * spawnR;
    p.vx = 0;
    p.vy = 0;
  });
}

function pickZoneTarget(gs) {
  gs.zoneTargetX = (Math.random() * 2 - 1) * ZONE_DRIFT_RANGE;
  gs.zoneTargetY = (Math.random() * 2 - 1) * ZONE_DRIFT_RANGE;
  gs.zoneTargetAt = Date.now() + 8000 + Math.random() * 4000;
}

function buildPlayerPayload(p) {
  return {
    id: p.id,
    name: p.name,
    avatarEmoji: p.avatarEmoji,
    avatarColor: p.avatarColor,
    x: p.x,
    y: p.y,
    vx: p.vx,
    vy: p.vy,
    alive: !!p.alive,
    survivalMs: p.survivalMs || 0,
  };
}

function buildStateSnapshot(room, gs) {
  const now = Date.now();
  const aliveCount = allPlayers(room).filter((p) => p.alive).length;
  return {
    state: gs.state,
    gameEndsAt: gs.gameEndsAt,
    gameRemainingMs: Math.max(0, gs.gameEndsAt - now),
    graceEndsAt: gs.graceEndsAt || 0,
    graceRemainingMs: Math.max(0, (gs.graceEndsAt || 0) - now),
    zone: {
      x: gs.zoneX,
      y: gs.zoneY,
      r: gs.zoneR,
    },
    playerRadius: PLAYER_RADIUS,
    players: allPlayers(room).map(buildPlayerPayload),
    aliveCount,
  };
}

function emitState(io, room, gs) {
  io.to(room.id).emit("balance:state", buildStateSnapshot(room, gs));
}

function resolveCollisions(room) {
  const alive = allPlayers(room).filter((p) => p.alive);
  for (let i = 0; i < alive.length; i++) {
    for (let j = i + 1; j < alive.length; j++) {
      const a = alive[i];
      const b = alive[j];
      let dx = b.x - a.x;
      let dy = b.y - a.y;
      let dist = Math.hypot(dx, dy);
      const minDist = PLAYER_RADIUS * 2;
      if (dist < 1e-8) {
        dx = 1;
        dy = 0;
        dist = 1;
      }
      if (dist >= minDist) continue;

      const overlap = minDist - dist;
      const nx = dx / dist;
      const ny = dy / dist;
      a.x -= nx * overlap * 0.5;
      a.y -= ny * overlap * 0.5;
      b.x += nx * overlap * 0.5;
      b.y += ny * overlap * 0.5;

      const dvn = (b.vx - a.vx) * nx + (b.vy - a.vy) * ny;
      if (dvn < 0) {
        const imp = dvn * (1 + COLLISION_RESTITUTION);
        a.vx += imp * nx * 0.5;
        a.vy += imp * ny * 0.5;
        b.vx -= imp * nx * 0.5;
        b.vy -= imp * ny * 0.5;
      }
    }
  }
}

function applyMapBounds(p) {
  const b = MAP_BOUND;
  if (p.x > b) {
    p.x = b;
    p.vx *= -0.3;
  } else if (p.x < -b) {
    p.x = -b;
    p.vx *= -0.3;
  }
  if (p.y > b) {
    p.y = b;
    p.vy *= -0.3;
  } else if (p.y < -b) {
    p.y = -b;
    p.vy *= -0.3;
  }
}

function eliminatePlayer(io, room, gs, p, now) {
  if (!p.alive) return;
  p.alive = false;
  p.eliminatedAt = now;
  p.vx = 0;
  p.vy = 0;
  p.bonusScore = p.bonusScore || 0;

  // 每次有人淘汰時，依剩餘人數給存活玩家額外積分，拉開名次差距。
  const survivors = allPlayers(room).filter((pl) => pl.alive);
  const bonusPerSurvivor = Math.max(500, survivors.length * 500);
  survivors.forEach((pl) => {
    pl.bonusScore = (pl.bonusScore || 0) + bonusPerSurvivor;
  });

  const sock = io.sockets.sockets.get(p.socketId);
  if (sock) {
    sock.emit("balance:eliminated", {
      message: "你已出局！",
      survivalMs: p.survivalMs || 0,
    });
  }

  io.to(room.id).emit("balance:player_eliminated", {
    playerId: p.id,
    name: p.name,
    avatarColor: p.avatarColor,
  });
}

function countAlive(room) {
  return allPlayers(room).filter((p) => p.alive).length;
}

function checkGameEnd(io, room, gs) {
  const now = Date.now();
  const alive = countAlive(room);
  if (alive <= 1 || now >= gs.gameEndsAt) {
    enterGameOver(io, room, gs);
    return true;
  }
  return false;
}

function gameTick(io, room, gs) {
  if (!room.gameState || room.gameState !== gs || gs.state !== "playing") return;

  const now = Date.now();
  const dt = TICK_MS / 1000;
  const inGrace = now < (gs.graceEndsAt || 0);

  for (const p of allPlayers(room)) {
    if (!p.alive) continue;

    if (inGrace) {
      p.vx *= FRICTION;
      p.vy *= FRICTION;
      continue;
    }

    if (now - (p.lastTiltAt || 0) < TILT_STALE_MS) {
      p.vx = p.vx * FRICTION + (p.lastTiltX || 0) * ACCEL * dt;
      p.vy = p.vy * FRICTION + (p.lastTiltY || 0) * ACCEL * dt;
      const speed = Math.hypot(p.vx, p.vy);
      if (speed > MAX_SPEED) {
        p.vx = (p.vx / speed) * MAX_SPEED;
        p.vy = (p.vy / speed) * MAX_SPEED;
      }
    } else {
      p.vx *= FRICTION;
      p.vy *= FRICTION;
    }

    p.x += p.vx * dt;
    p.y += p.vy * dt;
    applyMapBounds(p);
    p.survivalMs = (p.survivalMs || 0) + TICK_MS;
  }

  if (inGrace) {
    emitState(io, room, gs);
    return;
  }

  resolveCollisions(room);

  if (!gs.zoneTargetAt || now >= gs.zoneTargetAt) {
    pickZoneTarget(gs);
  }
  const lerp = clamp(DRIFT_SPEED * dt, 0, 1);
  gs.zoneX += (gs.zoneTargetX - gs.zoneX) * lerp;
  gs.zoneY += (gs.zoneTargetY - gs.zoneY) * lerp;
  gs.zoneR = Math.max(ZONE_MIN_R, gs.zoneR - SHRINK_PER_SEC * dt);

  for (const p of allPlayers(room)) {
    if (!p.alive) continue;
    const d = Math.hypot(p.x - gs.zoneX, p.y - gs.zoneY);
    if (d > gs.zoneR + PLAYER_RADIUS) {
      eliminatePlayer(io, room, gs, p, now);
    }
  }

  emitState(io, room, gs);
  checkGameEnd(io, room, gs);
}

function buildRanking(room) {
  const gs = room.gameState;
  const players = allPlayers(room);
  const alive = players.filter((p) => p.alive);
  const dead = players.filter((p) => !p.alive);

  alive.sort((a, b) => {
    const sm = (b.survivalMs || 0) - (a.survivalMs || 0);
    if (sm !== 0) return sm;
    if (!gs) return 0;
    const da = Math.hypot(a.x - gs.zoneX, a.y - gs.zoneY);
    const db = Math.hypot(b.x - gs.zoneX, b.y - gs.zoneY);
    return da - db;
  });

  dead.sort((a, b) => (b.eliminatedAt || 0) - (a.eliminatedAt || 0));

  const ordered = [...alive, ...dead];
  return ordered.map((p, idx) => ({
    id: p.id,
    name: p.name,
    avatarEmoji: p.avatarEmoji,
    avatarColor: p.avatarColor,
    rank: idx + 1,
    totalScore: (p.survivalMs || 0) + (p.bonusScore || 0),
  }));
}

// ── Tutorial ─────────────────────────────────────────────

function startTutorial(io, room, gs) {
  gs.calibratedCount = 0;
  for (const p of allPlayers(room)) {
    p.calibrated = false;
    p.tiltZero = null;
  }
  io.to(room.id).emit("balance:tutorial_start", {
    totalPlayers: room.players.size,
  });
  enterTutorialLevel(io, room, gs);
}

/** 主機可觸發：全部重新校準 */
function handleStartTutorialCountdown(io, room) {
  const gs = room.gameState;
  if (!gs) return false;
  if (!["tutorial_level", "tutorial_ready", "tutorial_intro"].includes(gs.state)) {
    return false;
  }
  for (const p of allPlayers(room)) {
    p.calibrated = false;
    p.tiltZero = null;
  }
  gs.calibratedCount = 0;
  enterTutorialLevel(io, room, gs);
  return true;
}

function enterTutorialLevel(io, room, gs) {
  clearTimeout(gs._timer);
  gs._timer = null;
  gs.state = "tutorial_level";
  gs.calibratedCount = allPlayers(room).filter((p) => p.calibrated).length;

  io.to(room.id).emit("balance:tutorial_level", {});

  gs._timer = setTimeout(() => {
    if (gs.state === "tutorial_level") endTutorialLevelWindow(io, room, gs);
  }, TUTORIAL_LEVEL_WINDOW_MS);
}

function endTutorialLevelWindow(io, room, gs) {
  clearTimeout(gs._timer);
  gs._timer = null;
  gs.state = "tutorial_ready";

  io.to(room.id).emit("balance:tutorial_ready", {
    calibratedCount: gs.calibratedCount || 0,
    totalPlayers: room.players.size,
  });
}

function handleCalibration(io, room, playerId, payload) {
  const gs = room.gameState;
  if (
    !gs ||
    !["tutorial_level", "tutorial_ready", "tutorial_intro"].includes(gs.state)
  ) {
    return;
  }

  const p = room.players.get(playerId);
  if (!p || p.calibrated) return;

  const beta = payload && typeof payload.beta === "number" ? payload.beta : 0;
  const gamma = payload && typeof payload.gamma === "number" ? payload.gamma : 0;

  p.tiltZero = { beta, gamma };
  p.calibrated = true;
  gs.calibratedCount = allPlayers(room).filter((pl) => pl.calibrated).length;

  io.to(room.id).emit("balance:calibration_progress", {
    calibratedCount: gs.calibratedCount,
    totalPlayers: allPlayers(room).length,
    playerId,
  });

  if (
    gs.state === "tutorial_level" &&
    gs.calibratedCount >= allPlayers(room).length
  ) {
    endTutorialLevelWindow(io, room, gs);
  }
}

function handleConfirmStart(io, room) {
  const gs = room.gameState;
  if (!gs) return false;
  const valid = ["tutorial_intro", "tutorial_level", "tutorial_ready"];
  if (!valid.includes(gs.state)) return false;

  clearGameTimers(gs);
  enterPlaying(io, room, gs);
  return true;
}

function resetPlayerMotion(room) {
  for (const p of allPlayers(room)) {
    p.vx = 0;
    p.vy = 0;
    p.lastTiltAt = 0;
    p.lastTiltX = 0;
    p.lastTiltY = 0;
  }
}

function beginActivePlay(io, room, gs) {
  const now = Date.now();
  gs.state = "playing";
  gs.gameStartedAt = now;
  gs.gameEndsAt = now + gs.gameDurationMs;
  gs.graceEndsAt = now + PLAY_GRACE_MS;
  resetPlayerMotion(room);

  io.to(room.id).emit("balance:playing_begin", {
    gameEndsAt: gs.gameEndsAt,
    graceEndsAt: gs.graceEndsAt,
    durationMs: gs.gameDurationMs,
  });

  gs._tickInterval = setInterval(() => gameTick(io, room, gs), TICK_MS);

  const msLeft = Math.max(0, gs.gameEndsAt - Date.now());
  gs._timer = setTimeout(() => {
    if (!room.gameState || room.gameState !== gs) return;
    if (gs.state !== "playing") return;
    enterGameOver(io, room, gs);
  }, msLeft + 200);

  emitState(io, room, gs);
}

function runPlayCountdown(io, room, gs, n) {
  if (!room.gameState || room.gameState !== gs) return;

  gs.state = "play_countdown";
  io.to(room.id).emit("balance:play_countdown", { value: n });

  if (n > 0) {
    gs._timer = setTimeout(
      () => runPlayCountdown(io, room, gs, n - 1),
      PLAY_COUNTDOWN_TICK_MS
    );
  } else {
    beginActivePlay(io, room, gs);
  }
}

function enterPlaying(io, room, gs) {
  gs.zoneX = 0;
  gs.zoneY = 0;
  gs.zoneR = ZONE_INITIAL_R;
  pickZoneTarget(gs);
  assignSpawnPositions(room);

  io.to(room.id).emit("balance:game_start", {
    durationMs: gs.gameDurationMs,
    zone: { x: gs.zoneX, y: gs.zoneY, r: gs.zoneR },
    playCountdown: PLAY_COUNTDOWN_START,
  });

  runPlayCountdown(io, room, gs, PLAY_COUNTDOWN_START);
}

function handleTilt(io, room, playerId, payload) {
  const gs = room.gameState;
  if (!gs || gs.state !== "playing") return;
  if (Date.now() < (gs.graceEndsAt || 0)) return;

  const p = room.players.get(playerId);
  if (!p || !p.alive) return;

  const tiltX =
    payload && typeof payload.tiltX === "number" ? payload.tiltX : 0;
  const tiltY =
    payload && typeof payload.tiltY === "number" ? payload.tiltY : 0;

  p.lastTiltX = clamp(tiltX, -1, 1);
  p.lastTiltY = clamp(tiltY, -1, 1);
  p.lastTiltAt = Date.now();
}

function enterGameOver(io, room, gs) {
  if (gs.state === "game_over") return;
  clearGameTimers(gs);
  gs.state = "game_over";

  const ranking = buildRanking(room);

  io.to(room.id).emit("game:settlement", {
    gameId: meta.id,
    ranking,
    message: "平衡挑戰結束！存活時間最長者勝利。",
  });
}

function startGame(io, room, options) {
  if (room.phase === "in_game") return;
  if (room.players.size < 1) return;

  const durationS =
    options && options.durationSeconds != null
      ? options.durationSeconds
      : room.lobbyBalanceDurationS != null
        ? room.lobbyBalanceDurationS
        : DEFAULT_DURATION_S;

  const gameDurationMs = clampDurationS(durationS) * 1000;

  initPlayerFields(room);

  const gs = {
    state: "tutorial_intro",
    gameDurationMs,
    gameStartedAt: 0,
    gameEndsAt: 0,
    zoneX: 0,
    zoneY: 0,
    zoneR: ZONE_INITIAL_R,
    zoneTargetX: 0,
    zoneTargetY: 0,
    zoneTargetAt: 0,
    calibratedCount: 0,
    _timer: null,
    _tickInterval: null,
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

  const p = room.players.get(playerId);
  if (!p || !p.alive) return;

  eliminatePlayer(io, room, gs, p, Date.now());
  emitState(io, room, gs);
  checkGameEnd(io, room, gs);
}

function setLobbyDuration(room, payload) {
  if (payload && payload.durationSeconds != null) {
    room.lobbyBalanceDurationS = clampDurationS(payload.durationSeconds);
  }
}

module.exports = {
  meta,
  DURATION_OPTIONS,
  DEFAULT_DURATION_S,
  startGame,
  handleCalibration,
  handleStartTutorialCountdown,
  handleConfirmStart,
  handleTilt,
  handleEndGame,
  onPlayerDisconnectDuringGame,
  setLobbyDuration,
};
