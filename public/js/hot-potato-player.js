/**
 * hot-potato-player.js — 燙手山芋玩家端
 * 依賴 ReactionShake (reaction-shake.js)
 */
(function (global) {
  "use strict";

  let _socket = null;
  let _myThreshold = 15;
  let _calibrated = false;
  let _score = 0;
  let _holdingBomb = false;
  let _hideTimer = false;
  let _shakeActive = false;
  let _timer = null;

  function el(id) {
    return document.getElementById(id);
  }

  function showSub(name) {
    ["hpTutorial", "hpPlay"].forEach(function (s) {
      var node = el(s);
      if (node) node.classList.toggle("hidden", s !== name);
    });
  }

  function flashScreen(color) {
    var overlay = el("hpFlashOverlay");
    if (!overlay) return;
    var map = {
      emerald: "rgba(52,211,153,0.4)",
      red: "rgba(239,68,68,0.55)",
      amber: "rgba(251,191,36,0.45)",
      purple: "rgba(168,85,247,0.45)",
    };
    overlay.style.backgroundColor = map[color] || map.emerald;
    overlay.style.opacity = "1";
    setTimeout(function () {
      overlay.style.opacity = "0";
    }, 350);
  }

  function setPlayMode(mode) {
    var shell = el("hpPlayShell");
    if (!shell) return;
    shell.classList.remove("hp-mode-safe", "hp-mode-danger", "hp-mode-death");
    if (mode === "danger") shell.classList.add("hp-mode-danger");
    else if (mode === "death") shell.classList.add("hp-mode-death");
    else shell.classList.add("hp-mode-safe");
  }

  function updateScoreDisplay() {
    var scoreEl = el("hpPlayScore");
    if (scoreEl) scoreEl.textContent = String(_score) + " 分";
  }

  function vibrateDanger() {
    if (navigator.vibrate) navigator.vibrate([200, 80, 200]);
  }

  // ── 教學 ────────────────────────────────────────────────

  function showTutorial(data) {
    _score = 0;
    _calibrated = false;
    showSub("hpTutorial");
    setTutorialPhase("intro");
  var hint = el("hpCountdownHint");
  if (hint) hint.textContent = "等待主機開始教學倒數…";
    var prog = el("hpCalibProgress");
    if (prog) prog.textContent = "0 / " + (data.totalPlayers || "?") + " 人完成校準";

    if (ReactionShake.needsPermission()) {
      var btn = el("hpEnableShakeBtn");
      if (btn) {
        btn.classList.remove("hidden");
        btn.onclick = function () {
          btn.classList.add("hidden");
          btn.onclick = null;
          startListeningForCalibration();
        };
      }
    } else {
      startListeningForCalibration();
    }
  }

  function startListeningForCalibration() {
    ReactionShake.startCalibration({
      onData: function () {},
      onCalibrated: function (threshold, peak) {
        if (_calibrated) return;
        _calibrated = true;
        _myThreshold = threshold;
        ["hpTutorialStatus", "hpCountdownCalibStatus", "hpReadyCalibStatus"].forEach(
          function (id) {
            var s = el(id);
            if (s) s.textContent = "✅ 校準完成！";
          }
        );
        flashScreen("emerald");
        _socket.emit("player:shake_calibration", { peak: peak });
      },
    });
  }

  function setTutorialPhase(phase) {
    var intro = el("hpTutorialIntro");
    var countdownEl = el("hpTutorialCountdown");
    var readyEl = el("hpTutorialReady");

    if (phase === "countdown" || phase === "shake") {
      if (intro) intro.classList.add("hidden");
      if (countdownEl) countdownEl.classList.remove("hidden");
      if (readyEl) readyEl.classList.add("hidden");
    } else if (phase === "ready") {
      if (intro) intro.classList.add("hidden");
      if (countdownEl) countdownEl.classList.add("hidden");
      if (readyEl) readyEl.classList.remove("hidden");
    } else {
      if (intro) intro.classList.remove("hidden");
      if (countdownEl) countdownEl.classList.add("hidden");
      if (readyEl) readyEl.classList.add("hidden");
    }
  }

  function handleTutorialCountdown(value) {
    setTutorialPhase("countdown");
    var numEl = el("hpCountdownNum");
    if (!numEl) return;
    if (value > 0) {
      numEl.textContent = String(value);
      numEl.className = "font-black tabular-nums text-white leading-none";
    } else {
      numEl.textContent = "0!";
      numEl.className = "font-black tabular-nums text-amber-300 leading-none";
      flashScreen("amber");
      var hint = el("hpCountdownHint");
      if (hint) hint.textContent = "現在晃動手機！";
    }
  }

  function handleTutorialShake() {
    setTutorialPhase("shake");
    var hint = el("hpCountdownHint");
    if (hint) hint.textContent = "現在晃動手機！";
  }

  function handleTutorialReady(data) {
    setTutorialPhase("ready");
    var prog = el("hpCalibProgress");
    if (prog) {
      prog.textContent =
        data.calibratedCount + " / " + data.totalPlayers + " 人完成校準";
    }
    ReactionShake.stopCalibration();
  }

  // ── 遊戲中 ────────────────────────────────────────────────

  function showPlay() {
    showSub("hpPlay");
    _shakeActive = false;
    setPlayMode("safe");
    updateScoreDisplay();
    var status = el("hpPlayStatus");
    if (status) status.textContent = "安全！空手持續加分中…";
    var bombHint = el("hpBombHint");
    if (bombHint) bombHint.textContent = "";
    startShakeForGame();
  }

  function startShakeForGame() {
    ReactionShake.stopGameDetection();
    ReactionShake.startGameDetection({
      threshold: _myThreshold,
      onShake: function () {
        if (_shakeActive) return;
        _shakeActive = true;
        _socket.emit("player:hotpotato_shake");
        setTimeout(function () {
          _shakeActive = false;
        }, 700);
      },
    });
  }

  function renderBombList(data, myId) {
    var listEl = el("hpBombList");
    if (!listEl) return;
    var bombs = data.bombs || [];
    var players = data.players || [];
    if (bombs.length === 0) {
      listEl.innerHTML = '<p class="text-slate-500">尚未投放炸彈</p>';
      return;
    }

    var rows = bombs
      .slice()
      .sort(function (a, b) {
        return (a.remainingMs || 0) - (b.remainingMs || 0);
      })
      .map(function (b, idx) {
        var holder = players.find(function (p) {
          return p.id === b.holderId;
        });
        var mine = b.holderId === myId;
        var owner = mine ? "你" : holder ? holder.name : "?";
        var timeText = b.hideTimer ? "???" : (b.remainingMs / 1000).toFixed(1) + "s";
        var dangerClass = mine ? "text-rose-300" : "text-slate-200";
        var finalTag = b.isFinal ? " ☠️" : "";
        return (
          '<div class="flex items-center justify-between rounded-md bg-slate-800/70 px-2 py-1 ' +
          dangerClass +
          '">' +
          "<span>#" +
          (idx + 1) +
          finalTag +
          " → " +
          owner +
          "</span>" +
          '<span class="font-mono tabular-nums">' +
          timeText +
          "</span></div>"
        );
      });

    listEl.innerHTML = rows.join("");
  }

  function onState(data) {
    if (data.state !== "playing") return;
    var myId = _myPlayerId;
    if (!myId) return;

    var me = (data.players || []).find(function (p) {
      return p.id === myId;
    });
    if (!me) return;

    _score = me.score || 0;
    _holdingBomb = !!me.holdingBomb;
    updateScoreDisplay();

    var myHeldBombs = (data.bombs || []).filter(function (b) {
      return b.holderId === myId;
    });
    var heldBomb = myHeldBombs[0] || null;
    var nearestBomb = myHeldBombs
      .slice()
      .sort(function (a, b) {
        return (a.remainingMs || 0) - (b.remainingMs || 0);
      })[0] || null;
    _hideTimer = nearestBomb && nearestBomb.hideTimer;

    var status = el("hpPlayStatus");
    var bombHint = el("hpBombHint");
    var timerEl = el("hpBombTimer");
    renderBombList(data, myId);

    if (_holdingBomb) {
      if (_hideTimer) {
        setPlayMode("death");
        if (status) {
          status.textContent =
            myHeldBombs.length > 1
              ? "☠️ 你手上有 " + myHeldBombs.length + " 顆炸彈！快傳出去！"
              : "☠️ 死神炸彈！快傳出去！";
        }
        if (timerEl) timerEl.textContent = "???";
        vibrateDanger();
      } else {
        setPlayMode("danger");
        if (status) {
          status.textContent =
            myHeldBombs.length > 1
              ? "💣 你手上有 " + myHeldBombs.length + " 顆炸彈！"
              : "💣 炸彈在你手上！快晃動傳出去！";
        }
        if (timerEl && nearestBomb) {
          timerEl.textContent = (nearestBomb.remainingMs / 1000).toFixed(1) + "s";
        }
        vibrateDanger();
      }
      if (bombHint) {
        bombHint.textContent =
          myHeldBombs.length > 1
            ? "優先看清單最上方（最先爆炸）"
            : "用力晃動手機傳遞";
      }
    } else {
      setPlayMode("safe");
      if (status) {
        var iv = data.scoreIntervalMs != null ? data.scoreIntervalMs : 500;
        var pt = data.scorePerInterval != null ? data.scorePerInterval : 1;
        status.textContent = "✅ 安全！每 " + iv + " 毫秒 +" + pt;
      }
      if (timerEl) timerEl.textContent = "";
      if (bombHint) {
        var others = (data.bombs || [])
          .map(function (b) {
            var holder = (data.players || []).find(function (p) {
              return p.id === b.holderId;
            });
            return holder ? holder.name : "?";
          })
          .filter(Boolean);
        bombHint.textContent =
          others.length > 0
            ? "炸彈在：" + others.join("、")
            : "目前場上安全…";
      }
    }
  }

  let _myPlayerId = null;

  function bindEvents() {
    _socket.on("hotpotato:tutorial_start", function (data) {
      showTutorial(data);
    });

    _socket.on("hotpotato:tutorial_countdown", function (data) {
      handleTutorialCountdown(data.value);
    });

    _socket.on("hotpotato:tutorial_shake", function () {
      handleTutorialShake();
    });

    _socket.on("hotpotato:tutorial_ready", function (data) {
      handleTutorialReady(data);
    });

    _socket.on("hotpotato:calibration_progress", function (data) {
      var prog = el("hpCalibProgress");
      if (prog) {
        prog.textContent =
          data.calibratedCount + " / " + data.totalPlayers + " 人完成校準";
      }
    });

    _socket.on("hotpotato:game_start", function () {
      showPlay();
    });

    _socket.on("hotpotato:state", onState);

    _socket.on("hotpotato:penalty", function (data) {
      _score = data.score != null ? data.score : _score;
      updateScoreDisplay();
      flashScreen("purple");
      var status = el("hpPlayStatus");
      if (status) status.textContent = "⚠️ " + (data.message || "空手別亂晃！");
      var penaltyEl = el("hpPenaltyFlash");
      if (penaltyEl) {
        penaltyEl.textContent = "-" + (data.penalty || 50);
        penaltyEl.classList.remove("hidden");
        setTimeout(function () {
          penaltyEl.classList.add("hidden");
        }, 1500);
      }
      if (navigator.vibrate) navigator.vibrate(300);
    });

    _socket.on("hotpotato:exploded", function (data) {
      _score = data.score != null ? data.score : _score;
      updateScoreDisplay();
      flashScreen("red");
      var status = el("hpPlayStatus");
      if (status) status.textContent = "💥 爆炸！-" + (data.penalty || 100);
      setPlayMode("safe");
      if (navigator.vibrate) navigator.vibrate([400, 100, 400, 100, 400]);
    });

    _socket.on("game:settlement", function () {
      ReactionShake.stopAll();
      if (_timer) clearInterval(_timer);
    });

    _socket.on("party:return_lobby", function () {
      stop();
    });
  }

  function init(socket, opts) {
    _socket = socket;
    if (opts && opts.playerId) _myPlayerId = opts.playerId;
    bindEvents();
  }

  function setPlayerId(id) {
    _myPlayerId = id;
  }

  function stop() {
    ReactionShake.stopAll();
    if (_timer) clearInterval(_timer);
    _holdingBomb = false;
    _calibrated = false;
    _shakeActive = false;
  }

  global.HotPotatoPlayer = { init, setPlayerId, stop };
})(window);
