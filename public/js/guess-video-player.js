(function (global) {
  "use strict";

  let _socket = null;
  let _submitted = false;
  let _selectedChoice = "";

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

  function renderCandidates(candidates) {
    const wrap = el("gvCandidateList");
    if (!wrap) return;
    wrap.innerHTML = "";
    (candidates || []).forEach((name) => {
      const btn = document.createElement("button");
      btn.type = "button";
      btn.className =
        "gv-choice-btn w-full rounded-xl border border-slate-700 bg-slate-900 px-4 py-3 text-left text-base text-white hover:border-amber-500";
      btn.dataset.choice = name;
      btn.textContent = name;
      btn.addEventListener("click", function () {
        if (_submitted) return;
        _selectedChoice = name;
        wrap.querySelectorAll(".gv-choice-btn").forEach((node) => {
          const active = node.dataset.choice === name;
          node.className =
            "gv-choice-btn w-full rounded-xl border px-4 py-3 text-left text-base " +
            (active
              ? "border-amber-500 bg-amber-950/30 text-amber-100"
              : "border-slate-700 bg-slate-900 text-white hover:border-amber-500");
        });
        if (el("gvSubmitBtn")) el("gvSubmitBtn").disabled = false;
      });
      wrap.appendChild(btn);
    });
  }

  function setStatus(msg) {
    if (el("gvPlayerStatus")) el("gvPlayerStatus").textContent = msg || "";
  }

  function setSubmitState(disabled, label) {
    if (!el("gvSubmitBtn")) return;
    el("gvSubmitBtn").disabled = !!disabled;
    el("gvSubmitBtn").textContent = label;
  }

  function setRoundMeta(roundNo, totalRounds) {
    if (el("gvPlayerRoundMeta")) {
      el("gvPlayerRoundMeta").textContent =
        "第 " + (roundNo || 0) + " / " + (totalRounds || 0) + " 題";
    }
  }

  function bindEvents() {
    _socket.on("guessvideo:game_start", function () {
      _submitted = false;
      _selectedChoice = "";
      if (el("gvResultBox")) el("gvResultBox").classList.add("hidden");
      setStatus("等待主機開題。");
      setSubmitState(true, "送出答案");
      setRoundMeta(0, 0);
    });

    _socket.on("guessvideo:round_open", function (data) {
      _submitted = false;
      _selectedChoice = "";
      setRoundMeta(data.roundNo, data.totalRounds);
      renderCandidates(data.candidates || []);
      setStatus("請選擇你認為最可能的人。");
      setSubmitState(true, "先選一個答案");
      if (el("gvResultBox")) el("gvResultBox").classList.add("hidden");
    });

    _socket.on("guessvideo:submit_ack", function (data) {
      _submitted = true;
      setSubmitState(true, "已送出");
      setStatus("已送出：" + (data.choice || _selectedChoice));
    });

    _socket.on("guessvideo:round_result", function (data) {
      const resultBox = el("gvResultBox");
      if (!resultBox) return;
      const me = (data.results || []).find((r) => r.id === _playerId);
      resultBox.classList.remove("hidden");
      if (el("gvCorrectAnswer")) {
        el("gvCorrectAnswer").textContent = data.correctAnswer || "—";
      }
      if (el("gvMyResult")) {
        if (me) {
          el("gvMyResult").textContent =
            (me.isCorrect ? "答對" : "答錯") +
            "｜本題 +" +
            (me.pointsAwarded || 0) +
            " 分｜總分 " +
            (me.totalScore || 0);
        } else {
          el("gvMyResult").textContent = "本題未作答";
        }
      }
      setSubmitState(true, "等待下一題");
      setStatus("本題結束，等待主機開下一題。");
    });

    _socket.on("party:return_lobby", function () {
      _submitted = false;
      _selectedChoice = "";
      setSubmitState(true, "送出答案");
      setStatus("");
      if (el("gvResultBox")) el("gvResultBox").classList.add("hidden");
    });
  }

  function bindActions() {
    if (el("gvSubmitBtn")) {
      el("gvSubmitBtn").addEventListener("click", function () {
        if (_submitted || !_selectedChoice) return;
        _socket.emit("player:guessvideo_submit", { choice: _selectedChoice });
      });
    }
  }

  let _playerId = null;
  function init(socket) {
    _socket = socket;
    bindActions();
    bindEvents();
  }
  function setPlayerId(id) {
    _playerId = id;
  }
  function getPlayerId() {
    return _playerId;
  }
  function stop() {
    _submitted = false;
    _selectedChoice = "";
  }

  global.GuessVideoPlayer = { init, setPlayerId, getPlayerId, stop };
})(window);
