/**
 * reaction-player.js — 反應大賽玩家端狀態機
 *
 * 計分制：正確舉手 +1，誤舉/漏舉無出局
 *
 * 依賴：socket (全域)、ReactionShake (reaction-shake.js)
 */
(function (global) {
  "use strict";

  let _socket = null;
  let _myNumber = null;
  let _myThreshold = 15;
  let _correctRaises = 0;
  let _shakeActive = false;
  let _calibrated = false;
  let _memorizeTimer = null;
  let _feedbackTimer = null;
  let _iOSPermissionGranted = false;

  // ── 元素存取 ──────────────────────────────────────────────

  function el(id) { return document.getElementById(id); }

  function showSub(name) {
    ["reactionTutorial", "reactionMemorize", "reactionPlay"].forEach(function (s) {
      var node = el(s);
      if (node) node.classList.toggle("hidden", s !== name);
    });
  }

  // ── 工具 ─────────────────────────────────────────────────

  function flashScreen(color) {
    var overlay = el("rxFlashOverlay");
    if (!overlay) return;
    var colorMap = {
      emerald: "rgba(52,211,153,0.35)",
      red: "rgba(239,68,68,0.5)",
      amber: "rgba(251,191,36,0.4)",
    };
    overlay.style.backgroundColor = colorMap[color] || colorMap.emerald;
    overlay.style.opacity = "1";
    setTimeout(function () { overlay.style.opacity = "0"; }, 350);
  }

  // ── 教學畫面 ──────────────────────────────────────────────

  function showTutorial(data) {
    _correctRaises = 0;
    _calibrated = false;
    showSub("reactionTutorial");
    setTutorialPhase("intro");
    updateCalibProgress(0, data.totalPlayers || "?");
  var hintEl = el("rxCountdownHint");
  if (hintEl) hintEl.textContent = "等待主機開始教學倒數…";

    if (ReactionShake.needsPermission()) {
      var btn = el("rxEnableShakeBtn");
      if (btn) {
        btn.classList.remove("hidden");
        btn.onclick = function () {
          btn.classList.add("hidden");
          btn.onclick = null;
          _iOSPermissionGranted = true;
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
        ["rxTutorialStatus", "rxCountdownCalibStatus", "rxReadyCalibStatus"].forEach(function (id) {
          var statusEl = el(id);
          if (statusEl) statusEl.textContent = "✅ 校準完成！";
        });
        flashScreen("emerald");
        _socket.emit("player:shake_calibration", { peak });
      },
    });
  }

  function setTutorialPhase(phase) {
    var intro = el("rxTutorialIntro");
    var countdownEl = el("rxTutorialCountdown");
    var readyEl = el("rxTutorialReady");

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
    var numEl = el("rxCountdownNum");
    if (!numEl) return;
    if (value > 0) {
      numEl.textContent = String(value);
      numEl.className = "font-black tabular-nums text-white leading-none";
      numEl.style.fontSize = "clamp(6rem,40vw,14rem)";
      var hintEl = el("rxCountdownHint");
      if (hintEl) hintEl.textContent = "準備好了嗎？";
    } else {
      numEl.textContent = "0!";
      numEl.className = "font-black tabular-nums text-amber-300 leading-none rx-number-pop";
      numEl.style.fontSize = "clamp(6rem,40vw,14rem)";
      flashScreen("amber");
      var hintEl = el("rxCountdownHint");
      if (hintEl) hintEl.textContent = "現在晃動手機！";
    }
    if (_calibrated) {
      var cs = el("rxCountdownCalibStatus");
      if (cs) cs.textContent = "✅ 校準完成！";
    }
  }

  function handleTutorialShake() {
    setTutorialPhase("shake");
    var numEl = el("rxCountdownNum");
    if (numEl) {
      numEl.textContent = "0!";
      numEl.className = "font-black tabular-nums text-amber-300 leading-none";
      numEl.style.fontSize = "clamp(6rem,40vw,14rem)";
    }
    var hintEl = el("rxCountdownHint");
    if (hintEl) hintEl.textContent = "現在晃動手機！";
  }

  function handleTutorialReady(data) {
    setTutorialPhase("ready");
    updateCalibProgress(data.calibratedCount, data.totalPlayers);
    if (_calibrated) {
      var rs = el("rxReadyCalibStatus");
      if (rs) rs.textContent = "✅ 校準完成！";
    }
    ReactionShake.stopCalibration();
  }

  function updateCalibProgress(done, total) {
    var prog = el("rxCalibProgress");
    if (prog) prog.textContent = done + " / " + total + " 人完成校準";
  }

  // ── 看牌畫面 ─────────────────────────────────────────────

  function showMemorize(data) {
    _myNumber = data.myNumber;
    showSub("reactionMemorize");

    var numEl = el("rxMemorizeNumber");
    var groupEl = el("rxMemorizeGroup");
    var cdEl = el("rxMemorizeCountdown");
    var barEl = el("rxMemorizeBar");
    var scoreEl = el("rxMemorizeScore");

    if (numEl) {
      numEl.textContent = String(_myNumber);
      numEl.classList.remove("rx-number-pop");
      void numEl.offsetWidth;
      numEl.classList.add("rx-number-pop");
    }
    if (groupEl) groupEl.textContent = "第 " + data.group + " / " + data.totalGroups + " 組";
    if (scoreEl) scoreEl.textContent = "正確 " + _correctRaises + " 次";

    var totalMs = Math.max(1, data.memorizeEndsAt - Date.now());
    var startMs = Date.now();

    // 重設進度條
    if (barEl) { barEl.style.transition = "none"; barEl.style.width = "100%"; }

    clearInterval(_memorizeTimer);
    _memorizeTimer = setInterval(function () {
      var elapsed = Date.now() - startMs;
      var remaining = Math.max(0, data.memorizeEndsAt - Date.now());
      var pct = Math.max(0, remaining / totalMs);

      if (cdEl) cdEl.textContent = Math.ceil(remaining / 1000);
      if (barEl) {
        barEl.style.transition = "none";
        barEl.style.width = (pct * 100) + "%";
        barEl.style.background = pct > 0.4 ? "#f59e0b" : "#ef4444";
      }
      if (remaining <= 0) clearInterval(_memorizeTimer);
    }, 100);
  }

  // ── 遊戲畫面 ─────────────────────────────────────────────

  function showPlay() {
    showSub("reactionPlay");
    _shakeActive = false;

    var numEl = el("rxPlayMyNumber");
    var statusEl = el("rxPlayStatus");
    var scoreEl = el("rxPlayScore");
    if (numEl) numEl.textContent = String(_myNumber || "?");
    if (statusEl) statusEl.textContent = "注意主機螢幕！是你的數字就晃動手機！";
    if (scoreEl) scoreEl.textContent = "正確 " + _correctRaises + " 次";

    startShakeForRound();
  }

  function startShakeForRound() {
    ReactionShake.stopGameDetection();
    ReactionShake.startGameDetection({
      threshold: _myThreshold,
      onShake: function () {
        if (!_shakeActive) {
          _shakeActive = true;
          _socket.emit("player:raise_hand");
          flashScreen("emerald");
          var statusEl = el("rxPlayStatus");
          if (statusEl) statusEl.textContent = "✋ 已舉手！";
        }
      },
    });
  }

  // ── 回合回饋 ─────────────────────────────────────────────

  function showRoundFeedback(outcome, correctRaises) {
    _correctRaises = correctRaises;
    _shakeActive = false;
    ReactionShake.stopGameDetection();

    var statusEl = el("rxPlayStatus");
    var scoreEl = el("rxPlayScore");
    if (scoreEl) scoreEl.textContent = "正確 " + correctRaises + " 次";

    clearTimeout(_feedbackTimer);
    if (outcome === "correct") {
      flashScreen("emerald");
      if (navigator.vibrate) navigator.vibrate(100);
      // 區分「主動舉手」和「正確沒舉手」
      // 若有舉手（_shakeActive 在停偵測前已被設定），顯示舉手訊息；否則顯示沒舉
      if (statusEl) statusEl.textContent = "✅ 正確 +" + 1;
    } else if (outcome === "wrong") {
      flashScreen("red");
      if (statusEl) statusEl.textContent = "❌ 誤舉手";
    } else if (outcome === "miss") {
      if (statusEl) statusEl.textContent = "⏰ 應舉手但沒舉";
    } else {
      if (statusEl) statusEl.textContent = "等待下一題…";
    }
  }

  // ── Socket 事件綁定 ───────────────────────────────────────

  function bindEvents() {
    _socket.on("reaction:tutorial_start", function (data) {
      showTutorial(data);
    });

    _socket.on("reaction:tutorial_countdown", function (data) {
      handleTutorialCountdown(data.value);
    });

    _socket.on("reaction:tutorial_shake", function () {
      handleTutorialShake();
    });

    _socket.on("reaction:tutorial_ready", function (data) {
      handleTutorialReady(data);
    });

    _socket.on("reaction:calibration_progress", function (data) {
      updateCalibProgress(data.calibratedCount, data.totalPlayers);
    });

    _socket.on("reaction:numbers_assign", function (data) {
      ReactionShake.stopAll();
      clearInterval(_memorizeTimer);
      showMemorize(data);
    });

    _socket.on("reaction:round_start", function () {
      clearInterval(_memorizeTimer);
      showPlay();
    });

    _socket.on("reaction:round_feedback", function (data) {
      showRoundFeedback(data.outcome, data.correctRaises);
    });

    _socket.on("reaction:round_result", function () {
      // 若沒收到個人 feedback（陷阱題旁觀者等），僅停止偵測
      if (!_shakeActive) {
        ReactionShake.stopGameDetection();
        var statusEl = el("rxPlayStatus");
        if (statusEl && statusEl.textContent === "注意主機螢幕！是你的數字就晃動手機！") {
          statusEl.textContent = "等待下一題…";
        }
      }
    });

    _socket.on("game:settlement", function () {
      ReactionShake.stopAll();
      clearInterval(_memorizeTimer);
    });

    _socket.on("party:return_lobby", function () {
      stop();
    });
  }

  // ── 公開介面 ─────────────────────────────────────────────

  function init(socket) {
    _socket = socket;
    bindEvents();
  }

  function stop() {
    ReactionShake.stopAll();
    clearInterval(_memorizeTimer);
    clearTimeout(_feedbackTimer);
    _myNumber = null;
    _correctRaises = 0;
    _shakeActive = false;
    _calibrated = false;
    _iOSPermissionGranted = false;
  }

  global.ReactionPlayer = { init, stop };
})(window);
