/**
 * ShakeDetector — 手機晃動偵測模組
 *
 * 使用方式：
 *   const shaker = new ShakeDetector({ onShake: () => console.log('搖到了！') });
 *
 *   // 偵測是否為 iOS（需要使用者手動點擊授權）
 *   if (ShakeDetector.needsPermission()) {
 *     // 在按鈕的 click handler 裡呼叫 start()
 *     button.addEventListener('click', () => shaker.start());
 *   } else {
 *     shaker.start(); // Android / 桌機可直接啟動
 *   }
 *
 * 調整靈敏度：
 *   threshold 越小 → 越敏感（輕晃就觸發）
 *   threshold 越大 → 越遲鈍（需用力甩才觸發）
 *   建議範圍：8（超靈敏）~ 20（需用力晃）
 */
class ShakeDetector {
  /**
   * @param {object}   options
   * @param {number}   [options.threshold=15]  - 加速度變化量門檻（m/s²），超過才觸發
   * @param {number}   [options.cooldown=1000] - 防抖冷卻時間（毫秒），避免連續觸發
   * @param {function} [options.onShake]       - 晃動觸發時呼叫的回呼函式
   * @param {function} [options.onData]        - 每幀原始資料回呼，用於 debug
   *   回傳 { x, y, z, dx, dy, dz, delta, triggered, cooldownLeft }
   */
  constructor({ threshold = 15, cooldown = 1000, onShake = null, onData = null } = {}) {
    this.threshold = threshold;
    this.cooldown = cooldown;
    this.onShake = onShake;
    this.onData = onData;   // debug 用原始資料回呼

    // 內部狀態
    this._lastX = 0;
    this._lastY = 0;
    this._lastZ = 0;
    this._hasLast = false;    // 是否已有上一幀資料
    this._lastEmitAt = 0;     // 上次觸發的時間戳
    this._listening = false;  // 是否正在監聽

    // 綁定 this，確保 removeEventListener 能正確移除
    this._handleMotion = this._handleMotion.bind(this);
  }

  /**
   * 每幀 devicemotion 事件的處理邏輯
   * 計算加速度向量的變化量（delta），超過門檻且過了冷卻期則觸發 onShake
   */
  _handleMotion(e) {
    if (!this._listening || typeof this.onShake !== 'function') return;

    // 使用含重力的加速度，相容性更廣
    const acc = e.accelerationIncludingGravity;
    if (!acc) return;

    const x = acc.x || 0;
    const y = acc.y || 0;
    const z = acc.z || 0;

    // 第一幀沒有上一幀資料，先記錄起來
    if (!this._hasLast) {
      this._lastX = x;
      this._lastY = y;
      this._lastZ = z;
      this._hasLast = true;
      return;
    }

    // 計算與上一幀的差值
    const dx = x - this._lastX;
    const dy = y - this._lastY;
    const dz = z - this._lastZ;

    // 更新上一幀
    this._lastX = x;
    this._lastY = y;
    this._lastZ = z;

    // 三軸合成向量長度（歐幾里得距離）
    const delta = Math.sqrt(dx * dx + dy * dy + dz * dz);
    const now = Date.now();
    const cooldownLeft = Math.max(0, this.cooldown - (now - this._lastEmitAt));

    // 每幀都回報原始資料（供 debug 面板顯示）
    if (typeof this.onData === 'function') {
      this.onData({
        x, y, z,
        dx, dy, dz,
        delta,
        threshold: this.threshold,
        triggered: delta >= this.threshold && cooldownLeft === 0,
        cooldownLeft,
      });
    }

    // 未超過門檻，忽略
    if (delta < this.threshold) return;

    // 在冷卻期內，忽略（防抖）
    if (cooldownLeft > 0) return;

    // 記錄觸發時間並呼叫回呼
    this._lastEmitAt = now;
    this.onShake();
  }

  /**
   * 開始監聽晃動
   * @returns {Promise<boolean>} - true 表示成功啟動，false 表示失敗（無支援或被拒絕）
   *
   * ⚠️ iOS 注意：若 ShakeDetector.needsPermission() 為 true，
   *    此方法必須在使用者點擊事件（click handler）中直接呼叫，
   *    否則系統不會彈出授權視窗。
   *    同一分頁內已授權過時請勿再呼叫 requestPermission()（Promise 可能永不 resolve）。
   */
  start() {
    if (this._listening) return Promise.resolve(true);
    if (!window.DeviceMotionEvent) return Promise.resolve(false);

    const attach = () => {
      this._hasLast = false;
      window.addEventListener('devicemotion', this._handleMotion, { passive: true });
      this._listening = true;
      return true;
    };

    // iOS 13+ Safari 需要動態申請權限
    if (ShakeDetector.needsPermission()) {
      if (ShakeDetector.hasPermissionGranted()) {
        return Promise.resolve(attach());
      }

      const permPromise = DeviceMotionEvent.requestPermission()
        .then(state => {
          if (state !== 'granted') return false;
          ShakeDetector.markPermissionGranted();
          return attach();
        })
        .catch(() => false);

      const timeoutPromise = new Promise(resolve => {
        setTimeout(() => resolve(false), 10000);
      });

      return Promise.race([permPromise, timeoutPromise]);
    }

    // Android、桌機等其他環境直接附加監聽器
    return Promise.resolve(attach());
  }

  /**
   * 停止監聽晃動，並重設內部狀態
   */
  stop() {
    this._listening = false;
    this._hasLast = false;
    window.removeEventListener('devicemotion', this._handleMotion);
  }

  /**
   * 判斷目前環境是否需要使用者手動授權（iOS Safari）
   * 若為 true，請務必在 click 事件中呼叫 start()
   * @returns {boolean}
   */
  static needsPermission() {
    return (
      typeof DeviceMotionEvent !== 'undefined' &&
      typeof DeviceMotionEvent.requestPermission === 'function'
    );
  }

  /** 本頁是否已取得 DeviceMotion 授權（iOS 同一分頁內可重複 attach） */
  static hasPermissionGranted() {
    if (ShakeDetector._permissionGranted) return true;
    try {
      if (sessionStorage.getItem('dmotion_granted') === '1') {
        ShakeDetector._permissionGranted = true;
        return true;
      }
    } catch (_) { /* private mode */ }
    return false;
  }

  static markPermissionGranted() {
    ShakeDetector._permissionGranted = true;
    try {
      sessionStorage.setItem('dmotion_granted', '1');
    } catch (_) { /* private mode */ }
  }

  static _permissionGranted = false;

  /** 是否為 iPhone / iPad / iPod（Safari 晃動跳躍相關提示用） */
  static isIOS() {
    return /iPhone|iPod|iPad/i.test(navigator.userAgent);
  }
}

/**
 * LobbyShake — 向後相容的全域包裝器
 * 保留原本 LobbyShake.start(callback) / LobbyShake.stop() 介面
 */
(function (global) {
  let _detector = null;

  /**
   * @param {function} callback - 晃動觸發回呼
   * @param {function} [dataCallback] - debug 用每幀原始資料回呼（可省略）
   */
  function start(callback, dataCallback) {
    if (_detector) _detector.stop();

    _detector = new ShakeDetector({
      threshold: 15,   // 適合大廳跳躍的門檻值
      cooldown: 1000,  // 冷卻 1 秒防止連觸
      onShake: callback,
      onData: dataCallback || null,
    });

    return _detector.start();
  }

  function stop() {
    if (_detector) {
      _detector.stop();
      _detector = null;
    }
  }

  global.LobbyShake = { start, stop };
  global.ShakeDetector = ShakeDetector;
})(window);
