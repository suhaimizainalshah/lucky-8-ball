// Lucky 8 Ball — test/test-games.mjs
// Node tests for the physics, pool, snooker and AI modules.
// Run: node test/test-games.mjs   (exit code 0 = all pass)

import { makeBall, stepBalls, ballsAtRest, simulateUntilRest, DEFAULT_TABLE } from '../js/physics.js';
import { PoolGame, rackBalls as poolRack, BALL_RADIUS as POOL_R } from '../js/pool.js';
import { SnookerGame, rackBalls as snookerRack, BALL_RADIUS as SN_R } from '../js/snooker.js';
import { planShot, applyDifficultyError } from '../js/ai.js';

let passed = 0;
let failed = 0;

function check(name, ok, detail = '') {
  if (ok) { passed += 1; console.log(`PASS  ${name}`); }
  else { failed += 1; console.log(`FAIL  ${name}${detail ? ` — ${detail}` : ''}`); }
}

// ---------------------------------------------------------------- physics
{
  // Head-on collision: two equal balls exchange velocity (roughly).
  const table = { ...DEFAULT_TABLE };
  const a = makeBall(0, 20, 25, POOL_R);
  const b = makeBall(1, 30, 25, POOL_R);
  a.vx = 10;
  const balls = [a, b];
  let collided = false;
  for (let i = 0; i < 500 && !collided; i++) {
    const evs = stepBalls(balls, table, 1 / 120);
    if (evs.some((e) => e.type === 'ball')) {
      collided = true;
      check('physics: head-on collision happens', true);
      check('physics: cue ball nearly stops after a head-on hit', Math.hypot(a.vx, a.vy) < 1.5, `|v|=${Math.hypot(a.vx, a.vy).toFixed(2)}`);
      check('physics: struck ball takes most of the speed', Math.hypot(b.vx, b.vy) > 7, `|v|=${Math.hypot(b.vx, b.vy).toFixed(2)}`);
    }
  }
  check('physics: head-on collision happened at all', collided);
}

{
  // Friction: a rolling ball comes to rest after a finite distance.
  const table = { ...DEFAULT_TABLE };
  const a = makeBall(0, 25, 25, POOL_R);
  a.vx = 5;
  const balls = [a];
  simulateUntilRest(balls, table);
  check('physics: ball rolls to a stop under friction', ballsAtRest(balls));
  const travelled = a.x - 25;
  check('physics: stopping distance is finite and sensible', travelled > 3 && travelled < 15, `travelled=${travelled.toFixed(2)}`);
}

{
  // Pocket capture: a ball rolling into a corner pocket is captured.
  const table = { ...DEFAULT_TABLE };
  const a = makeBall(0, 8, 8, POOL_R);
  a.vx = -6; a.vy = -6;
  const balls = [a];
  const evs = simulateUntilRest(balls, table);
  check('physics: ball entering a pocket is captured', a.potted, `potted=${a.potted}`);
  check('physics: pocket event is reported', evs.some((e) => e.type === 'pocket' && e.ball === 0));
}

{
  // Cushion: a ball bounces off the top cushion.
  const table = { ...DEFAULT_TABLE };
  const a = makeBall(0, 25, 10, POOL_R);
  a.vy = -8;
  const balls = [a];
  let bounced = false;
  for (let i = 0; i < 500 && !bounced; i++) {
    const evs = stepBalls(balls, table, 1 / 120);
    if (evs.some((e) => e.type === 'cushion')) bounced = true;
  }
  check('physics: ball bounces off a cushion', bounced && a.vy > 0, `vy=${a.vy.toFixed(2)}`);
}

{
  // Integration: a real shot pots a ball in a corner pocket.
  const table = { ...DEFAULT_TABLE };
  const cue = makeBall(0, 20, 20, POOL_R);
  const one = makeBall(1, 10, 10, POOL_R);
  const balls = [cue, one];
  // Ghost point for ball 1 into pocket (0,0).
  const dir = Math.SQRT1_2;
  const ghost = { x: 10 + dir * POOL_R * 2, y: 10 + dir * POOL_R * 2 };
  const angle = Math.atan2(ghost.y - cue.y, ghost.x - cue.x);
  cue.vx = Math.cos(angle) * 19;
  cue.vy = Math.sin(angle) * 19;
  simulateUntilRest(balls, table);
  check('physics: aimed shot pots the ball in the corner', one.potted, `potted=${one.potted} at (${one.x.toFixed(1)},${one.y.toFixed(1)})`);
}

// -------------------------------------------------------------------- pool
{
  const game = new PoolGame(['Alice', 'Bob']);
  check('pool: rack has 16 balls', game.balls.length === 16);
  check('pool: table is open after the break', game.legalTargets().length === 14 && !game.legalTargets().includes(8));
}

{
  // Potting a solid assigns solids to the shooter.
  const game = new PoolGame(['Alice', 'Bob']);
  game.beginShot();
  game.balls.find((b) => b.id === 1).potted = true;
  game.applyShotResult([{ type: 'ball', a: 0, b: 1 }]);
  check('pool: potting a solid assigns solids', game.players[0].group === 'solid', `group=${game.players[0].group}`);
  check('pool: shooter keeps the turn after potting', game.turn === 0);
}

{
  // Potting the 8-ball early loses the game.
  const game = new PoolGame(['Alice', 'Bob']);
  game.beginShot();
  game.balls.find((b) => b.id === 8).potted = true;
  game.applyShotResult([{ type: 'ball', a: 0, b: 1 }]);
  check('pool: potting the 8-ball early loses', game.over && game.winner.name === 'Bob', `over=${game.over}`);
}

{
  // Potting the 8-ball after clearing your group wins.
  const game = new PoolGame(['Alice', 'Bob']);
  game.players[0].group = 'solid';
  game.players[1].group = 'stripe';
  for (let n = 1; n <= 7; n++) game.balls.find((b) => b.id === n).potted = true;
  game.beginShot();
  check('pool: only the 8-ball is a legal target once the group is clear', JSON.stringify(game.legalTargets()) === '[8]');
  game.balls.find((b) => b.id === 8).potted = true;
  game.applyShotResult([{ type: 'ball', a: 0, b: 8 }]);
  check('pool: potting the 8-ball after clearing the group wins', game.over && game.winner.name === 'Alice');
}

{
  // A scratch is a foul and gives ball in hand.
  const game = new PoolGame(['Alice', 'Bob']);
  game.beginShot();
  game.balls[0].potted = true;
  game.applyShotResult([{ type: 'ball', a: 0, b: 1 }]);
  check('pool: scratch passes the turn with ball in hand', game.turn === 1 && game.ballInHand);
}

// ----------------------------------------------------------------- snooker
{
  const game = new SnookerGame(['Alice', 'Bob']);
  check('snooker: rack has 22 balls', game.balls.length === 22);
  check('snooker: 15 reds on the table', game.redsRemaining() === 15);
}

{
  // Red then colour: 1 + 6, and the pink comes back while reds remain.
  const game = new SnookerGame(['Alice', 'Bob']);
  game.beginShot();
  game.balls.find((b) => b.id === 1).potted = true;
  game.applyShotResult([{ type: 'ball', a: 0, b: 1 }]);
  check('snooker: potting a red scores 1', game.players[0].score === 1, `score=${game.players[0].score}`);
  check('snooker: a colour is expected after a red', game.expecting === 'colour');
  game.beginShot();
  game.balls.find((b) => b.id === 20).potted = true;
  game.applyShotResult([{ type: 'ball', a: 0, b: 20 }]);
  check('snooker: potting the pink adds 6', game.players[0].score === 7, `score=${game.players[0].score}`);
  check('snooker: colour re-spots while reds remain', !game.balls.find((b) => b.id === 20).potted);
  check('snooker: a red is expected again after the colour', game.expecting === 'red');
}

{
  // A foul awards at least 4 points to the opponent.
  const game = new SnookerGame(['Alice', 'Bob']);
  game.beginShot();
  game.applyShotResult([]); // hit nothing at all
  check('snooker: missing everything is a foul worth 4', game.players[1].score === 4 && game.turn === 1, `score=${game.players[1].score}`);
  check('snooker: foul gives ball in hand', game.ballInHand === true);
}

{
  // Final clearance: once the reds are gone, colours go in order.
  const game = new SnookerGame(['Alice', 'Bob']);
  for (let n = 1; n <= 15; n++) game.balls.find((b) => b.id === n).potted = true;
  game.beginShot();
  check('snooker: yellow is the first clearance ball', game.legalTargets().includes(16) && game.expecting !== 'colour');
  game.balls.find((b) => b.id === 16).potted = true;
  game.applyShotResult([{ type: 'ball', a: 0, b: 16 }]);
  check('snooker: potting yellow scores 2 and green is next', game.players[0].score === 2 && game.expecting === 17, `expecting=${game.expecting}`);
}

// ---------------------------------------------------------------------- AI
{
  const table = { ...DEFAULT_TABLE };
  const cue = makeBall(0, 25, 25, POOL_R);
  const one = makeBall(1, 40, 25, POOL_R);
  const nine = makeBall(9, 60, 10, POOL_R);
  const balls = [cue, one, nine];
  const shot = planShot(
    { cue, balls, pockets: table.pockets, table, ballRadius: POOL_R },
    { cueBallId: 0, legalTargets: [1, 9], targetValue: () => 1 },
  );
  check('ai: planShot returns a shot for an open position', shot !== null);
  check('ai: the chosen target can actually be potted', shot && [1, 9].includes(shot.targetBall), `target=${shot?.targetBall}`);
  check('ai: shot power is in range', shot && shot.power > 0 && shot.power <= 1, `power=${shot?.power}`);
}

{
  // Hard has a smaller aim error than Easy for the same random draw.
  const shot = { angle: 1.0, power: 0.5, targetBall: 1, pocket: { x: 0, y: 0 }, score: 10, cutDeg: 10 };
  const easy = applyDifficultyError({ ...shot }, 'easy', () => 0);
  const hard = applyDifficultyError({ ...shot }, 'hard', () => 0);
  const easyErr = Math.abs(easy.angle - 1.0);
  const hardErr = Math.abs(hard.angle - 1.0);
  check('ai: Hard aim error is smaller than Easy', hardErr < easyErr, `easy=${easyErr.toFixed(3)} hard=${hardErr.toFixed(3)}`);
}

console.log(`\n${passed} passed, ${failed} failed.`);
process.exit(failed ? 1 : 0);
