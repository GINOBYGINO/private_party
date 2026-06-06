const fs = require("fs");
const path = require("path");
const {
  TOTAL_ROUNDS,
  BASE_POINTS,
  SPEED_BONUS_TABLE,
} = require("./config");

const ROSTER_FILE = path.join(__dirname, "roster.json");

const meta = {
  id: "guess-video",
  name: "猜猜短片",
  minPlayers: 2,
};

function clampInt(v, fallback, min, max) {
  const n = Number(v);
  if (!Number.isFinite(n)) return fallback;
  return Math.max(min, Math.min(max, Math.floor(n)));
}

function loadRosterCandidates() {
  try {
    const raw = fs.readFileSync(ROSTER_FILE, "utf8");
    const parsed = JSON.parse(raw);
    const list = Array.isArray(parsed.candidates) ? parsed.candidates : [];
    const normalized = list
      .map((name) => String(name || "").trim())
      .filter(Boolean)
      .slice(0, 100);
    return Array.from(new Set(normalized));
  } catch (_) {
    return [];
  }
}

function getLobbyRosterCount() {
  return loadRosterCandidates().length;
}

function buildRanking(room) {
  const players = Array.from(room.players.values());
  players.sort((a, b) => (b.totalScore || 0) - (a.totalScore || 0));
  return players.map((p, idx) => ({
    id: p.id,
    name: p.name,
    avatarEmoji: p.avatarEmoji,
    avatarColor: p.avatarColor,
    rank: idx + 1,
    totalScore: p.totalScore || 0,
  }));
}

function buildSubmissionStatus(room, submissions) {
  return Array.from(room.players.values()).map((p) => ({
    id: p.id,
    name: p.name,
    avatarEmoji: p.avatarEmoji,
    avatarColor: p.avatarColor,
    submitted: submissions.has(p.id),
  }));
}

function clearTimer() {}

function emitRoundUpdate(io, room, gs) {
  io.to(room.id).emit("guessvideo:submission_update", {
    roundNo: gs.roundNo,
    totalRounds: gs.totalRounds,
    submittedCount: gs.submissions.size,
    totalPlayers: room.players.size,
    players: buildSubmissionStatus(room, gs.submissions),
  });
}

function openRound(io, room, gs) {
  if (gs.state === "game_over" || gs.state === "ended") return false;
  if (gs.roundNo >= gs.totalRounds) return false;

  clearTimer(gs);
  gs.roundNo += 1;
  gs.state = "round_open";
  gs.currentCorrectAnswer = null;
  gs.submissions = new Map();

  io.to(room.id).emit("guessvideo:round_open", {
    roundNo: gs.roundNo,
    totalRounds: gs.totalRounds,
    candidates: gs.candidates,
  });
  emitRoundUpdate(io, room, gs);

  return true;
}

function revealAnswer(io, room, gs, correctAnswer) {
  if (gs.state !== "round_open") return false;
  if (!gs.candidates.includes(correctAnswer)) return false;

  clearTimer(gs);
  gs.state = "revealed";
  gs.currentCorrectAnswer = correctAnswer;

  const winners = [];
  for (const [playerId, sub] of gs.submissions.entries()) {
    if (sub.choice === correctAnswer) {
      winners.push({ playerId, ts: sub.ts });
    }
  }
  winners.sort((a, b) => a.ts - b.ts);

  const winnerRankMap = new Map();
  winners.forEach((w, idx) => winnerRankMap.set(w.playerId, idx + 1));

  const results = Array.from(room.players.values()).map((p) => {
    const sub = gs.submissions.get(p.id) || null;
    const isCorrect = !!sub && sub.choice === correctAnswer;
    const speedRank = winnerRankMap.get(p.id) || null;
    const speedBonus =
      speedRank != null ? SPEED_BONUS_TABLE[speedRank - 1] || 0 : 0;
    const pointsAwarded = isCorrect ? BASE_POINTS + speedBonus : 0;
    p.totalScore = (p.totalScore || 0) + pointsAwarded;
    return {
      id: p.id,
      name: p.name,
      avatarEmoji: p.avatarEmoji,
      avatarColor: p.avatarColor,
      choice: sub ? sub.choice : null,
      submittedAt: sub ? sub.ts : null,
      isCorrect,
      speedRank,
      pointsAwarded,
      totalScore: p.totalScore || 0,
    };
  });

  io.to(room.id).emit("guessvideo:round_result", {
    roundNo: gs.roundNo,
    totalRounds: gs.totalRounds,
    correctAnswer,
    results,
    ranking: buildRanking(room),
  });

  if (gs.roundNo >= gs.totalRounds) {
    enterGameOver(io, room, gs);
  }
  return true;
}

function enterGameOver(io, room, gs) {
  if (gs.state === "game_over") return;
  clearTimer(gs);
  gs.state = "game_over";

  io.to(room.id).emit("game:settlement", {
    gameId: meta.id,
    ranking: buildRanking(room),
    message: "猜猜短片結束！看看誰最懂大家的演算法推薦。",
  });
}

function startGame(io, room, options) {
  if (room.phase === "in_game") return;
  if (room.players.size < 1) return;

  const candidates = loadRosterCandidates();
  if (candidates.length < 2) return;

  const totalRounds = clampInt(
    options && options.totalRounds,
    TOTAL_ROUNDS,
    1,
    30
  );

  for (const p of room.players.values()) {
    p.totalScore = 0;
  }

  const gs = {
    state: "setup",
    totalRounds,
    candidates,
    roundNo: 0,
    currentCorrectAnswer: null,
    submissions: new Map(),
    cleanup() {
      clearTimer(this);
    },
  };

  room.phase = "in_game";
  room.activeGameId = meta.id;
  room.gameState = gs;

  io.to(room.id).emit("guessvideo:game_start", {
    totalRounds: gs.totalRounds,
    candidates: gs.candidates,
  });
}

function handleOpenRound(io, room) {
  const gs = room.gameState;
  if (!gs || room.activeGameId !== meta.id) return false;
  return openRound(io, room, gs);
}

function handleSubmit(io, room, playerId, payload) {
  const gs = room.gameState;
  if (!gs || room.activeGameId !== meta.id) return false;
  if (gs.state !== "round_open") return false;
  if (gs.submissions.has(playerId)) return false;
  const p = room.players.get(playerId);
  if (!p) return false;

  const choice = payload && payload.choice ? String(payload.choice).trim() : "";
  if (!choice || !gs.candidates.includes(choice)) return false;

  gs.submissions.set(playerId, { choice, ts: Date.now() });
  const sock = io.sockets.sockets.get(p.socketId);
  if (sock) sock.emit("guessvideo:submit_ack", { choice });
  emitRoundUpdate(io, room, gs);
  return true;
}

function handleRevealAnswer(io, room, payload) {
  const gs = room.gameState;
  if (!gs || room.activeGameId !== meta.id) return false;
  const correctAnswer =
    payload && payload.correctAnswer ? String(payload.correctAnswer).trim() : "";
  return revealAnswer(io, room, gs, correctAnswer);
}

function handleNextRound(io, room) {
  const gs = room.gameState;
  if (!gs || room.activeGameId !== meta.id) return false;
  if (gs.state !== "revealed") return false;
  io.to(room.id).emit("guessvideo:next_round", {
    nextRoundNo: gs.roundNo + 1,
    totalRounds: gs.totalRounds,
  });
  return openRound(io, room, gs);
}

function handleEndGame(io, room) {
  const gs = room.gameState;
  if (!gs || room.activeGameId !== meta.id) return false;
  if (!["game_over", "revealed", "setup", "round_open"].includes(gs.state)) {
    return false;
  }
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

function onPlayerDisconnectDuringGame(io, room) {
  const gs = room.gameState;
  if (!gs || room.activeGameId !== meta.id) return;
  if (gs.state === "round_open") emitRoundUpdate(io, room, gs);
}

module.exports = {
  meta,
  TOTAL_ROUNDS,
  getLobbyRosterCount,
  loadRosterCandidates,
  startGame,
  handleOpenRound,
  handleSubmit,
  handleRevealAnswer,
  handleNextRound,
  handleEndGame,
  onPlayerDisconnectDuringGame,
};
