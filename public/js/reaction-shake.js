/**
 * reaction-shake.js — 反應大賽晃動偵測工具
 *
 * 兩個用途：
 *   1. 校準模式：收集晃動峰值，計算個人化閾值
 *   2. 遊戲模式：使用伺服器給的閾值偵測「舉手」晃動
 *
 * 依賴 lobby-shake.js 提供的全域 ShakeDetector。
 */
(function (global) {
  "use strict";

  let _calibDetector = null;
  let _gameDetector = null;

  // ── 校準 ────────────────────────────────────────────────

  /**
   * 開始校準偵測。
   * 當偵測到夠大的 delta 時，自動計算閾值並呼叫 onCalibrated(threshold, peak)。
   *
   * @param {object} opts
   * @param {function} opts.onCalibrated  (threshold, peak) => void
   * @param {function} [opts.onData]      (delta) => void  — 即時顯示用
   * @returns {Promise<boolean>}  是否成功啟動（false = 不支援或被拒）
   */
  function startCalibration({ onCalibrated, onData }) {
    if (_calibDetector) _calibDetector.stop();

    let maxPeak = 0;
    let calibrated = false;

    _calibDetector = new ShakeDetector({
      threshold: 12,   // 任何超過 12 的 delta 視為有效晃動
      cooldown: 500,
      onData: function (data) {
        if (data.delta > maxPeak) maxPeak = data.delta;
        if (typeof onData === "function") onData(data.delta);
      },
      onShake: function () {
        if (calibrated) return;
        calibrated = true;
        const peak = maxPeak;
        const threshold = Math.max(8, Math.min(25, peak * 0.6));
        stopCalibration();
        if (typeof onCalibrated === "function") onCalibrated(threshold, peak);
      },
    });

    return _calibDetector.start();
  }

  function stopCalibration() {
    if (_calibDetector) {
      _calibDetector.stop();
      _calibDetector = null;
    }
  }

  // ── 遊戲偵測 ────────────────────────────────────────────

  /**
   * 啟動遊戲中的舉手偵測。
   *
   * @param {object} opts
   * @param {number} opts.threshold   伺服器給的個人化閾值
   * @param {function} opts.onShake   觸發舉手時呼叫
   * @returns {Promise<boolean>}
   */
  function startGameDetection({ threshold, onShake }) {
    if (_gameDetector) _gameDetector.stop();

    _gameDetector = new ShakeDetector({
      threshold: threshold || 15,
      cooldown: 800,
      onShake: onShake,
    });

    return _gameDetector.start();
  }

  function stopGameDetection() {
    if (_gameDetector) {
      _gameDetector.stop();
      _gameDetector = null;
    }
  }

  function stopAll() {
    stopCalibration();
    stopGameDetection();
  }

  global.ReactionShake = {
    startCalibration,
    stopCalibration,
    startGameDetection,
    stopGameDetection,
    stopAll,
    needsPermission: function () {
      return window.ShakeDetector ? ShakeDetector.needsPermission() : false;
    },
  };
})(window);
