// ── Configuration ──────────────────────────────────────────

const G = {
  WIDTH: 400,
  HEIGHT: 640,

  GRAVITY: 0.48,
  FLAP_POWER: -8.2,
  MAX_FALL: 12,

  GROUND_H: 26,
  GROUND_SPEED: 2.5,

  PIPE_W: 68,
  PIPE_GAP: 160,
  PIPE_SPACING: 210,
  PIPE_MIN_H: 70,
  PIPE_CAP_H: 18,
  PIPE_CAP_OVER: 6,

  BIRD_X: 110,
  BIRD_R: 14,

  SUN_X: 320,
  SUN_Y: 90,
};

function difficulty(score) {
  if (score < 5) return { gap: 170, speed: 2.3 };
  if (score < 15) return { gap: 160, speed: 2.6 };
  if (score < 25) return { gap: 150, speed: 2.9 };
  return { gap: 140, speed: 3.2 };
}

// ── Monochrome palette ─────────────────────────────────────

const PAPER = "#e8e4d8";
const INK = "#1a1a1a";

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
    this.newHighScore = false;
    this.shake = 0;

    // Sensitivity slider
    this.sensitivity = 0.04;
    this.sensMin = 0.02;
    this.sensMax = 0.20;
    this.draggingSlider = false;
    this.sliderX = 80;
    this.sliderW = G.WIDTH - 160;
    this.sliderY = 350;

    // Sound button
    this.soundOn = true;
    this.soundBtnX = G.WIDTH - 36;
    this.soundBtnY = G.HEIGHT - 46;
    this.soundBtnR = 16;

    // Audio
    this.bgm = new Audio("../music/game.mp3");
    this.bgm.loop = true;
    this.bgm.volume = 0.5;
    this.deathSfx = new Audio("../music/end.mp3");
    this.deathSfx.loop = true;
    this.deathSfx.volume = 0.6;

    // Bird
    this.birdY = 0;
    this.birdVel = 0;
    this.birdRot = 0;
    this.wingPhase = 0;

    // World
    this.pipes = [];
    this.particles = [];
    this.starbursts = [];

    // Three drifting clouds
    this.clouds = [
      { baseX: 60, y: 90, s: 30, speed: 0.5 },
      { baseX: 260, y: 155, s: 38, speed: 0.35 },
      { baseX: 140, y: 260, s: 28, speed: 0.6 },
    ];

    // Fixed mountain silhouettes (precomputed points)
    this.farMts = [
      [0, 90], [35, 135], [75, 100], [120, 155], [165, 105],
      [210, 145], [250, 110], [295, 150], [340, 105], [380, 130], [G.WIDTH, 95],
    ];
    this.midMts = [
      [0, 55], [50, 115], [95, 70], [150, 130], [200, 85],
      [255, 140], [310, 75], [360, 115], [G.WIDTH, 80],
    ];

    this._buildPatterns();
    this._input();
    this._resetBirdMenu();

    this._bound = this._loop.bind(this);
    this._last = performance.now();
    this._acc = 0;
    requestAnimationFrame(this._bound);
  }

  // ── Dither patterns ────────────────────────────────────

  _buildPatterns() {
    const BAYER = [
      [ 0, 48, 12, 60,  3, 51, 15, 63],
      [32, 16, 44, 28, 35, 19, 47, 31],
      [ 8, 56,  4, 52, 11, 59,  7, 55],
      [40, 24, 36, 20, 43, 27, 39, 23],
      [ 2, 50, 14, 62,  1, 49, 13, 61],
      [34, 18, 46, 30, 33, 17, 45, 29],
      [10, 58,  6, 54,  9, 57,  5, 53],
      [42, 26, 38, 22, 41, 25, 37, 21],
    ];
    const make = (density) => {
      const c = document.createElement("canvas");
      c.width = c.height = 8;
      const cx = c.getContext("2d");
      cx.fillStyle = PAPER;
      cx.fillRect(0, 0, 8, 8);
      cx.fillStyle = INK;
      const thresh = density * 64;
      for (let y = 0; y < 8; y++) {
        for (let x = 0; x < 8; x++) {
          if (BAYER[y][x] < thresh) cx.fillRect(x, y, 1, 1);
        }
      }
      return this.ctx.createPattern(c, "repeat");
    };
    this.P10 = make(0.1);
    this.P20 = make(0.2);
    this.P35 = make(0.35);
    this.P50 = make(0.5);
    this.P65 = make(0.65);
    this.P80 = make(0.8);
    this.P92 = make(0.92);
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
        pos.x >= this.sliderX - 14 && pos.x <= this.sliderX + this.sliderW + 14 &&
        pos.y >= this.sliderY - 16 && pos.y <= this.sliderY + 16;
    };

    const hitSoundBtn = (pos) => {
      const dx = pos.x - this.soundBtnX;
      const dy = pos.y - this.soundBtnY;
      return Math.sqrt(dx * dx + dy * dy) <= this.soundBtnR + 8;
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
    this.cvs.addEventListener("touchend", () => {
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
        this._spawnFlapLines();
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
    this.particles = [];
    this.starbursts = [];
    this.shake = 0;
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
    this.shake = 14;
    this._spawnDeathStar();
    this.bgm.pause();
    this.deathSfx.currentTime = 0;
    this.deathSfx.play().catch(() => {});
  }

  _toMenu() {
    this.state = S.MENU;
    this._resetBirdMenu();
    this.pipes = [];
    this.particles = [];
    this.starbursts = [];
  }

  // ── Particles ──────────────────────────────────────────

  _spawnFlapLines() {
    for (let i = 0; i < 5; i++) {
      this.particles.push({
        x: G.BIRD_X - 12,
        y: this.birdY + (Math.random() - 0.5) * 10,
        vx: -2.5 - Math.random() * 1.5,
        vy: (Math.random() - 0.5) * 0.5,
        life: 16,
        maxLife: 16,
        type: "line",
        len: 8 + Math.random() * 6,
      });
    }
  }

  _spawnScoreSparks() {
    for (let i = 0; i < 8; i++) {
      const a = Math.random() * Math.PI * 2;
      this.particles.push({
        x: G.BIRD_X,
        y: this.birdY,
        vx: Math.cos(a) * 2.5,
        vy: Math.sin(a) * 2.5 - 0.5,
        life: 22,
        maxLife: 22,
        type: "spark",
      });
    }
  }

  _spawnDeathStar() {
    this.starbursts.push({
      x: G.BIRD_X,
      y: this.birdY,
      r: 0,
      maxR: 100,
      life: 40,
    });
    for (let i = 0; i < 18; i++) {
      const a = Math.random() * Math.PI * 2;
      const s = 2 + Math.random() * 4;
      this.particles.push({
        x: G.BIRD_X,
        y: this.birdY,
        vx: Math.cos(a) * s,
        vy: Math.sin(a) * s - 1,
        g: 0.2,
        life: 55,
        maxLife: 55,
        type: "blob",
        size: 2 + Math.random() * 3,
      });
    }
  }

  // ── Update ─────────────────────────────────────────────

  _update() {
    this.frame++;
    if (this.shake > 0.5) this.shake *= 0.88;

    if (this.state === S.MENU || this.state === S.PLAYING) {
      const sp = this.state === S.PLAYING ? difficulty(this.score).speed : G.GROUND_SPEED;
      this.groundOff = (this.groundOff + sp) % 8;
    }

    if (this.state === S.MENU) {
      this.birdY = G.HEIGHT / 2 - 30 + Math.sin(this.frame * 0.05) * 12;
      this.birdRot = Math.sin(this.frame * 0.05) * 8;
      this.wingPhase = Math.sin(this.frame * 0.45);
    }

    if (this.state === S.PLAYING) {
      const diff = difficulty(this.score);

      this.birdVel = Math.min(this.birdVel + G.GRAVITY, G.MAX_FALL);
      this.birdY += this.birdVel;

      this.wingPhase = Math.sin(this.frame * 0.45);

      const target = this.birdVel * 5;
      this.birdRot += (target - this.birdRot) * 0.15;
      this.birdRot = Math.max(-28, Math.min(this.birdRot, 70));

      this._spawnPipes(diff);

      for (const p of this.pipes) {
        p.x -= diff.speed;
        if (!p.scored && p.x + G.PIPE_W < G.BIRD_X) {
          p.scored = true;
          this.score++;
          this._spawnScoreSparks();
        }
      }

      this.pipes = this.pipes.filter((p) => p.x + G.PIPE_W > -10);

      if (this._collides()) this._die();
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
    }

    if (this.state === S.OVER) {
      this.overTimer++;
    }

    // Update particles
    for (const p of this.particles) {
      p.x += p.vx;
      p.y += p.vy;
      if (p.g) p.vy += p.g;
      p.life--;
    }
    this.particles = this.particles.filter((p) => p.life > 0);

    // Update starbursts
    for (const s of this.starbursts) {
      s.r += (s.maxR - s.r) * 0.18;
      s.life--;
    }
    this.starbursts = this.starbursts.filter((s) => s.life > 0);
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

  // ── Draw ───────────────────────────────────────────────

  _draw() {
    const ctx = this.ctx;

    ctx.save();
    if (this.shake > 0.5) {
      ctx.translate(
        (Math.random() - 0.5) * this.shake,
        (Math.random() - 0.5) * this.shake
      );
    }

    this._drawBg(ctx);
    for (const p of this.pipes) this._drawPipe(ctx, p);
    for (const p of this.particles) this._drawParticle(ctx, p);
    this._drawBird(ctx);
    this._drawGround(ctx);
    for (const s of this.starbursts) this._drawStarburst(ctx, s);

    // Subtle halftone vignette at top/bottom edges for printed feel
    ctx.fillStyle = this.P10;
    ctx.fillRect(0, 0, G.WIDTH, 10);
    ctx.fillRect(0, G.HEIGHT - G.GROUND_H - 6, G.WIDTH, 6);

    ctx.restore();

    if (this.state === S.PLAYING || this.state === S.DYING) {
      this._drawScore(ctx);
    }
    if (this.state === S.MENU) {
      this._drawMenu(ctx);
    }
    if (this.state === S.OVER) {
      this._drawOver(ctx);
    }

    this._drawSoundBtn(ctx);
  }

  _drawBg(ctx) {
    // Paper base
    ctx.fillStyle = PAPER;
    ctx.fillRect(0, 0, G.WIDTH, G.HEIGHT);

    // Atmospheric haze bands
    ctx.fillStyle = this.P10;
    ctx.fillRect(0, G.HEIGHT * 0.3, G.WIDTH, G.HEIGHT * 0.2);
    ctx.fillStyle = this.P20;
    ctx.fillRect(0, G.HEIGHT * 0.5, G.WIDTH, G.HEIGHT * 0.18);

    // Drifting clouds
    for (const c of this.clouds) {
      const x = (((c.baseX + this.frame * c.speed * 0.3) % (G.WIDTH + 120)) + G.WIDTH + 120) % (G.WIDTH + 120) - 60;
      this._drawCloud(ctx, x, c.y, c.s);
    }

    // Sun
    this._drawSun(ctx);

    // Far mountains
    ctx.fillStyle = this.P20;
    ctx.beginPath();
    ctx.moveTo(0, G.HEIGHT);
    for (const [x, y] of this.farMts) ctx.lineTo(x, G.HEIGHT - y);
    ctx.lineTo(G.WIDTH, G.HEIGHT);
    ctx.closePath();
    ctx.fill();

    // Mid mountains
    ctx.fillStyle = this.P50;
    ctx.beginPath();
    ctx.moveTo(0, G.HEIGHT);
    for (const [x, y] of this.midMts) ctx.lineTo(x, G.HEIGHT - y);
    ctx.lineTo(G.WIDTH, G.HEIGHT);
    ctx.closePath();
    ctx.fill();

    // Ridge lines on mid peaks
    ctx.strokeStyle = INK;
    ctx.lineWidth = 1;
    ctx.beginPath();
    ctx.moveTo(255, G.HEIGHT - 140);
    ctx.lineTo(275, G.HEIGHT - 85);
    ctx.moveTo(150, G.HEIGHT - 130);
    ctx.lineTo(168, G.HEIGHT - 90);
    ctx.moveTo(50, G.HEIGHT - 115);
    ctx.lineTo(65, G.HEIGHT - 80);
    ctx.stroke();

    // Near rolling hills
    ctx.fillStyle = this.P80;
    ctx.beginPath();
    ctx.moveTo(0, G.HEIGHT);
    ctx.lineTo(0, G.HEIGHT - 40);
    ctx.quadraticCurveTo(60, G.HEIGHT - 78, 130, G.HEIGHT - 52);
    ctx.quadraticCurveTo(190, G.HEIGHT - 32, 245, G.HEIGHT - 60);
    ctx.quadraticCurveTo(305, G.HEIGHT - 82, 360, G.HEIGHT - 55);
    ctx.quadraticCurveTo(390, G.HEIGHT - 42, G.WIDTH, G.HEIGHT - 50);
    ctx.lineTo(G.WIDTH, G.HEIGHT);
    ctx.closePath();
    ctx.fill();
  }

  _drawCloud(ctx, cx, cy, s) {
    ctx.fillStyle = this.P20;
    ctx.beginPath();
    ctx.ellipse(cx, cy, s, s * 0.55, 0, 0, Math.PI * 2);
    ctx.ellipse(cx - s * 0.6, cy + 4, s * 0.7, s * 0.45, 0, 0, Math.PI * 2);
    ctx.ellipse(cx + s * 0.7, cy + 2, s * 0.65, s * 0.4, 0, 0, Math.PI * 2);
    ctx.fill();
    // Paper highlight
    ctx.fillStyle = PAPER;
    ctx.beginPath();
    ctx.ellipse(cx - s * 0.3, cy - 4, s * 0.5, s * 0.25, 0, 0, Math.PI * 2);
    ctx.fill();
  }

  _drawSun(ctx) {
    const sx = G.SUN_X;
    const sy = G.SUN_Y;

    ctx.fillStyle = this.P35;
    ctx.beginPath();
    ctx.arc(sx, sy, 44, 0, Math.PI * 2);
    ctx.fill();
    ctx.fillStyle = this.P10;
    ctx.beginPath();
    ctx.arc(sx, sy, 34, 0, Math.PI * 2);
    ctx.fill();
    ctx.fillStyle = PAPER;
    ctx.beginPath();
    ctx.arc(sx, sy, 25, 0, Math.PI * 2);
    ctx.fill();

    ctx.strokeStyle = INK;
    ctx.lineWidth = 2;
    ctx.beginPath();
    ctx.arc(sx, sy, 44, 0, Math.PI * 2);
    ctx.stroke();

    // Radiating rays
    for (let i = 0; i < 12; i++) {
      const a = (i / 12) * Math.PI * 2 + this.frame * 0.004;
      const r1 = 50;
      const r2 = 62 + Math.sin(i + this.frame * 0.05) * 4;
      ctx.beginPath();
      ctx.moveTo(sx + Math.cos(a) * r1, sy + Math.sin(a) * r1);
      ctx.lineTo(sx + Math.cos(a) * r2, sy + Math.sin(a) * r2);
      ctx.stroke();
    }
  }

  // ── Pipes (halftone tubes) ─────────────────────────────

  _drawPipe(ctx, p) {
    const capH = G.PIPE_CAP_H;
    const capO = G.PIPE_CAP_OVER;
    const playH = G.HEIGHT - G.GROUND_H;

    const topTubeH = Math.max(0, p.gapTop - capH);
    const botTubeH = Math.max(0, playH - p.gapBot - capH);

    this._drawTube(ctx, p.x, 0, G.PIPE_W, topTubeH);
    this._drawCap(ctx, p.x - capO, p.gapTop - capH, G.PIPE_W + capO * 2, capH);
    this._drawCap(ctx, p.x - capO, p.gapBot, G.PIPE_W + capO * 2, capH);
    this._drawTube(ctx, p.x, p.gapBot + capH, G.PIPE_W, botTubeH);
  }

  _drawTube(ctx, x, y, w, h) {
    if (h <= 0) return;
    const slices = [
      [0.00, 0.12, this.P92],
      [0.12, 0.25, this.P65],
      [0.25, 0.42, this.P35],
      [0.42, 0.58, this.P10],
      [0.58, 0.75, this.P35],
      [0.75, 0.88, this.P65],
      [0.88, 1.00, this.P92],
    ];
    for (const [a, b, pat] of slices) {
      ctx.fillStyle = pat;
      ctx.fillRect(x + a * w, y, (b - a) * w, h);
    }
    // Hard outline
    ctx.strokeStyle = INK;
    ctx.lineWidth = 3;
    ctx.strokeRect(x + 1.5, y + 1.5, w - 3, h - 3);
    // Rivets
    ctx.fillStyle = INK;
    for (let yy = y + 14; yy < y + h - 14; yy += 28) {
      ctx.fillRect(x + 4, yy, 2, 4);
      ctx.fillRect(x + w - 6, yy, 2, 4);
    }
  }

  _drawCap(ctx, x, y, w, h) {
    ctx.fillStyle = INK;
    ctx.fillRect(x, y, w, h);
    ctx.fillStyle = this.P50;
    ctx.fillRect(x + 4, y + 4, w - 8, h - 8);
    ctx.fillStyle = PAPER;
    ctx.fillRect(x + w / 2 - 3, y + 4, 6, h - 8);
    ctx.strokeStyle = INK;
    ctx.lineWidth = 3;
    ctx.strokeRect(x + 1.5, y + 1.5, w - 3, h - 3);
  }

  // ── Ground ─────────────────────────────────────────────

  _drawGround(ctx) {
    const y = G.HEIGHT - G.GROUND_H;

    // Dithered grass strip
    ctx.fillStyle = this.P80;
    ctx.fillRect(0, y, G.WIDTH, 6);

    // Solid ink ground band
    ctx.fillStyle = INK;
    ctx.fillRect(0, y + 6, G.WIDTH, G.GROUND_H - 6);

    // Grass blades (paper-colored, scrolling)
    ctx.fillStyle = PAPER;
    const off = this.groundOff;
    for (let x = -off; x < G.WIDTH; x += 8) {
      ctx.fillRect(x, y + 8, 1, 4);
      ctx.fillRect(x + 3, y + 10, 1, 2);
    }
  }

  // ── Bird (silhouette) ─────────────────────────────────

  _drawBird(ctx) {
    const x = G.BIRD_X;
    const y = this.birdY;

    ctx.save();
    ctx.translate(Math.round(x), Math.round(y));
    ctx.rotate((this.birdRot * Math.PI) / 180);

    // Body silhouette
    ctx.fillStyle = INK;
    ctx.beginPath();
    ctx.ellipse(0, 0, 16, 12, 0, 0, Math.PI * 2);
    ctx.fill();

    // Dithered belly patch
    ctx.save();
    ctx.beginPath();
    ctx.ellipse(-1, 4, 11, 6, 0, 0, Math.PI * 2);
    ctx.clip();
    ctx.fillStyle = this.P50;
    ctx.fillRect(-16, -16, 32, 32);
    ctx.restore();

    // Wing
    const wingY = -4 + this.wingPhase * 4;
    const wingRot = -0.3 + this.wingPhase * 0.5;
    ctx.save();
    ctx.translate(-2, wingY);
    ctx.rotate(wingRot);
    ctx.fillStyle = INK;
    ctx.beginPath();
    ctx.ellipse(0, 0, 9, 5, 0, 0, Math.PI * 2);
    ctx.fill();
    // Wing dither detail
    ctx.save();
    ctx.beginPath();
    ctx.ellipse(0, 0, 8, 4.5, 0, 0, Math.PI * 2);
    ctx.clip();
    ctx.fillStyle = this.P50;
    ctx.fillRect(-10, -1, 20, 6);
    ctx.restore();
    ctx.restore();

    // Eye
    ctx.fillStyle = PAPER;
    ctx.beginPath();
    ctx.arc(6, -3, 3.2, 0, Math.PI * 2);
    ctx.fill();
    ctx.fillStyle = INK;
    ctx.beginPath();
    ctx.arc(7, -3, 1.6, 0, Math.PI * 2);
    ctx.fill();
    ctx.fillStyle = PAPER;
    ctx.fillRect(7.5, -3.8, 1, 1);

    // Beak
    ctx.fillStyle = INK;
    ctx.beginPath();
    ctx.moveTo(12, -2);
    ctx.lineTo(20, 0);
    ctx.lineTo(12, 3);
    ctx.closePath();
    ctx.fill();
    ctx.strokeStyle = PAPER;
    ctx.lineWidth = 1;
    ctx.beginPath();
    ctx.moveTo(13, 0.5);
    ctx.lineTo(19, 0.5);
    ctx.stroke();

    // Feet when falling
    if (this.birdVel > 3) {
      ctx.fillStyle = INK;
      ctx.fillRect(-3, 10, 2, 5);
      ctx.fillRect(3, 10, 2, 5);
    }

    ctx.restore();
  }

  // ── Particles ──────────────────────────────────────────

  _drawParticle(ctx, p) {
    const a = p.life / p.maxLife;
    if (p.type === "line") {
      ctx.strokeStyle = INK;
      ctx.lineWidth = 2;
      ctx.globalAlpha = a;
      ctx.beginPath();
      ctx.moveTo(p.x, p.y);
      ctx.lineTo(p.x - p.len, p.y);
      ctx.stroke();
      ctx.globalAlpha = 1;
    } else if (p.type === "spark") {
      ctx.strokeStyle = INK;
      ctx.lineWidth = 1.5;
      ctx.globalAlpha = a;
      ctx.beginPath();
      ctx.moveTo(p.x - 3, p.y);
      ctx.lineTo(p.x + 3, p.y);
      ctx.moveTo(p.x, p.y - 3);
      ctx.lineTo(p.x, p.y + 3);
      ctx.stroke();
      ctx.globalAlpha = 1;
    } else if (p.type === "blob") {
      ctx.fillStyle = INK;
      ctx.globalAlpha = a;
      ctx.beginPath();
      ctx.arc(p.x, p.y, p.size * a, 0, Math.PI * 2);
      ctx.fill();
      ctx.globalAlpha = 1;
    }
  }

  _drawStarburst(ctx, s) {
    const a = s.life / 40;
    ctx.save();
    ctx.strokeStyle = INK;
    ctx.lineWidth = 3;
    ctx.globalAlpha = a;
    const rays = 16;
    for (let i = 0; i < rays; i++) {
      const ang = (i / rays) * Math.PI * 2 + s.r * 0.01;
      const r1 = s.r * 0.3;
      const r2 = s.r * (0.85 + (i % 2) * 0.15);
      ctx.beginPath();
      ctx.moveTo(s.x + Math.cos(ang) * r1, s.y + Math.sin(ang) * r1);
      ctx.lineTo(s.x + Math.cos(ang) * r2, s.y + Math.sin(ang) * r2);
      ctx.stroke();
    }
    ctx.lineWidth = 4;
    ctx.beginPath();
    ctx.arc(s.x, s.y, s.r * 0.35, 0, Math.PI * 2);
    ctx.stroke();
    ctx.globalAlpha = 1;
    ctx.restore();
  }

  // ── Score HUD (during play) ────────────────────────────

  _drawScore(ctx) {
    ctx.save();
    const pad = 6;
    const text = String(this.score);
    ctx.font = '400 36px "VT323", monospace';
    const w = Math.max(60, ctx.measureText(text).width + pad * 4);
    const h = 38;
    const x = (G.WIDTH - w) / 2;
    const y = 18;

    // Paper box with ink border
    ctx.fillStyle = PAPER;
    ctx.fillRect(x, y, w, h);
    ctx.strokeStyle = INK;
    ctx.lineWidth = 3;
    ctx.strokeRect(x + 1.5, y + 1.5, w - 3, h - 3);

    ctx.fillStyle = INK;
    ctx.textAlign = "center";
    ctx.textBaseline = "middle";
    ctx.fillText(text, G.WIDTH / 2, y + h / 2 + 1);
    ctx.restore();
  }

  // ── Menu ───────────────────────────────────────────────

  _drawMenu(ctx) {
    ctx.save();
    ctx.textAlign = "center";
    ctx.textBaseline = "middle";

    // Title
    ctx.font = '400 30px "Press Start 2P", monospace';
    ctx.fillStyle = INK;
    ctx.fillText("SLOPPY BIRD", G.WIDTH / 2, 95);

    // Bordered subtitle strip
    const subY = 140;
    const subW = 240;
    const subX = (G.WIDTH - subW) / 2;
    ctx.strokeStyle = INK;
    ctx.lineWidth = 2;
    ctx.beginPath();
    ctx.moveTo(subX, subY - 14);
    ctx.lineTo(subX + subW, subY - 14);
    ctx.moveTo(subX, subY + 14);
    ctx.lineTo(subX + subW, subY + 14);
    ctx.stroke();
    ctx.font = '400 20px "VT323", monospace';
    ctx.fillStyle = INK;
    ctx.fillText("A MONOCHROME FLIGHT", G.WIDTH / 2, subY);

    // Sensitivity slider
    this._drawSlider(ctx);

    // TAP TO START button
    const btnY = 430;
    const btnW = 220;
    const btnH = 52;
    const btnX = (G.WIDTH - btnW) / 2;
    const flash = 0.55 + 0.45 * Math.sin(this.frame * 0.08);
    this._drawButton(ctx, btnX, btnY, btnW, btnH, "TAP TO START", flash);

    ctx.restore();
  }

  _drawButton(ctx, x, y, w, h, label, alpha) {
    ctx.save();
    ctx.globalAlpha = alpha;
    // Offset shadow (paper gap + ink line)
    ctx.fillStyle = PAPER;
    ctx.fillRect(x + 5, y + 5, w, h);
    ctx.strokeStyle = INK;
    ctx.lineWidth = 3;
    ctx.strokeRect(x + 5 + 1.5, y + 5 + 1.5, w - 3, h - 3);
    // Main button
    ctx.fillStyle = INK;
    ctx.fillRect(x, y, w, h);
    ctx.strokeRect(x + 1.5, y + 1.5, w - 3, h - 3);
    // Label
    ctx.font = '400 26px "VT323", monospace';
    ctx.fillStyle = PAPER;
    ctx.textAlign = "center";
    ctx.textBaseline = "middle";
    ctx.fillText(label, x + w / 2, y + h / 2 + 2);
    ctx.restore();
  }

  _drawSlider(ctx) {
    const sx = this.sliderX;
    const sy = this.sliderY;
    const sw = this.sliderW;
    const t = (this.sensitivity - this.sensMin) / (this.sensMax - this.sensMin);
    const knobX = sx + t * sw;

    // Label
    ctx.font = '400 20px "VT323", monospace';
    ctx.textAlign = "center";
    ctx.fillStyle = INK;
    ctx.fillText("SENSITIVITY", G.WIDTH / 2, sy - 20);

    // Track: paper with ink border
    const trackH = 10;
    ctx.fillStyle = PAPER;
    ctx.fillRect(sx, sy - trackH / 2, sw, trackH);
    ctx.strokeStyle = INK;
    ctx.lineWidth = 2;
    ctx.strokeRect(sx + 1, sy - trackH / 2 + 1, sw - 2, trackH - 2);

    // Filled portion (dithered)
    ctx.fillStyle = this.P65;
    ctx.fillRect(sx + 2, sy - trackH / 2 + 2, knobX - sx - 2, trackH - 4);

    // Knob
    ctx.fillStyle = INK;
    ctx.fillRect(knobX - 5, sy - 10, 10, 20);
    ctx.fillStyle = PAPER;
    ctx.fillRect(knobX - 2, sy - 6, 1, 12);
    ctx.fillRect(knobX + 1, sy - 6, 1, 12);

    // Hints
    ctx.font = '400 18px "VT323", monospace';
    ctx.fillStyle = INK;
    ctx.globalAlpha = 0.75;
    ctx.textAlign = "left";
    ctx.fillText("LIGHT", sx, sy + 24);
    ctx.textAlign = "right";
    ctx.fillText("HARD", sx + sw, sy + 24);
    ctx.globalAlpha = 1;
  }

  // ── Game over ──────────────────────────────────────────

  _drawOver(ctx) {
    ctx.save();

    // Dither curtain over the frozen game
    ctx.fillStyle = this.P35;
    ctx.fillRect(0, 0, G.WIDTH, G.HEIGHT);

    // Panel
    const pw = 280;
    const ph = 300;
    const px = (G.WIDTH - pw) / 2;
    const py = 130;

    // Paper box with offset shadow
    ctx.fillStyle = INK;
    ctx.fillRect(px + 6, py + 6, pw, ph);
    ctx.fillStyle = PAPER;
    ctx.fillRect(px, py, pw, ph);
    ctx.strokeStyle = INK;
    ctx.lineWidth = 3;
    ctx.strokeRect(px + 1.5, py + 1.5, pw - 3, ph - 3);

    ctx.textAlign = "center";
    ctx.textBaseline = "middle";
    ctx.fillStyle = INK;

    // Title
    ctx.font = '400 24px "Press Start 2P", monospace';
    ctx.fillText("GAME OVER", G.WIDTH / 2, py + 40);

    // Divider line
    ctx.strokeStyle = INK;
    ctx.lineWidth = 1;
    ctx.beginPath();
    ctx.moveTo(px + 20, py + 62);
    ctx.lineTo(px + pw - 20, py + 62);
    ctx.stroke();

    // Big score
    ctx.font = '400 72px "VT323", monospace';
    ctx.fillText(String(this.score), G.WIDTH / 2, py + 108);

    // Labels row
    ctx.font = '400 18px "VT323", monospace';
    ctx.globalAlpha = 0.75;
    ctx.textAlign = "left";
    ctx.fillText("SCORE", px + 30, py + 160);
    ctx.textAlign = "right";
    ctx.fillText("BEST", px + pw - 30, py + 160);
    ctx.globalAlpha = 1;
    ctx.font = '400 32px "VT323", monospace';
    ctx.textAlign = "left";
    ctx.fillText(String(this.score), px + 30, py + 188);
    ctx.textAlign = "right";
    ctx.fillText(String(this.best), px + pw - 30, py + 188);

    // New high score banner
    if (this.newHighScore) {
      const bh = 28;
      const bw = 200;
      const bx = (G.WIDTH - bw) / 2;
      const by = py + 212;
      ctx.fillStyle = INK;
      ctx.fillRect(bx, by, bw, bh);
      ctx.font = '400 20px "VT323", monospace';
      ctx.fillStyle = PAPER;
      ctx.textAlign = "center";
      ctx.fillText("NEW HIGH SCORE!", G.WIDTH / 2, by + bh / 2 + 2);
    }

    // Restart button
    if (this.overTimer > 30) {
      const flash = 0.55 + 0.45 * Math.sin(this.frame * 0.08);
      const btnW = 200;
      const btnH = 44;
      const btnX = (G.WIDTH - btnW) / 2;
      const btnY = py + ph - 60;
      this._drawButton(ctx, btnX, btnY, btnW, btnH, "TAP TO RESTART", flash);
    }

    ctx.restore();
  }

  // ── Sound button ───────────────────────────────────────

  _drawSoundBtn(ctx) {
    const x = this.soundBtnX;
    const y = this.soundBtnY;
    const r = this.soundBtnR;

    ctx.save();
    ctx.globalAlpha = this.soundOn ? 1 : 0.35;

    // Paper circle with ink border
    ctx.fillStyle = PAPER;
    ctx.beginPath();
    ctx.arc(x, y, r, 0, Math.PI * 2);
    ctx.fill();
    ctx.strokeStyle = INK;
    ctx.lineWidth = 2.5;
    ctx.beginPath();
    ctx.arc(x, y, r, 0, Math.PI * 2);
    ctx.stroke();

    // Speaker
    ctx.fillStyle = INK;
    ctx.strokeStyle = INK;
    ctx.lineWidth = 1.5;
    ctx.fillRect(x - 8, y - 4, 4, 8);
    ctx.beginPath();
    ctx.moveTo(x - 4, y - 4);
    ctx.lineTo(x + 1, y - 7);
    ctx.lineTo(x + 1, y + 7);
    ctx.lineTo(x - 4, y + 4);
    ctx.closePath();
    ctx.fill();

    ctx.beginPath();
    ctx.arc(x + 1, y, 4, -Math.PI * 0.5, Math.PI * 0.5);
    ctx.stroke();
    ctx.beginPath();
    ctx.arc(x + 1, y, 7, -Math.PI * 0.45, Math.PI * 0.45);
    ctx.stroke();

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
