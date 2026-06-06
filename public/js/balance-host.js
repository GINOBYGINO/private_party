/**
 * balance-host.js — 平衡挑戰主機端（Canvas 戰場）
 */
(function (global) {
  "use strict";

  let _socket = null;
  let _audio = null;
  let _canvas = null;
  let _ctx = null;
  let _rafId = null;
  let _prevSnapshot = null;
  let _currSnapshot = null;
  let _snapshotAt = 0;
  let _particles = [];
  let _w = 800;
  let _h = 600;

  function el(id) {
    return document.getElementById(id);
  }

  function show() {
    var panel = el("balancePanel");
    if (panel) {
      panel.classList.remove("hidden");
      panel.classList.add("flex");
    }
    resizeCanvas();
  }

  function hide() {
    var panel = el("balancePanel");
    if (panel) {
      panel.classList.add("hidden");
      panel.classList.remove("flex");
    }
    stopRaf();
  }

  function setPhase(phaseId) {
    ["balHostTutorialPhase", "balHostPlayPhase"].forEach(function (id) {
      var node = el(id);
      if (node) node.classList.toggle("hidden", id !== phaseId);
    });
  }

  function resizeCanvas() {
    if (!_canvas) return;
    var parent = _canvas.parentElement;
    if (!parent) return;
    var dpr = window.devicePixelRatio || 1;
    _w = parent.clientWidth || 800;
    _h = parent.clientHeight || 500;
    _canvas.width = _w * dpr;
    _canvas.height = _h * dpr;
    _canvas.style.width = _w + "px";
    _canvas.style.height = _h + "px";
    if (_ctx) _ctx.setTransform(dpr, 0, 0, dpr, 0, 0);
  }

  function normToScreen(x, y) {
    var cx = _w / 2;
    var cy = _h / 2;
    var scale = Math.min(_w, _h) * 0.42;
    return { x: cx + x * scale, y: cy + y * scale, scale: scale };
  }

  function lerp(a, b, t) {
    return a + (b - a) * t;
  }

  function getInterpPlayers() {
    if (!_currSnapshot) return [];
    var players = _currSnapshot.players || [];
    if (!_prevSnapshot || _prevSnapshot.state !== "playing") {
      return players;
    }
    var elapsed = Date.now() - _snapshotAt;
    var t = Math.min(1, elapsed / 80);
    var prevMap = {};
    (_prevSnapshot.players || []).forEach(function (p) {
      prevMap[p.id] = p;
    });
    return players.map(function (p) {
      var prev = prevMap[p.id];
      if (!prev) return p;
      return {
        id: p.id,
        name: p.name,
        avatarEmoji: p.avatarEmoji,
        avatarColor: p.avatarColor,
        alive: p.alive,
        x: lerp(prev.x, p.x, t),
        y: lerp(prev.y, p.y, t),
      };
    });
  }

  function spawnEliminationParticles(x, y, color) {
    for (var i = 0; i < 12; i++) {
      var angle = (i / 12) * Math.PI * 2;
      _particles.push({
        x: x,
        y: y,
        vx: Math.cos(angle) * (2 + Math.random() * 4),
        vy: Math.sin(angle) * (2 + Math.random() * 4),
        life: 1,
        color: color || "#f472b6",
      });
    }
  }

  function drawGrid(ctx) {
    ctx.strokeStyle = "rgba(51, 65, 85, 0.45)";
    ctx.lineWidth = 1;
    var step = 40;
    for (var x = 0; x < _w; x += step) {
      ctx.beginPath();
      ctx.moveTo(x, 0);
      ctx.lineTo(x, _h);
      ctx.stroke();
    }
    for (var y = 0; y < _h; y += step) {
      ctx.beginPath();
      ctx.moveTo(0, y);
      ctx.lineTo(_w, y);
      ctx.stroke();
    }
  }

  function drawZone(ctx, zone) {
    if (!zone) return;
    var c = normToScreen(zone.x, zone.y);
    var r = zone.r * c.scale;

    ctx.save();
    ctx.fillStyle = "rgba(127, 29, 29, 0.22)";
    ctx.fillRect(0, 0, _w, _h);

    ctx.beginPath();
    ctx.arc(c.x, c.y, r, 0, Math.PI * 2);
    ctx.fillStyle = "rgba(15, 23, 42, 0.55)";
    ctx.fill();

    ctx.beginPath();
    ctx.arc(c.x, c.y, r, 0, Math.PI * 2);
    var grad = ctx.createRadialGradient(c.x, c.y, r * 0.2, c.x, c.y, r);
    grad.addColorStop(0, "rgba(34, 211, 238, 0.12)");
    grad.addColorStop(1, "rgba(34, 211, 238, 0.02)");
    ctx.fillStyle = grad;
    ctx.fill();

    ctx.strokeStyle = "rgba(34, 211, 238, 0.85)";
    ctx.lineWidth = 3;
    ctx.shadowColor = "rgba(34, 211, 238, 0.9)";
    ctx.shadowBlur = 12;
    ctx.stroke();
    ctx.restore();
  }

  function drawPlayers(ctx, players, playerRadius) {
    var pr = playerRadius || 0.04;
    players.forEach(function (p) {
      if (!p.alive) return;
      var pos = normToScreen(p.x, p.y);
      var r = pr * pos.scale;
      var color = p.avatarColor || "#38bdf8";

      ctx.beginPath();
      ctx.arc(pos.x, pos.y, r, 0, Math.PI * 2);
      ctx.fillStyle = color;
      ctx.shadowColor = color;
      ctx.shadowBlur = 10;
      ctx.fill();
      ctx.shadowBlur = 0;

      ctx.fillStyle = "#f8fafc";
      ctx.font = "bold 11px system-ui, sans-serif";
      ctx.textAlign = "center";
      ctx.fillText(p.name || "?", pos.x, pos.y - r - 6);
    });
  }

  function drawParticles(ctx) {
    _particles = _particles.filter(function (pt) {
      pt.x += pt.vx;
      pt.y += pt.vy;
      pt.life -= 0.04;
      if (pt.life <= 0) return false;
      ctx.globalAlpha = pt.life;
      ctx.fillStyle = pt.color;
      ctx.beginPath();
      ctx.arc(pt.x, pt.y, 4 * pt.life, 0, Math.PI * 2);
      ctx.fill();
      ctx.globalAlpha = 1;
      return true;
    });
  }

  function renderFrame() {
    if (!_ctx || !_canvas) return;
    _ctx.clearRect(0, 0, _w, _h);
    _ctx.fillStyle = "#020617";
    _ctx.fillRect(0, 0, _w, _h);
    drawGrid(_ctx);

    var snap = _currSnapshot;
    if (!snap) return;

    drawZone(_ctx, snap.zone);
    var players = getInterpPlayers();
    drawPlayers(_ctx, players, snap.playerRadius);
    drawParticles(_ctx);
  }

  function startRaf() {
    stopRaf();
    function loop() {
      renderFrame();
      _rafId = requestAnimationFrame(loop);
    }
    _rafId = requestAnimationFrame(loop);
  }

  function stopRaf() {
    if (_rafId) {
      cancelAnimationFrame(_rafId);
      _rafId = null;
    }
  }

  function updateHud(data) {
    var secEl = el("balGameSec");
    if (secEl && data.gameEndsAt) {
      secEl.textContent = String(Math.max(0, Math.ceil((data.gameEndsAt - Date.now()) / 1000)));
    }
    var aliveEl = el("balAliveCount");
    if (aliveEl) {
      aliveEl.textContent = String(data.aliveCount != null ? data.aliveCount : "?");
    }
    var list = el("balAliveList");
    if (!list) return;
    var html = "";
    (data.players || []).forEach(function (p) {
      var cls = p.alive ? "text-emerald-300" : "text-slate-500 line-through";
      html +=
        '<li class="' +
        cls +
        ' flex justify-between gap-2"><span>' +
        (p.avatarEmoji || "⚖️") +
        " " +
        escapeHtml(p.name) +
        '</span><span class="tabular-nums">' +
        Math.floor((p.survivalMs || 0) / 1000) +
        "s</span></li>";
    });
    list.innerHTML = html;
  }

  function escapeHtml(s) {
    return String(s)
      .replace(/&/g, "&amp;")
      .replace(/</g, "&lt;")
      .replace(/>/g, "&gt;");
  }

  function onState(data) {
    _prevSnapshot = _currSnapshot;
    _currSnapshot = data;
    _snapshotAt = Date.now();
    if (data.state === "playing") {
      setPhase("balHostPlayPhase");
    }
    updateHud(data);
  }

  function showTutorialPhase(data) {
    setPhase("balHostTutorialPhase");
    var prog = el("balHostCalibProgress");
    if (prog) {
      prog.textContent =
        "校準進度：0 / " + (data && data.totalPlayers ? data.totalPlayers : "?") + " 人完成";
    }
    var cd = el("balHostCountdown");
    if (cd) cd.textContent = "校準中";
    var hint = el("balHostCountdownHint");
    if (hint) hint.textContent = "請玩家拿起手機校準並確認方向";
    var confirmBtn = el("balConfirmStartBtn");
    if (confirmBtn) {
      confirmBtn.disabled = true;
      confirmBtn.textContent = "開始遊戲（等待校準完成）";
    }
    var startTutorialBtn = el("balStartTutorialBtn");
    if (startTutorialBtn) startTutorialBtn.disabled = false;
  }

  function onTutorialReady(data) {
    var prog = el("balHostCalibProgress");
    if (prog) {
      prog.textContent =
        "校準進度：" +
        data.calibratedCount +
        " / " +
        data.totalPlayers +
        " 人完成";
    }
    var confirmBtn = el("balConfirmStartBtn");
    if (confirmBtn) {
      confirmBtn.disabled = false;
      confirmBtn.textContent = "開始遊戲";
    }
  }

  function showPlayCountdown(value) {
    setPhase("balHostPlayPhase");
    resizeCanvas();
    startRaf();
    var wrap = el("balHostPlayCountdownWrap");
    var cd = el("balHostPlayCountdown");
    var hint = el("balHostPlayCountdownHint");
    if (wrap) wrap.classList.remove("hidden");
    if (cd) cd.textContent = value > 0 ? String(value) : "開始！";
    if (hint) {
      hint.textContent =
        value > 0 ? "玩家可拿起手機，倒數後開始移動" : "遊戲進行中！";
    }
  }

  function onPlayingBegin() {
    var wrap = el("balHostPlayCountdownWrap");
    if (wrap) wrap.classList.add("hidden");
    if (_audio) {
      _audio.startBgm("balance");
      _audio.playSfx("start");
    }
  }

  function onGameStart() {
    setPhase("balHostPlayPhase");
    resizeCanvas();
    startRaf();
  }

  function bindEvents() {
    _socket.on("balance:tutorial_start", function (data) {
      show();
      showTutorialPhase(data);
    });

    _socket.on("balance:tutorial_level", function () {
      var cd = el("balHostCountdown");
      if (cd) cd.textContent = "校準中";
      var hint = el("balHostCountdownHint");
      if (hint) hint.textContent = "請玩家拿起手機校準並確認方向";
      var confirmBtn = el("balConfirmStartBtn");
      if (confirmBtn) {
        confirmBtn.disabled = true;
        confirmBtn.textContent = "開始遊戲（等待校準完成）";
      }
    });

    _socket.on("balance:tutorial_ready", onTutorialReady);

    _socket.on("balance:calibration_progress", function (data) {
      var prog = el("balHostCalibProgress");
      if (prog) {
        prog.textContent =
          "校準進度：" +
          data.calibratedCount +
          " / " +
          data.totalPlayers +
          " 人完成";
      }
    });

    _socket.on("balance:game_start", onGameStart);

    _socket.on("balance:play_countdown", function (data) {
      if (_audio && data && data.value > 0) _audio.playSfx("tick");
      showPlayCountdown(data.value);
    });

    _socket.on("balance:playing_begin", onPlayingBegin);

    _socket.on("balance:state", onState);

    _socket.on("balance:player_eliminated", function (data) {
      if (_audio) _audio.playSfx("explosion");
      var p = (_currSnapshot && _currSnapshot.players) || [];
      var found = p.find(function (x) {
        return x.id === data.playerId;
      });
      if (found) {
        var pos = normToScreen(found.x, found.y);
        spawnEliminationParticles(pos.x, pos.y, data.avatarColor);
      }
      var toast = el("balElimToast");
      if (toast) {
        toast.textContent = "💨 " + (data.name || "?") + " 出局！";
        toast.classList.remove("hidden");
        setTimeout(function () {
          toast.classList.add("hidden");
        }, 2200);
      }
    });

    _socket.on("game:settlement", function () {
      stopRaf();
      if (_audio) _audio.stopBgm();
    });

    _socket.on("party:return_lobby", function () {
      hide();
      stopRaf();
      _particles = [];
      _prevSnapshot = null;
      _currSnapshot = null;
      if (_audio) _audio.stopBgm();
      var confirmBtn = el("balConfirmStartBtn");
      if (confirmBtn) {
        confirmBtn.disabled = true;
        confirmBtn.textContent = "開始遊戲（等待教學完成）";
      }
      var skipBtn = el("balSkipTutorialBtn");
      if (skipBtn) skipBtn.disabled = false;
      var startTutorialBtn = el("balStartTutorialBtn");
      if (startTutorialBtn) startTutorialBtn.disabled = false;
    });
  }

  function init(socket, helpers) {
    _socket = socket;
    _audio = (helpers && helpers.audio) || null;
    _canvas = el("balanceArena");
    if (_canvas) {
      _ctx = _canvas.getContext("2d");
      window.addEventListener("resize", resizeCanvas);
    }
    bindEvents();
  }

  global.BalanceHost = { init: init, show: show, hide: hide };
})(window);
