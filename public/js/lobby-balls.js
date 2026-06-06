/**
 * 主機大廳 — 飄動小球（代表人物）
 * 含重力、彈性碰撞、新玩家從天而降進場
 * 主機可用滑鼠抓起小球，丟進垃圾桶踢出玩家
 */
(function (global) {
  var GRAVITY = 0.22;
  var WALL_RESTITUTION = 0.72;
  var BALL_RESTITUTION = 0.82;
  var FRICTION = 0.998;
  var MAX_SPEED = 14;
  var TRASH_SIZE = 76;
  var TRASH_PAD = 18;

  function LobbyBalls(container, options) {
    options = options || {};
    this.container = container;
    this.onKickPlayer = typeof options.onKickPlayer === "function" ? options.onKickPlayer : null;
    this.canvas = document.createElement("canvas");
    this.canvas.className = "absolute inset-0 h-full w-full";
    this.container.appendChild(this.canvas);
    this.ctx = this.canvas.getContext("2d");
    this.balls = [];
    this.raf = null;
    this.running = false;
    this.resizeObserver = null;
    this.grabbed = null;
    this.trash = { x: 0, y: 0, w: TRASH_SIZE, h: TRASH_SIZE, open: false, pulse: 0 };
    this._grabOffset = { x: 0, y: 0 };
    this._pointer = { x: 0, y: 0, lastX: 0, lastY: 0, vx: 0, vy: 0, active: false };
    this._dragTrash = false;
    this._trashOffset = { x: 0, y: 0 };
    this._onResize = this._resize.bind(this);
    this._onPointerDown = this._onPointerDown.bind(this);
    this._onPointerMove = this._onPointerMove.bind(this);
    this._onPointerUp = this._onPointerUp.bind(this);
    window.addEventListener("resize", this._onResize);
    this.canvas.addEventListener("pointerdown", this._onPointerDown);
    this.canvas.addEventListener("pointermove", this._onPointerMove);
    this.canvas.addEventListener("pointerup", this._onPointerUp);
    this.canvas.addEventListener("pointercancel", this._onPointerUp);
    if (typeof ResizeObserver !== "undefined") {
      this.resizeObserver = new ResizeObserver(this._onResize);
      this.resizeObserver.observe(this.container);
    }
    this._resize();
  }

  LobbyBalls.prototype._clientToCanvas = function (e) {
    const rect = this.canvas.getBoundingClientRect();
    return {
      x: ((e.clientX - rect.left) / rect.width) * this.w,
      y: ((e.clientY - rect.top) / rect.height) * this.h,
    };
  };

  LobbyBalls.prototype._hitTestBall = function (x, y) {
    for (let i = this.balls.length - 1; i >= 0; i--) {
      const b = this.balls[i];
      if (b.kicking) continue;
      if (Math.hypot(x - b.x, y - b.y) <= b.r + 4) return b;
    }
    return null;
  };

  LobbyBalls.prototype._isInTrash = function (b) {
    const t = this.trash;
    const cx = t.x + t.w / 2;
    const cy = t.y + t.h / 2;
    return Math.hypot(b.x - cx, b.y - cy) < t.w * 0.42 + b.r * 0.35;
  };

  LobbyBalls.prototype._hitTestTrash = function (x, y) {
    const t = this.trash;
    return x >= t.x && x <= t.x + t.w && y >= t.y && y <= t.y + t.h;
  };

  LobbyBalls.prototype._setTrashPosition = function (x, y) {
    this.trash.x = Math.min(this.w - this.trash.w, Math.max(0, x));
    this.trash.y = Math.min(this.h - this.trash.h, Math.max(0, y));
  };

  LobbyBalls.prototype._resetTrashPosition = function () {
    this._setTrashPosition(
      this.w - this.trash.w - TRASH_PAD,
      this.h - this.trash.h - TRASH_PAD
    );
  };

  LobbyBalls.prototype._onPointerDown = function (e) {
    if (this.grabbed || this._dragTrash) return;
    const pos = this._clientToCanvas(e);
    if (this._hitTestTrash(pos.x, pos.y)) {
      e.preventDefault();
      this.canvas.setPointerCapture(e.pointerId);
      this._dragTrash = true;
      this._trashOffset.x = pos.x - this.trash.x;
      this._trashOffset.y = pos.y - this.trash.y;
      this.canvas.style.cursor = "grabbing";
      if (this.running) this._tick();
      return;
    }
    const ball = this._hitTestBall(pos.x, pos.y);
    if (!ball) return;
    e.preventDefault();
    this.canvas.setPointerCapture(e.pointerId);
    this.grabbed = ball;
    ball.grabbed = true;
    ball.vx = 0;
    ball.vy = 0;
    this._grabOffset.x = ball.x - pos.x;
    this._grabOffset.y = ball.y - pos.y;
    this._pointer.active = true;
    this._pointer.x = pos.x;
    this._pointer.y = pos.y;
    this._pointer.lastX = pos.x;
    this._pointer.lastY = pos.y;
    this._pointer.vx = 0;
    this._pointer.vy = 0;
    this.canvas.style.cursor = "grabbing";
    if (this.running) this._tick();
  };

  LobbyBalls.prototype._onPointerMove = function (e) {
    const pos = this._clientToCanvas(e);
    this._pointer.vx = pos.x - this._pointer.lastX;
    this._pointer.vy = pos.y - this._pointer.lastY;
    this._pointer.lastX = pos.x;
    this._pointer.lastY = pos.y;
    this._pointer.x = pos.x;
    this._pointer.y = pos.y;
    if (this._dragTrash) {
      e.preventDefault();
      this._setTrashPosition(pos.x - this._trashOffset.x, pos.y - this._trashOffset.y);
      if (this.running) this._tick();
      return;
    }
    if (!this.grabbed) {
      if (this._hitTestTrash(pos.x, pos.y)) {
        this.canvas.style.cursor = "grab";
        return;
      }
      const hover = this._hitTestBall(pos.x, pos.y);
      this.canvas.style.cursor = hover ? "grab" : "default";
      return;
    }
    e.preventDefault();
    this.grabbed.x = pos.x + this._grabOffset.x;
    this.grabbed.y = pos.y + this._grabOffset.y;
    this.trash.open = this._isInTrash(this.grabbed);
    if (this.running) this._tick();
  };

  LobbyBalls.prototype._onPointerUp = function (e) {
    if (this._dragTrash) {
      e.preventDefault();
      try {
        this.canvas.releasePointerCapture(e.pointerId);
      } catch (err) {}
      this._dragTrash = false;
      this._resetTrashPosition();
      this.canvas.style.cursor = "default";
      if (this.running) this._tick();
      return;
    }
    if (!this.grabbed) return;
    e.preventDefault();
    try {
      this.canvas.releasePointerCapture(e.pointerId);
    } catch (err) {}
    const b = this.grabbed;
    b.grabbed = false;
    this.grabbed = null;
    this.canvas.style.cursor = "default";

    if (this.trash.open || this._isInTrash(b)) {
      this._kickBall(b);
      return;
    }

    b.vx = this._pointer.vx * 1.35;
    b.vy = this._pointer.vy * 1.35;
    this._clampSpeed(b);
    this.trash.open = false;
    if (this.running) this._tick();
  };

  LobbyBalls.prototype._kickBall = function (b) {
    if (b.kicking) return;
    b.kicking = true;
    b.grabbed = false;
    b.kickT = 0;
    this.trash.open = true;
    this.trash.pulse = 1;
    if (this.onKickPlayer) this.onKickPlayer(b.id);
    if (this.running) this._tick();
  };

  LobbyBalls.prototype._resize = function () {
    const rect = this.container.getBoundingClientRect();
    const dpr = Math.min(window.devicePixelRatio || 1, 2);
    this.w = Math.max(320, rect.width);
    this.h = Math.max(240, rect.height);
    this.canvas.width = this.w * dpr;
    this.canvas.height = this.h * dpr;
    this.canvas.style.width = this.w + "px";
    this.canvas.style.height = this.h + "px";
    this.ctx.setTransform(dpr, 0, 0, dpr, 0, 0);
    this._resetTrashPosition();
    for (const b of this.balls) {
      b.x = Math.min(this.w - b.r, Math.max(b.r, b.x));
      b.y = Math.min(this.h - b.r, Math.max(b.r, b.y));
    }
  };

  LobbyBalls.prototype._spawnBall = function (p) {
    const r = 22 + Math.random() * 8;
    const pad = 48;
    const x = pad + Math.random() * Math.max(40, this.w - pad * 2);
    return {
      id: p.id,
      name: p.name,
      emoji: p.avatarEmoji || "😀",
      color: p.avatarColor || "#3b82f6",
      r: r,
      x: x,
      y: -(r + 20 + Math.random() * 80),
      vx: (Math.random() - 0.5) * 2.2,
      vy: 0.5 + Math.random() * 1.5,
      spawning: true,
      grabbed: false,
      kicking: false,
      kickT: 0,
    };
  };

  LobbyBalls.prototype.impulsePlayer = function (playerId) {
    const b = this.balls.find(function (x) {
      return x.id === playerId;
    });
    if (!b || b.grabbed || b.kicking) return;
    b.vy = -(9 + Math.random() * 7);
    b.vx = (Math.random() - 0.5) * 8;
    if (this.running) this._tick();
  };

  LobbyBalls.prototype.setPlayers = function (players) {
    const map = new Map(this.balls.map((b) => [b.id, b]));
    const next = [];
    for (let i = 0; i < players.length; i++) {
      const p = players[i];
      let b = map.get(p.id);
      if (!b) {
        b = this._spawnBall(p);
      } else {
        b.name = p.name;
        b.emoji = p.avatarEmoji || b.emoji;
        b.color = p.avatarColor || b.color;
        if (!b.kicking) b.spawning = false;
      }
      next.push(b);
    }
    this.balls = next;
    if (this.running) this._tick();
  };

  LobbyBalls.prototype.start = function () {
    if (this.running) return;
    this.running = true;
    this._last = performance.now();
    const loop = (t) => {
      if (!this.running) return;
      const dt = Math.min(32, t - this._last);
      this._last = t;
      this._step(dt / 16);
      this._draw();
      this.raf = requestAnimationFrame(loop);
    };
    this.raf = requestAnimationFrame(loop);
  };

  LobbyBalls.prototype.stop = function () {
    this.running = false;
    if (this.grabbed) {
      this.grabbed.grabbed = false;
      this.grabbed = null;
    }
    this._dragTrash = false;
    this.trash.open = false;
    if (this.raf) cancelAnimationFrame(this.raf);
    this.raf = null;
  };

  LobbyBalls.prototype.destroy = function () {
    this.stop();
    window.removeEventListener("resize", this._onResize);
    this.canvas.removeEventListener("pointerdown", this._onPointerDown);
    this.canvas.removeEventListener("pointermove", this._onPointerMove);
    this.canvas.removeEventListener("pointerup", this._onPointerUp);
    this.canvas.removeEventListener("pointercancel", this._onPointerUp);
    if (this.resizeObserver) this.resizeObserver.disconnect();
    this.canvas.remove();
  };

  LobbyBalls.prototype._clampSpeed = function (b) {
    const speed = Math.hypot(b.vx, b.vy);
    if (speed > MAX_SPEED) {
      b.vx = (b.vx / speed) * MAX_SPEED;
      b.vy = (b.vy / speed) * MAX_SPEED;
    }
  };

  LobbyBalls.prototype._resolveWall = function (b, w, h) {
    if (b.x - b.r < 0) {
      b.x = b.r;
      b.vx = Math.abs(b.vx) * WALL_RESTITUTION;
    }
    if (b.x + b.r > w) {
      b.x = w - b.r;
      b.vx = -Math.abs(b.vx) * WALL_RESTITUTION;
    }
    if (b.y - b.r < 0) {
      b.y = b.r;
      b.vy = Math.abs(b.vy) * WALL_RESTITUTION * 0.5;
    }
    if (b.y + b.r > h) {
      b.y = h - b.r;
      if (b.vy > 0.3) {
        b.vy = -b.vy * WALL_RESTITUTION;
        b.vx *= 0.96;
      } else {
        b.vy = 0;
        b.vx *= 0.92;
      }
      if (b.spawning && b.y + b.r >= h - 2) {
        b.spawning = false;
      }
    }
  };

  LobbyBalls.prototype._step = function (scale) {
    const w = this.w;
    const h = this.h;

    if (this.trash.pulse > 0) {
      this.trash.pulse = Math.max(0, this.trash.pulse - 0.06 * scale);
      if (this.trash.pulse === 0) this.trash.open = false;
    }

    for (let i = this.balls.length - 1; i >= 0; i--) {
      const a = this.balls[i];

      if (a.kicking) {
        a.kickT += 0.14 * scale;
        const t = this.trash;
        const tx = t.x + t.w / 2;
        const ty = t.y + t.h / 2;
        a.x += (tx - a.x) * 0.28 * scale;
        a.y += (ty - a.y) * 0.28 * scale;
        a.r *= 1 - 0.12 * scale;
        if (a.kickT >= 1 || a.r < 4) {
          this.balls.splice(i, 1);
        }
        continue;
      }

      if (a.grabbed) continue;

      a.vy += GRAVITY * scale;
      a.vx *= FRICTION;
      a.vy *= FRICTION;
      a.x += a.vx * scale;
      a.y += a.vy * scale;
      this._resolveWall(a, w, h);
      this._clampSpeed(a);

      if (!this.grabbed && this._isInTrash(a) && Math.hypot(a.vx, a.vy) > 2) {
        this._kickBall(a);
        continue;
      }

      for (let j = i + 1; j < this.balls.length; j++) {
        const b = this.balls[j];
        if (a.grabbed || b.grabbed || a.kicking || b.kicking) continue;
        const dx = b.x - a.x;
        const dy = b.y - a.y;
        const dist = Math.hypot(dx, dy) || 0.001;
        const minDist = a.r + b.r + 2;
        if (dist < minDist) {
          const nx = dx / dist;
          const ny = dy / dist;
          const overlap = minDist - dist;
          const totalMass = a.r + b.r;
          const ratioA = b.r / totalMass;
          const ratioB = a.r / totalMass;
          a.x -= nx * overlap * ratioA;
          a.y -= ny * overlap * ratioA;
          b.x += nx * overlap * ratioB;
          b.y += ny * overlap * ratioB;

          const dvx = a.vx - b.vx;
          const dvy = a.vy - b.vy;
          const dot = dvx * nx + dvy * ny;
          if (dot > 0) {
            const impulse = dot * BALL_RESTITUTION;
            a.vx -= impulse * nx;
            a.vy -= impulse * ny;
            b.vx += impulse * nx;
            b.vy += impulse * ny;
          }
        }
      }
    }
  };

  LobbyBalls.prototype._drawTrash = function () {
    const ctx = this.ctx;
    const t = this.trash;
    const cx = t.x + t.w / 2;
    const cy = t.y + t.h / 2;
    const open = t.open;
    const pulse = t.pulse;

    ctx.save();
    if (open || pulse > 0) {
      ctx.shadowColor = "rgba(244, 63, 94, 0.55)";
      ctx.shadowBlur = 18 + pulse * 12;
    }

    ctx.fillStyle = open ? "rgba(244, 63, 94, 0.18)" : "rgba(15, 23, 42, 0.72)";
    ctx.strokeStyle = open ? "rgba(251, 113, 133, 0.85)" : "rgba(100, 116, 139, 0.55)";
    ctx.lineWidth = 2;
    ctx.beginPath();
    if (typeof ctx.roundRect === "function") {
      ctx.roundRect(t.x, t.y, t.w, t.h, 14);
    } else {
      ctx.rect(t.x, t.y, t.w, t.h);
    }
    ctx.fill();
    ctx.stroke();

    ctx.font = "28px system-ui, sans-serif";
    ctx.textAlign = "center";
    ctx.textBaseline = "middle";
    ctx.fillStyle = open ? "#fda4af" : "#64748b";
    ctx.fillText("🗑️", cx, cy - (open ? 2 : 0));

    ctx.font = "600 10px system-ui, sans-serif";
    ctx.fillStyle = open ? "#fecdd3" : "#94a3b8";
    ctx.fillText(open ? "放開踢出" : "拖入踢出", cx, t.y + t.h - 10);
    ctx.restore();
  };

  LobbyBalls.prototype._draw = function () {
    const ctx = this.ctx;
    ctx.clearRect(0, 0, this.w, this.h);
    this._drawTrash();

    for (const b of this.balls) {
      const label = b.name.length > 6 ? b.name.slice(0, 5) + "…" : b.name;
      const labelY = Math.max(12, b.y - b.r - 6);
      ctx.font = "600 11px system-ui, sans-serif";
      ctx.textAlign = "center";
      ctx.textBaseline = "bottom";
      ctx.fillStyle = "rgba(248, 250, 252, 0.95)";
      ctx.fillText(label, b.x, labelY);

      const grad = ctx.createRadialGradient(
        b.x - b.r * 0.3,
        b.y - b.r * 0.3,
        b.r * 0.2,
        b.x,
        b.y,
        b.r
      );
      grad.addColorStop(0, b.color);
      grad.addColorStop(1, "rgba(15, 23, 42, 0.85)");
      ctx.beginPath();
      ctx.arc(b.x, b.y, b.r, 0, Math.PI * 2);
      ctx.fillStyle = grad;
      ctx.fill();
      ctx.strokeStyle = b.grabbed ? "rgba(251, 191, 36, 0.85)" : "rgba(255,255,255,0.25)";
      ctx.lineWidth = b.grabbed ? 3 : 2;
      ctx.stroke();
      ctx.font = Math.round(b.r * 0.95) + "px system-ui, sans-serif";
      ctx.textBaseline = "middle";
      ctx.fillText(b.emoji, b.x, b.y - 1);
    }
  };

  LobbyBalls.prototype._tick = function () {
    this._step(1);
    this._draw();
  };

  global.LobbyBalls = LobbyBalls;
})(window);
