const { makeQrDataUrl } = require("./qr");
const { MAX_PLAYERS } = require("./config");
const { APP_VERSION, CLIENT_BUILD } = require("./version");
const { AVATARS } = require("./avatars");
const { playerListPayload, isInLobby } = require("./roomManager");
const { getCatalog } = require("../games/registry");
const colorHunt = require("../games/color-hunt");
const reaction = require("../games/reaction");
const hotPotato = require("../games/hot-potato");
const guessVideo = require("../games/guess-video");
const balance = require("../games/balance");

function emitLobby(io, room) {
  makeQrDataUrl(room).then((qr) => {
    io.to(room.id).emit("lobby:update", {
      roomId: room.id,
      phase: room.phase,
      activeGameId: room.activeGameId,
      players: playerListPayload(room),
      qr,
      maxPlayers: MAX_PLAYERS,
      avatars: AVATARS,
      games: getCatalog(),
      colorHuntRounds:
        room.lobbyTotalRounds != null
          ? room.lobbyTotalRounds
          : colorHunt.meta.defaultRounds,
      colorHuntMinRounds: colorHunt.meta.minRounds,
      colorHuntMaxRounds: colorHunt.meta.maxRounds,
      reactionPreset: room.lobbyReactionPreset || "normal",
      reactionConfigs: reaction.CONFIGS,
      hotPotatoDurationS:
        room.lobbyHotPotatoDurationS != null
          ? room.lobbyHotPotatoDurationS
          : hotPotato.DEFAULT_DURATION_S,
      hotPotatoBombCount:
        room.lobbyHotPotatoBombCount != null
          ? room.lobbyHotPotatoBombCount
          : hotPotato.DEFAULT_BOMB_COUNT,
      hotPotatoDurationOptions: hotPotato.DURATION_OPTIONS,
      hotPotatoMinBombs: hotPotato.MIN_BOMB_COUNT,
      hotPotatoMaxBombs: hotPotato.MAX_BOMB_COUNT,
      guessVideoTotalRounds:
        room.lobbyGuessVideoTotalRounds != null
          ? room.lobbyGuessVideoTotalRounds
          : guessVideo.TOTAL_ROUNDS,
      guessVideoRosterCount: guessVideo.getLobbyRosterCount(),
      balanceDurationS:
        room.lobbyBalanceDurationS != null
          ? room.lobbyBalanceDurationS
          : balance.DEFAULT_DURATION_S,
      balanceDurationOptions: balance.DURATION_OPTIONS,
      appVersion: APP_VERSION,
      clientBuild: CLIENT_BUILD,
    });
  });
}

async function hostInitPayload(room) {
  const qr = await makeQrDataUrl(room);
  return {
    roomId: room.id,
    qr,
    maxPlayers: MAX_PLAYERS,
    avatars: AVATARS,
    games: getCatalog(),
    colorHuntRounds:
      room.lobbyTotalRounds != null
        ? room.lobbyTotalRounds
        : colorHunt.meta.defaultRounds,
    colorHuntMinRounds: colorHunt.meta.minRounds,
    colorHuntMaxRounds: colorHunt.meta.maxRounds,
    reactionPreset: room.lobbyReactionPreset || "normal",
    reactionConfigs: reaction.CONFIGS,
    hotPotatoDurationS:
      room.lobbyHotPotatoDurationS != null
        ? room.lobbyHotPotatoDurationS
        : hotPotato.DEFAULT_DURATION_S,
    hotPotatoBombCount:
      room.lobbyHotPotatoBombCount != null
        ? room.lobbyHotPotatoBombCount
        : hotPotato.DEFAULT_BOMB_COUNT,
    hotPotatoDurationOptions: hotPotato.DURATION_OPTIONS,
    hotPotatoMinBombs: hotPotato.MIN_BOMB_COUNT,
    hotPotatoMaxBombs: hotPotato.MAX_BOMB_COUNT,
    guessVideoTotalRounds:
      room.lobbyGuessVideoTotalRounds != null
        ? room.lobbyGuessVideoTotalRounds
        : guessVideo.TOTAL_ROUNDS,
    guessVideoRosterCount: guessVideo.getLobbyRosterCount(),
    balanceDurationS:
      room.lobbyBalanceDurationS != null
        ? room.lobbyBalanceDurationS
        : balance.DEFAULT_DURATION_S,
    balanceDurationOptions: balance.DURATION_OPTIONS,
    appVersion: APP_VERSION,
    clientBuild: CLIENT_BUILD,
  };
}

module.exports = {
  emitLobby,
  hostInitPayload,
  isInLobby,
};
