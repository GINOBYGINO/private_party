/**
 * 色彩尋寶大冒險 — 遊戲模組
 */
const { rgbToLab, deltaE94, clampRgb } = require("../../core/color");
const { connectedPlayers, majorityNeeded } = require("../../core/roomManager");

const ROUND_MS = 20_000;
const NEXT_COUNTDOWN_SEC = 3;
const TOTAL_ROUNDS = 10;
const MIN_CONFIGURED_ROUNDS = 1;
const MAX_CONFIGURED_ROUNDS = 30;
const MIN_TARGET_DELTA_E = 30;
const TARGET_GEN_MAX_ATTEMPTS = 400;

const meta = {
  id: "color-hunt",
  name: "色彩尋寶",
  minRounds: MIN_CONFIGURED_ROUNDS,
  maxRounds: MAX_CONFIGURED_ROUNDS,
  defaultRounds: TOTAL_ROUNDS,
};

function computeRoundScore(deltaE, remainingMs) {
  const accuracy = 100 * Math.exp(-deltaE / 15);
  const tRatio = Math.max(0, Math.min(1, remainingMs / ROUND_MS));
  return Math.round(accuracy * (0.6 + 0.4 * tRatio));
}

function clampTotalRounds(n) {
  const v = Number.parseInt(n, 10);
  if (!Number.isFinite(v)) return TOTAL_ROUNDS;
  return Math.min(MAX_CONFIGURED_ROUNDS, Math.max(MIN_CONFIGURED_ROUNDS, v));
}

function generateTargets(count) {
  const n = Math.max(1, count);
  const targets = [];
  for (let i = 0; i < n; i++) {
    let attempts = 0;
    let candidate;
    do {
      candidate = {
        r: clampRgb(Math.random() * 256),
        g: clampRgb(Math.random() * 256),
        b: clampRgb(Math.random() * 256),
      };
      attempts += 1;
      const labC = rgbToLab(candidate);
      const tooClose = targets.some(
        (t) => deltaE94(rgbToLab(t), labC) < MIN_TARGET_DELTA_E
      );
      if (!tooClose || attempts >= TARGET_GEN_MAX_ATTEMPTS) break;
    } while (true);
    targets.push(candidate);
  }
  return targets;
}

function createGameState(room, options) {
  const totalRounds = clampTotalRounds(
    options && options.totalRounds != null ? options.totalRounds : room.lobbyTotalRounds
  );
  return {
    state: "lobby_config",
    totalRounds,
    currentRound: 0,
    targets: [],
    roundEndsAt: 0,
    revealOrder: [],
    revealIdx: 0,
    revealTimer: null,
    roundTimer: null,
    nextGateTimer: null,
    cleanup() {
      clearGameTimers(this);
    },
  };
}

function clearGameTimers(gs) {
  if (gs.roundTimer) {
    clearTimeout(gs.roundTimer);
    gs.roundTimer = null;
  }
  if (gs.revealTimer) {
    clearTimeout(gs.revealTimer);
    gs.revealTimer = null;
  }
  if (gs.nextGateTimer) {
    clearTimeout(gs.nextGateTimer);
    gs.nextGateTimer = null;
  }
}

function buildRanking(room) {
  return Array.from(room.players.values())
    .map((p) => ({
      id: p.id,
      name: p.name,
      avatarEmoji: p.avatarEmoji,
      avatarColor: p.avatarColor,
      totalScore: p.totalScore,
      lastRoundScore: p.lastRoundScore,
      lastRoundDelta: p.lastRoundDelta,
    }))
    .sort((a, b) => b.totalScore - a.totalScore);
}

function revealStepDelayMs(playerCount) {
  const n = Math.max(1, playerCount);
  return Math.min(2000, Math.max(1200, Math.round(18_000 / n)));
}

function roundStatusPayload(room) {
  return {
    players: Array.from(room.players.values()).map((p) => ({
      id: p.id,
      name: p.name,
      submitted: p.submitted,
    })),
  };
}

function emitRoundStatus(io, room) {
  io.to(room.id).emit("round:status", roundStatusPayload(room));
}

function emitRanking(io, room) {
  io.to(room.id).emit("ranking:update", { ranking: buildRanking(room) });
}

function broadcastRoundStart(io, room, gs) {
  const t = gs.targets[gs.currentRound];
  io.to(room.id).emit("round:start", {
    roundIndex: gs.currentRound,
    roundDisplay: gs.currentRound + 1,
    totalRounds: gs.totalRounds,
    target: t,
    serverTime: Date.now(),
    endsAt: gs.roundEndsAt,
    durationMs: ROUND_MS,
  });
  emitRoundStatus(io, room);
}

function endRound(io, room, gs) {
  if (gs.state !== "round") return;
  clearGameTimers(gs);
  gs.state = "reveal";

  for (const p of room.players.values()) {
    if (!p.submitted) {
      p.lastRoundDelta = 100;
      p.lastRoundScore = 0;
    }
    p.totalScore += p.lastRoundScore;
  }

  const sortedWorstFirst = Array.from(room.players.values()).sort(
    (a, b) => a.lastRoundScore - b.lastRoundScore
  );
  gs.revealOrder = sortedWorstFirst.map((p) => p.id);
  gs.revealIdx = 0;

  emitRanking(io, room);
  scheduleRevealStep(io, room, gs);
}

function scheduleRevealStep(io, room, gs) {
  if (gs.revealIdx >= gs.revealOrder.length) {
    finishReveal(io, room, gs);
    return;
  }
  const pid = gs.revealOrder[gs.revealIdx];
  const p = room.players.get(pid);
  const n = gs.revealOrder.length;
  const rankWorstToBest = gs.revealIdx + 1;
  const rankBestStyle = n - gs.revealIdx;

  io.to(room.id).emit("reveal:step", {
    playerId: p.id,
    name: p.name,
    scoreThisRound: p.lastRoundScore,
    deltaE: p.lastRoundDelta,
    rankFromBottom: rankWorstToBest,
    rankFromTop: rankBestStyle,
    isChampionReveal: gs.revealIdx === n - 1,
  });

  emitRanking(io, room);
  gs.revealIdx += 1;
  gs.revealTimer = setTimeout(
    () => scheduleRevealStep(io, room, gs),
    revealStepDelayMs(gs.revealOrder.length)
  );
}

function finishReveal(io, room, gs) {
  gs.state = "between_rounds";
  emitRanking(io, room);

  if (gs.currentRound >= gs.totalRounds - 1) {
    gs.state = "waiting_end";
    io.to(room.id).emit("game:settlement", {
      gameId: meta.id,
      ranking: buildRanking(room),
      message: "遊戲結束！感謝遊玩色彩尋寶大冒險。",
    });
    return;
  }

  gs.state = "waiting_ready";
  for (const p of room.players.values()) {
    p.ready = false;
  }

  const connected = connectedPlayers(room, io);
  const n = connected.length;
  const need = majorityNeeded(n);
  io.to(room.id).emit("next_round:offer", {
    nextRoundDisplay: gs.currentRound + 2,
    readyCount: 0,
    totalPlayers: n,
    majorityNeeded: need,
    canHostForce: true,
  });
  tryAdvanceReadyGate(io, room, gs);
}

function tryAdvanceReadyGate(io, room, gs) {
  if (gs.state !== "waiting_ready") return;
  const connected = connectedPlayers(room, io);
  const n = connected.length;
  const need = majorityNeeded(n);
  const readyCount = connected.filter((p) => p.ready).length;
  io.to(room.id).emit("next_round:ready_progress", {
    readyCount,
    totalPlayers: n,
    majorityNeeded: need,
  });
  if (n === 0) return;
  if (readyCount >= need) {
    startNextRoundCountdown(io, room, gs);
  }
}

function startNextRoundCountdown(io, room, gs) {
  if (gs.state !== "waiting_ready") return;
  clearGameTimers(gs);
  gs.state = "countdown";
  let left = NEXT_COUNTDOWN_SEC;
  const tick = () => {
    io.to(room.id).emit("next_round:countdown", { value: left });
    if (left <= 0) {
      gs.nextGateTimer = null;
      beginRound(io, room, gs);
      return;
    }
    left -= 1;
    gs.nextGateTimer = setTimeout(tick, 1000);
  };
  tick();
}

function beginRound(io, room, gs) {
  clearGameTimers(gs);
  gs.currentRound += 1;
  gs.state = "round";
  gs.roundEndsAt = Date.now() + ROUND_MS;

  for (const p of room.players.values()) {
    p.submitted = false;
    p.ready = false;
    p.lastRoundScore = 0;
    p.lastRoundDelta = 0;
    p.lastRoundRgb = null;
  }

  broadcastRoundStart(io, room, gs);
  gs.roundTimer = setTimeout(() => endRound(io, room, gs), ROUND_MS);
}

function startGame(io, room, options) {
  if (room.phase === "in_game") return;
  if (room.players.size < 1) return;

  for (const p of room.players.values()) {
    p.totalScore = 0;
    p.lastRoundScore = 0;
    p.lastRoundDelta = 0;
    p.lastRoundRgb = null;
    p.submitted = false;
    p.ready = false;
  }

  const gs = createGameState(room, options);
  if (options && options.totalRounds != null) {
    gs.totalRounds = clampTotalRounds(options.totalRounds);
  }
  room.lobbyTotalRounds = gs.totalRounds;
  gs.targets = generateTargets(gs.totalRounds);
  gs.currentRound = -1;
  room.phase = "in_game";
  room.activeGameId = meta.id;
  room.gameState = gs;

  clearGameTimers(gs);
  gs.state = "countdown";
  let left = NEXT_COUNTDOWN_SEC;
  const tick = () => {
    io.to(room.id).emit("next_round:countdown", { value: left, isGameStart: true });
    if (left <= 0) {
      gs.nextGateTimer = null;
      beginRound(io, room, gs);
      return;
    }
    left -= 1;
    gs.nextGateTimer = setTimeout(tick, 1000);
  };
  tick();
}

function handleCapture(io, room, playerId, payload) {
  const gs = room.gameState;
  if (!gs || gs.state !== "round") return;
  const p = room.players.get(playerId);
  if (!p) return;

  const rr = clampRgb(Number(payload && payload.r));
  const gg = clampRgb(Number(payload && payload.g));
  const bb = clampRgb(Number(payload && payload.b));
  const target = gs.targets[gs.currentRound];
  const labT = rgbToLab(target);
  const labC = rgbToLab({ r: rr, g: gg, b: bb });
  const dE = deltaE94(labC, labT);
  const remaining = Math.max(0, gs.roundEndsAt - Date.now());
  const score = computeRoundScore(dE, remaining);
  const deltaRounded = Math.round(dE * 100) / 100;

  const hadCapture = p.submitted;
  const isBetter =
    !hadCapture ||
    score > p.lastRoundScore ||
    (score === p.lastRoundScore && deltaRounded < p.lastRoundDelta);

  if (isBetter) {
    p.submitted = true;
    p.lastRoundDelta = deltaRounded;
    p.lastRoundScore = score;
    p.lastRoundRgb = { r: rr, g: gg, b: bb };
  }

  return {
    rgb: { r: rr, g: gg, b: bb },
    acceptedAsBest: isBetter,
    bestRgb: p.lastRoundRgb || { r: rr, g: gg, b: bb },
  };
}

function handleReadyNext(io, room, playerId) {
  const gs = room.gameState;
  if (!gs || gs.state !== "waiting_ready") return false;
  const p = room.players.get(playerId);
  if (!p) return false;
  p.ready = true;
  tryAdvanceReadyGate(io, room, gs);
  return true;
}

function handleForceNext(io, room) {
  const gs = room.gameState;
  if (!gs || gs.state !== "waiting_ready") return false;
  startNextRoundCountdown(io, room, gs);
  return true;
}

function handleEndGame(io, room) {
  const gs = room.gameState;
  if (!gs || gs.state !== "waiting_end") return false;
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

function setLobbyRounds(room, totalRounds) {
  room.lobbyTotalRounds = clampTotalRounds(totalRounds);
}

function onPlayerDisconnectDuringGame(io, room) {
  const gs = room.gameState;
  if (!gs) return;
  if (gs.state === "round") emitRoundStatus(io, room);
  else if (gs.state !== "lobby_config") emitRanking(io, room);
}

module.exports = {
  meta,
  ROUND_MS,
  MIN_CONFIGURED_ROUNDS,
  MAX_CONFIGURED_ROUNDS,
  clampTotalRounds,
  setLobbyRounds,
  startGame,
  handleCapture,
  handleReadyNext,
  handleForceNext,
  handleEndGame,
  onPlayerDisconnectDuringGame,
  emitRoundStatus,
  buildRanking,
};
