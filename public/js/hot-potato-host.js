/**
 * hot-potato-host.js — 燙手山芋主機端 UI
 */
(function (global) {
  "use strict";

  let _socket = null;
  let _audio = null;
  let _stateTimer = null;
  let _lastSnapshot = null;

  function el(id) {
    return document.getElementById(id);
  }

  function escHtml(s) {
    return String(s)
      .replace(/&/g, "&amp;")
      .replace(/</g, "&lt;")
      .replace(/>/g, "&gt;")
      .replace(/"/g, "&quot;");
  }

  function show() {
    var panel = el("hotPotatoPanel");
    if (panel) {
      panel.classList.remove("hidden");
      panel.classList.add("flex");
    }
  }

  function hide() {
    var panel = el("hotPotatoPanel");
    if (panel) {
      panel.classList.add("hidden");
      panel.classList.remove("flex");
    }
  }

  function setPhase(phaseId) {
    ["hpTutorialPhase", "hpPlayPhase"].forEach(function (id) {
      var node = el(id);
      if (node) node.classList.toggle("hidden", id !== phaseId);
    });
  }

  function formatTimer(ms, hideTimer) {
    if (hideTimer) return "???";
    return (ms / 1000).toFixed(1);
  }

  function renderArena(snapshot) {
    var arena = el("hpArena");
    if (!arena || !snapshot) return;

    var players = snapshot.players || [];
    var bombs = snapshot.bombs || [];
    var n = players.length;
    if (n === 0) {
      arena.innerHTML = "<p class=\"text-slate-500 text-center\">等待玩家…</p>";
      return;
    }

    var w = arena.clientWidth || 600;
    var h = arena.clientHeight || 400;
    var cx = w / 2;
    var cy = h / 2;
    var radius = Math.min(w, h) * 0.36;

    var html = "";
    players.forEach(function (p, i) {
      var angle = (i / n) * Math.PI * 2 - Math.PI / 2;
      var x = cx + Math.cos(angle) * radius;
      var y = cy + Math.sin(angle) * radius;
      var held = bombs.filter(function (b) {
        return b.holderId === p.id;
      });
      var bombHtml = "";
      held.forEach(function (b) {
        var timerText = formatTimer(b.remainingMs, b.hideTimer);
        var bombClass = b.isFinal
          ? "hp-bomb hp-bomb-final"
          : "hp-bomb";
        bombHtml +=
          '<div class="' +
          bombClass +
          '">' +
          '<span class="hp-bomb-icon">💣</span>' +
          '<span class="hp-bomb-timer">' +
          escHtml(timerText) +
          "s</span></div>";
      });
      var holding = held.length > 0;
      html +=
        '<div class="hp-player-card' +
        (holding ? " hp-player-danger" : "") +
        '" style="left:' +
        (x - 48) +
        "px;top:" +
        (y - 56) +
        'px" data-pid="' +
        escHtml(p.id) +
        '">' +
        '<span class="text-3xl">' +
        escHtml(p.avatarEmoji || "😀") +
        "</span>" +
        '<span class="hp-player-name">' +
        escHtml(p.name) +
        "</span>" +
        '<span class="hp-player-score">' +
        (p.score || 0) +
        " 分</span>" +
        bombHtml +
        "</div>";
    });

    arena.innerHTML = html;
  }

  function updateGameHud(snapshot) {
    var gameSec = el("hpGameSec");
    var bombInfo = el("hpBombInfo");
    if (gameSec) {
      gameSec.textContent = (snapshot.gameRemainingMs / 1000).toFixed(0);
    }
    if (bombInfo) {
      bombInfo.textContent =
        "場上 " +
        (snapshot.bombs ? snapshot.bombs.length : 0) +
        " 顆 · 已投放 " +
        (snapshot.bombsSpawned || 0) +
        " / " +
        (snapshot.bombsTotal || "?");
    }
  }

  function showTutorialPhase(data) {
    setPhase("hpTutorialPhase");
    var prog = el("hpHostCalibProgress");
    if (prog) {
      prog.textContent =
        "校準進度：" + (data.calibratedCount || 0) + " / " + (data.totalPlayers || "?") + " 人完成";
    }
    var confirmBtn = el("hpConfirmStartBtn");
    if (confirmBtn) {
      confirmBtn.disabled = true;
      confirmBtn.textContent = "開始遊戲（等待教學完成）";
    }
  var startTutorialBtn = el("hpStartTutorialBtn");
  if (startTutorialBtn) startTutorialBtn.disabled = false;
    var cd = el("hpHostCountdown");
    if (cd) cd.textContent = "";
  }

  function updateHostCountdown(value) {
  var startTutorialBtn = el("hpStartTutorialBtn");
  if (startTutorialBtn) startTutorialBtn.disabled = true;
    var cdEl = el("hpHostCountdown");
    if (!cdEl) return;
    if (value > 0) {
      cdEl.textContent = String(value);
      cdEl.className = "font-black tabular-nums text-white";
    } else {
      cdEl.textContent = "0!";
      cdEl.className = "font-black tabular-nums text-amber-300";
      var hint = el("hpHostCountdownHint");
      if (hint) hint.textContent = "玩家正在晃動手機…";
    }
  }

  function onTutorialReady(data) {
  var startTutorialBtn = el("hpStartTutorialBtn");
  if (startTutorialBtn) startTutorialBtn.disabled = true;
    var prog = el("hpHostCalibProgress");
    if (prog) {
      prog.textContent =
        "校準進度：" + (data.calibratedCount || 0) + " / " + (data.totalPlayers || "?") + " 人完成";
    }
    var confirmBtn = el("hpConfirmStartBtn");
    if (confirmBtn) {
      confirmBtn.disabled = false;
      confirmBtn.textContent = "開始遊戲";
    }
    var hint = el("hpHostCountdownHint");
    if (hint) hint.textContent = "教學完成！按「開始遊戲」繼續。";
  }

  function onGameStart() {
    setPhase("hpPlayPhase");
    if (_stateTimer) clearInterval(_stateTimer);
    _stateTimer = setInterval(function () {
      if (_lastSnapshot) {
        _lastSnapshot.gameRemainingMs = Math.max(
          0,
          _lastSnapshot.gameEndsAt - Date.now()
        );
        updateGameHud(_lastSnapshot);
        renderArena(_lastSnapshot);
      }
    }, 200);
  }

  function onState(data) {
    _lastSnapshot = data;
    if (data.state === "playing") {
      setPhase("hpPlayPhase");
      data.gameRemainingMs = Math.max(0, data.gameEndsAt - Date.now());
    }
    updateGameHud(data);
    renderArena(data);
  }

  function showFloatPenalty(playerId, penalty) {
    var card = document.querySelector('[data-pid="' + playerId + '"]');
    if (!card) return;
    var floater = document.createElement("span");
    floater.className = "hp-float-penalty";
    floater.textContent = "-" + penalty;
    card.appendChild(floater);
    setTimeout(function () {
      if (floater.parentNode) floater.parentNode.removeChild(floater);
    }, 1200);
  }

  function bindEvents() {
    _socket.on("hotpotato:tutorial_start", function (data) {
      show();
      showTutorialPhase(data);
    });

    _socket.on("hotpotato:tutorial_countdown", function (data) {
      if (_audio && data && data.value > 0) _audio.playSfx("tick");
      updateHostCountdown(data.value);
    });

    _socket.on("hotpotato:tutorial_shake", function () {
      updateHostCountdown(0);
    });

    _socket.on("hotpotato:tutorial_ready", function (data) {
      onTutorialReady(data);
    });

    _socket.on("hotpotato:calibration_progress", function (data) {
      var prog = el("hpHostCalibProgress");
      if (prog) {
        prog.textContent =
          "校準進度：" + data.calibratedCount + " / " + data.totalPlayers + " 人完成";
      }
    });

    _socket.on("hotpotato:game_start", function () {
      if (_audio) {
        _audio.startBgm("hot-potato");
        _audio.playSfx("start");
      }
      onGameStart();
    });

    _socket.on("hotpotato:state", onState);

    _socket.on("hotpotato:spawn", function (data) {
      if (_audio) _audio.playSfx("spawn");
      var toast = el("hpSpawnToast");
      if (toast) {
        var label = data.isFinal ? "死神炸彈" : "炸彈";
        toast.textContent =
          "💣 " + label + " 出現！在 " + (data.holderName || "?") + " 手上";
        toast.classList.remove("hidden");
        setTimeout(function () {
          toast.classList.add("hidden");
        }, 2500);
      }
    });

    _socket.on("hotpotato:bomb_passed", function (data) {
      if (_audio) _audio.playSfx("pass");
      var toast = el("hpPassToast");
      if (toast) {
        toast.textContent =
          "💨 " + data.fromName + " → " + data.toName;
        toast.classList.remove("hidden");
        setTimeout(function () {
          toast.classList.add("hidden");
        }, 1200);
      }
    });

    _socket.on("hotpotato:panic", function (data) {
      showFloatPenalty(data.playerId, data.penalty);
    });

    _socket.on("hotpotato:explosion", function (data) {
      if (_audio) _audio.playSfx("explosion");
      var toast = el("hpSpawnToast");
      if (toast) {
        toast.textContent =
          "💥 " + (data.holderName || "?") + " 被炸！-" + data.penalty;
        toast.classList.remove("hidden");
        setTimeout(function () {
          toast.classList.add("hidden");
        }, 3000);
      }
    });

    _socket.on("game:settlement", function () {
      if (_stateTimer) {
        clearInterval(_stateTimer);
        _stateTimer = null;
      }
      if (_audio) _audio.stopBgm();
    });

    _socket.on("party:return_lobby", function () {
      hide();
      if (_stateTimer) {
        clearInterval(_stateTimer);
        _stateTimer = null;
      }
      if (_audio) _audio.stopBgm();
      _lastSnapshot = null;
      var confirmBtn = el("hpConfirmStartBtn");
      if (confirmBtn) {
        confirmBtn.disabled = true;
        confirmBtn.textContent = "開始遊戲（等待教學完成）";
      }
      var skipBtn = el("hpSkipTutorialBtn");
      if (skipBtn) skipBtn.disabled = false;
      var startTutorialBtn = el("hpStartTutorialBtn");
      if (startTutorialBtn) startTutorialBtn.disabled = false;
    });
  }

  function init(socket, helpers) {
    _socket = socket;
    _audio = (helpers && helpers.audio) || null;
    bindEvents();
  }

  global.HotPotatoHost = { init, show, hide };
})(window);
