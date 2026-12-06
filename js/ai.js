// Lucky 8 Ball — ai.js
// Pure shot-planning AI for pool and snooker. No DOM.
// Method (ghost-ball aiming): to pot target ball T in pocket P, the cue
// ball must strike T at the "ghost" point G, which lies on the line from P
// through T, one ball diameter behind T. The cue ball travels C -> G and
// the object ball travels T -> P. A shot is only considered if both paths
// are clear of other balls, and the cut angle (between C->G and T->P) is
// below 80 degrees. Each candidate is scored on pottability (short
// distances, small cut), cue-ball safety (how far the cue ball runs on
// after contact, and whether its deflected path points at a pocket — a
// scratch risk), and positional value supplied by the game (e.g. snooker
// colour value, 8-ball leave). Difficulty only adds aim error on top of
// the same planner, so Hard really is the same brain with a steadier cue.

import { distToSegment } from './physics.js';

const BALL_R = 1.15; // pool ball radius in table units; snooker passes its own

function unit(dx, dy) {
  const l = Math.hypot(dx, dy) || 1;
  return { x: dx / l, y: dy / l };
}

// Is the straight path from (x1,y1) to (x2,y2) clear of all balls except
// the ones listed in `ignore`? A ball blocks if its centre comes within
// one ball diameter of the path (plus a small margin).
function pathClear(x1, y1, x2, y2, balls, ignore, radius) {
  const clearance = radius * 2 + 0.15;
  for (const b of balls) {
    if (b.potted || ignore.has(b.id)) continue;
    if (distToSegment(b.x, b.y, x1, y1, x2, y2) < clearance) return false;
  }
  return true;
}

// Where does the cue ball go after striking the ghost point? For a cut
// shot the cue ball deflects roughly perpendicular to the object ball's
// direction, on the side it came from. We approximate the deflection
// direction and check whether a pocket lies within a cone of it.
function scratchRisk(cue, ghost, target, pocket, balls, table, radius) {
  // Object-ball direction.
  const od = unit(pocket.x - target.x, pocket.y - target.y);
  // Cue-ball deflection: perpendicular to the object-ball path, on the
  // side of the incoming cue ball.
  const incoming = unit(ghost.x - cue.x, ghost.y - cue.y);
  const cross = incoming.x * od.y - incoming.y * od.x;
  const deflect = { x: -od.y * Math.sign(cross || 1), y: od.x * Math.sign(cross || 1) };
  for (const p of table.pockets) {
    const toPocket = unit(p.x - ghost.x, p.y - ghost.y);
    const dot = toPocket.x * deflect.x + toPocket.y * deflect.y;
    const dist = Math.hypot(p.x - ghost.x, p.y - ghost.y);
    if (dot > 0.86 && dist < 45) return 1; // deflected path points at a pocket
  }
  return 0;
}

// planShot(state, game)
//   state: { cue, balls, pockets, table, ballRadius }
//     cue: the cue ball object; balls: all balls on the table (unpotted
//     ones are considered); pockets: [{x,y}]; table: {w,h,pockets}
//   game: { legalTargets: [ballIds], targetValue: (ball) => number,
//           cueBallId: 0 }
// Returns null when nothing can be potted, otherwise:
//   { angle, power, targetBall, pocket, score, cutDeg }
export function planShot(state, game) {
  const radius = state.ballRadius || BALL_R;
  const cue = state.cue;
  const table = state.table;
  let best = null;

  for (const target of state.balls) {
    if (target.potted || target.id === game.cueBallId) continue;
    if (game.legalTargets && !game.legalTargets.includes(target.id)) continue;
    const value = game.targetValue ? game.targetValue(target) : 1;
    if (value <= 0) continue;

    for (const pocket of table.pockets) {
      // Ghost-ball point: one diameter behind the target, away from pocket.
      const dir = unit(target.x - pocket.x, target.y - pocket.y);
      const ghost = {
        x: target.x + dir.x * radius * 2,
        y: target.y + dir.y * radius * 2,
      };
      const cueDist = Math.hypot(ghost.x - cue.x, ghost.y - cue.y);
      const objDist = Math.hypot(pocket.x - target.x, pocket.y - target.y);
      if (cueDist < radius * 2 + 0.01) continue; // cue ball already touching
      // Cut angle between cue travel and object-ball travel.
      const cueDir = unit(ghost.x - cue.x, ghost.y - cue.y);
      const objDir = unit(pocket.x - target.x, pocket.y - target.y);
      const cosCut = Math.max(-1, Math.min(1, cueDir.x * objDir.x + cueDir.y * objDir.y));
      const cutDeg = (Math.acos(cosCut) * 180) / Math.PI;
      if (cutDeg > 80) continue;
      // Both paths must be clear.
      const ignore = new Set([cue.id, target.id]);
      if (!pathClear(cue.x, cue.y, ghost.x, ghost.y, state.balls, ignore, radius)) continue;
      if (!pathClear(target.x, target.y, pocket.x, pocket.y, state.balls, ignore, radius)) continue;

      // Score: closer is better, straighter is better, high value is better.
      let score = value * 100;
      score -= cueDist * 0.55;
      score -= objDist * 0.85;
      score -= cutDeg * 0.9;
      // Cue ball after contact: a big cut sends it further; penalise that.
      score -= Math.sin((cutDeg * Math.PI) / 180) * cueDist * 0.12;
      if (scratchRisk(cue, ghost, target, pocket, state.balls, table, radius)) {
        score -= 60;
      }
      if (!best || score > best.score) {
        // Enough power to reach the pocket, no more: hard hits make the
        // cue ball run on and risk a scratch or a wrong ball. Big cuts
        // get less power still, because the cue ball deflects further.
        const power = Math.min(0.8, 0.22 + (cueDist + objDist) / 150 + cutDeg / 400);
        best = {
          angle: Math.atan2(ghost.y - cue.y, ghost.x - cue.x),
          power,
          targetBall: target.id,
          pocket: { x: pocket.x, y: pocket.y },
          score,
          cutDeg,
        };
      }
    }
  }
  if (best) return best;

  // Nothing can be potted from here (the usual case is the break, when
  // the rack blocks every pocket). Fall back to a safety: hit the nearest
  // legal ball full in the face — but only one whose path is clear. A
  // straight shot at the pack from the centre of the D runs into the
  // brown first, which is a foul, so a blocked path must not be chosen
  // while a clear one exists.
  let nearest = null;
  let nearestDist = Infinity;
  for (const target of state.balls) {
    if (target.potted || target.id === game.cueBallId) continue;
    if (game.legalTargets && !game.legalTargets.includes(target.id)) continue;
    const d = Math.hypot(target.x - cue.x, target.y - cue.y);
    if (d >= nearestDist) continue;
    const ignore = new Set([cue.id, target.id]);
    if (pathClear(cue.x, cue.y, target.x, target.y, state.balls, ignore, radius)) {
      nearestDist = d;
      nearest = target;
    }
  }
  if (!nearest) {
    // No clear path at all: take the nearest legal ball anyway.
    for (const target of state.balls) {
      if (target.potted || target.id === game.cueBallId) continue;
      if (game.legalTargets && !game.legalTargets.includes(target.id)) continue;
      const d = Math.hypot(target.x - cue.x, target.y - cue.y);
      if (d < nearestDist) { nearestDist = d; nearest = target; }
    }
  }
  if (!nearest) return null;
  // The shot must actually reach the ball: the speed needed is set by
  // rolling resistance over the distance, plus a little pace on arrival.
  // The game's safety power is a floor (firm for a pool break, gentle
  // for snooker), and the reach requirement is a second floor.
  const decel = state.table.decel || 2;
  // Arrive with only a couple of units/s left: v0^2 = 2 * decel * dist + v_arrival^2.
  const needed = Math.sqrt(2 * decel * nearestDist + 4);
  const reachPower = (needed - 4) / 30;
  const power = Math.max(game.safetyPower ?? 0.85, Math.min(0.9, reachPower));
  return {
    angle: Math.atan2(nearest.y - cue.y, nearest.x - cue.x),
    power,
    targetBall: nearest.id,
    pocket: null,
    score: -1,
    cutDeg: 0,
    safety: true,
  };
}

// Aim error in radians by difficulty, plus the chance of picking a
// deliberately poor shot (Easy only). The planner above is shared, so
// difficulty is purely steadiness, not a different brain.
export const DIFFICULTY = {
  easy: { aimError: 0.07, badShotChance: 0.25, powerError: 0.15 },
  medium: { aimError: 0.025, badShotChance: 0, powerError: 0.06 },
  hard: { aimError: 0.007, badShotChance: 0, powerError: 0.02 },
};

export function applyDifficultyError(shot, difficulty, rng = Math.random) {
  if (!shot) return null;
  const d = DIFFICULTY[difficulty] || DIFFICULTY.medium;
  const out = { ...shot };
  if (rng() < d.badShotChance) {
    // Pick a poor shot: aim at a random legal-ish direction with full power.
    out.angle = rng() * Math.PI * 2;
    out.power = 0.9;
    out.score = -1;
    out.deliberateMiss = true;
    return out;
  }
  out.angle += (rng() * 2 - 1) * d.aimError;
  out.power = Math.max(0.05, Math.min(1, out.power + (rng() * 2 - 1) * d.powerError));
  return out;
}

if (typeof window !== 'undefined') {
  window.LuckyAI = { planShot, applyDifficultyError, DIFFICULTY };
}
