/**
 * 遊戲結束 — 總分結算動畫（主機 / 玩家共用）
 */
(function (global) {
  var activeRun = 0;

  function escapeHtml(s) {
    return String(s)
      .replace(/&/g, "&amp;")
      .replace(/</g, "&lt;")
      .replace(/>/g, "&gt;")
      .replace(/"/g, "&quot;");
  }

  function toNum(v, fallback) {
    var n = Number(v);
    return Number.isFinite(n) ? n : fallback;
  }

  function tweenNumber(setValue, from, to, durationMs, cb) {
    if (!setValue) {
      if (cb) cb();
      return;
    }
    var start = Date.now();
    var diff = to - from;
    var dur = Math.max(1, durationMs);

    function step() {
      var t = Math.min(1, (Date.now() - start) / dur);
      var eased = 1 - Math.pow(1 - t, 3);
      setValue(Math.round(from + diff * eased));
      if (t < 1) setTimeout(step, 16);
      else {
        setValue(to);
        if (cb) cb();
      }
    }
    step();
  }

  function rowDelayMs(playerCount) {
    var n = Math.max(1, playerCount);
    return Math.min(550, Math.max(300, Math.round(1000 / n)));
  }

  function animate(options) {
    var runId = ++activeRun;
    var ranking = (options.ranking || [])
      .slice()
      .sort(function (a, b) {
        return toNum(a.totalScore, 0) - toNum(b.totalScore, 0);
      });
    var message = options.message || "";
    var containers = options.containers || {};
    var onChampionReveal = options.onChampionReveal || null;
    var onComplete = options.onComplete || function () {};

    var titleEl = containers.titleEl;
    var messageEl = containers.messageEl;
    var listEl = containers.listEl;
    var ctaEl = containers.ctaEl;

    var safetyTimer = null;
    var completed = false;

    function isActive() {
      return runId === activeRun;
    }

    function finish() {
      if (completed || !isActive()) return;
      completed = true;
      if (safetyTimer) clearTimeout(safetyTimer);
      if (ctaEl) {
        ctaEl.classList.remove("hidden");
        if (ctaEl.tagName === "BUTTON") ctaEl.disabled = false;
      }
      try {
        onComplete();
      } catch (e) {
        console.error("FinalSettlement onComplete error:", e);
      }
    }

    safetyTimer = setTimeout(function () {
      if (!completed && isActive()) finish();
    }, 14000);

    if (titleEl) {
      titleEl.classList.remove("final-settle-title-in");
      void titleEl.offsetWidth;
      titleEl.classList.add("final-settle-title-in");
    }
    if (messageEl) messageEl.textContent = message;
    if (listEl) listEl.innerHTML = "";
    if (ctaEl) {
      ctaEl.classList.add("hidden");
      if (ctaEl.tagName === "BUTTON") ctaEl.disabled = true;
    }

    function runRankings(index) {
      if (!isActive()) return;
      if (index >= ranking.length) {
        finish();
        return;
      }
      var p = ranking[index];
      var rank = index + 1;
      var isChampion = index === ranking.length - 1;
      var score = toNum(p.totalScore, 0);
      var li = document.createElement("li");
      li.className =
        "final-settle-row-in flex items-center justify-between gap-3 rounded-lg border border-slate-800 bg-slate-950/50 px-3 py-2.5";
      var medal = isChampion ? "👑 " : rank + ". ";
      li.innerHTML =
        '<div class="flex min-w-0 items-center gap-2">' +
        '<span class="text-lg">' +
        escapeHtml(p.avatarEmoji || "😀") +
        "</span>" +
        '<span class="truncate font-medium text-white">' +
        medal +
        escapeHtml(p.name) +
        "</span></div>" +
        '<span class="settle-player-score shrink-0 font-mono text-emerald-300">0 分</span>';
      if (listEl) listEl.appendChild(li);

      var scoreEl = li.querySelector(".settle-player-score");
      tweenNumber(
        function (v) {
          if (scoreEl) scoreEl.textContent = v + " 分";
        },
        0,
        score,
        380,
        function () {
          if (!isActive()) return;
          if (isChampion && onChampionReveal) {
            try {
              onChampionReveal();
            } catch (e) {}
          }
          if (index < ranking.length - 1) {
            setTimeout(function () {
              runRankings(index + 1);
            }, rowDelayMs(ranking.length));
          } else {
            finish();
          }
        }
      );
    }

    setTimeout(function () {
      if (!isActive()) return;
      if (ranking.length === 0) {
        finish();
        return;
      }
      runRankings(0);
    }, 380);
  }

  function cancel() {
    activeRun++;
  }

  global.FinalSettlement = {
    animate: animate,
    cancel: cancel,
  };
})(window);
