const { PUBLIC_URL } = require("./config");

const { DEFAULT_AVATAR_ID, getAvatar } = require("./avatars");



const rooms = new Map();



function randomRoomId() {

  for (let i = 0; i < 50; i++) {

    const id = String(Math.floor(1000 + Math.random() * 9000));

    if (!rooms.has(id)) return id;

  }

  return String(Date.now()).slice(-4);

}



function createRoom(hostSocketId) {

  const id = randomRoomId();

  const room = {

    id,

    hostSocketId,

    publicBaseUrl: PUBLIC_URL,

    /** lobby | in_game */

    phase: "lobby",

    /** 進行中的遊戲 id，lobby 時為 null */

    activeGameId: null,

    /** 遊戲模組專用狀態 */

    gameState: null,

    players: new Map(),

    playerSeq: 0,

  };

  rooms.set(id, room);

  return room;

}



function getRoom(roomId) {

  return rooms.get(String(roomId));

}



function destroyRoom(room) {

  if (room.gameState && typeof room.gameState.cleanup === "function") {

    room.gameState.cleanup();

  }

  rooms.delete(room.id);

}



function createPlayer(room, socketId, name, avatarId) {

  room.playerSeq += 1;

  const id = `p_${room.playerSeq}`;

  const avatar = getAvatar(avatarId || DEFAULT_AVATAR_ID);

  const p = {

    id,

    socketId,

    name: String(name).trim().slice(0, 12),

    avatarId: avatar.id,

    avatarEmoji: avatar.emoji,

    avatarColor: avatar.color,

    totalScore: 0,

    lastRoundScore: 0,

    lastRoundDelta: 0,

    lastRoundRgb: null,

    submitted: false,

    ready: false,

  };

  room.players.set(id, p);

  return p;

}



function playerListPayload(room) {

  return Array.from(room.players.values()).map((p) => ({

    id: p.id,

    name: p.name,

    avatarId: p.avatarId,

    avatarEmoji: p.avatarEmoji,

    avatarColor: p.avatarColor,

    totalScore: p.totalScore,

    lastRoundScore: p.lastRoundScore,

    lastRoundDelta: p.lastRoundDelta,

    submitted: p.submitted,

    ready: p.ready,

  }));

}



function connectedPlayers(room, io) {

  return Array.from(room.players.values()).filter((p) => {

    const sock = io.sockets.sockets.get(p.socketId);

    return sock && sock.connected;

  });

}



function majorityNeeded(count) {

  if (count <= 0) return 1;

  return Math.floor(count / 2) + 1;

}



function isInLobby(room) {

  return room.phase === "lobby";

}



function removePlayer(room, playerId) {

  if (!room || !playerId) return null;

  const p = room.players.get(playerId);

  if (!p) return null;

  room.players.delete(playerId);

  if (room._jumpCooldowns) room._jumpCooldowns.delete(playerId);

  return p;

}



module.exports = {

  rooms,

  createRoom,

  getRoom,

  destroyRoom,

  createPlayer,

  removePlayer,

  playerListPayload,

  connectedPlayers,

  majorityNeeded,

  isInLobby,

};

