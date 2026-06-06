/**
 * balance-orientation.js — 陀螺儀 / 傾斜偵測（DeviceOrientation）
 */
(function (global) {
  "use strict";

  const MAX_TILT_DEG = 25;
  const STABLE_FRAMES = 12;
  const STABLE_THRESHOLD = 2;
  const EMIT_INTERVAL_MS = 50;
  const WARMUP_MAX_MS = 2500;

  const _isIOS =
    typeof navigator !== "undefined" &&
    (/iPad|iPhone|iPod/.test(navigator.userAgent) ||
      (navigator.platform === "MacIntel" && navigator.maxTouchPoints > 1));

  let _listening = false;
  let _zero = null;
  let _lastBeta = 0;
  let _lastGamma = 0;
  let _prevBeta = 0;
  let _prevGamma = 0;
  let _lastLevelX = 0;
  let _lastLevelY = 0;
  let _prevLevelX = 0;
  let _prevLevelY = 0;
  let _hasReading = false;
  let _onTilt = null;
  let _onRaw = null;
  let _onFlatChange = null;
  let _emitTimer = null;
  let _stableCount = 0;
  let _permissionGranted = false;
  let _invertX = _isIOS ? -1 : 1;
  let _invertY = 1;

  const INVERT_STORAGE_X = "balance_invert_x";
  const INVERT_STORAGE_Y = "balance_invert_y";

  function loadInvertPrefs() {
    try {
      var sx = localStorage.getItem(INVERT_STORAGE_X);
      var sy = localStorage.getItem(INVERT_STORAGE_Y);
      if (sx === "1" || sx === "-1") _invertX = parseInt(sx, 10);
      if (sy === "1" || sy === "-1") _invertY = parseInt(sy, 10);
    } catch (e) {
      /* ignore */
    }
  }

  function saveInvertPrefs() {
    try {
      localStorage.setItem(INVERT_STORAGE_X, String(_invertX));
      localStorage.setItem(INVERT_STORAGE_Y, String(_invertY));
    } catch (e) {
      /* ignore */
    }
  }

  function getInvert() {
    return { x: _invertX, y: _invertY };
  }

  function toggleInvertX() {
    _invertX *= -1;
    saveInvertPrefs();
    return _invertX;
  }

  function toggleInvertY() {
    _invertY *= -1;
    saveInvertPrefs();
    return _invertY;
  }

  function clamp(n, lo, hi) {
    return Math.max(lo, Math.min(hi, n));
  }

  function normalizeAngle(a) {
    let v = a;
    while (v > 180) v -= 360;
    while (v < -180) v += 360;
    return v;
  }

  /** 直向握持時的水平儀座標（beta/gamma → 左右 / 前後傾斜） */
  function toLevelCoords(beta, gamma) {
    const b = typeof beta === "number" ? beta : 0;
    const g = typeof gamma === "number" ? gamma : 0;
    if (Math.abs(b) > 45) {
      return {
        x: g,
        y: b > 0 ? b - 90 : b + 90,
      };
    }
    return { x: g, y: b };
  }

  function computeTilt(beta, gamma) {
    if (!_zero) return { tiltX: 0, tiltY: 0, magnitude: 0 };
    const cur = toLevelCoords(beta, gamma);
    const dx = normalizeAngle(cur.x - _zero.x);
    const dy = normalizeAngle(cur.y - _zero.y);
    const tiltX = clamp((dx / MAX_TILT_DEG) * _invertX, -1, 1);
    const tiltY = clamp((dy / MAX_TILT_DEG) * _invertY, -1, 1);
    const magnitude = Math.hypot(tiltX, tiltY);
    return { tiltX, tiltY, magnitude };
  }

  function updateStableCount() {
    if (_stableCount >= STABLE_FRAMES) return;
    const dx = Math.abs(_lastLevelX - _prevLevelX);
    const dy = Math.abs(_lastLevelY - _prevLevelY);
    if (dx < STABLE_THRESHOLD && dy < STABLE_THRESHOLD) {
      _stableCount += 1;
    } else {
      _stableCount = 0;
    }
  }

  function handleOrientation(e) {
    if (!_listening) return;
    const beta = typeof e.beta === "number" ? e.beta : null;
    const gamma = typeof e.gamma === "number" ? e.gamma : null;
    if (beta === null || gamma === null) return;

    _prevBeta = _lastBeta;
    _prevGamma = _lastGamma;
    _prevLevelX = _lastLevelX;
    _prevLevelY = _lastLevelY;
    _lastBeta = beta;
    _lastGamma = gamma;
    const level = toLevelCoords(beta, gamma);
    _lastLevelX = level.x;
    _lastLevelY = level.y;
    _hasReading = true;

    const stable =
      Math.abs(level.x - _prevLevelX) < STABLE_THRESHOLD &&
      Math.abs(level.y - _prevLevelY) < STABLE_THRESHOLD;

    if (typeof _onFlatChange === "function") {
      _onFlatChange(stable);
    }

    if (typeof _onRaw === "function") {
      _onRaw({
        beta,
        gamma,
        stable,
        levelX: level.x,
        levelY: level.y,
        stableFrames: _stableCount,
      });
    }

    if (_zero) {
      const t = computeTilt(beta, gamma);
      if (typeof _onTilt === "function") {
        _onTilt(t);
      }
    } else {
      updateStableCount();
    }
  }

  function startEmitLoop() {
    stopEmitLoop();
    _emitTimer = setInterval(function () {
      if (!_listening || !_zero || !_hasReading) return;
      const t = computeTilt(_lastBeta, _lastGamma);
      if (typeof _onTilt === "function") _onTilt(t);
    }, EMIT_INTERVAL_MS);
  }

  function stopEmitLoop() {
    if (_emitTimer) {
      clearInterval(_emitTimer);
      _emitTimer = null;
    }
  }

  function needsPermission() {
    return (
      typeof DeviceOrientationEvent !== "undefined" &&
      typeof DeviceOrientationEvent.requestPermission === "function"
    );
  }

  function hasPermissionGranted() {
    return _permissionGranted;
  }

  function markPermissionGranted() {
    _permissionGranted = true;
  }

  function requestPermission() {
    if (!needsPermission()) return Promise.resolve(true);
    if (_permissionGranted) return Promise.resolve(true);
    return DeviceOrientationEvent.requestPermission()
      .then(function (state) {
        if (state === "granted") {
          _permissionGranted = true;
          return true;
        }
        return false;
      })
      .catch(function () {
        return false;
      });
  }

  function waitForFirstReading() {
    if (_hasReading) return Promise.resolve(true);
    return new Promise(function (resolve) {
      const started = Date.now();
      const tick = function () {
        if (_hasReading) {
          resolve(true);
          return;
        }
        if (Date.now() - started >= WARMUP_MAX_MS) {
          resolve(false);
          return;
        }
        setTimeout(tick, 50);
      };
      tick();
    });
  }

  function startListening() {
    if (_listening) return true;
    if (typeof window === "undefined") return false;
    window.addEventListener("deviceorientation", handleOrientation, true);
    _listening = true;
    return true;
  }

  function stopListening() {
    if (!_listening) return;
    window.removeEventListener("deviceorientation", handleOrientation, true);
    _listening = false;
  }

  function startLevel(opts) {
    opts = opts || {};
    if (opts.onTilt !== undefined) _onTilt = opts.onTilt;
    if (opts.onRaw !== undefined) _onRaw = opts.onRaw;
    if (opts.onFlatChange !== undefined) _onFlatChange = opts.onFlatChange;
    if (opts.zero !== undefined) _zero = opts.zero;
    startListening();
    startEmitLoop();
    return Promise.resolve(true);
  }

  function setZero(zero) {
    if (!zero) {
      _zero = null;
      _stableCount = 0;
      return;
    }
    if (typeof zero.x === "number" && typeof zero.y === "number") {
      _zero = { x: zero.x, y: zero.y };
    } else if (typeof zero.beta === "number" && typeof zero.gamma === "number") {
      const level = toLevelCoords(zero.beta, zero.gamma);
      _zero = { x: level.x, y: level.y };
    } else {
      _zero = null;
    }
    _stableCount = 0;
  }

  function captureZero() {
    if (!_hasReading) return null;
    return { x: _lastLevelX, y: _lastLevelY, beta: _lastBeta, gamma: _lastGamma };
  }

  function getCurrentTilt() {
    return computeTilt(_lastBeta, _lastGamma);
  }

  function isStableForAutoCalib() {
    return _stableCount >= STABLE_FRAMES;
  }

  function getStableProgress() {
    return Math.min(1, _stableCount / STABLE_FRAMES);
  }

  function resetStableCount() {
    _stableCount = 0;
  }

  function recalibrateNow() {
    if (!_hasReading) return false;
    _zero = { x: _lastLevelX, y: _lastLevelY };
    _stableCount = 0;
    return true;
  }

  function pause() {
    stopEmitLoop();
    _onTilt = null;
    _onRaw = null;
    _onFlatChange = null;
    _stableCount = 0;
  }

  function resetCalibration() {
    _zero = null;
    _stableCount = 0;
  }

  function stopAll() {
    pause();
    resetCalibration();
    stopListening();
    _hasReading = false;
    _lastBeta = 0;
    _lastGamma = 0;
    _prevBeta = 0;
    _prevGamma = 0;
    _lastLevelX = 0;
    _lastLevelY = 0;
    _prevLevelX = 0;
    _prevLevelY = 0;
  }

  function ensureReady() {
    startListening();
    return waitForFirstReading();
  }

  loadInvertPrefs();

  global.BalanceOrientation = {
    MAX_TILT_DEG: MAX_TILT_DEG,
    STABLE_FRAMES: STABLE_FRAMES,
    isIOS: _isIOS,
    needsPermission: needsPermission,
    hasPermissionGranted: hasPermissionGranted,
    markPermissionGranted: markPermissionGranted,
    requestPermission: requestPermission,
    ensureReady: ensureReady,
    startListening: startListening,
    startLevel: startLevel,
    setZero: setZero,
    captureZero: captureZero,
    getCurrentTilt: getCurrentTilt,
    isStableForAutoCalib: isStableForAutoCalib,
    getStableProgress: getStableProgress,
    resetStableCount: resetStableCount,
    getInvert: getInvert,
    toggleInvertX: toggleInvertX,
    toggleInvertY: toggleInvertY,
    recalibrateNow: recalibrateNow,
    pause: pause,
    resetCalibration: resetCalibration,
    stopAll: stopAll,
  };
})(window);
