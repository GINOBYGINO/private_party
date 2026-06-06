(function (global) {
  "use strict";

  let _socket = null;
  let _state = {
    candidates: [],
    currentAnswer: "",
  };

  function el(id) {
    return document.getElementById(id);
  }

  function esc(s) {
    return String(s)
      .replace(/&/g, "&amp;")
      .replace(/</g, "&lt;")
      .replace(/>/g, "&gt;")
      .replace(/"/g, "&quot;");
  }

  function show() {
    const panel = el("guessVideoPanel");
    if (panel) {
      panel.classList.remove("hidden");
      panel.classList.add("flex");
    }
  }

  function hide() {
    const panel = el("guessVideoPanel");
    if (panel) {
      panel.classList.add("hidden");
      panel.classList.remove("flex");
    }
  }

  function setButtons(opts) {
    if (el("gvOpenRoundBtn")) el("gvOpenRoundBtn").disabled = !opts.open;
    if (el("gvRevealBtn")) el("gvRevealBtn").disabled = !opts.reveal;
    if (el("gvNextRoundBtn")) el("gvNextRoundBtn").disabled = !opts.next;
  }

  function setStatus(msg) {
    if (el("gvHostStatus")) el("gvHostStatus").textContent = msg || "";
  }

  function renderAnswerOptions(candidates) {
    const wrap = el("gvAnswerOptions");
    if (!wrap) return;
    wrap.innerHTML = "";
    (candidates || []).forEach((name) => {
      const btn = document.createElement("button");
      btn.type = "button";
      btn.className =
        "gv-answer-btn rounded-xl border border-slate-700 bg-slate-900 px-3 py-2 text-sm text-slate-200 hover:border-amber-500";
      btn.dataset.answer = name;
      btn.textContent = name;
      btn.addEventListener("click", function () {
        _state.currentAnswer = name;
        wrap.querySelectorAll(".gv-answer-btn").forEach((node) => {
          const active = node.dataset.answer === name;
          node.className =
            "gv-answer-btn rounded-xl border px-3 py-2 text-sm " +
            (active
              ? "border-amber-500 bg-amber-950/40 text-amber-200"
              : "border-slate-700 bg-slate-900 text-slate-200 hover:border-amber-500");
        });
      });
      wrap.appendChild(btn);
    });
  }

  function renderSubmission(data) {
    const list = el("gvSubmissionList");
    if (!list) return;
    list.innerHTML = "";
    (data.players || []).forEach((p) => {
      const row = document.createElement("li");
      row.className = "flex items-center justify-between rounded-lg border border-slate-800 bg-slate-900/60 px-3 py-2";
      row.innerHTML =
        "<span>" +
        esc(p.name) +
        "</span><span class=\"" +
        (p.submitted ? "text-emerald-400" : "text-slate-500") +
        "\">" +
        (p.submitted ? "已作答" : "等待中") +
        "</span>";
      list.appendChild(row);
    });
    if (el("gvSubmitProgress")) {
      el("gvSubmitProgress").textContent =
        "已作答 " + (data.submittedCount || 0) + " / " + (data.totalPlayers || 0);
    }
  }

  function renderRoundResult(data) {
    const result = el("gvRoundResult");
    if (result) {
      result.textContent = "正確答案：" + (data.correctAnswer || "—");
    }

    const ranking = el("gvRankingList");
    if (ranking) {
      ranking.innerHTML = "";
      (data.ranking || []).forEach((p, idx) => {
        const row = document.createElement("li");
        row.className = "flex items-center justify-between rounded-lg border border-slate-800 bg-slate-900/60 px-3 py-2";
        row.innerHTML =
          "<span>" + (idx + 1) + ". " + esc(p.name) + "</span><span class=\"text-emerald-300\">" + (p.totalScore || 0) + " 分</span>";
        ranking.appendChild(row);
      });
    }
  }

  function bindEvents() {
    _socket.on("guessvideo:game_start", function (data) {
      show();
      _state.candidates = data.candidates || [];
      _state.currentAnswer = "";
      renderAnswerOptions(_state.candidates);
      if (el("gvRoundMeta")) {
        el("gvRoundMeta").textContent = "第 0 / " + (data.totalRounds || 0) + " 題";
      }
      setButtons({ open: true, reveal: false, next: false });
      setStatus("可開始第一題。");
    });

    _socket.on("guessvideo:round_open", function (data) {
      if (el("gvRoundMeta")) {
        el("gvRoundMeta").textContent =
          "第 " + (data.roundNo || 0) + " / " + (data.totalRounds || 0) + " 題";
      }
      setButtons({ open: false, reveal: true, next: false });
      setStatus("收題中，等待玩家作答。");
    });

    _socket.on("guessvideo:submission_update", function (data) {
      renderSubmission(data || {});
    });

    _socket.on("guessvideo:round_result", function (data) {
      renderRoundResult(data || {});
      setButtons({ open: false, reveal: false, next: true });
      setStatus("已揭曉，準備下一題。");
    });

    _socket.on("party:return_lobby", function () {
      hide();
      setButtons({ open: true, reveal: false, next: false });
      _state.currentAnswer = "";
    });
  }

  function bindActions() {
    if (el("gvOpenRoundBtn")) {
      el("gvOpenRoundBtn").addEventListener("click", function () {
        _socket.emit("host:guessvideo_open_round");
      });
    }
    if (el("gvRevealBtn")) {
      el("gvRevealBtn").addEventListener("click", function () {
        if (!_state.currentAnswer) {
          setStatus("請先選擇正確答案。");
          return;
        }
        _socket.emit("host:guessvideo_reveal_answer", {
          correctAnswer: _state.currentAnswer,
        });
      });
    }
    if (el("gvNextRoundBtn")) {
      el("gvNextRoundBtn").addEventListener("click", function () {
        _socket.emit("host:guessvideo_next_round");
      });
    }
  }

  function init(socket) {
    _socket = socket;
    bindActions();
    bindEvents();
  }

  global.GuessVideoHost = { init, show, hide };
})(window);
