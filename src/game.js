// ── Configuration ──────────────────────────────────────────

const G = {
  WIDTH: 400,
  HEIGHT: 640,

  GRAVITY: 0.48,
  FLAP_POWER: -8.2,
  MAX_FALL: 12,

  GROUND_H: 70,
  GROUND_SPEED: 2.5,

  PIPE_W: 56,
  PIPE_GAP: 155,
  PIPE_SPACING: 195,
  PIPE_MIN_H: 65,
  PIPE_CAP_H: 26,
  PIPE_CAP_OVER: 4,

  BIRD_X: 85,
  BIRD_R: 15,

  CLOUD_N: 7,
};

function difficulty(score) {
  if (score < 5) return { gap: 158, speed: 2.3 };
  if (score < 15) return { gap: 146, speed: 2.6 };
  if (score < 25) return { gap: 136, speed: 2.9 };
  return { gap: 126, speed: 3.2 };
}

// ── Colors ─────────────────────────────────────────────────

const C = {
  skyTop: "#4ec5f1",
  skyBot: "#c8e8f4",

  pipe: "#d4cfc4",
  pipeDark: "#b8b2a6",
  pipeLight: "#e8e4db",

  ground: "#1a3a24",
  groundDark: "#122b1a",
  grass: "#2d5a3d",
  grassDark: "#1e4a2e",

  bird: "#f5a623",
  belly: "#fde992",
  wing: "#e08e1b",
  beak: "#e74c3c",
  eyeW: "#ffffff",
  eyeP: "#2c3e50",

  cloud: "rgba(255,255,255,0.55)",
  text: "#ffffff",
  shadow: "rgba(0,0,0,0.25)",
  overlay: "rgba(0,0,0,0.38)",
  panel: "#e8d5a3",
  panelBorder: "#8b7355",
  panelText: "#5d4e37",
  red: "#c0392b",
};

// ── States ─────────────────────────────────────────────────

const S = { MENU: 0, PLAYING: 1, DYING: 2, OVER: 3 };

// ── Main Game Class ────────────────────────────────────────

class SlapBird {
  constructor(canvas) {
    this.cvs = canvas;
    this.ctx = canvas.getContext("2d");

    const dpr = window.devicePixelRatio || 1;
    canvas.width = G.WIDTH * dpr;
    canvas.height = G.HEIGHT * dpr;
    canvas.style.width = G.WIDTH + "px";
    canvas.style.height = G.HEIGHT + "px";
    this.ctx.scale(dpr, dpr);

    this.state = S.MENU;
    this.score = 0;
    this.best = parseInt(localStorage.getItem("slapbird-best") || "0");
    this.frame = 0;
    this.groundOff = 0;
    this.detectorReady = false;
    this.detectorStarted = false;
    this.overTimer = 0;

    // Sensitivity slider (min-amplitude: lower = more sensitive)
    this.sensitivity = 0.04;
    this.sensMin = 0.02;
    this.sensMax = 0.20;
    this.draggingSlider = false;
    this.sliderX = 60;
    this.sliderW = G.WIDTH - 120;
    this.sliderY = 200;

    this.soundOn = true;
    this.soundBtnX = G.WIDTH - 36;
    this.soundBtnY = G.HEIGHT - 36;
    this.soundBtnR = 18;

    this.bgm = new Audio("../music/game.mp3");
    this.bgm.loop = true;
    this.bgm.volume = 0.5;

    this.deathSfx = new Audio("../music/end.mp3");
    this.deathSfx.loop = true;
    this.deathSfx.volume = 0.6;

    this.birdY = 0;
    this.birdVel = 0;
    this.birdRot = 0;
    this.wingPhase = 0;

    this.pipes = [];
    this.clouds = [];
    for (let i = 0; i < G.CLOUD_N; i++) {
      this.clouds.push(this._makeCloud(Math.random() * G.WIDTH * 1.5));
    }

    this.bgImage = new Image();
    this.bgImage.src = "../images/background.png";
    this.bgImageReady = false;
    this.bgImage.onload = () => { this.bgImageReady = true; };

    this.skyGrad = this.ctx.createLinearGradient(0, 0, 0, G.HEIGHT - G.GROUND_H);
    this.skyGrad.addColorStop(0, C.skyTop);
    this.skyGrad.addColorStop(1, C.skyBot);

    this._input();
    this._resetBirdMenu();

    this._bound = this._loop.bind(this);
    this._last = performance.now();
    this._acc = 0;
    requestAnimationFrame(this._bound);
  }

  // ── Input ──────────────────────────────────────────────

  _input() {
    document.addEventListener("keydown", (e) => {
      if (e.code === "Space") {
        e.preventDefault();
        this._act();
      }
    });

    const getPos = (e) => {
      const r = this.cvs.getBoundingClientRect();
      const scaleX = G.WIDTH / r.width;
      const scaleY = G.HEIGHT / r.height;
      const cx = e.touches ? e.touches[0].clientX : e.clientX;
      const cy = e.touches ? e.touches[0].clientY : e.clientY;
      return { x: (cx - r.left) * scaleX, y: (cy - r.top) * scaleY };
    };

    const hitSlider = (pos) => {
      return this.state === S.MENU &&
        pos.x >= this.sliderX - 10 && pos.x <= this.sliderX + this.sliderW + 10 &&
        pos.y >= this.sliderY - 18 && pos.y <= this.sliderY + 18;
    };

    const hitSoundBtn = (pos) => {
      const dx = pos.x - this.soundBtnX;
      const dy = pos.y - this.soundBtnY;
      return Math.sqrt(dx * dx + dy * dy) <= this.soundBtnR + 6;
    };

    const toggleSound = () => {
      this.soundOn = !this.soundOn;
      this.bgm.muted = !this.soundOn;
      this.deathSfx.muted = !this.soundOn;
    };

    const updateSlider = (pos) => {
      const t = Math.max(0, Math.min(1, (pos.x - this.sliderX) / this.sliderW));
      this.sensitivity = this.sensMin + t * (this.sensMax - this.sensMin);
    };

    let soundBtnConsumed = false;

    this.cvs.addEventListener("mousedown", (e) => {
      const pos = getPos(e);
      if (hitSoundBtn(pos)) { toggleSound(); soundBtnConsumed = true; return; }
      if (hitSlider(pos)) {
        this.draggingSlider = true;
        updateSlider(pos);
      }
    });
    this.cvs.addEventListener("mousemove", (e) => {
      if (this.draggingSlider) updateSlider(getPos(e));
    });
    this.cvs.addEventListener("mouseup", (e) => {
      if (soundBtnConsumed) { soundBtnConsumed = false; return; }
      if (this.draggingSlider) { this.draggingSlider = false; return; }
      this._act();
    });

    this.cvs.addEventListener("touchstart", (e) => {
      e.preventDefault();
      const pos = getPos(e);
      if (hitSoundBtn(pos)) { toggleSound(); return; }
      if (hitSlider(pos)) {
        this.draggingSlider = true;
        updateSlider(pos);
      } else {
        this._act();
      }
    });
    this.cvs.addEventListener("touchmove", (e) => {
      e.preventDefault();
      if (this.draggingSlider) updateSlider(getPos(e));
    });
    this.cvs.addEventListener("touchend", (e) => {
      if (this.draggingSlider) { this.draggingSlider = false; return; }
    });
  }

  _act() {
    switch (this.state) {
      case S.MENU:
        this._startGame();
        break;
      case S.PLAYING:
        this._flap();
        break;
      case S.OVER:
        if (this.overTimer > 30) this._toMenu();
        break;
    }
  }

  onSlap() {
    this._act();
  }

  // ── State transitions ──────────────────────────────────

  _resetBirdMenu() {
    this.birdY = G.HEIGHT / 2 - 30;
    this.birdVel = 0;
    this.birdRot = 0;
  }

  startDetectorEarly() {
    if (!this.detectorStarted && window.slapbird) {
      this.detectorStarted = true;
      window.slapbird.startDetector({ minAmplitude: this.sensitivity });
    }
  }

  _startGame() {
    this.deathSfx.pause();
    this.deathSfx.currentTime = 0;
    this.state = S.PLAYING;
    this.score = 0;
    this.birdY = G.HEIGHT / 2 - 30;
    this.birdVel = 0;
    this.birdRot = 0;
    this.pipes = [];
    this.bgm.currentTime = 0;
    this.bgm.play().catch(() => {});
    this._flap();
  }

  _flap() {
    this.birdVel = G.FLAP_POWER;
  }

  _die() {
    this.state = S.DYING;
    this.birdVel = -5;
    this.bgm.pause();
    this.deathSfx.currentTime = 0;
    this.deathSfx.play().catch(() => {});
  }

  _toMenu() {
    this.state = S.MENU;
    this._resetBirdMenu();
    this.pipes = [];
  }

  // ── Update ─────────────────────────────────────────────

  _update() {
    this.frame++;

    for (const c of this.clouds) {
      c.x -= c.speed;
      if (c.x + c.w < -20) Object.assign(c, this._makeCloud(G.WIDTH + Math.random() * 80));
    }

    if (this.state === S.MENU || this.state === S.PLAYING) {
      const sp = this.state === S.PLAYING ? difficulty(this.score).speed : G.GROUND_SPEED;
      this.groundOff = (this.groundOff + sp) % 48;
    }

    if (this.state === S.MENU) {
      this.birdY = G.HEIGHT / 2 - 30 + Math.sin(this.frame * 0.04) * 14;
      this.wingPhase = Math.sin(this.frame * 0.12);
      return;
    }

    if (this.state === S.PLAYING) {
      const diff = difficulty(this.score);

      this.birdVel = Math.min(this.birdVel + G.GRAVITY, G.MAX_FALL);
      this.birdY += this.birdVel;

      this.wingPhase = Math.sin(this.frame * 0.28);

      const target = this.birdVel * 4;
      this.birdRot += (target - this.birdRot) * 0.15;
      this.birdRot = Math.max(-30, Math.min(this.birdRot, 80));

      this._spawnPipes(diff);

      for (const p of this.pipes) {
        p.x -= diff.speed;
        if (!p.scored && p.x + G.PIPE_W < G.BIRD_X) {
          p.scored = true;
          this.score++;
        }
      }

      this.pipes = this.pipes.filter((p) => p.x + G.PIPE_W > -10);

      if (this._collides()) this._die();
      return;
    }

    if (this.state === S.DYING) {
      this.birdVel = Math.min(this.birdVel + G.GRAVITY, G.MAX_FALL);
      this.birdY += this.birdVel;
      this.birdRot = Math.min(this.birdRot + 5, 90);

      if (this.birdY >= G.HEIGHT - G.GROUND_H - G.BIRD_R) {
        this.birdY = G.HEIGHT - G.GROUND_H - G.BIRD_R;
        this.state = S.OVER;
        this.overTimer = 0;
        this.newHighScore = this.score > this.best;
        if (this.newHighScore) {
          this.best = this.score;
          localStorage.setItem("slapbird-best", String(this.best));
        }
      }
      return;
    }

    if (this.state === S.OVER) {
      this.overTimer++;
    }
  }

  _spawnPipes(diff) {
    const last = this.pipes[this.pipes.length - 1];
    const shouldSpawn = !last || last.x < G.WIDTH - G.PIPE_SPACING;
    if (!shouldSpawn) return;

    const playH = G.HEIGHT - G.GROUND_H;
    const minTop = G.PIPE_MIN_H;
    const maxTop = playH - diff.gap - G.PIPE_MIN_H;
    const gapTop = minTop + Math.random() * (maxTop - minTop);

    this.pipes.push({
      x: last ? last.x + G.PIPE_SPACING : G.WIDTH + 80,
      gapTop,
      gapBot: gapTop + diff.gap,
      scored: false,
    });
  }

  _collides() {
    const bx = G.BIRD_X;
    const by = this.birdY;
    const br = G.BIRD_R - 2;

    if (by + br >= G.HEIGHT - G.GROUND_H) return true;
    if (by - br <= 0) return true;

    for (const p of this.pipes) {
      if (bx + br > p.x && bx - br < p.x + G.PIPE_W) {
        if (by - br < p.gapTop || by + br > p.gapBot) return true;
      }
    }
    return false;
  }

  _makeCloud(x) {
    return {
      x,
      y: 25 + Math.random() * 180,
      w: 50 + Math.random() * 80,
      h: 18 + Math.random() * 28,
      speed: 0.15 + Math.random() * 0.4,
    };
  }

  // ── Draw ───────────────────────────────────────────────

  _draw() {
    const ctx = this.ctx;

    if (this.bgImageReady) {
      ctx.drawImage(this.bgImage, 0, 0, G.WIDTH, G.HEIGHT - G.GROUND_H);
    } else {
      ctx.fillStyle = this.skyGrad;
      ctx.fillRect(0, 0, G.WIDTH, G.HEIGHT - G.GROUND_H);
    }

    for (const p of this.pipes) this._drawPipe(ctx, p);
    this._drawGround(ctx);
    this._drawBird(ctx);

    if (this.state === S.PLAYING || this.state === S.DYING) {
      this._drawScore(ctx);
    }
    if (this.state === S.MENU) {
      this._drawMenu(ctx);
    }
    if (this.state === S.OVER) {
      this._drawScore(ctx);
      this._drawOver(ctx);
    }

    this._drawSoundBtn(ctx);
  }

  _drawSoundBtn(ctx) {
    const x = this.soundBtnX;
    const y = this.soundBtnY;
    const r = this.soundBtnR;

    ctx.save();
    ctx.globalAlpha = this.soundOn ? 0.85 : 0.3;

    // Circle background
    ctx.fillStyle = "rgba(0,0,0,0.45)";
    ctx.beginPath();
    ctx.arc(x, y, r, 0, Math.PI * 2);
    ctx.fill();

    // Speaker icon
    ctx.fillStyle = "#ffffff";
    ctx.strokeStyle = "#ffffff";
    ctx.lineWidth = 1.5;

    // Speaker body
    ctx.beginPath();
    ctx.fillRect(x - 9, y - 5, 5, 10);

    // Speaker cone
    ctx.beginPath();
    ctx.moveTo(x - 4, y - 5);
    ctx.lineTo(x + 2, y - 9);
    ctx.lineTo(x + 2, y + 9);
    ctx.lineTo(x - 4, y + 5);
    ctx.closePath();
    ctx.fill();

    // Sound waves (always shown, dimmed when off)
    ctx.beginPath();
    ctx.arc(x + 2, y, 5, -Math.PI * 0.5, Math.PI * 0.5);
    ctx.stroke();
    ctx.beginPath();
    ctx.arc(x + 2, y, 9, -Math.PI * 0.45, Math.PI * 0.45);
    ctx.stroke();

    ctx.restore();
  }

  _drawClouds(ctx) {
    for (const c of this.clouds) {
      ctx.fillStyle = C.cloud;
      ctx.beginPath();
      ctx.ellipse(c.x, c.y, c.w * 0.5, c.h * 0.5, 0, 0, Math.PI * 2);
      ctx.fill();
      ctx.beginPath();
      ctx.ellipse(c.x - c.w * 0.28, c.y + 4, c.w * 0.3, c.h * 0.38, 0, 0, Math.PI * 2);
      ctx.fill();
      ctx.beginPath();
      ctx.ellipse(c.x + c.w * 0.26, c.y + 3, c.w * 0.34, c.h * 0.42, 0, 0, Math.PI * 2);
      ctx.fill();
    }
  }

  _drawPipe(ctx, p) {
    const capH = G.PIPE_CAP_H;
    const capO = G.PIPE_CAP_OVER;
    const playH = G.HEIGHT - G.GROUND_H;

    // Top pipe
    ctx.fillStyle = C.pipe;
    ctx.fillRect(p.x, 0, G.PIPE_W, p.gapTop - capH);
    ctx.fillStyle = C.pipeDark;
    ctx.fillRect(p.x - capO, p.gapTop - capH, G.PIPE_W + capO * 2, capH);
    ctx.fillStyle = C.pipeLight;
    ctx.fillRect(p.x + 5, 0, 7, p.gapTop - capH);

    // Bottom pipe
    ctx.fillStyle = C.pipe;
    ctx.fillRect(p.x, p.gapBot + capH, G.PIPE_W, playH - p.gapBot - capH);
    ctx.fillStyle = C.pipeDark;
    ctx.fillRect(p.x - capO, p.gapBot, G.PIPE_W + capO * 2, capH);
    ctx.fillStyle = C.pipeLight;
    ctx.fillRect(p.x + 5, p.gapBot + capH, 7, playH - p.gapBot - capH);
  }

  _drawGround(ctx) {
    const y = G.HEIGHT - G.GROUND_H;

    ctx.fillStyle = C.grassDark;
    ctx.fillRect(0, y, G.WIDTH, 3);
    ctx.fillStyle = C.grass;
    ctx.fillRect(0, y + 3, G.WIDTH, 8);

    ctx.fillStyle = C.ground;
    ctx.fillRect(0, y + 11, G.WIDTH, G.GROUND_H - 11);

    ctx.fillStyle = C.groundDark;
    const dots = [
      [5, 18], [22, 30], [48, 22], [70, 38], [95, 26],
      [118, 44], [140, 20], [165, 35], [188, 50], [210, 24],
      [235, 40], [258, 18], [280, 32], [305, 46], [328, 22],
      [350, 38], [375, 28], [398, 42], [420, 20], [440, 34],
    ];
    for (const [dx, dy] of dots) {
      const px = ((dx - this.groundOff) % (G.WIDTH + 48) + G.WIDTH + 48) % (G.WIDTH + 48) - 24;
      ctx.beginPath();
      ctx.arc(px, y + dy, 2, 0, Math.PI * 2);
      ctx.fill();
    }
  }

  _drawBird(ctx) {
    const x = G.BIRD_X;
    const y = this.birdY;
    const r = G.BIRD_R;

    ctx.save();
    ctx.translate(x, y);
    ctx.rotate((this.birdRot * Math.PI) / 180);

    // Shadow
    ctx.fillStyle = "rgba(0,0,0,0.08)";
    ctx.beginPath();
    ctx.arc(2, 3, r, 0, Math.PI * 2);
    ctx.fill();

    // Body
    ctx.fillStyle = C.bird;
    ctx.beginPath();
    ctx.arc(0, 0, r, 0, Math.PI * 2);
    ctx.fill();

    // Belly
    ctx.fillStyle = C.belly;
    ctx.beginPath();
    ctx.arc(3, 4, r * 0.6, 0, Math.PI * 2);
    ctx.fill();

    // Wing
    const wy = this.wingPhase * 5;
    ctx.fillStyle = C.wing;
    ctx.beginPath();
    ctx.ellipse(-5, wy - 1, r * 0.7, r * 0.38, -0.15, 0, Math.PI * 2);
    ctx.fill();

    // Eye white
    ctx.fillStyle = C.eyeW;
    ctx.beginPath();
    ctx.arc(7, -5, 6, 0, Math.PI * 2);
    ctx.fill();

    // Pupil
    ctx.fillStyle = C.eyeP;
    ctx.beginPath();
    ctx.arc(9, -4, 3, 0, Math.PI * 2);
    ctx.fill();

    // Beak
    ctx.fillStyle = C.beak;
    ctx.beginPath();
    ctx.moveTo(r - 2, -2);
    ctx.lineTo(r + 11, 2);
    ctx.lineTo(r - 2, 6);
    ctx.closePath();
    ctx.fill();

    ctx.restore();
  }

  _drawScore(ctx) {
    ctx.save();
    ctx.font = 'bold 48px "Inter", sans-serif';
    ctx.textAlign = "center";
    ctx.textBaseline = "top";
    ctx.lineWidth = 4;
    ctx.strokeStyle = C.shadow;
    ctx.strokeText(this.score, G.WIDTH / 2, 52);
    ctx.fillStyle = C.text;
    ctx.fillText(this.score, G.WIDTH / 2, 52);
    ctx.restore();
  }

  _drawMenu(ctx) {
    ctx.save();

    // Title
    ctx.font = '900 54px "Inter", sans-serif';
    ctx.textAlign = "center";
    ctx.textBaseline = "middle";
    ctx.lineWidth = 6;
    ctx.strokeStyle = C.shadow;
    ctx.strokeText("SLOPPY BIRD", G.WIDTH / 2, 120);
    ctx.fillStyle = C.text;
    ctx.fillText("SLOPPY BIRD", G.WIDTH / 2, 120);

    // Sensitivity slider
    this._drawSlider(ctx);

    // Flashing "TAP TO START" in the center
    const playH = G.HEIGHT - G.GROUND_H;
    const centerY = playH / 2;
    const a = 0.45 + 0.55 * Math.sin(this.frame * 0.06);
    ctx.globalAlpha = a;
    ctx.textAlign = "center";
    ctx.font = '700 22px "Inter", sans-serif';
    ctx.fillStyle = C.text;
    ctx.fillText("TAP TO START", G.WIDTH / 2, centerY);
    ctx.globalAlpha = 1;

    // Spacebar hint
    ctx.font = '500 13px "Inter", sans-serif';
    ctx.fillStyle = "rgba(255,255,255,0.5)";
    ctx.fillText("Spacebar for Manual", G.WIDTH / 2, centerY + 30);

    ctx.restore();
  }

  _drawSlider(ctx) {
    const sx = this.sliderX;
    const sy = this.sliderY;
    const sw = this.sliderW;
    const t = (this.sensitivity - this.sensMin) / (this.sensMax - this.sensMin);
    const knobX = sx + t * sw;

    // Label
    ctx.font = '600 14px "Inter", sans-serif';
    ctx.textAlign = "center";
    ctx.fillStyle = "rgba(255,255,255,0.75)";
    ctx.fillText("Sensitivity", G.WIDTH / 2, sy - 22);

    // Track
    ctx.fillStyle = "rgba(255,255,255,0.2)";
    ctx.beginPath();
    ctx.roundRect(sx, sy - 3, sw, 6, 3);
    ctx.fill();

    // Filled portion
    ctx.fillStyle = "rgba(255,255,255,0.6)";
    ctx.beginPath();
    ctx.roundRect(sx, sy - 3, knobX - sx, 6, 3);
    ctx.fill();

    // Knob
    ctx.fillStyle = "#ffffff";
    ctx.beginPath();
    ctx.arc(knobX, sy, 10, 0, Math.PI * 2);
    ctx.fill();
    ctx.fillStyle = C.skyTop;
    ctx.beginPath();
    ctx.arc(knobX, sy, 6, 0, Math.PI * 2);
    ctx.fill();

    // Hints
    ctx.font = '500 11px "Inter", sans-serif';
    ctx.fillStyle = "rgba(255,255,255,0.5)";
    ctx.textAlign = "left";
    ctx.fillText("Light", sx, sy + 22);
    ctx.textAlign = "right";
    ctx.fillText("Hard", sx + sw, sy + 22);
  }

  _drawOver(ctx) {
    ctx.save();

    // Overlay
    ctx.fillStyle = C.overlay;
    ctx.fillRect(0, 0, G.WIDTH, G.HEIGHT);

    // Panel
    const pw = 260, ph = 180;
    const px = (G.WIDTH - pw) / 2, py = 175;

    ctx.fillStyle = C.panel;
    ctx.beginPath();
    ctx.roundRect(px, py, pw, ph, 12);
    ctx.fill();
    ctx.strokeStyle = C.panelBorder;
    ctx.lineWidth = 3;
    ctx.stroke();

    // GAME OVER
    ctx.font = 'bold 28px "Inter", sans-serif';
    ctx.textAlign = "center";
    ctx.fillStyle = C.red;
    ctx.fillText("GAME OVER", G.WIDTH / 2, py + 40);

    // Divider
    ctx.strokeStyle = "rgba(0,0,0,0.12)";
    ctx.lineWidth = 1;
    ctx.beginPath();
    ctx.moveTo(px + 24, py + 56);
    ctx.lineTo(px + pw - 24, py + 56);
    ctx.stroke();

    // Score
    ctx.font = '600 16px "Inter", sans-serif';
    ctx.textAlign = "left";
    ctx.fillStyle = C.panelText;
    ctx.fillText("Score", px + 30, py + 85);
    ctx.font = 'bold 26px "Inter", sans-serif';
    ctx.textAlign = "right";
    ctx.fillText(this.score, px + pw - 30, py + 87);

    // Best
    ctx.font = '600 16px "Inter", sans-serif';
    ctx.textAlign = "left";
    ctx.fillText("Best", px + 30, py + 122);
    ctx.font = 'bold 26px "Inter", sans-serif';
    ctx.textAlign = "right";
    ctx.fillText(this.best, px + pw - 30, py + 124);

    // New high score indicator
    if (this.newHighScore) {
      ctx.font = 'bold 16px "Inter", sans-serif';
      ctx.textAlign = "center";
      ctx.fillStyle = C.red;
      ctx.fillText("New High Score!", G.WIDTH / 2, py + 155);
    }

    // Restart prompt
    if (this.overTimer > 30) {
      const a = 0.45 + 0.55 * Math.sin(this.frame * 0.06);
      ctx.globalAlpha = a;
      ctx.font = '700 20px "Inter", sans-serif';
      ctx.textAlign = "center";
      ctx.fillStyle = C.text;
      ctx.fillText("TAP TO RESTART", G.WIDTH / 2, py + ph + 50);
      ctx.globalAlpha = 1;
    }

    ctx.restore();
  }

  // ── Loop ───────────────────────────────────────────────

  _loop(ts) {
    const TICK = 1000 / 60;
    const dt = Math.min(ts - this._last, 100);
    this._last = ts;
    this._acc += dt;

    while (this._acc >= TICK) {
      this._update();
      this._acc -= TICK;
    }

    this._draw();
    requestAnimationFrame(this._bound);
  }
}

// ── Init ─────────────────────────────────────────────────

let game;

document.addEventListener("DOMContentLoaded", () => {
  const canvas = document.getElementById("game");
  game = new SlapBird(canvas);

  if (window.slapbird) {
    game.startDetectorEarly();

    window.slapbird.onSlap(() => {
      game.detectorReady = true;
      game.onSlap();
    });

    window.slapbird.onDetectorReady((data) => {
      if (data.ready) game.detectorReady = true;
    });
  }
});
