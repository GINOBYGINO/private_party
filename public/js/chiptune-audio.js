(function (global) {
  "use strict";

  var audioCtx = null;
  var masterGain = null;
  var musicGain = null;
  var sfxGain = null;
  var activeTrack = null;
  var stepTimer = null;
  var stepIndex = 0;

  var BPM_BY_TRACK = {
    "color-hunt": 116,
    reaction: 132,
    "hot-potato": 146,
  };

  var TRACKS = {
    "color-hunt": {
      melody: [523.25, 659.25, 783.99, 659.25, 587.33, 659.25, 698.46, 783.99],
      bass: [130.81, 146.83, 164.81, 146.83],
    },
    reaction: {
      melody: [659.25, 880.0, 987.77, 1046.5, 987.77, 880.0, 783.99, 698.46],
      bass: [164.81, 164.81, 196.0, 146.83],
    },
    "hot-potato": {
      melody: [783.99, 880.0, 987.77, 1174.66, 987.77, 880.0, 783.99, 698.46],
      bass: [196.0, 196.0, 174.61, 164.81],
    },
    balance: {
      melody: [523.25, 587.33, 659.25, 698.46, 659.25, 587.33, 523.25, 493.88],
      bass: [130.81, 146.83, 164.81, 174.61],
    },
  };

  function getAudioContext() {
    if (!audioCtx) {
      var Ctor = global.AudioContext || global.webkitAudioContext;
      if (!Ctor) return null;
      audioCtx = new Ctor();
    }
    if (!masterGain) {
      masterGain = audioCtx.createGain();
      musicGain = audioCtx.createGain();
      sfxGain = audioCtx.createGain();
      masterGain.gain.value = 0.12;
      musicGain.gain.value = 0.55;
      sfxGain.gain.value = 0.75;
      musicGain.connect(masterGain);
      sfxGain.connect(masterGain);
      masterGain.connect(audioCtx.destination);
    }
    return audioCtx;
  }

  function unlock() {
    var ctx = getAudioContext();
    if (!ctx) return;
    if (ctx.state === "suspended") ctx.resume();
  }

  function stopBgm() {
    if (stepTimer) {
      clearInterval(stepTimer);
      stepTimer = null;
    }
    activeTrack = null;
    stepIndex = 0;
  }

  function playTone(freq, opts) {
    var ctx = getAudioContext();
    if (!ctx || !freq) return;
    unlock();
    opts = opts || {};
    var duration = opts.duration || 0.12;
    var waveform = opts.waveform || "square";
    var volume = opts.volume == null ? 0.08 : opts.volume;
    var startAt = opts.startAt || ctx.currentTime;
    var attack = opts.attack || 0.003;
    var release = opts.release || duration;

    var osc = ctx.createOscillator();
    var gain = ctx.createGain();
    osc.type = waveform;
    osc.frequency.setValueAtTime(freq, startAt);
    gain.gain.setValueAtTime(0.0001, startAt);
    gain.gain.exponentialRampToValueAtTime(Math.max(0.0001, volume), startAt + attack);
    gain.gain.exponentialRampToValueAtTime(0.0001, startAt + release);
    osc.connect(gain);
    gain.connect((opts.bus || "sfx") === "music" ? musicGain : sfxGain);
    osc.start(startAt);
    osc.stop(startAt + duration + 0.01);
  }

  function playChord(rootFreq, intervals, opts) {
    intervals.forEach(function (ratio) {
      playTone(rootFreq * ratio, opts);
    });
  }

  function playSfx(type) {
    var ctx = getAudioContext();
    if (!ctx) return;
    unlock();
    var t = ctx.currentTime;
    if (type === "tick") {
      playTone(1200, { duration: 0.05, volume: 0.05, waveform: "square", startAt: t });
      return;
    }
    if (type === "start") {
      playTone(660, { duration: 0.09, volume: 0.06, waveform: "square", startAt: t });
      playTone(990, { duration: 0.09, volume: 0.05, waveform: "square", startAt: t + 0.08 });
      return;
    }
    if (type === "champion" || type === "win") {
      playTone(784, { duration: 0.14, volume: 0.07, waveform: "triangle", startAt: t });
      playTone(1046.5, { duration: 0.16, volume: 0.08, waveform: "triangle", startAt: t + 0.1 });
      return;
    }
    if (type === "success") {
      playTone(880, { duration: 0.1, volume: 0.06, waveform: "square", startAt: t });
      playTone(1174.66, { duration: 0.12, volume: 0.06, waveform: "square", startAt: t + 0.09 });
      return;
    }
    if (type === "fail") {
      playTone(440, { duration: 0.12, volume: 0.065, waveform: "sawtooth", startAt: t });
      playTone(329.63, { duration: 0.16, volume: 0.06, waveform: "sawtooth", startAt: t + 0.11 });
      return;
    }
    if (type === "spawn") {
      playTone(196, { duration: 0.08, volume: 0.07, waveform: "square", startAt: t });
      playTone(392, { duration: 0.08, volume: 0.07, waveform: "square", startAt: t + 0.07 });
      return;
    }
    if (type === "pass") {
      playTone(659.25, { duration: 0.05, volume: 0.055, waveform: "square", startAt: t });
      playTone(523.25, { duration: 0.06, volume: 0.05, waveform: "square", startAt: t + 0.05 });
      return;
    }
    if (type === "explosion") {
      playChord(110, [1, 1.26, 1.5], { duration: 0.2, volume: 0.06, waveform: "sawtooth", startAt: t });
      playTone(82.41, { duration: 0.25, volume: 0.07, waveform: "square", startAt: t + 0.05 });
      return;
    }
  }

  function runStepSequencer(trackId) {
    var track = TRACKS[trackId];
    if (!track) return;
    var bpm = BPM_BY_TRACK[trackId] || 120;
    var stepMs = Math.max(90, Math.floor((60 * 1000) / bpm / 2));
    stepTimer = setInterval(function () {
      if (!audioCtx) return;
      var now = audioCtx.currentTime;
      var mFreq = track.melody[stepIndex % track.melody.length];
      var bFreq = track.bass[Math.floor(stepIndex / 2) % track.bass.length];
      playTone(mFreq, {
        duration: 0.11,
        volume: 0.035,
        waveform: "square",
        startAt: now,
        bus: "music",
      });
      playTone(bFreq, {
        duration: 0.14,
        volume: 0.03,
        waveform: "triangle",
        startAt: now,
        bus: "music",
      });
      stepIndex += 1;
    }, stepMs);
  }

  function startBgm(trackId) {
    var ctx = getAudioContext();
    if (!ctx || !TRACKS[trackId]) return;
    unlock();
    if (activeTrack === trackId && stepTimer) return;
    stopBgm();
    activeTrack = trackId;
    stepIndex = 0;
    runStepSequencer(trackId);
  }

  global.ChiptuneAudio = {
    unlock: unlock,
    playTone: playTone,
    playSfx: playSfx,
    startBgm: startBgm,
    stopBgm: stopBgm,
  };
})(window);
