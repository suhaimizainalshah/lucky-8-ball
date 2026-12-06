// Lucky 8 Ball — pool.js
// 8-ball pool game logic. DOM-free: it only knows balls, events and rules.
// The UI owns rendering and the physics loop, and calls applyShotResult()
// once the balls have come to rest after a shot.
//
// Deliberate simplifications of the official rules (also listed in the
// README): the called pocket is not required for the 8-ball; potting an
// opponent's ball is a foul (the ball stays down); there is no three-foul
// rule and no jump shots.

import { makeBall } from './physics.js';

export const BALL_RADIUS = 1.15;
const CUE_START = { x: 25, y: 25 };
const APEX = { x: 75, y: 25 };

export function ballGroup(num) {
  if (num === 0) return 'cue';
  if (num === 8) return 'eight';
  if (num >= 1 && num <= 7) return 'solid';
  return 'stripe';
}

export function rackBalls() {
  const r = BALL_RADIUS;
  const balls = [makeBall(0, CUE_START.x, CUE_START.y, r)];
  // Triangle pointing at the cue ball: apex 1-ball, 8-ball in the middle,
  // one solid and one stripe in the back corners.
  const rows = [[1], [9, 2], [10, 8, 3], [11, 4, 14, 5], [12, 6, 15, 13, 7]];
  rows.forEach((row, i) => {
    row.forEach((num, k) => {
      const x = APEX.x + i * r * 1.85;
      const y = APEX.y + (k - i / 2) * r * 2.05;
      balls.push(makeBall(num, x, y, r));
    });
  });
  return balls;
}

export class PoolGame {
  constructor(playerNames = ['You', 'Computer']) {
    this.players = playerNames.map((name) => ({ name, group: null, potted: [] }));
    this.balls = rackBalls();
    this.turn = 0;
    this.ballInHand = false;
    this.over = false;
    this.winner = null;
    this.message = `${this.players[0].name} to break.`;
    this.shotNumber = 0;
    this._pottedBefore = new Set();
  }

  cueBall() { return this.balls[0]; }
  currentPlayer() { return this.players[this.turn]; }
  otherPlayer() { return this.players[1 - this.turn]; }

  remainingOf(group) {
    return this.balls.filter((b) => !b.potted && ballGroup(b.id) === group).length;
  }

  // Balls the current player may legally hit first.
  legalTargets() {
    const me = this.currentPlayer();
    if (!me.group) return this.balls.filter((b) => !b.potted && b.id !== 0 && b.id !== 8).map((b) => b.id);
    if (this.remainingOf(me.group) === 0) return [8];
    return this.balls.filter((b) => !b.potted && ballGroup(b.id) === me.group).map((b) => b.id);
  }

  targetValue() { return 1; } // the AI's scoring already prefers easy pots

  beginShot() {
    this._pottedBefore = new Set(this.balls.filter((b) => b.potted).map((b) => b.id));
    // Legal first contacts are fixed before the shot: after the shot the
    // ball first hit may itself be potted, so it must not be re-checked
    // against the post-shot table.
    this._legalTargets = this.legalTargets();
    this.shotNumber += 1;
  }

  // events: the physics events gathered during the shot, in order.
  applyShotResult(events) {
    if (this.over) return;
    const me = this.currentPlayer();
    const other = this.otherPlayer();
    const cue = this.cueBall();
    const newlyPotted = this.balls.filter((b) => b.potted && !this._pottedBefore.has(b.id));
    const cuePotted = newlyPotted.some((b) => b.id === 0);

    // First ball the cue ball struck.
    let firstHit = null;
    for (const e of events) {
      if (e.type === 'ball' && (e.a === 0 || e.b === 0)) {
        firstHit = e.a === 0 ? e.b : e.a;
        break;
      }
    }

    let foul = null;
    if (cuePotted) foul = 'Cue ball potted (scratch).';
    else if (firstHit === null) foul = 'No ball was hit.';
    else if (!this._legalTargets.includes(firstHit)) foul = `Wrong ball first — ${me.name} hit ball ${firstHit}.`;

    const eightPotted = newlyPotted.find((b) => b.id === 8);
    if (eightPotted) {
      if (foul) {
        this.endGame(other, `${me.name} potted the 8-ball on a foul. ${other.name} wins.`);
        return;
      }
      if (!me.group || this.remainingOf(me.group) > 0) {
        this.endGame(other, `${me.name} potted the 8-ball too early. ${other.name} wins.`);
        return;
      }
      this.endGame(me, `${me.name} potted the 8-ball. ${me.name} wins the game.`);
      return;
    }

    // Group assignment on an open table: the first group ball potted decides.
    let pottedOwnGroup = false;
    for (const b of newlyPotted) {
      if (b.id === 0) continue;
      const g = ballGroup(b.id);
      if (g === 'eight') continue;
      if (!me.group) {
        me.group = g;
        other.group = g === 'solid' ? 'stripe' : 'solid';
        this.message = `${me.name} is ${g === 'solid' ? 'solids' : 'stripes'}.`;
      }
      if (g === me.group) { me.potted.push(b.id); pottedOwnGroup = true; }
      else {
        other.potted.push(b.id);
        if (!foul) foul = `${me.name} potted an opponent's ball.`;
      }
    }

    // Re-spot the cue ball after a scratch.
    if (cuePotted) {
      cue.potted = false;
      cue.x = CUE_START.x; cue.y = CUE_START.y; cue.vx = 0; cue.vy = 0;
    }

    if (foul) {
      this.message = `Foul — ${foul} ${other.name} has ball in hand.`;
      this.turn = 1 - this.turn;
      this.ballInHand = true;
      return;
    }
    if (pottedOwnGroup) {
      this.message = `${me.name} potted a ball and shoots again.`;
      return; // same player continues
    }
    this.message = `${me.name} missed. ${other.name} to shoot.`;
    this.turn = 1 - this.turn;
  }

  endGame(winner, message) {
    this.over = true;
    this.winner = winner;
    this.message = message;
  }

  // Place the cue ball by hand after a foul. Returns false if the spot is
  // illegal (overlapping another ball or in a pocket mouth).
  placeCueBall(x, y, table) {
    const cue = this.cueBall();
    for (const b of this.balls) {
      if (b === cue || b.potted) continue;
      if (Math.hypot(b.x - x, b.y - y) < BALL_RADIUS * 2 + 0.05) return false;
    }
    for (const p of table.pockets) {
      if (Math.hypot(p.x - x, p.y - y) < table.pocketR + BALL_RADIUS) return false;
    }
    if (x < BALL_RADIUS || x > table.w - BALL_RADIUS || y < BALL_RADIUS || y > table.h - BALL_RADIUS) return false;
    cue.x = x; cue.y = y; cue.vx = 0; cue.vy = 0;
    this.ballInHand = false;
    this.message = `${this.currentPlayer().name} placed the cue ball.`;
    return true;
  }

  autoPlaceCueBall() {
    const cue = this.cueBall();
    cue.potted = false;
    cue.x = CUE_START.x; cue.y = CUE_START.y; cue.vx = 0; cue.vy = 0;
    this.ballInHand = false;
  }

  status() {
    return {
      turn: this.turn,
      players: this.players.map((p) => ({
        name: p.name, group: p.group,
        remaining: p.group ? this.remainingOf(p.group) : 7,
        potted: [...p.potted],
      })),
      ballInHand: this.ballInHand,
      over: this.over,
      winner: this.winner ? this.winner.name : null,
      message: this.message,
    };
  }
}

if (typeof window !== 'undefined') {
  window.LuckyPool = { PoolGame, rackBalls, ballGroup, BALL_RADIUS };
}
