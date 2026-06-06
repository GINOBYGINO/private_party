const { MAX_PLAYERS } = require("./config");
const {
  createRoom,
  getRoom,
  destroyRoom,
  createPlayer,
  removePlayer,
  isInLobby,
} = require("./roomManager");
const { emitLobby, hostInitPayload } = require("./lobby");
const { makeQrDataUrl } = require("./qr");
const { AVATARS, isValidAvatarId, DEFAULT_AVATAR_ID, getAvatar } = require("./avatars");
const { getGame } = require("../games/registry");
const colorHunt = require("../games/color-hunt");
const reaction = require("../games/reaction");
const hotPotato = require("../games/hot-potato");
const guessVideo = require("../games/guess-video");
const balance = require("../games/balance");
const { APP_VERSION, CLIENT_BUILD } = require("./version");

function registerSocketHandlers(io) {
  io.on("connection", (socket) => {
    let room = null;
    let playerId = null;

    socket.on("host:register", async () => {
      room = createRoom(socket.id);
      room.lobbyTotalRounds = colorHunt.meta.defaultRounds;
      socket.join(room.id);
      socket.data.roomId = room.id;
      socket.data.isHost = true;

      const init = await hostInitPayload(room);
      socket.emit("host:init", init);
      emitLobby(io, room);
    });

    socket.on("host:set_public_url", async (payload) => {
      const rid = socket.data.roomId;
      const r = rid && getRoom(rid);
      if (!r || r.hostSocketId !== socket.id) return;
      const url = (payload && payload.url ? String(payload.url) : "")
        .trim()
        .replace(/\/$/, "");
      r.publicBaseUrl = url;
      emitLobby(io, r);
      const qr = await makeQrDataUrl(r);
      io.to(r.id).emit("qr:update", qr);
    });

    socket.on("host:set_color_hunt_rounds", (payload) => {
      const rid = socket.data.roomId;
      const r = rid && getRoom(rid);
      if (!r || r.hostSocketId !== socket.id) return;
      if (!isInLobby(r)) return;
      const v =
        payload && payload.totalRounds != null
          ? payload.totalRounds
          : r.lobbyTotalRounds;
      colorHunt.setLobbyRounds(r, v);
      emitLobby(io, r);
    });

    socket.on("host:reaction_confirm_start", () => {
      const rid = socket.data.roomId;
      const r = rid && getRoom(rid);
      if (!r || r.hostSocketId !== socket.id) return;
      if (r.activeGameId === "reaction") {
        reaction.handleConfirmStart(io, r);
      }
    });

    socket.on("host:reaction_start_tutorial_countdown", () => {
      const rid = socket.data.roomId;
      const r = rid && getRoom(rid);
      if (!r || r.hostSocketId !== socket.id) return;
      if (r.activeGameId === "reaction") {
        reaction.handleStartTutorialCountdown(io, r);
      }
    });

    socket.on("host:set_reaction_config", (payload) => {
      const rid = socket.data.roomId;
      const r = rid && getRoom(rid);
      if (!r || r.hostSocketId !== socket.id) return;
      if (!isInLobby(r)) return;
      const preset = payload && payload.preset ? String(payload.preset) : "normal";
      reaction.setLobbyPreset(r, preset);
      emitLobby(io, r);
    });

    socket.on("host:set_hot_potato_config", (payload) => {
      const rid = socket.data.roomId;
      const r = rid && getRoom(rid);
      if (!r || r.hostSocketId !== socket.id) return;
      if (!isInLobby(r)) return;
      hotPotato.setLobbyConfig(r, payload || {});
      emitLobby(io, r);
    });

    socket.on("host:hotpotato_confirm_start", () => {
      const rid = socket.data.roomId;
      const r = rid && getRoom(rid);
      if (!r || r.hostSocketId !== socket.id) return;
      if (r.activeGameId === "hot-potato") {
        hotPotato.handleConfirmStart(io, r);
      }
    });

    socket.on("host:hotpotato_start_tutorial_countdown", () => {
      const rid = socket.data.roomId;
      const r = rid && getRoom(rid);
      if (!r || r.hostSocketId !== socket.id) return;
      if (r.activeGameId === "hot-potato") {
        hotPotato.handleStartTutorialCountdown(io, r);
      }
    });

    socket.on("host:set_balance_duration", (payload) => {
      const rid = socket.data.roomId;
      const r = rid && getRoom(rid);
      if (!r || r.hostSocketId !== socket.id) return;
      if (!isInLobby(r)) return;
      balance.setLobbyDuration(r, payload || {});
      emitLobby(io, r);
    });

    socket.on("host:balance_confirm_start", () => {
      const rid = socket.data.roomId;
      const r = rid && getRoom(rid);
      if (!r || r.hostSocketId !== socket.id) return;
      if (r.activeGameId === "balance") {
        balance.handleConfirmStart(io, r);
      }
    });

    socket.on("host:balance_start_tutorial_countdown", () => {
      const rid = socket.data.roomId;
      const r = rid && getRoom(rid);
      if (!r || r.hostSocketId !== socket.id) return;
      if (r.activeGameId === "balance") {
        balance.handleStartTutorialCountdown(io, r);
      }
    });

    socket.on("host:set_guessvideo_config", (payload) => {
      const rid = socket.data.roomId;
      const r = rid && getRoom(rid);
      if (!r || r.hostSocketId !== socket.id) return;
      if (!isInLobby(r)) return;
      const rounds =
        payload && payload.totalRounds != null ? payload.totalRounds : guessVideo.TOTAL_ROUNDS;
      r.lobbyGuessVideoTotalRounds = Math.max(1, Math.min(30, Math.floor(Number(rounds) || guessVideo.TOTAL_ROUNDS)));
      emitLobby(io, r);
    });

    socket.on("host:guessvideo_open_round", () => {
      const rid = socket.data.roomId;
      const r = rid && getRoom(rid);
      if (!r || r.hostSocketId !== socket.id) return;
      if (r.activeGameId === "guess-video") {
        guessVideo.handleOpenRound(io, r);
      }
    });

    socket.on("host:guessvideo_reveal_answer", (payload) => {
      const rid = socket.data.roomId;
      const r = rid && getRoom(rid);
      if (!r || r.hostSocketId !== socket.id) return;
      if (r.activeGameId === "guess-video") {
        guessVideo.handleRevealAnswer(io, r, payload || {});
      }
    });

    socket.on("host:guessvideo_next_round", () => {
      const rid = socket.data.roomId;
      const r = rid && getRoom(rid);
      if (!r || r.hostSocketId !== socket.id) return;
      if (r.activeGameId === "guess-video") {
        guessVideo.handleNextRound(io, r);
      }
    });

    socket.on("host:start_game", (payload) => {
      const rid = socket.data.roomId;
      const r = rid && getRoom(rid);
      if (!r || r.hostSocketId !== socket.id) return;

      const gameId =
        payload && payload.gameId ? String(payload.gameId) : "color-hunt";
      const game = getGame(gameId);
      if (!game) {
        socket.emit("host:error", { message: "找不到此遊戲。" });
        return;
      }
      if (!game.startGame) {
        socket.emit("host:error", { message: "此遊戲尚未開放。" });
        return;
      }
      if (r.players.size < 1) {
        socket.emit("host:error", { message: "至少需要 1 位玩家。" });
        return;
      }

      const options = { ...(payload && payload.options ? payload.options : {}) };
      if (payload && payload.totalRounds != null) {
        options.totalRounds = payload.totalRounds;
      }
      game.startGame(io, r, options);
    });

    socket.on("host:force_next", () => {
      const rid = socket.data.roomId;
      const r = rid && getRoom(rid);
      if (!r || r.hostSocketId !== socket.id) return;
      if (r.activeGameId === "color-hunt") {
        colorHunt.handleForceNext(io, r);
      }
    });

    socket.on("host:end_game", () => {
      const rid = socket.data.roomId;
      const r = rid && getRoom(rid);
      if (!r || r.hostSocketId !== socket.id) return;
      if (r.activeGameId === "color-hunt") {
        colorHunt.handleEndGame(io, r);
      } else if (r.activeGameId === "reaction") {
        reaction.handleEndGame(io, r);
      } else if (r.activeGameId === "hot-potato") {
        hotPotato.handleEndGame(io, r);
      } else if (r.activeGameId === "guess-video") {
        guessVideo.handleEndGame(io, r);
      } else if (r.activeGameId === "balance") {
        balance.handleEndGame(io, r);
      }
    });

    socket.on("host:kick_player", (payload) => {
      const rid = socket.data.roomId;
      const r = rid && getRoom(rid);
      if (!r || r.hostSocketId !== socket.id) return;
      if (!isInLobby(r)) return;

      const playerId =
        payload && payload.playerId ? String(payload.playerId) : "";
      if (!playerId || !r.players.has(playerId)) return;

      const p = removePlayer(r, playerId);
      if (!p) return;

      const playerSocket = io.sockets.sockets.get(p.socketId);
      if (playerSocket) {
        playerSocket.emit("room:kicked", {
          message: "主機把你請出大廳了。",
        });
        playerSocket.leave(r.id);
        playerSocket.data.roomId = null;
        playerSocket.data.playerId = null;
      }

      emitLobby(io, r);
    });

    socket.on("player:join", async (payload) => {
      const roomId = payload && payload.roomId ? String(payload.roomId).trim() : "";
      const name = payload && payload.name ? String(payload.name).trim().slice(0, 12) : "";
      const avatarId =
        payload && payload.avatarId ? String(payload.avatarId) : DEFAULT_AVATAR_ID;

      const r = getRoom(roomId);
      if (!r) {
        socket.emit("join:error", { message: "找不到房間，請確認房號。" });
        return;
      }
      if (!isInLobby(r)) {
        socket.emit("join:error", { message: "遊戲進行中，無法加入。請等本局結束。" });
        return;
      }
      if (r.players.size >= MAX_PLAYERS) {
        socket.emit("join:error", {
          message: `房間已滿（最多 ${MAX_PLAYERS} 人）。`,
        });
        return;
      }
      if (!name) {
        socket.emit("join:error", { message: "請輸入暱稱。" });
        return;
      }
      if (!isValidAvatarId(avatarId)) {
        socket.emit("join:error", { message: "請選擇頭貼。" });
        return;
      }

      room = r;
      const p = createPlayer(r, socket.id, name, avatarId);
      playerId = p.id;
      socket.join(r.id);
      socket.data.roomId = r.id;
      socket.data.playerId = playerId;
      socket.data.isHost = false;

      socket.emit("player:init", {
        roomId: r.id,
        playerId,
        name: p.name,
        avatarId: p.avatarId,
        avatarEmoji: p.avatarEmoji,
        avatarColor: p.avatarColor,
        maxPlayers: MAX_PLAYERS,
        avatars: AVATARS,
        appVersion: APP_VERSION,
        clientBuild: CLIENT_BUILD,
        features: { lobbyJumpAck: true },
      });
      emitLobby(io, r);
    });

    socket.on("player:update_profile", (payload) => {
      const rid = socket.data.roomId;
      const pid = socket.data.playerId;
      const r = rid && getRoom(rid);
      if (!r || !pid || !isInLobby(r)) return;
      const p = r.players.get(pid);
      if (!p) return;

      if (payload && payload.name) {
        const name = String(payload.name).trim().slice(0, 12);
        if (name) p.name = name;
      }
      if (payload && payload.avatarId && isValidAvatarId(payload.avatarId)) {
        const av = getAvatar(payload.avatarId);
        p.avatarId = av.id;
        p.avatarEmoji = av.emoji;
        p.avatarColor = av.color;
      }

      socket.emit("player:profile_updated", {
        name: p.name,
        avatarId: p.avatarId,
        avatarEmoji: p.avatarEmoji,
        avatarColor: p.avatarColor,
      });
      emitLobby(io, r);
    });

    socket.on("player:lobby_jump", (_, ack) => {
      const reply = typeof ack === "function" ? ack : () => {};
      const rid = socket.data.roomId;
      const pid = socket.data.playerId;
      const r = rid && getRoom(rid);

      if (!rid) return reply({ ok: false, reason: "no_roomId" });
      if (!pid) return reply({ ok: false, reason: "no_playerId" });
      if (!r)   return reply({ ok: false, reason: "room_not_found", rid });
      if (!isInLobby(r)) return reply({ ok: false, reason: "not_lobby", phase: r.phase });
      if (!r.players.has(pid)) return reply({ ok: false, reason: "player_not_in_room" });

      const now = Date.now();
      if (!r._jumpCooldowns) r._jumpCooldowns = new Map();
      const last = r._jumpCooldowns.get(pid) || 0;
      if (now - last < 400) return reply({ ok: false, reason: "cooldown", ms: 400 - (now - last) });

      r._jumpCooldowns.set(pid, now);
      io.to(r.id).emit("lobby:ball_jump", { playerId: pid });
      reply({ ok: true, playerId: pid });
    });

    socket.on("player:capture", (payload) => {
      const rid = socket.data.roomId;
      const pid = socket.data.playerId;
      const r = rid && getRoom(rid);
      if (!r || !pid || r.activeGameId !== "color-hunt") return;

      const result = colorHunt.handleCapture(io, r, pid, payload);
      if (!result) return;

      socket.emit("capture:ack", result);
      colorHunt.emitRoundStatus(io, r);
    });

    socket.on("player:ready_next", () => {
      const rid = socket.data.roomId;
      const pid = socket.data.playerId;
      const r = rid && getRoom(rid);
      if (!r || !pid) return;
      if (r.activeGameId === "color-hunt") {
        colorHunt.handleReadyNext(io, r, pid);
      }
    });

    socket.on("player:shake_calibration", (payload) => {
      const rid = socket.data.roomId;
      const pid = socket.data.playerId;
      const r = rid && getRoom(rid);
      if (!r || !pid) return;
      const peak = payload && typeof payload.peak === "number" ? payload.peak : 0;
      if (r.activeGameId === "reaction") {
        reaction.handleCalibration(io, r, pid, peak);
      } else if (r.activeGameId === "hot-potato") {
        hotPotato.handleCalibration(io, r, pid, peak);
      }
    });

    socket.on("player:balance_calibrate", (payload) => {
      const rid = socket.data.roomId;
      const pid = socket.data.playerId;
      const r = rid && getRoom(rid);
      if (!r || !pid || r.activeGameId !== "balance") return;
      balance.handleCalibration(io, r, pid, payload || {});
    });

    socket.on("player:balance_tilt", (payload) => {
      const rid = socket.data.roomId;
      const pid = socket.data.playerId;
      const r = rid && getRoom(rid);
      if (!r || !pid || r.activeGameId !== "balance") return;
      balance.handleTilt(io, r, pid, payload || {});
    });

    socket.on("player:raise_hand", () => {
      const rid = socket.data.roomId;
      const pid = socket.data.playerId;
      const r = rid && getRoom(rid);
      if (!r || !pid || r.activeGameId !== "reaction") return;
      reaction.handleRaiseHand(io, r, pid);
    });

    socket.on("player:hotpotato_shake", () => {
      const rid = socket.data.roomId;
      const pid = socket.data.playerId;
      const r = rid && getRoom(rid);
      if (!r || !pid || r.activeGameId !== "hot-potato") return;
      hotPotato.handleShake(io, r, pid);
    });

    socket.on("player:guessvideo_submit", (payload) => {
      const rid = socket.data.roomId;
      const pid = socket.data.playerId;
      const r = rid && getRoom(rid);
      if (!r || !pid || r.activeGameId !== "guess-video") return;
      guessVideo.handleSubmit(io, r, pid, payload || {});
    });

    socket.on("disconnect", () => {
      const rid = socket.data.roomId;
      if (!rid) return;
      const r = getRoom(rid);
      if (!r) return;

      if (socket.data.isHost) {
        io.to(r.id).emit("room:closed", { message: "主機已離線，房間關閉。" });
        for (const client of io.sockets.adapter.rooms.get(r.id) || []) {
          const s = io.sockets.sockets.get(client);
          if (s) s.leave(r.id);
        }
        destroyRoom(r);
        return;
      }

      const pid = socket.data.playerId;
      if (pid && r.players.has(pid)) {
        if (isInLobby(r)) {
          r.players.delete(pid);
          emitLobby(io, r);
        } else {
          const p = r.players.get(pid);
          if (p) p.name = `${p.name}（離線）`;
          if (r.activeGameId === "color-hunt") {
            colorHunt.onPlayerDisconnectDuringGame(io, r);
          } else if (r.activeGameId === "reaction") {
            reaction.onPlayerDisconnectDuringGame(io, r, pid);
          } else if (r.activeGameId === "hot-potato") {
            hotPotato.onPlayerDisconnectDuringGame(io, r, pid);
          } else if (r.activeGameId === "guess-video") {
            guessVideo.onPlayerDisconnectDuringGame(io, r, pid);
          } else if (r.activeGameId === "balance") {
            balance.onPlayerDisconnectDuringGame(io, r, pid);
          }
        }
      }
    });
  });
}

module.exports = { registerSocketHandlers };
