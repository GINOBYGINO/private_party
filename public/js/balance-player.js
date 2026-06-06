/**
 * balance-player.js — 平衡挑戰玩家端
 */
(function (global) {
  "use strict";

  let _socket = null;
  let _calibrated = false;
  let _eliminated = false;
  let _tiltEmitTimer = null;
  let _playActive = false;
  let _orientReady = false;
  let _inTutorialCalib = false;
  /** @type {'neutral'|'test'|null} */
  let _calibPhase = null;
  let _flipButtonsBound = false;

  function el(id) {
    return document.getElementById(id);
  }

  function showSub(name) {
    ["balTutorial", "balPlay", "balOut"].forEach(function (s) {
      var node = el(s);
      if (node) node.classList.toggle("hidden", s !== name);
    });
  }

  function setCalibStatus(text, ok) {
    var s = el("balCalibStatus");
    if (!s) return;
    s.textContent = text || "";
    if (ok === true) s.className = "mt-4 text-sm text-emerald-400 min-h-[1.5rem]";
    else if (ok === false) s.className = "mt-4 text-sm text-amber-300 min-h-[1.5rem]";
    else s.className = "mt-4 text-sm text-slate-400 min-h-[1.5rem]";
  }

  function setTutorialHint(text) {
    var h = el("balTutorialStatus");
    if (h) h.textContent = text || "";
  }

  function showConfirmCalibBtn(show) {
    var btn = el("balConfirmCalibBtn");
    if (!btn) return;
    btn.classList.toggle("hidden", !show);
    if (show && !btn._bound) {
      btn._bound = true;
      btn.addEventListener("click", confirmCalibration);
    }
  }

  function updateFlipBtnStates() {
    var inv = BalanceOrientation.getInvert();
    var xBtn = el("balFlipXBtn");
    var yBtn = el("balFlipYBtn");
    var active = inv.x < 0;
    var activeY = inv.y < 0;
    if (xBtn) {
      xBtn.dataset.active = active ? "true" : "false";
      xBtn.setAttribute("aria-pressed", active ? "true" : "false");
    }
    if (yBtn) {
      yBtn.dataset.active = activeY ? "true" : "false";
      yBtn.setAttribute("aria-pressed", activeY ? "true" : "false");
    }
  }

  function showFlipControls(show) {
    var wrap = el("balFlipControls");
    if (wrap) wrap.classList.toggle("hidden", !show);
    if (show) {
      bindFlipButtons();
      updateFlipBtnStates();
    }
  }

  function bindFlipButtons() {
    if (_flipButtonsBound) return;
    _flipButtonsBound = true;
    var xBtn = el("balFlipXBtn");
    var yBtn = el("balFlipYBtn");
    if (xBtn) {
      xBtn.addEventListener("click", function () {
        BalanceOrientation.toggleInvertX();
        updateFlipBtnStates();
        setTutorialHint("已切換左右方向，請再試傾斜");
      });
    }
    if (yBtn) {
      yBtn.addEventListener("click", function () {
        BalanceOrientation.toggleInvertY();
        updateFlipBtnStates();
        setTutorialHint("已切換上下方向，請再試傾斜");
      });
    }
  }

  function resetCalibBubble() {
    var bubble = el("balTutorialBubble");
    if (bubble) {
      bubble.style.opacity = "1";
      bubble.style.transform = "translate(0px, 0px)";
    }
  }

  function resetTutorialUI() {
    _calibrated = false;
    _eliminated = false;
    _playActive = false;
    _orientReady = false;
    _inTutorialCalib = true;
    _calibPhase = "neutral";
    BalanceOrientation.resetCalibration();
    BalanceOrientation.resetStableCount();
    resetCalibBubble();
    showConfirmCalibBtn(false);
    showFlipControls(false);

    var playOverlay = el("balPlayCountdownOverlay");
    if (playOverlay) playOverlay.classList.add("hidden");

    showOrientPrompt(false);
    var orientBtn = el("balEnableOrientBtn");
    if (orientBtn) {
      orientBtn.disabled = false;
      orientBtn.onclick = null;
    }

    setCalibStatus("請直向拿起手機，找好你打算遊玩時的握法", false);
    setTutorialHint("");
  }

  function showOrientPrompt(show) {
    var wrap = el("balOrientPrompt");
    if (wrap) wrap.classList.toggle("hidden", !show);
  }

  function updateBubble(tiltX, tiltY, magnitude, tutorial) {
    var bubble = el(tutorial ? "balTutorialBubble" : "balanceBubble");
    var ring = el(tutorial ? "balTutorialLevelRing" : "balanceLevelRing");
    if (!bubble || !ring) return;

    var size = ring.clientWidth || 280;
    var maxOffset = size * 0.32;
    bubble.style.transform =
      "translate(" + tiltX * maxOffset + "px, " + tiltY * maxOffset + "px)";

    var t = Math.min(1, magnitude);
    var hue = 140 - t * 100;
    bubble.style.background =
      "radial-gradient(circle at 35% 35%, hsl(" +
      hue +
      ", 90%, 65%), hsl(" +
      hue +
      ", 80%, 42%))";
  }

  function formatTiltHint(t) {
    var parts = [];
    if (Math.abs(t.tiltX) > 0.08) {
      parts.push(t.tiltX > 0 ? "右傾" : "左傾");
    }
    if (Math.abs(t.tiltY) > 0.08) {
      parts.push(t.tiltY > 0 ? "後傾" : "前傾");
    }
    if (!parts.length) return "氣泡置中 — 請試著輕微傾斜手機";
    return "氣泡應往「" + parts.join("＋") + "」方向移動";
  }

  function enterCalibTestPhase() {
    if (_calibPhase === "test" || _calibrated) return;
    var zero = BalanceOrientation.captureZero();
    if (!zero) return;

    BalanceOrientation.setZero(zero);
    _calibPhase = "test";
    resetCalibBubble();
    setCalibStatus("零點已建立！請試著傾斜，確認氣泡方向", true);
    setTutorialHint("左右、前後輕微傾斜，觀察氣泡是否跟著動");
    showConfirmCalibBtn(true);
    showFlipControls(true);
    if (navigator.vibrate) navigator.vibrate(25);
  }

  function onRawForCalib(data) {
    if (_calibrated || !_inTutorialCalib || _calibPhase !== "neutral") return;

    var progress = BalanceOrientation.getStableProgress();
    if (progress > 0 && progress < 1) {
      setCalibStatus("保持握法穩定… " + Math.round(progress * 100) + "%", true);
    }

    if (BalanceOrientation.isStableForAutoCalib()) {
      enterCalibTestPhase();
      return;
    }

    if (data && data.stableFrames > 2) {
      setCalibStatus("保持握法穩定，正在建立零點…", true);
    } else {
      setCalibStatus("請直向拿起手機，找好你打算遊玩時的握法", false);
    }
  }

  function onTiltForCalib(t) {
    if (_calibPhase === "test" && !_calibrated) {
      updateBubble(t.tiltX, t.tiltY, t.magnitude, true);
      setTutorialHint(formatTiltHint(t));
    } else if (_playActive && !_eliminated) {
      updateBubble(t.tiltX, t.tiltY, t.magnitude, false);
    }
  }

  function markCalibrated() {
    if (_calibrated) return true;
    var zero = BalanceOrientation.captureZero();
    if (!zero) return false;

    _calibrated = true;
    _calibPhase = null;
    showConfirmCalibBtn(false);
    showFlipControls(false);
    setCalibStatus("✅ 校準完成！", true);
    setTutorialHint("");

    var prog = el("balCalibProgress");
    if (prog) prog.textContent = "校準完成，等待主機開始…";

    _socket.emit("player:balance_calibrate", {
      beta: zero.beta,
      gamma: zero.gamma,
    });

    if (navigator.vibrate) navigator.vibrate(40);
    return true;
  }

  function confirmCalibration() {
    if (_calibPhase !== "test" || _calibrated) return;
    markCalibrated();
  }

  function bindOrientButton() {
    var btn = el("balEnableOrientBtn");
    if (!btn) return;
    btn.disabled = false;
    btn.onclick = function () {
      btn.disabled = true;
      setCalibStatus("正在啟用陀螺儀…", null);
      BalanceOrientation.requestPermission()
        .then(function (ok) {
          if (!ok) {
            btn.disabled = false;
            setCalibStatus("無法取得權限，請在設定中允許「動作與方向」", false);
            return;
          }
          BalanceOrientation.markPermissionGranted();
          return startSensorForCalib();
        })
        .catch(function () {
          btn.disabled = false;
          setCalibStatus("無法取得感測器權限", false);
        });
    };
  }

  function startSensorForCalib() {
    showOrientPrompt(false);
    setCalibStatus("正在讀取感測器…", null);
    BalanceOrientation.startLevel({
      onRaw: onRawForCalib,
      onTilt: onTiltForCalib,
    });
    return BalanceOrientation.ensureReady().then(function (ok) {
      _orientReady = ok;
      if (!ok) {
        setCalibStatus("讀不到陀螺儀，請重新整理或點下方按鈕", false);
        if (BalanceOrientation.needsPermission()) {
          showOrientPrompt(true);
          bindOrientButton();
        }
        return false;
      }
      if (!_calibrated && _calibPhase === "neutral") {
        setCalibStatus("請直向拿起手機，找好你打算遊玩時的握法", false);
      }
      return true;
    });
  }

  function ensureSensorFlow() {
    if (
      BalanceOrientation.needsPermission() &&
      !BalanceOrientation.hasPermissionGranted()
    ) {
      showOrientPrompt(true);
      bindOrientButton();
      setCalibStatus("請先點下方按鈕啟用陀螺儀", false);
      return Promise.resolve(false);
    }
    return startSensorForCalib();
  }

  function showTutorial(data) {
    resetTutorialUI();
    showSub("balTutorial");

    var calib = el("balTutorialCalib");
    var ready = el("balTutorialReady");
    if (calib) calib.classList.remove("hidden");
    if (ready) ready.classList.add("hidden");

    var prog = el("balCalibProgress");
    if (prog) {
      prog.textContent = "0 / " + (data.totalPlayers || "?") + " 人完成校準";
    }

    ensureSensorFlow();
  }

  function handleTutorialReady(data) {
    _inTutorialCalib = false;
    _calibPhase = null;
    var calib = el("balTutorialCalib");
    var ready = el("balTutorialReady");
    if (calib) calib.classList.add("hidden");
    if (ready) ready.classList.remove("hidden");
    showOrientPrompt(false);
    showConfirmCalibBtn(false);
    showFlipControls(false);

    var prog = el("balCalibProgress");
    if (prog) {
      prog.textContent =
        data.calibratedCount + " / " + data.totalPlayers + " 人完成校準";
    }
  }

  function startTiltEmit() {
    stopTiltEmit();
    _tiltEmitTimer = setInterval(function () {
      if (!_socket || _eliminated || !_playActive) return;
      var t = BalanceOrientation.getCurrentTilt();
      _socket.emit("player:balance_tilt", {
        tiltX: t.tiltX,
        tiltY: t.tiltY,
      });
    }, 50);
  }

  function stopTiltEmit() {
    if (_tiltEmitTimer) {
      clearInterval(_tiltEmitTimer);
      _tiltEmitTimer = null;
    }
  }

  function showPlayCountdown(value) {
    var overlay = el("balPlayCountdownOverlay");
    var numEl = el("balPlayCountdownNum");
    var hint = el("balPlayCountdownHint");
    if (value <= 0) {
      if (overlay) overlay.classList.add("hidden");
      return;
    }
    if (overlay) overlay.classList.remove("hidden");
    if (numEl) numEl.textContent = String(value);
    if (hint) {
      hint.textContent =
        value >= 2 ? "保持握法，準備開始…" : "開始！傾斜手機移動氣泡";
    }
    _playActive = false;
    stopTiltEmit();
  }

  function showPlayShell() {
    showSub("balPlay");
    _eliminated = false;
    _inTutorialCalib = false;
    _calibPhase = null;
    var status = el("balPlayStatus");
    if (status) status.textContent = "倒數中：保持握法";
    BalanceOrientation.startLevel({
      onTilt: onTiltForCalib,
    });
  }

  function beginActivePlay() {
    var overlay = el("balPlayCountdownOverlay");
    if (overlay) overlay.classList.add("hidden");
    showOrientPrompt(false);

    _playActive = true;
    var status = el("balPlayStatus");
    if (status) status.textContent = "傾斜手機移動氣泡，留在安全區內！";
    startTiltEmit();
  }

  function showEliminated(data) {
    _eliminated = true;
    _playActive = false;
    stopTiltEmit();
    BalanceOrientation.stopAll();
    showSub("balOut");
    var msg = el("balOutMsg");
    if (msg) {
      msg.textContent =
        (data && data.message) ||
        "你已出局！存活 " +
          Math.floor(((data && data.survivalMs) || 0) / 1000) +
          " 秒";
    }
    if (navigator.vibrate) navigator.vibrate([120, 60, 120]);
  }

  function bindEvents() {
    _socket.on("balance:tutorial_start", showTutorial);
    _socket.on("balance:tutorial_level", function () {
      _calibrated = false;
      _inTutorialCalib = true;
      _calibPhase = "neutral";
      BalanceOrientation.resetCalibration();
      BalanceOrientation.resetStableCount();
      resetCalibBubble();
      showConfirmCalibBtn(false);
      showFlipControls(false);
      var calib = el("balTutorialCalib");
      var ready = el("balTutorialReady");
      if (calib) calib.classList.remove("hidden");
      if (ready) ready.classList.add("hidden");
      setCalibStatus("請直向拿起手機，找好你打算遊玩時的握法", false);
      setTutorialHint("");
      ensureSensorFlow();
    });
    _socket.on("balance:tutorial_ready", handleTutorialReady);
    _socket.on("balance:calibration_progress", function (data) {
      var prog = el("balCalibProgress");
      if (prog) {
        prog.textContent =
          data.calibratedCount + " / " + data.totalPlayers + " 人完成校準";
      }
    });
    _socket.on("balance:game_start", showPlayShell);
    _socket.on("balance:play_countdown", function (data) {
      showPlayCountdown(data.value);
    });
    _socket.on("balance:playing_begin", beginActivePlay);
    _socket.on("balance:eliminated", showEliminated);
    _socket.on("game:settlement", function () {
      stopTiltEmit();
      _playActive = false;
      BalanceOrientation.pause();
    });
    _socket.on("party:return_lobby", function () {
      stopTiltEmit();
      _playActive = false;
      _calibrated = false;
      _inTutorialCalib = false;
      _calibPhase = null;
      BalanceOrientation.stopAll();
    });
  }

  function init(socket) {
    _socket = socket;
    bindEvents();
  }

  function stop() {
    stopTiltEmit();
    _playActive = false;
    BalanceOrientation.stopAll();
  }

  global.BalancePlayer = {
    init: init,
    stop: stop,
  };
})(window);
