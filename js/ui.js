// Lucky 8 Ball — ui.js
// Canvas rendering and interaction for pool, snooker and practice.
// The game logic lives in pool.js / snooker.js; this file only draws,
// reads the pointer, runs the physics loop and talks to the AI.
//
// Aiming (separate from power): move the pointer to aim, then fine-tune
// with the arrow keys (0.5 deg, Shift = 2 deg), the on-screen Aim buttons
// (1 deg), the 1-degree snap checkbox, or Suggest aim, which points the
// cue at the planner's best pottable shot. The guide shows the cue-ball
// path, the ghost ball, the object-ball direction extended to the pocket
// it is heading for (highlighted when lined up), and the cue ball's
// deflection after contact. Power is set separately: press and drag back
// to set power, release to shoot — or use the power slider and Shoot.

import { DEFAULT_TABLE, stepBalls, ballsAtRest } from './physics.js';
import { planShot, applyDifficultyError } from './ai.js';

const MARGIN = 7; // cushion + frame width, in table units
const MAX_POWER_SPEED = 34; // table units per second at full power
const FINE_AIM_STEP = (0.5 * Math.PI) / 180; // arrow keys: fine aim
const COARSE_AIM_STEP = (2 * Math.PI) / 180; // Shift + arrow keys
const BUTTON_AIM_STEP = (1 * Math.PI) / 180; // on-screen Aim buttons
const SNAP_STEP = (1 * Math.PI) / 180; // aim-snap grid

const POOL_COLOURS = {
  1: '#f6c90e', 2: '#2f6fd0', 3: '#d23c2e', 4: '#7b3fa0',
  5: '#e87a1a', 6: '#2e8b57', 7: '#7a2e2e', 8: '#222222',
  9: '#f6c90e', 10: '#2f6fd0', 11: '#d23c2e', 12: '#7b3fa0',
  13: '#e87a1a', 14: '#2e8b57', 15: '#7a2e2e',
};

// Free-table practice adapter: same interface as the game classes, but
// there are no turns, no fouls and no score — balls just stay potted.
class PracticeGame {
  constructor(balls, table) {
    this.balls = balls;
    this.table = table;
    this.turn = 0;
    this.players = [{ name: 'Practice', score: 0 }, { name: '', score: 0 }];
    this.ballInHand = false;
    this.over = false;
    this.winner = null;
    this.message = 'Practice table — pot balls freely. Use Ball in hand to move the cue ball.';
    this._pottedBefore = new Set();
  }
  cueBall() { return this.balls[0]; }
  currentPlayer() { return this.players[0]; }
  legalTargets() { return this.balls.filter((b) => !b.potted && b.id !== 0).map((b) => b.id); }
  targetValue() { return 1; }
  beginShot() { this._pottedBefore = new Set(this.balls.filter((b) => b.potted).map((b) => b.id)); }
  applyShotResult() {
    const cue = this.cueBall();
    if (cue.potted) {
      cue.potted = false; cue.x = 25; cue.y = 25; cue.vx = 0; cue.vy = 0;
      this.message = 'Cue ball potted — re-spotted at the head spot.';
    }
  }
  placeCueBall(x, y, table) {
    const cue = this.cueBall();
    for (const b of this.balls) {
      if (b === cue || b.potted) continue;
      if (Math.hypot(b.x - x, b.y - y) < 2.4) return false;
    }
    cue.x = x; cue.y = y; cue.vx = 0; cue.vy = 0;
    this.ballInHand = false;
    this.message = 'Cue ball placed.';
    return true;
  }
  autoPlaceCueBall() {}
  status() {
    const potted = this.balls.filter((b) => b.potted && b.id !== 0).length;
    return {
      turn: 0, players: [{ name: 'Practice', score: potted }, { name: '', score: 0 }],
      ballInHand: this.ballInHand, over: false, winner: null, message: this.message,
    };
  }
}

export class CueSportsUI {
  constructor(config) {
    this.game = config.game;
    this.gameType = config.gameType; // 'pool' | 'snooker' | 'practice'
    this.table = { ...DEFAULT_TABLE, ...(config.table || {}) };
    this.ballRadius = config.ballRadius;
    this.canvas = document.getElementById(config.canvasId || 'table');
    this.ctx = this.canvas.getContext('2d');
    this.mode = config.mode || 'ai'; // 'ai' | 'pvp' | 'demo'
    this.difficulty = config.difficulty || 'medium';
    this.humanSide = 0; // in vs-AI mode, the human plays player 0
    // Start aimed at the rack. In snooker the brown sits on the centre
    // line, so aim slightly off-centre or the break-off fouls at once.
    this.aimAngle = this.gameType === 'snooker' ? -0.3 : 0;
    this.power = 0.45;
    this.aimSnap = false;
    this._lastAimReadout = '';
    this.dragging = false;
    this.dragStart = null;
    this.shooting = false;
    this.events = [];
    this.placingBall = false;
    this.muted = false;
    this.audio = null;
    this.snookerColours = config.snookerColours || null;

    this.fitCanvas();
    this.bindPointer();
    this.bindKeys();
    this.bindControls(config);
    this.updatePanel();
    this.draw();
    // Demo mode: the AI plays both sides from the start.
    if (this.mode === 'demo') this.maybeAiTurn();
  }

  // --- geometry ---------------------------------------------------------
  get totalW() { return this.table.w + MARGIN * 2; }
  get totalH() { return this.table.h + MARGIN * 2; }
  fitCanvas() {
    this.canvas.width = 1140;
    this.canvas.height = 640;
  }
  toScreen(x, y) {
    const s = this.canvas.width / this.totalW;
    return { x: (x + MARGIN) * s, y: (y + MARGIN) * s, s };
  }
  toTable(clientX, clientY) {
    const rect = this.canvas.getBoundingClientRect();
    const s = this.canvas.width / this.totalW;
    return {
      x: ((clientX - rect.left) / rect.width) * this.canvas.width / s - MARGIN,
      y: ((clientY - rect.top) / rect.height) * this.canvas.height / s - MARGIN,
    };
  }

  // --- controls ---------------------------------------------------------
  bindControls(config) {
    const $ = (id) => document.getElementById(id);
    const modeEl = $('mode');
    if (modeEl) modeEl.addEventListener('change', () => {
      this.mode = modeEl.value;
      this.updatePanel();
      if (this.mode === 'demo') this.maybeAiTurn();
    });
    const diffEl = $('difficulty');
    if (diffEl) diffEl.addEventListener('change', () => { this.difficulty = diffEl.value; });
    const powerEl = $('power');
    if (powerEl) {
      powerEl.addEventListener('input', () => { this.power = powerEl.value / 100; this.draw(); });
    }
    const aimLeft = $('aim-left');
    if (aimLeft) aimLeft.addEventListener('click', () => this.nudgeAim(-BUTTON_AIM_STEP));
    const aimRight = $('aim-right');
    if (aimRight) aimRight.addEventListener('click', () => this.nudgeAim(BUTTON_AIM_STEP));
    const aimSnapEl = $('aim-snap');
    if (aimSnapEl) {
      aimSnapEl.addEventListener('change', () => {
        this.aimSnap = aimSnapEl.checked;
        if (this.aimSnap) this.aimAngle = Math.round(this.aimAngle / SNAP_STEP) * SNAP_STEP;
        this.draw();
      });
    }
    const aimAssist = $('aim-assist');
    if (aimAssist) aimAssist.addEventListener('click', () => this.suggestAim());
    const shootBtn = $('shoot');
    if (shootBtn) shootBtn.addEventListener('click', () => this.shoot());
    const newBtn = $('new-game');
    if (newBtn) newBtn.addEventListener('click', () => window.location.reload());
    const handBtn = $('ball-in-hand');
    if (handBtn) handBtn.addEventListener('click', () => {
      if (this.canPlay()) {
        this.placingBall = true;
        this.setMessage('Click the table to place the cue ball.');
        this.draw();
      }
    });
    const muteBtn = $('mute');
    if (muteBtn) muteBtn.addEventListener('click', () => {
      this.muted = !this.muted;
      muteBtn.textContent = this.muted ? '🔇 Sound off' : '🔊 Sound on';
    });
    const sideBtns = document.querySelectorAll('[data-side]');
    sideBtns.forEach((btn) => btn.addEventListener('click', () => {
      this.humanSide = btn.dataset.side === 'second' ? 1 : 0;
      sideBtns.forEach((b) => b.classList.toggle('active', b === btn));
      this.updatePanel();
    }));
  }

  bindKeys() {
    // Fine aim and power on the keyboard, without touching the pointer:
    // Left/Right nudge the aim (Shift = bigger step), Up/Down set power.
    // Ignored while typing in a control, while a ball is rolling, while
    // placing the cue ball, or when it is not the human's turn.
    window.addEventListener('keydown', (e) => {
      const tag = e.target && e.target.tagName;
      if (tag === 'INPUT' || tag === 'SELECT' || tag === 'TEXTAREA') return;
      if (!this.canPlay() || this.shooting || this.placingBall) return;
      const step = e.shiftKey ? COARSE_AIM_STEP : FINE_AIM_STEP;
      if (e.key === 'ArrowLeft') { this.nudgeAim(-step); e.preventDefault(); }
      else if (e.key === 'ArrowRight') { this.nudgeAim(step); e.preventDefault(); }
      else if (e.key === 'ArrowUp') { this.setPower(this.power + 0.05); e.preventDefault(); }
      else if (e.key === 'ArrowDown') { this.setPower(this.power - 0.05); e.preventDefault(); }
    });
  }

  nudgeAim(delta) {
    if (!this.canPlay() || this.shooting) return;
    this.aimAngle += delta;
    if (this.aimAngle > Math.PI) this.aimAngle -= 2 * Math.PI;
    if (this.aimAngle < -Math.PI) this.aimAngle += 2 * Math.PI;
    if (this.aimSnap) this.aimAngle = Math.round(this.aimAngle / SNAP_STEP) * SNAP_STEP;
    this.draw();
  }

  setPower(value) {
    this.power = Math.max(0.05, Math.min(1, value));
    const powerEl = document.getElementById('power');
    if (powerEl) powerEl.value = Math.round(this.power * 100);
    this.draw();
  }

  // Point the cue at the planner's best pottable shot (the same planner
  // the AI uses, but only as an aiming suggestion — power is left alone).
  // Falls back to the nearest legal ball when nothing is pottable.
  suggestAim() {
    if (!this.canPlay()) return;
    const cue = this.game.cueBall();
    const shot = planShot(
      {
        cue, balls: this.game.balls, pockets: this.table.pockets,
        table: this.table, ballRadius: this.ballRadius,
      },
      {
        cueBallId: 0,
        legalTargets: this.game.legalTargets(),
        targetValue: (b) => this.game.targetValue(b),
      },
    );
    if (!shot) {
      const target = this.game.balls.find((b) => !b.potted && this.game.legalTargets().includes(b.id));
      if (!target) return;
      this.aimAngle = Math.atan2(target.y - cue.y, target.x - cue.x);
      this.setMessage('No clear pot from here — aimed at the nearest legal ball.');
    } else {
      this.aimAngle = shot.angle;
      this.setMessage(`Suggested aim: ${this.ballName(shot.targetBall)} to the ${this.pocketName(shot.pocket)} pocket.`);
    }
    this.draw();
  }

  pocketName(pocket) {
    const side = pocket.x < this.table.w / 4 ? 'left'
      : pocket.x > (this.table.w * 3) / 4 ? 'right' : 'middle';
    const end = pocket.y < this.table.h / 2 ? 'top' : 'bottom';
    return `${end} ${side}`;
  }

  bindPointer() {
    const pos = (e) => {
      const t = e.touches ? e.touches[0] : e;
      return this.toTable(t.clientX, t.clientY);
    };
    this.canvas.addEventListener('pointermove', (e) => {
      const p = pos(e);
      if (this.dragging && this.dragStart) {
        const d = Math.hypot(p.x - this.dragStart.x, p.y - this.dragStart.y);
        this.power = Math.min(1, d / 25);
        const powerEl = document.getElementById('power');
        if (powerEl) powerEl.value = Math.round(this.power * 100);
      } else if (!this.shooting) {
        const cue = this.game.cueBall();
        if (!cue.potted) {
          this.aimAngle = Math.atan2(p.y - cue.y, p.x - cue.x);
          if (this.aimSnap) this.aimAngle = Math.round(this.aimAngle / SNAP_STEP) * SNAP_STEP;
        }
      }
      this.draw();
    });
    this.canvas.addEventListener('pointerdown', (e) => {
      const p = pos(e);
      if (this.placingBall) {
        if (this.game.placeCueBall(p.x, p.y, this.table)) {
          this.placingBall = false;
          this.updatePanel();
        } else {
          this.setMessage('That spot is not free — pick another.');
        }
        this.draw();
        return;
      }
      if (!this.canPlay()) return;
      this.dragging = true;
      this.dragStart = p;
      this.canvas.setPointerCapture(e.pointerId);
    });
    this.canvas.addEventListener('pointerup', () => {
      if (!this.dragging) return;
      this.dragging = false;
      this.dragStart = null;
      if (this.power > 0.05) this.shoot();
      this.draw();
    });
  }

  canPlay() {
    if (this.shooting || this.game.over) return false;
    if (this.mode === 'demo') return false; // nobody plays: the AI plays both sides
    if (this.mode === 'ai') return this.game.turn === this.humanSide;
    return true;
  }

  setMessage(msg) {
    this.game.message = msg;
    this.updatePanel();
  }

  shoot() {
    if (!this.canPlay()) return;
    const cue = this.game.cueBall();
    if (cue.potted) { this.setMessage('Place the cue ball first (Ball in hand).'); return; }
    if (this.game.ballInHand && !this.placingBall) {
      // Auto-place at the head spot so a casual player is never stuck.
      this.game.autoPlaceCueBall();
    }
    const speed = 4 + this.power * (MAX_POWER_SPEED - 4);
    cue.vx = Math.cos(this.aimAngle) * speed;
    cue.vy = Math.sin(this.aimAngle) * speed;
    this.game.beginShot();
    this.events = [];
    this.shooting = true;
    this.updatePanel();
    this.runPhysics();
  }

  runPhysics() {
    const dt = 1 / 120;
    let steps = 0;
    const tick = () => {
      // Several small steps per frame keep fast shots stable.
      for (let i = 0; i < 4; i++) {
        const evs = stepBalls(this.game.balls, this.table, dt);
        for (const e of evs) {
          this.events.push(e);
          if (e.type === 'ball') this.click(0.5);
          else if (e.type === 'cushion') this.click(0.25);
          else if (e.type === 'pocket') this.click(0.8);
        }
        steps += 1;
        if (steps > 20000) break;
      }
      this.draw();
      if (ballsAtRest(this.game.balls) || steps > 20000) {
        this.shooting = false;
        this.game.applyShotResult(this.events);
        this.updatePanel();
        this.draw();
        this.maybeAiTurn();
        return;
      }
      requestAnimationFrame(tick);
    };
    requestAnimationFrame(tick);
  }

  maybeAiTurn() {
    if (this.game.over) return;
    if (this.mode === 'demo') {
      // Demo: the AI plays for whichever side is at the table.
      window.setTimeout(() => this.aiShoot(), 700);
      return;
    }
    if (this.mode !== 'ai') return;
    if (this.game.turn === this.humanSide) return;
    window.setTimeout(() => this.aiShoot(), 700);
  }

  aiShoot() {
    if (this.game.over || this.shooting) return;
    const cue = this.game.cueBall();
    if (cue.potted) { this.game.autoPlaceCueBall(); }
    if (this.game.ballInHand) this.game.autoPlaceCueBall();
    const shot = planShot(
      {
        cue, balls: this.game.balls, pockets: this.table.pockets,
        table: this.table, ballRadius: this.ballRadius,
      },
      {
        cueBallId: 0,
        legalTargets: this.game.legalTargets(),
        targetValue: (b) => this.game.targetValue(b),
        safetyPower: this.gameType === 'snooker' ? 0.4 : 0.85,
      },
    );
    if (!shot) {
      // Nothing pottable: play a gentle safety into the nearest ball.
      const target = this.game.balls.find((b) => !b.potted && this.game.legalTargets().includes(b.id));
      if (!target) return;
      this.aimAngle = Math.atan2(target.y - cue.y, target.x - cue.x);
      this.power = 0.3;
    } else {
      const withError = applyDifficultyError(shot, this.difficulty);
      this.aimAngle = withError.angle;
      this.power = withError.power;
    }
    this.draw();
    window.setTimeout(() => this.shootAsAi(), 650);
  }

  shootAsAi() {
    // Shoot bypassing the human-turn check.
    const cue = this.game.cueBall();
    if (cue.potted || this.game.over) return;
    const speed = 4 + this.power * (MAX_POWER_SPEED - 4);
    cue.vx = Math.cos(this.aimAngle) * speed;
    cue.vy = Math.sin(this.aimAngle) * speed;
    this.game.beginShot();
    this.events = [];
    this.shooting = true;
    this.runPhysics();
  }

  // --- sound ------------------------------------------------------------
  click(strength) {
    if (this.muted) return;
    try {
      this.audio = this.audio || new (window.AudioContext || window.webkitAudioContext)();
      const ctx = this.audio;
      if (ctx.state === 'suspended') void ctx.resume();
      const dur = 0.05;
      const buffer = ctx.createBuffer(1, ctx.sampleRate * dur, ctx.sampleRate);
      const data = buffer.getChannelData(0);
      for (let i = 0; i < data.length; i++) data[i] = (Math.random() * 2 - 1) * (1 - i / data.length);
      const src = ctx.createBufferSource();
      src.buffer = buffer;
      const filter = ctx.createBiquadFilter();
      filter.type = 'bandpass'; filter.frequency.value = 1800 + strength * 1200;
      const gain = ctx.createGain();
      gain.gain.value = 0.12 * strength;
      src.connect(filter).connect(gain).connect(ctx.destination);
      src.start();
    } catch (e) { /* audio is a nicety, never a blocker */ }
  }

  // --- aiming guide -----------------------------------------------------
  aimGuide() {
    const cue = this.game.cueBall();
    if (cue.potted || this.shooting) return null;
    const dx = Math.cos(this.aimAngle), dy = Math.sin(this.aimAngle);
    let best = { t: Infinity, ball: null, x: cue.x, y: cue.y };
    for (const b of this.game.balls) {
      if (b.potted || b.id === 0) continue;
      // Ray-circle intersection from the cue centre along the aim ray.
      const ox = b.x - cue.x, oy = b.y - cue.y;
      const proj = ox * dx + oy * dy;
      if (proj <= 0) continue;
      const perp2 = ox * ox + oy * oy - proj * proj;
      const rr = (this.ballRadius * 2) ** 2;
      if (perp2 >= rr) continue;
      const t = proj - Math.sqrt(rr - perp2);
      if (t < best.t) best = { t, ball: b, x: cue.x + dx * t, y: cue.y + dy * t };
    }
    // Cushion stop: the ray's first wall, for when no ball is hit.
    let wallT = Infinity;
    if (dx > 0) wallT = Math.min(wallT, (this.table.w - this.ballRadius - cue.x) / dx);
    if (dx < 0) wallT = Math.min(wallT, (this.ballRadius - cue.x) / dx);
    if (dy > 0) wallT = Math.min(wallT, (this.table.h - this.ballRadius - cue.y) / dy);
    if (dy < 0) wallT = Math.min(wallT, (this.ballRadius - cue.y) / dy);
    if (best.ball) return { ...best, wallT };
    return { t: wallT, ball: null, x: cue.x + dx * wallT, y: cue.y + dy * wallT, wallT };
  }

  // Pocket the object ball is heading for, if its predicted direction
  // passes within the pocket capture radius of a pocket centre.
  predictedPocket(guide) {
    if (!guide || !guide.ball) return null;
    const b = guide.ball;
    const len = Math.hypot(b.x - guide.x, b.y - guide.y) || 1;
    const ux = (b.x - guide.x) / len, uy = (b.y - guide.y) / len;
    let best = null;
    for (const p of this.table.pockets) {
      const px = p.x - b.x, py = p.y - b.y;
      const along = px * ux + py * uy;
      if (along <= 0) continue;
      const perp = Math.abs(px * uy - py * ux);
      if (perp > this.table.pocketR) continue;
      if (!best || along < best.along) best = { pocket: p, along };
    }
    return best ? best.pocket : null;
  }

  // Cue-ball deflection after contact: roughly perpendicular to the
  // object-ball direction, on the side the cue ball came from (same
  // geometry as the AI's scratch check in ai.js).
  cueDeflection(guide) {
    if (!guide || !guide.ball) return null;
    const b = guide.ball;
    const len = Math.hypot(b.x - guide.x, b.y - guide.y) || 1;
    const odx = (b.x - guide.x) / len, ody = (b.y - guide.y) / len;
    const inx = Math.cos(this.aimAngle), iny = Math.sin(this.aimAngle);
    const cross = inx * ody - iny * odx;
    const sgn = Math.sign(cross || 1);
    return { x: -ody * sgn, y: odx * sgn };
  }

  // One-line aim readout in the panel: angle, target ball, cut angle
  // and the pocket in line, so aiming no longer depends on eyesight
  // alone. Only touches the DOM when the text actually changes.
  updateAimReadout(guide) {
    const el = document.getElementById('aim-readout');
    if (!el || this.shooting) return;
    const deg = Math.round((this.aimAngle * 180) / Math.PI);
    let text;
    if (!this.canPlay() || this.placingBall) {
      text = 'Aim — not your turn to shoot.';
    } else if (!guide || !guide.ball) {
      text = `Aim ${deg}° — no ball in line.`;
    } else {
      const b = guide.ball;
      const len = Math.hypot(b.x - guide.x, b.y - guide.y) || 1;
      const odx = (b.x - guide.x) / len, ody = (b.y - guide.y) / len;
      const cosCut = Math.max(-1, Math.min(1, Math.cos(this.aimAngle) * odx + Math.sin(this.aimAngle) * ody));
      const cut = Math.round((Math.acos(cosCut) * 180) / Math.PI);
      const pocket = this.predictedPocket(guide);
      text = `Aim ${deg}° — ${this.ballName(b.id)}, cut ${cut}°`
        + (pocket ? `, heading for the ${this.pocketName(pocket)} pocket.` : ', no pocket in line.');
    }
    if (text !== this._lastAimReadout) { el.textContent = text; this._lastAimReadout = text; }
  }

  // --- drawing ----------------------------------------------------------
  draw() {
    const ctx = this.ctx;
    const { s } = this.toScreen(0, 0);
    ctx.clearRect(0, 0, this.canvas.width, this.canvas.height);
    const W = this.totalW * s, H = this.totalH * s;

    // Wooden frame.
    ctx.fillStyle = '#4a2c17';
    ctx.beginPath();
    ctx.roundRect(0, 0, W, H, 18);
    ctx.fill();
    // Baize.
    const g = ctx.createLinearGradient(0, 0, W, H);
    g.addColorStop(0, '#2e7d46');
    g.addColorStop(1, '#256b3a');
    ctx.fillStyle = g;
    ctx.fillRect(MARGIN * s, MARGIN * s, this.table.w * s, this.table.h * s);
    // Cushions (darker bands inside the frame).
    ctx.fillStyle = '#1d5c31';
    ctx.fillRect(MARGIN * s, 0, this.table.w * s, MARGIN * s);
    ctx.fillRect(MARGIN * s, (this.table.h + MARGIN) * s, this.table.w * s, MARGIN * s);
    ctx.fillRect(0, MARGIN * s, MARGIN * s, this.table.h * s);
    ctx.fillRect((this.table.w + MARGIN) * s, MARGIN * s, MARGIN * s, this.table.h * s);

    // Snooker markings: baulk line and the D.
    if (this.gameType === 'snooker') {
      ctx.strokeStyle = 'rgba(255,255,255,0.65)';
      ctx.lineWidth = 1.5;
      const bx = this.toScreen(20, 0).x;
      ctx.beginPath(); ctx.moveTo(bx, MARGIN * s); ctx.lineTo(bx, (this.table.h + MARGIN) * s); ctx.stroke();
      const c = this.toScreen(20, 25);
      // The D: a semicircle on the baulk side of the brown spot.
      ctx.beginPath(); ctx.arc(c.x, c.y, 8 * s, Math.PI / 2, (3 * Math.PI) / 2, false); ctx.stroke();
    }

    // Pockets.
    for (const p of this.table.pockets) {
      const c = this.toScreen(p.x, p.y);
      ctx.fillStyle = '#0a0a0a';
      ctx.beginPath(); ctx.arc(c.x, c.y, this.table.pocketR * s, 0, Math.PI * 2); ctx.fill();
      ctx.strokeStyle = '#3a3a3a'; ctx.lineWidth = 2;
      ctx.beginPath(); ctx.arc(c.x, c.y, this.table.pocketR * s, 0, Math.PI * 2); ctx.stroke();
    }

    // Head spot (pool) / colour spots are where the balls sit; draw a
    // small spot marker under the rack apex for pool.
    if (this.gameType === 'pool') {
      const c = this.toScreen(75, 25);
      ctx.fillStyle = 'rgba(255,255,255,0.5)';
      ctx.beginPath(); ctx.arc(c.x, c.y, 2, 0, Math.PI * 2); ctx.fill();
    }

    // Aim guide.
    const guide = this.aimGuide();
    this.updateAimReadout(guide);
    if (guide && this.canPlay() && !this.placingBall) {
      const from = this.toScreen(this.game.cueBall().x, this.game.cueBall().y);
      const to = this.toScreen(guide.x, guide.y);
      ctx.strokeStyle = 'rgba(255,255,255,0.85)';
      ctx.setLineDash([8, 7]);
      ctx.lineWidth = 2;
      ctx.beginPath(); ctx.moveTo(from.x, from.y); ctx.lineTo(to.x, to.y); ctx.stroke();
      ctx.setLineDash([]);
      // Ghost ball at the contact point.
      ctx.strokeStyle = 'rgba(255,255,255,0.9)';
      ctx.beginPath(); ctx.arc(to.x, to.y, this.ballRadius * s, 0, Math.PI * 2); ctx.stroke();
      if (guide.ball) {
        // Predicted object-ball direction, extended to the pocket it is
        // heading for, or to the cushion when no pocket is in line
        // (the old guide stopped 9 units short of anywhere useful).
        const b = guide.ball;
        const dirx = b.x - guide.x, diry = b.y - guide.y;
        const len = Math.hypot(dirx, diry) || 1;
        const ux = dirx / len, uy = diry / len;
        const pocket = this.predictedPocket(guide);
        let objLen = 14;
        if (pocket) {
          objLen = Math.hypot(pocket.x - b.x, pocket.y - b.y);
        } else {
          let wallT = Infinity;
          if (ux > 0) wallT = Math.min(wallT, (this.table.w - this.ballRadius - b.x) / ux);
          if (ux < 0) wallT = Math.min(wallT, (this.ballRadius - b.x) / ux);
          if (uy > 0) wallT = Math.min(wallT, (this.table.h - this.ballRadius - b.y) / uy);
          if (uy < 0) wallT = Math.min(wallT, (this.ballRadius - b.y) / uy);
          objLen = Math.min(14, wallT);
        }
        const end = this.toScreen(b.x + ux * objLen, b.y + uy * objLen);
        const start = this.toScreen(b.x, b.y);
        ctx.strokeStyle = '#ffd54f';
        ctx.lineWidth = 2.5;
        ctx.beginPath(); ctx.moveTo(start.x, start.y); ctx.lineTo(end.x, end.y); ctx.stroke();
        if (pocket) {
          // Highlight the pocket the object ball is heading for.
          const pc = this.toScreen(pocket.x, pocket.y);
          ctx.strokeStyle = '#ffd54f';
          ctx.lineWidth = 3;
          ctx.beginPath(); ctx.arc(pc.x, pc.y, this.table.pocketR * s + 5, 0, Math.PI * 2); ctx.stroke();
        }
        // Cue-ball deflection after contact: roughly perpendicular to
        // the object-ball direction, on the side the cue came from.
        const deflect = this.cueDeflection(guide);
        if (deflect) {
          const dEnd = this.toScreen(guide.x + deflect.x * 6, guide.y + deflect.y * 6);
          ctx.strokeStyle = 'rgba(255,255,255,0.65)';
          ctx.setLineDash([4, 4]);
          ctx.lineWidth = 2;
          ctx.beginPath(); ctx.moveTo(to.x, to.y); ctx.lineTo(dEnd.x, dEnd.y); ctx.stroke();
          ctx.setLineDash([]);
        }
      }
    }

    // Balls, with a soft shadow.
    for (const b of this.game.balls) {
      if (b.potted) continue;
      const c = this.toScreen(b.x, b.y);
      ctx.fillStyle = 'rgba(0,0,0,0.35)';
      ctx.beginPath(); ctx.ellipse(c.x + 2, c.y + 3, this.ballRadius * s, this.ballRadius * s * 0.9, 0, 0, Math.PI * 2); ctx.fill();
      this.drawBall(b, c, s);
    }

    // Cue ball placement hint.
    if (this.placingBall) {
      ctx.fillStyle = 'rgba(255,255,255,0.9)';
      ctx.font = `600 ${Math.round(15 * s / 10)}px sans-serif`;
      ctx.fillText('Click the table to place the cue ball', 20, 30);
    }

    // Power meter on the canvas edge.
    const meterW = 180, meterH = 12;
    ctx.fillStyle = 'rgba(0,0,0,0.4)';
    ctx.beginPath(); ctx.roundRect(16, this.canvas.height - 28, meterW, meterH, 6); ctx.fill();
    ctx.fillStyle = this.power > 0.8 ? '#e53935' : '#ffd54f';
    ctx.beginPath(); ctx.roundRect(16, this.canvas.height - 28, meterW * this.power, meterH, 6); ctx.fill();
    ctx.fillStyle = '#fff';
    ctx.font = '12px sans-serif';
    ctx.fillText(`Power ${Math.round(this.power * 100)}%`, 204, this.canvas.height - 17);
  }

  drawBall(b, c, s) {
    const ctx = this.ctx;
    const r = this.ballRadius * s;
    let base = '#ffffff';
    let stripe = false;
    if (this.gameType === 'snooker') {
      if (b.id === 0) base = '#ffffff';
      else if (b.id >= 1 && b.id <= 15) base = '#d23c2e';
      else {
        const col = (this.snookerColours || []).find((x) => x.id === b.id);
        base = col ? col.colour : '#888888';
      }
    } else if (this.gameType === 'practice') {
      base = POOL_COLOURS[b.id] || '#ffffff';
      stripe = b.id >= 9;
    } else {
      base = POOL_COLOURS[b.id] || '#ffffff';
      stripe = b.id >= 9;
    }
    const grad = ctx.createRadialGradient(c.x - r * 0.35, c.y - r * 0.4, r * 0.1, c.x, c.y, r);
    grad.addColorStop(0, '#ffffff');
    grad.addColorStop(0.25, base);
    grad.addColorStop(1, this.shade(base, -35));
    ctx.fillStyle = stripe ? '#ffffff' : grad;
    ctx.beginPath(); ctx.arc(c.x, c.y, r, 0, Math.PI * 2); ctx.fill();
    if (stripe) {
      ctx.save();
      ctx.beginPath(); ctx.arc(c.x, c.y, r, 0, Math.PI * 2); ctx.clip();
      ctx.fillStyle = base;
      ctx.fillRect(c.x - r, c.y - r * 0.45, r * 2, r * 0.9);
      ctx.restore();
      ctx.fillStyle = '#ffffff';
      ctx.beginPath(); ctx.arc(c.x, c.y, r * 0.52, 0, Math.PI * 2); ctx.fill();
    }
    if (this.gameType !== 'snooker' && b.id !== 0) {
      ctx.fillStyle = '#222';
      ctx.font = `bold ${Math.round(r * 0.72)}px sans-serif`;
      ctx.textAlign = 'center';
      ctx.textBaseline = 'middle';
      ctx.fillText(String(b.id), c.x, c.y + 1);
    }
  }

  shade(hex, amt) {
    const n = parseInt(hex.slice(1), 16);
    const r = Math.max(0, Math.min(255, (n >> 16) + amt));
    const g = Math.max(0, Math.min(255, ((n >> 8) & 0xff) + amt));
    const b = Math.max(0, Math.min(255, (n & 0xff) + amt));
    return `rgb(${r},${g},${b})`;
  }

  // --- panel ------------------------------------------------------------
  updatePanel() {
    const st = this.game.status();
    const msg = document.getElementById('status');
    if (msg) msg.textContent = st.message;
    const turn = document.getElementById('turn');
    if (turn) turn.textContent = st.over ? 'Game over' : `${st.players[st.turn]?.name || ''} to play`;
    const p0 = document.getElementById('player-0');
    const p1 = document.getElementById('player-1');
    if (p0) p0.innerHTML = this.playerLine(st.players[0], st, 0);
    if (p1) p1.innerHTML = this.playerLine(st.players[1], st, 1);
    const tray = document.getElementById('tray');
    if (tray) {
      const potted = this.game.balls.filter((b) => b.potted && b.id !== 0);
      tray.textContent = potted.length ? potted.map((b) => this.ballName(b.id)).join('  •  ') : 'No balls potted yet.';
    }
    const expecting = document.getElementById('expecting');
    if (expecting) {
      if (this.gameType === 'snooker') {
        const e = st.expecting;
        expecting.textContent = e === 'red' ? 'Next ball: a red (1 point)'
          : e === 'colour' ? 'Next ball: a colour'
          : typeof e === 'number' ? `Final clearance: ${this.colourName(e)}`
          : '';
      } else if (this.gameType === 'pool') {
        expecting.textContent = st.players.map((p) => `${p.name}: ${p.group ? p.group + ' (' + p.remaining + ' left)' : 'open table'}`).join('  —  ');
      } else {
        expecting.textContent = '';
      }
    }
    const shootBtn = document.getElementById('shoot');
    if (shootBtn) shootBtn.disabled = !this.canPlay();
    const handBtn = document.getElementById('ball-in-hand');
    if (handBtn) handBtn.disabled = this.shooting || this.game.over;
  }

  playerLine(p, st, idx) {
    if (!p || !p.name) return '';
    const active = !st.over && st.turn === idx;
    if (this.gameType === 'snooker') return `${active ? '▶ ' : ''}${p.name} — ${p.score} points`;
    if (this.gameType === 'practice') return `${p.name} — ${p.score} balls potted`;
    return `${active ? '▶ ' : ''}${p.name} — ${p.group ? p.group : 'open table'} (${p.remaining} left)`;
  }

  ballName(id) {
    if (this.gameType === 'snooker') {
      if (id >= 1 && id <= 15) return `Red ${id}`;
      return this.colourName(id);
    }
    return id === 8 ? '8-ball' : `Ball ${id}`;
  }

  colourName(id) {
    const c = (this.snookerColours || []).find((x) => x.id === id);
    return c ? `${c.name} (${c.value})` : `Ball ${id}`;
  }
}

export { PracticeGame };
