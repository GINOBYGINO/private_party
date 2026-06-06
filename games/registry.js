const colorHunt = require("./color-hunt");
const reaction = require("./reaction");
const hotPotato = require("./hot-potato");
const guessVideo = require("./guess-video");
const balance = require("./balance");

/** 已實作遊戲 */
const GAMES = {
  "color-hunt": colorHunt,
  "reaction": reaction,
  "hot-potato": hotPotato,
  "guess-video": guessVideo,
  "balance": balance,
};

/** 大廳顯示用（含尚未實作） */
const GAME_CATALOG = [
  {
    id: "color-hunt",
    name: "色彩尋寶",
    description: "用手機相機捕捉目標色，ΔE94 計分",
    minPlayers: 1,
    available: true,
    icon: "🎨",
  },
  {
    id: "quiz",
    name: "快問快答",
    description: "即將推出",
    minPlayers: 2,
    available: false,
    icon: "❓",
  },
  {
    id: "draw",
    name: "你畫我猜",
    description: "即將推出",
    minPlayers: 3,
    available: false,
    icon: "✏️",
  },
  {
    id: "reaction",
    name: "反應大賽",
    description: "記住你的數字！主機出題，是你的就晃動手機舉手",
    minPlayers: 2,
    available: true,
    icon: "⚡",
  },
  {
    id: "hot-potato",
    name: "燙手山芋",
    description: "晃動傳遞炸彈！空手加分、持彈停分、亂晃扣分",
    minPlayers: 2,
    available: true,
    icon: "💣",
  },
  {
    id: "guess-video",
    name: "猜猜短片",
    description: "猜這支短片最像誰的演算法推薦，答對越快分數越高",
    minPlayers: 2,
    available: true,
    icon: "🎬",
  },
  {
    id: "balance",
    name: "平衡挑戰",
    description: "平放手機校準，傾斜控制氣泡；安全區會移動縮小，出圈淘汰",
    minPlayers: 2,
    available: true,
    icon: "⚖️",
  },
];

function getGame(gameId) {
  return GAMES[gameId] || null;
}

function getCatalog() {
  return GAME_CATALOG;
}

module.exports = {
  GAMES,
  GAME_CATALOG,
  getGame,
  getCatalog,
};
