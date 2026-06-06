/**
 * reaction-host.js — 反應大賽主機端 UI 控制器
 *
 * 依賴：
 *   - socket.io (由 index.html 提供 socket)
 *   - index.html 中的 playBeep, escapeHtml 函式
 *
 * 使用方式：
 *   ReactionHost.init(socket, { playBeep, escapeHtml });
 *   // 之後 socket 事件由本模組自行綁定
 */
(function (global) {
  "use strict";

  let _socket = null;
  let _helpers = {};
  let _audio = null;

  let _roundTimerHandle = null;
  let _roundEndsAt = 0;
  let _groupIndex = 0;
  let _totalGroups = 0;

  // ── 取得元素 ────────────────────────────────────────────

  function el(id) { return document.getElementById(id); }

  // ── 顯示 reactionPanel ───────────────────────────────────

  function show() {
    var panel = el("reactionPanel");
    if (panel) {
      panel.classList.remove("hidden");
      panel.classList.add("flex");
    }
  }

  function hide() {
    var panel = el("reactionPanel");
    if (panel) {
      panel.classList.add("hidden");
      panel.classList.remove("flex");
    }
  }

  // ── 教學畫面 ────────────────────────────────────────────

  function showTutorialPhase(data) {
    setPhase("rxCalibPhase");
    updateHostCalibProgress(data.calibratedCount || 0, data.totalPlayers || "?");
    // 重置：「開始遊戲」先停用，等 tutorial_ready 才啟用
  var startTutorialBtn = el("rxStartTutorialBtn");
  if (startTutorialBtn) startTutorialBtn.disabled = false;
    var confirmBtn = el("rxConfirmStartBtn");
    if (confirmBtn) {
      confirmBtn.disabled = true;
      confirmBtn.textContent = "開始遊戲（等待教學完成）";
    }
    // 倒數顯示區清空
    var cdEl = el("rxHostCountdown");
    if (cdEl) cdEl.textContent = "";
  }

  function updateHostCountdown(value) {
  var startTutorialBtn = el("rxStartTutorialBtn");
  if (startTutorialBtn) startTutorialBtn.disabled = true;
    var cdEl = el("rxHostCountdown");
    if (!cdEl) return;
    if (value > 0) {
      cdEl.textContent = String(value);
      cdEl.className = "font-black tabular-nums text-white";
      cdEl.style.fontSize = "clamp(3rem,10vw,6rem)";
    } else {
      cdEl.textContent = "0!";
      cdEl.className = "font-black tabular-nums text-amber-300";
      cdEl.style.fontSize = "clamp(3rem,10vw,6rem)";
      var hintEl = el("rxHostCountdownHint");
      if (hintEl) hintEl.textContent = "玩家正在晃動手機…";
    }
  }

  function updateHostCalibProgress(done, total) {
    var prog = el("rxHostCalibProgress");
    if (prog) prog.textContent = "校準進度：" + done + " / " + total + " 人完成";
    // 更新格子裡的校準標記
    var grid = el("rxPlayerGrid");
    if (grid) {
      // 讓已校準的玩家顯示綠點（由 reaction:calibration_progress 的 players 資料更新）
    }
  }

  function onTutorialReady(data) {
    updateHostCalibProgress(data.calibratedCount || 0, data.totalPlayers || "?");
  var startTutorialBtn = el("rxStartTutorialBtn");
  if (startTutorialBtn) startTutorialBtn.disabled = true;
    var confirmBtn = el("rxConfirmStartBtn");
    if (confirmBtn) {
      confirmBtn.disabled = false;
      confirmBtn.textContent = "開始遊戲";
    }
    var hintEl = el("rxHostCountdownHint");
    if (hintEl) hintEl.textContent = "教學完成！按「開始遊戲」繼續。";
    if (data.players) updatePlayerStatus(data.players);
  }

  // ── 看牌提示 ────────────────────────────────────────────

  function showMemorize(data) {
    setPhase("rxMemorizePhase");
    var groupEl = el("rxHostGroup");
    if (groupEl) groupEl.textContent = "第 " + data.group + " / " + data.totalGroups + " 組";

    var listEl = el("rxNumbersList");
    if (listEl && data.numbers) {
      listEl.innerHTML = "";
      Object.entries(data.numbers).forEach(function (entry) {
        var pid = entry[0];
        var num = entry[1];
        var player = (data.players || []).find(function (p) { return p.id === pid; });
        var name = player ? player.name : pid;
        var li = document.createElement("li");
        li.className = "flex items-center gap-2 rounded-lg border border-slate-700 bg-slate-900/60 px-3 py-2";
        li.innerHTML = "<span class=\"font-mono text-2xl font-black text-amber-300 w-12 text-right\">" + num + "</span>"
          + "<span class=\"text-slate-200\">" + escHtml(name) + "</span>";
        listEl.appendChild(li);
      });
    }

    // 倒數提示
    var cdEl = el("rxMemorizeTimer");
    var left = Math.max(1, Math.ceil((data.memorizeEndsAt - Date.now()) / 1000));
    if (cdEl) cdEl.textContent = "玩家有 " + left + " 秒記住數字";
    var iv = setInterval(function () {
      left -= 1;
      if (cdEl) cdEl.textContent = left > 0 ? "玩家有 " + left + " 秒記住數字" : "出題中…";
      if (left <= 0) clearInterval(iv);
    }, 1000);
  }

  // ── 題目渲染 ─────────────────────────────────────────────

  var _dynamicInterval = null;

  function stopDynamicAnimation() {
    if (_dynamicInterval) {
      clearInterval(_dynamicInterval);
      _dynamicInterval = null;
    }
  }

  // 題型配色方案
  var TYPE_THEME = {
    reverseLogic: { bg: "rgba(194,65,12,0.35)", border: "#f97316", text: "#fed7aa" },
    colorTrap:    { bg: "rgba(113,63,18,0.45)", border: "#eab308", text: "#fef08a" },
    massRaise:    { bg: "rgba(30,64,175,0.35)", border: "#60a5fa", text: "#bfdbfe" },
  };

  // 各規則說明題型的圖示前綴
  var TYPE_ICON = {
    reverseLogic: "🔄",
    colorTrap:    "🎨",
    massRaise:    "🙋",
  };

  /**
   * 規則說明型題目：上方顯示超大規則文字，下方顯示數字格子
   */
  function renderInstructionQuestion(area, question) {
    var theme = TYPE_THEME[question.type] || TYPE_THEME.massRaise;
    var icon  = TYPE_ICON[question.type] || "";

    var wrapper = document.createElement("div");
    wrapper.className = "flex flex-col items-stretch gap-3 w-full h-full";

    // ── 規則說明區（佔上半）────────────────────────────────
    var instrBox = document.createElement("div");
    instrBox.className = "rounded-2xl px-5 py-5 flex flex-col items-center justify-center gap-2";
    instrBox.style.background = theme.bg;
    instrBox.style.border = "3px solid " + theme.border;
    instrBox.style.minHeight = "35%";

    // 圖示
    if (icon) {
      var iconEl = document.createElement("span");
      iconEl.style.fontSize = "clamp(2rem, 5vw, 3.5rem)";
      iconEl.textContent = icon;
      instrBox.appendChild(iconEl);
    }

    // 規則主文字
    var instrText = document.createElement("p");
    instrText.className = "font-black leading-snug text-center";
    instrText.style.fontSize = "clamp(1.8rem, 4.8vw, 3.5rem)";
    instrText.style.color = theme.text;
    instrText.textContent = question.hint || "";
    instrBox.appendChild(instrText);

    // colorTrap 補充：用色塊直觀顯示目標顏色
    if (question.type === "colorTrap" && question.trapColor) {
      var colorSwatchRow = document.createElement("div");
      colorSwatchRow.className = "flex items-center gap-2 mt-1";
      var swatch = document.createElement("span");
      swatch.style.display = "inline-block";
      swatch.style.width = "1.5rem";
      swatch.style.height = "1.5rem";
      swatch.style.borderRadius = "50%";
      swatch.style.background = theme.border;
      colorSwatchRow.appendChild(swatch);
      var swatchLabel = document.createElement("span");
      swatchLabel.className = "font-bold text-lg";
      swatchLabel.style.color = theme.border;
      swatchLabel.textContent = question.trapColor + " 括號";
      colorSwatchRow.appendChild(swatchLabel);
      instrBox.appendChild(colorSwatchRow);
    }

    wrapper.appendChild(instrBox);

    // ── 數字格子（佔下半）──────────────────────────────────
    var gridWrapper = document.createElement("div");
    gridWrapper.className = "flex-1 rounded-xl border border-slate-700 bg-slate-900/40 overflow-hidden";
    if (question.type === "massRaise") {
      renderNoiseCols(gridWrapper, question.tokens || [], 5);
    } else {
      renderNoise(gridWrapper, question.tokens || []);
    }
    wrapper.appendChild(gridWrapper);

    area.appendChild(wrapper);
  }

  function renderQuestion(question) {
    stopDynamicAnimation();
    var area = el("rxQuestionArea");
    if (!area) return;
    area.innerHTML = "";

    // 極速標示
    var rapidEl = el("rxRapidFireBadge");
    if (rapidEl) rapidEl.classList.toggle("hidden", !question.rapidFire);

    // 外部提示列（只給算式類的小輔助提示，如羅馬數字類型說明）
    renderSmallHint(question);

    var type = question.type;

    // ── 規則說明型（全螢幕式大字指示 + 格子）────────────────
    if (type === "reverseLogic" || type === "colorTrap" || type === "massRaise") {
      renderInstructionQuestion(area, question);
      return;
    }

    // ── 算式 / 文字類 ─────────────────────────────────────
    if (type === "equation" || type === "complexEquation" ||
        (type === "trap" && question.display)) {
      var p = document.createElement("p");
      p.className = "font-black tabular-nums text-white text-center leading-none";
      p.style.fontSize = "clamp(3.5rem, 12vw, 9rem)";
      p.textContent = question.display;
      area.appendChild(p);

    } else if (type === "wordProblem") {
      // 文字描述：彩色卡片 + 類型標籤
      var wrapper = document.createElement("div");
      wrapper.className = "flex flex-col items-center gap-3 w-full";

      var badge = document.createElement("span");
      badge.className = "rounded-full px-4 py-1 text-base font-bold bg-violet-800/80 text-violet-100 border border-violet-500/60";
      badge.textContent = "📝 文字描述";
      wrapper.appendChild(badge);

      var card = document.createElement("div");
      card.className = "rounded-2xl border border-violet-600/40 bg-violet-950/40 px-6 py-6 text-center w-full";
      var p = document.createElement("p");
      p.className = "font-black text-white leading-snug";
      p.style.fontSize = "clamp(2.2rem, 6vw, 5rem)";
      p.textContent = question.display;
      card.appendChild(p);
      wrapper.appendChild(card);
      area.appendChild(wrapper);

    } else if (type === "numeralConvert") {
      // 數字轉換：符號大字 + 類型標籤 + 引導語
      var wrapper = document.createElement("div");
      wrapper.className = "flex flex-col items-center gap-3";

      var badge = document.createElement("span");
      badge.className = "rounded-full px-4 py-1 text-base font-bold bg-amber-800/70 text-amber-100 border border-amber-500/50";
      badge.textContent = (question.hint === "羅馬數字" ? "🏛 羅馬數字" : "漢字數字");
      wrapper.appendChild(badge);

      var sym = document.createElement("p");
      sym.className = "font-black text-amber-300 text-center leading-none";
      sym.style.fontSize = "clamp(4rem, 14vw, 10rem)";
      sym.textContent = question.display;
      wrapper.appendChild(sym);

      var sub = document.createElement("p");
      sub.className = "text-slate-400 font-semibold";
      sub.style.fontSize = "clamp(1rem, 2.5vw, 1.6rem)";
      sub.textContent = "這是哪個數字？";
      wrapper.appendChild(sub);

      area.appendChild(wrapper);

    } else if (type === "sizeMismatch") {
      renderSizeMismatch(area, question.tokens || []);

    } else if (type === "dynamic") {
      renderDynamic(area, question.tokens || []);

    } else if (type === "noise" || (type === "trap" && question.tokens)) {
      renderNoise(area, question.tokens || []);

    } else if (type === "trap") {
      var fp = document.createElement("p");
      fp.className = "font-black text-white text-center";
      fp.style.fontSize = "clamp(4rem,14vw,10rem)";
      fp.textContent = "?";
      area.appendChild(fp);
    }
  }

  /** 中型提示列（sizeMismatch / dynamic 的規則說明） */
  function renderSmallHint(question) {
    var hintEl = el("rxQuestionHint");
    if (!hintEl) return;

    var configs = {
      sizeMismatch: { icon: "🔍", bg: "bg-sky-900/80",    border: "border-sky-500/60",   text: "text-sky-100" },
      dynamic:      { icon: "⚡", bg: "bg-rose-900/70",   border: "border-rose-500/60",  text: "text-rose-100" },
    };

    var cfg = configs[question.type];
    if (question.hint && cfg) {
      hintEl.textContent = cfg.icon + " " + question.hint;
      hintEl.className = [
        "text-center font-bold px-4 py-2 rounded-xl border",
        "text-base",
        cfg.bg, cfg.border, cfg.text,
      ].join(" ");
    } else {
      hintEl.textContent = "";
      hintEl.className = "hidden";
    }
  }

  function renderNoise(container, tokens) {
    renderNoiseCols(container, tokens, 4);
  }

  function renderNoiseCols(container, tokens, cols) {
    container.style.position = "relative";
    container.style.overflow = "hidden";
    var grid = document.createElement("div");
    grid.style.display = "grid";
    grid.style.gridTemplateColumns = "repeat(" + (cols || 4) + ", 1fr)";
    grid.style.gap = "0.4rem";
    grid.style.padding = "0.75rem";

    tokens.forEach(function (tok) {
      var span = document.createElement("span");
      span.className = "text-center font-black select-none";
      span.style.fontSize = tok.highlight ? "clamp(1.6rem,4vw,3rem)" : "clamp(1rem,2vw,1.8rem)";
      span.style.color = tok.color;
      span.style.transform = tok.highlight ? "scale(1.2)" : "scale(1)";
      span.style.transition = "transform 0.2s";
      span.textContent = tok.text;
      grid.appendChild(span);
    });

    container.appendChild(grid);
  }

  // 大小混淆：目標縮極小，干擾放極大
  function renderSizeMismatch(container, tokens) {
    container.style.position = "relative";
    container.style.overflow = "hidden";
    var grid = document.createElement("div");
    grid.style.display = "grid";
    grid.style.gridTemplateColumns = "repeat(4, 1fr)";
    grid.style.gap = "0.5rem";
    grid.style.padding = "1rem";
    grid.style.alignItems = "center";

    tokens.forEach(function (tok) {
      var span = document.createElement("span");
      span.className = "text-center font-black select-none";
      if (tok.highlight) {
        // 目標：縮到 0.8rem，但有顏色標記
        span.style.fontSize = "clamp(0.6rem, 1.2vw, 0.9rem)";
        span.style.color = tok.color;
      } else {
        // 干擾：放大
        span.style.fontSize = "clamp(2rem, 5vw, 4rem)";
        span.style.color = tok.color;
      }
      span.textContent = tok.text;
      grid.appendChild(span);
    });

    container.appendChild(grid);
  }

  // 動態閃爍：每 300ms 打亂 tokens 順序並重繪
  function renderDynamic(container, tokens) {
    function draw(toks) {
      container.innerHTML = "";
      renderNoise(container, toks);
    }

    var current = tokens.slice();
    draw(current);

    _dynamicInterval = setInterval(function () {
      // Fisher-Yates 打亂
      for (var i = current.length - 1; i > 0; i--) {
        var j = Math.floor(Math.random() * (i + 1));
        var tmp = current[i]; current[i] = current[j]; current[j] = tmp;
      }
      draw(current.slice());
    }, 300);
  }

  // ── 回合倒數條 ───────────────────────────────────────────

  var _currentRoundMs = 5000;

  function startRoundCountdown(endsAt, roundMs) {
    _roundEndsAt = endsAt;
    _currentRoundMs = roundMs || 5000;
    if (_roundTimerHandle) clearInterval(_roundTimerHandle);
    _roundTimerHandle = setInterval(function () {
      var left = Math.max(0, _roundEndsAt - Date.now());
      updateRoundBar(left);
      if (left <= 0) {
        clearInterval(_roundTimerHandle);
        _roundTimerHandle = null;
      }
    }, 100);
  }

  function updateRoundBar(leftMs) {
    var pct = Math.max(0, Math.min(1, leftMs / _currentRoundMs));
    var bar = el("rxRoundBar");
    if (bar) {
      bar.style.width = (pct * 100) + "%";
      bar.style.backgroundColor = pct > 0.3 ? "#f59e0b" : "#ef4444";
    }
    var secEl = el("rxRoundSec");
    if (secEl) secEl.textContent = (leftMs / 1000).toFixed(1);
  }

  // ── 組數進度 ─────────────────────────────────────────────

  function updateGroupProgress(groupIndex, totalGroups) {
    _groupIndex = groupIndex;
    _totalGroups = totalGroups;
    var text = "第 " + groupIndex + " / " + totalGroups + " 組";
    var el1 = el("rxGroupProgress");
    if (el1) el1.textContent = text;
    var el2 = el("rxRoundGroupHint");
    if (el2) el2.textContent = text;
  }

  // ── 玩家狀態列表 ─────────────────────────────────────────

  function updatePlayerStatus(players) {
    var grid = el("rxPlayerGrid");
    if (!grid) return;
    grid.innerHTML = "";
    (players || []).forEach(function (p) {
      var card = document.createElement("div");
      card.className = "relative flex flex-col items-center gap-1 rounded-xl border border-slate-700 bg-slate-900/60 p-2 transition-all";
      card.innerHTML =
        "<span class=\"text-2xl\">" + (p.avatarEmoji || "😀") + "</span>"
        + "<span class=\"text-xs text-center text-slate-300 truncate max-w-[5rem]\">" + escHtml(p.name) + "</span>"
        + "<span class=\"text-xs text-emerald-400 font-semibold\">" + (p.correct || 0) + " ✓</span>"
        + (p.raised ? "<span class=\"absolute -top-1 -right-1 text-lg\">✋</span>" : "");
      grid.appendChild(card);
    });
  }

  // ── 設定畫面切換 ─────────────────────────────────────────

  function setPhase(phaseId) {
    ["rxCalibPhase", "rxMemorizePhase", "rxRoundPhase", "rxResultPhase"].forEach(function (id) {
      var node = el(id);
      if (node) node.classList.toggle("hidden", id !== phaseId);
    });
  }

  // ── 結果提示 ─────────────────────────────────────────────

  function showRoundResult(data) {
    setPhase("rxResultPhase");
    var msg = el("rxResultMsg");
    if (!msg) return;

    if (data.wasTrap) {
      msg.innerHTML = "<span class=\"text-yellow-300 font-bold\">陷阱題！</span> 正確答案：不應舉手";
    } else {
      msg.innerHTML = "答案：<span class=\"text-lime-400 font-black text-4xl\">" + (data.targetNumbers || []).join(", ") + "</span>";
    }

    // 顯示各玩家本題結果（正確 / 漏舉 / 誤舉）
    var elimList = el("rxElimList");
    if (elimList) {
      elimList.innerHTML = "";
      var results = data.results || [];
      var correct = results.filter(function (r) { return r.outcome === "correct"; });
      var miss = results.filter(function (r) { return r.outcome === "miss"; });
      var wrong = results.filter(function (r) { return r.outcome === "wrong"; });

      function addItems(arr, cls, suffix) {
        arr.forEach(function (r) {
          var li = document.createElement("li");
          li.className = cls;
          li.textContent = r.name + suffix;
          elimList.appendChild(li);
        });
      }

      addItems(correct, "text-emerald-400", " ✅");
      addItems(miss, "text-amber-400", " ⏰ 漏舉");
      addItems(wrong, "text-rose-400", " ❌ 誤舉");

      if (results.length === 0) {
        var li = document.createElement("li");
        li.className = "text-slate-400";
        li.textContent = "（無玩家）";
        elimList.appendChild(li);
      }
    }
  }

  // ── 工具 ─────────────────────────────────────────────────

  function escHtml(s) {
    return String(s)
      .replace(/&/g, "&amp;")
      .replace(/</g, "&lt;")
      .replace(/>/g, "&gt;")
      .replace(/"/g, "&quot;");
  }

  // ── Socket 事件 ──────────────────────────────────────────

  function bindEvents() {
    _socket.on("reaction:tutorial_start", function (data) {
      show();
      if (_audio) _audio.startBgm("reaction");
      showTutorialPhase(data);
    });

    _socket.on("reaction:tutorial_countdown", function (data) {
      if (_audio && data && data.value > 0) _audio.playSfx("tick");
      updateHostCountdown(data.value);
    });

    _socket.on("reaction:tutorial_shake", function () {
      updateHostCountdown(0);
    });

    _socket.on("reaction:tutorial_ready", function (data) {
      onTutorialReady(data);
    });

    _socket.on("reaction:calibration_progress", function (data) {
      updateHostCalibProgress(data.calibratedCount, data.totalPlayers);
      if (data.players) updatePlayerStatus(data.players);
    });

    _socket.on("reaction:numbers_assign_host", function (data) {
      showMemorize(data);
      updateGroupProgress(data.group, data.totalGroups);
      updatePlayerStatus(data.players || []);
    });

    _socket.on("reaction:round_start", function (data) {
      setPhase("rxRoundPhase");
      if (_audio) _audio.playSfx("start");
      if (data.groupIndex) updateGroupProgress(data.groupIndex, data.totalGroups);
      startRoundCountdown(data.endsAt, data.roundMs);
      renderQuestion(data.question);
      if (data.players) updatePlayerStatus(data.players);
    });

    _socket.on("reaction:player_status", function (data) {
      // 單個玩家舉手更新
      var grid = el("rxPlayerGrid");
      if (!grid) return;
      var cards = grid.querySelectorAll("[data-pid]");
      // 重新渲染需要完整 player list；這裡透過後端每輪 round_start 已附帶 players
      // 如有需要可在此找到對應 card 並局部更新
      // 簡化：加個 ✋ 標記
      var card = grid.querySelector("[data-pid=\"" + data.playerId + "\"]");
      if (card && data.raised) {
        var existing = card.querySelector(".rx-raised");
        if (!existing) {
          var badge = document.createElement("span");
          badge.className = "rx-raised absolute -top-1 -right-1 text-lg";
          badge.textContent = "✋";
          card.appendChild(badge);
        }
      }
    });

    _socket.on("reaction:round_result", function (data) {
      if (_roundTimerHandle) { clearInterval(_roundTimerHandle); _roundTimerHandle = null; }
      stopDynamicAnimation();
      showRoundResult(data);
      if (data.players) updatePlayerStatus(data.players);
      if (_audio) {
        var hasCorrect = (data.results || []).some(function (r) { return r.outcome === "correct"; });
        _audio.playSfx(hasCorrect ? "success" : "fail");
      }
    });

    _socket.on("game:settlement", function () {
      if (_roundTimerHandle) { clearInterval(_roundTimerHandle); _roundTimerHandle = null; }
      if (_audio) _audio.stopBgm();
    });

    _socket.on("party:return_lobby", function () {
      hide();
      if (_roundTimerHandle) { clearInterval(_roundTimerHandle); _roundTimerHandle = null; }
      stopDynamicAnimation();
      if (_audio) _audio.stopBgm();
      _groupIndex = 0;
      _totalGroups = 0;
      // 重置教學按鈕狀態，供下一局使用
      var confirmBtn = el("rxConfirmStartBtn");
      if (confirmBtn) { confirmBtn.disabled = true; confirmBtn.textContent = "開始遊戲（等待教學完成）"; }
      var skipBtn = el("rxSkipTutorialBtn");
      if (skipBtn) skipBtn.disabled = false;
      var startTutorialBtn = el("rxStartTutorialBtn");
      if (startTutorialBtn) startTutorialBtn.disabled = false;
    });
  }

  // ── 公開介面 ─────────────────────────────────────────────

  function init(socket, helpers) {
    _socket = socket;
    _helpers = helpers || {};
    _audio = _helpers.audio || null;
    bindEvents();
  }

  global.ReactionHost = { init, show, hide };
})(window);
