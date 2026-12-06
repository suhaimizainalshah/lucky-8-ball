// Lucky 8 Ball — snooker.js
// Snooker game logic. DOM-free; the UI owns rendering and physics.
// Table: 100 x 50 units (12 ft proportions — bigger than the 9 ft pool
// table, with smaller balls relative to the table).
//
// Rules implemented: 15 reds worth 1, colours yellow 2, green 3, brown 4,
// blue 5, pink 6, black 7. Play alternates red, colour, red, colour...
// Colours are re-spotted while reds remain; once the reds are gone the
// colours are taken in ascending order with no re-spotting. A foul gives
// the opponent 4 points, or the value of the ball involved if higher.
// Ball in hand after a foul (anywhere on the table — simplified).
//
// Deliberate simplifications (also in the README): no free ball, no
// re-spotted black tie-break, no "miss" rule, colours re-spot on the
// highest available spot if their own spot is occupied.

import { makeBall } from './physics.js';

export const BALL_RADIUS = 0.95;

export const COLOURS = [
  { id: 16, name: 'Yellow', value: 2, spot: { x: 20, y: 10 }, colour: '#e8c832' },
  { id: 17, name: 'Green', value: 3, spot: { x: 20, y: 40 }, colour: '#2e8b57' },
  { id: 18, name: 'Brown', value: 4, spot: { x: 20, y: 25 }, colour: '#8b5a2b' },
  { id: 19, name: 'Blue', value: 5, spot: { x: 50, y: 25 }, colour: '#2f6fd0' },
  { id: 20, name: 'Pink', value: 6, spot: { x: 75, y: 25 }, colour: '#e87ab0' },
  { id: 21, name: 'Black', value: 7, spot: { x: 90, y: 25 }, colour: '#222222' },
];

const CUE_START = { x: 14, y: 20 }; // inside the D, off the centre line so the break-off does not run straight into the brown

export function rackBalls() {
  const r = BALL_RADIUS;
  const balls = [makeBall(0, CUE_START.x, CUE_START.y, r)];
  // Reds in a triangle, apex nearest the pink.
  let id = 1;
  for (let row = 0; row < 5; row++) {
    for (let k = 0; k <= row; k++) {
      const x = 80 + row * r * 1.9;
      const y = 25 + (k - row / 2) * r * 2.05;
      balls.push(makeBall(id, x, y, r));
      id += 1;
    }
  }
  for (const c of COLOURS) balls.push(makeBall(c.id, c.spot.x, c.spot.y, r));
  return balls;
}

function colourOf(id) { return COLOURS.find((c) => c.id === id); }
function isRed(id) { return id >= 1 && id <= 15; }

export class SnookerGame {
  constructor(playerNames = ['You', 'Computer']) {
    this.players = playerNames.map((name) => ({ name, score: 0 }));
    this.balls = rackBalls();
    this.turn = 0;
    this.expecting = 'red'; // 'red' | 'colour' | colour id (final clearance)
    this.ballInHand = false;
    this.over = false;
    this.winner = null;
    this.message = `${this.players[0].name} to break off.`;
    this._pottedBefore = new Set();
    this._legalTargets = null;
  }

  cueBall() { return this.balls[0]; }
  currentPlayer() { return this.players[this.turn]; }
  otherPlayer() { return this.players[1 - this.turn]; }
  redsRemaining() { return this.balls.filter((b) => !b.potted && isRed(b.id)).length; }

  // Balls the current player may legally hit first.
  legalTargets() {
    if (typeof this.expecting === 'number') return [this.expecting];
    if (this.expecting === 'red') {
      const reds = this.balls.filter((b) => !b.potted && isRed(b.id)).map((b) => b.id);
      return reds.length ? reds : COLOURS.map((c) => c.id);
    }
    return this.balls.filter((b) => !b.potted && colourOf(b.id)).map((b) => b.id);
  }

  targetValue(ball) {
    if (isRed(ball.id)) return 1;
    const c = colourOf(ball.id);
    // After a red, the AI should prefer the highest-value colour; when a
    // colour is expected, any colour is worth its own value.
    return c ? c.value : 0;
  }

  beginShot() {
    this._pottedBefore = new Set(this.balls.filter((b) => b.potted).map((b) => b.id));
    this._legalTargets = this.legalTargets();
  }

  applyShotResult(events) {
    if (this.over) return;
    const me = this.currentPlayer();
    const other = this.otherPlayer();
    const cue = this.cueBall();
    const newlyPotted = this.balls.filter((b) => b.potted && !this._pottedBefore.has(b.id));
    const cuePotted = newlyPotted.some((b) => b.id === 0);

    let firstHit = null;
    for (const e of events) {
      if (e.type === 'ball' && (e.a === 0 || e.b === 0)) {
        firstHit = e.a === 0 ? e.b : e.a;
        break;
      }
    }

    // Foul value: 4, or the value of the ball involved if higher.
    const ballValue = (id) => (isRed(id) ? 1 : (colourOf(id)?.value || 4));
    let foul = null;
    if (cuePotted) foul = Math.max(4, firstHit ? ballValue(firstHit) : 4);
    else if (firstHit === null) foul = 4;
    else if (!this._legalTargets.includes(firstHit)) foul = Math.max(4, ballValue(firstHit));

    // Sort out what was potted, legally or not.
    let scored = 0;
    let pottedLegal = false;
    for (const b of newlyPotted) {
      if (b.id === 0) continue;
      const legal = this._legalTargets.includes(b.id);
      if (legal && !foul) {
        scored += ballValue(b.id);
        pottedLegal = true;
      } else if (!foul) {
        // Potted a ball that was not the one aimed at: foul, value of the
        // ball involved (minimum 4) to the opponent.
        foul = Math.max(4, ballValue(b.id));
      }
    }

    if (foul) {
      other.score += foul;
      this.message = `Foul — ${foul} points to ${other.name}. ${other.name} has ball in hand.`;
      if (cuePotted) this.respotCue();
      // A potted colour on a foul stays down only if the reds are gone
      // and it was the final clearance; otherwise re-spot colours.
      this.respotColours(newlyPotted);
      this.turn = 1 - this.turn;
      this.ballInHand = true;
      this.expecting = this.redsRemaining() > 0 ? 'red' : this.nextClearanceColour();
      this.checkEnd();
      return;
    }

    if (scored > 0) {
      me.score += scored;
      this.message = `${me.name} scores ${scored} (total ${me.score}).`;
    }

    // Re-spot colours potted while reds remain; otherwise they stay down.
    this.respotColours(newlyPotted);

    // Next ball in the sequence.
    if (this.redsRemaining() > 0) {
      if (this.expecting === 'red' && pottedLegal) this.expecting = 'colour';
      else this.expecting = 'red';
    } else {
      this.expecting = this.nextClearanceColour();
    }

    if (!pottedLegal) {
      this.message = `${me.name} missed. ${other.name} to play.`;
      this.turn = 1 - this.turn;
      if (this.redsRemaining() === 0 && typeof this.expecting === 'number') {
        // Clearance continues with the next colour regardless of turn.
      } else if (this.redsRemaining() > 0) {
        this.expecting = 'red';
      }
    }
    this.checkEnd();
  }

  // Next colour in ascending order that is still on the table, for the
  // final clearance. Returns null when none remain.
  nextClearanceColour() {
    for (const c of COLOURS) {
      const b = this.balls.find((x) => x.id === c.id);
      if (b && !b.potted) return c.id;
    }
    return null;
  }

  // Re-spot any potted colour whose spot is free and while reds remain.
  // If its own spot is occupied, use the highest-value free spot.
  respotColours(newlyPotted) {
    if (this.redsRemaining() === 0) return;
    for (const b of newlyPotted) {
      const c = colourOf(b.id);
      if (!c) continue;
      const spotTaken = (s) => this.balls.some(
        (x) => !x.potted && x.id !== b.id && Math.hypot(x.x - s.x, x.y - s.y) < BALL_RADIUS * 2.5);
      let spot = !spotTaken(c.spot) ? c.spot : null;
      if (!spot) {
        for (let i = COLOURS.length - 1; i >= 0; i--) {
          if (!spotTaken(COLOURS[i].spot)) { spot = COLOURS[i].spot; break; }
        }
      }
      if (spot) {
        b.potted = false;
        b.x = spot.x; b.y = spot.y; b.vx = 0; b.vy = 0;
      }
    }
  }

  respotCue() {
    const cue = this.cueBall();
    cue.potted = false;
    cue.x = CUE_START.x; cue.y = CUE_START.y; cue.vx = 0; cue.vy = 0;
  }

  checkEnd() {
    if (this.over) return;
    const anyLeft = this.balls.some((b) => b.id !== 0 && !b.potted);
    if (anyLeft) return;
    this.over = true;
    const [a, b] = this.players;
    if (a.score === b.score) {
      this.winner = null;
      this.message = `Draw — ${a.score} points each.`;
    } else {
      this.winner = a.score > b.score ? a : b;
      this.message = `${this.winner.name} wins ${Math.max(a.score, b.score)}–${Math.min(a.score, b.score)}.`;
    }
  }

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

  autoPlaceCueBall() { this.respotCue(); this.ballInHand = false; }

  status() {
    return {
      turn: this.turn,
      players: this.players.map((p) => ({ name: p.name, score: p.score })),
      expecting: this.expecting,
      redsRemaining: this.redsRemaining(),
      ballInHand: this.ballInHand,
      over: this.over,
      winner: this.winner ? this.winner.name : null,
      message: this.message,
    };
  }
}

if (typeof window !== 'undefined') {
  window.LuckySnooker = { SnookerGame, rackBalls, COLOURS, BALL_RADIUS };
}
