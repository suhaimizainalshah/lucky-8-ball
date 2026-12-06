// Lucky 8 Ball — physics.js
// Original, dependency-free 2D circle physics for cue sports.
// Table coordinates: the playing surface is W x H units (default 100 x 50,
// a 2:1 table). Balls are circles of equal mass, so an elastic collision
// between two balls simply swaps the velocity components along the line of
// centres. Deterministic given the same inputs (no randomness here).

export const DEFAULT_TABLE = {
  w: 100,
  h: 50,
  // Pockets sit on the corners and mid-points of the long cushions.
  pockets: [
    { x: 0, y: 0 }, { x: 50, y: 0 }, { x: 100, y: 0 },
    { x: 0, y: 50 }, { x: 50, y: 50 }, { x: 100, y: 50 },
  ],
  pocketR: 2.7,      // capture radius around a pocket centre
  pocketGap: 3.4,     // half-width of the gap in a cushion at a pocket
  restitution: 0.78,  // cushion liveliness
  decel: 2.0,         // rolling resistance: constant deceleration, units/s^2
  stopSpeed: 0.15,    // below this speed a ball is considered at rest
};

export function makeBall(id, x, y, r) {
  return { id, x, y, vx: 0, vy: 0, r, potted: false };
}

export function ballsAtRest(balls) {
  return balls.every((b) => b.potted || (Math.abs(b.vx) < 0.02 && Math.abs(b.vy) < 0.02));
}

// One fixed physics step. `events` is filled with plain objects:
//   { type: 'ball', a, b }            two balls collided (ids)
//   { type: 'cushion', ball }         a ball bounced off a cushion
//   { type: 'pocket', ball }          a ball was captured by a pocket
// The caller owns the balls array; potted balls are flagged, not removed.
export function stepBalls(balls, table, dt, events) {
  const t = { ...DEFAULT_TABLE, ...table };
  events = events || [];

  for (const b of balls) {
    if (b.potted) continue;
    // Integrate.
    b.x += b.vx * dt;
    b.y += b.vy * dt;
    // Rolling friction: constant deceleration, like a real rolling ball.
    // A ball shot at 10 units/s travels about 25 units before stopping.
    const speed0 = Math.hypot(b.vx, b.vy);
    if (speed0 > 0) {
      const speed1 = Math.max(0, speed0 - t.decel * dt);
      b.vx *= speed1 / speed0;
      b.vy *= speed1 / speed0;
    }
    const speed = Math.hypot(b.vx, b.vy);
    if (speed < t.stopSpeed) { b.vx = 0; b.vy = 0; }
  }

  // Pocket capture: checked before cushions, so a ball dropping into a
  // corner pocket is not bounced back by the cushion behind it.
  for (const b of balls) {
    if (b.potted) continue;
    for (const p of t.pockets) {
      const d = Math.hypot(b.x - p.x, b.y - p.y);
      if (d < t.pocketR) {
        b.potted = true;
        b.vx = 0; b.vy = 0;
        events.push({ type: 'pocket', ball: b.id });
        break;
      }
    }
  }

  // Cushions: each wall has a gap at every pocket mouth.
  for (const b of balls) {
    if (b.potted) continue;
    const nearPocketX = (x) => t.pockets.some((p) => Math.abs(p.x - x) < t.pocketGap && (p.y === 0 || p.y === t.h));
    const nearPocketY = (y) => t.pockets.some((p) => Math.abs(p.y - y) < t.pocketGap && (p.x === 0 || p.x === t.w));
    if (b.x - b.r < 0 && !nearPocketY(b.y)) {
      b.x = b.r; b.vx = Math.abs(b.vx) * t.restitution;
      events.push({ type: 'cushion', ball: b.id });
    } else if (b.x + b.r > t.w && !nearPocketY(b.y)) {
      b.x = t.w - b.r; b.vx = -Math.abs(b.vx) * t.restitution;
      events.push({ type: 'cushion', ball: b.id });
    }
    if (b.y - b.r < 0 && !nearPocketX(b.x)) {
      b.y = b.r; b.vy = Math.abs(b.vy) * t.restitution;
      events.push({ type: 'cushion', ball: b.id });
    } else if (b.y + b.r > t.h && !nearPocketX(b.x)) {
      b.y = t.h - b.r; b.vy = -Math.abs(b.vy) * t.restitution;
      events.push({ type: 'cushion', ball: b.id });
    }
  }

  // Ball-ball collisions: equal mass, perfectly elastic along the normal.
  // Positional correction separates overlapping balls so they cannot stick.
  for (let i = 0; i < balls.length; i++) {
    const a = balls[i];
    if (a.potted) continue;
    for (let j = i + 1; j < balls.length; j++) {
      const c = balls[j];
      if (c.potted) continue;
      const dx = c.x - a.x, dy = c.y - a.y;
      const dist = Math.hypot(dx, dy);
      const min = a.r + c.r;
      if (dist === 0 || dist >= min) continue;
      const nx = dx / dist, ny = dy / dist;
      // Separate.
      const overlap = (min - dist) / 2;
      a.x -= nx * overlap; a.y -= ny * overlap;
      c.x += nx * overlap; c.y += ny * overlap;
      // Impulse along the normal, only if the balls are closing.
      const rel = (c.vx - a.vx) * nx + (c.vy - a.vy) * ny;
      if (rel < 0) {
        a.vx += rel * nx; a.vy += rel * ny;
        c.vx -= rel * nx; c.vy -= rel * ny;
        events.push({ type: 'ball', a: a.id, b: c.id });
      }
    }
  }
  return events;
}

// Run the table until every ball is at rest (or a step cap is hit).
// Returns all events gathered, in order.
export function simulateUntilRest(balls, table, dt = 1 / 120, maxSteps = 20000) {
  const all = [];
  for (let s = 0; s < maxSteps; s++) {
    const evs = stepBalls(balls, table, dt);
    all.push(...evs);
    if (ballsAtRest(balls)) break;
  }
  return all;
}

export function ballInPocket(ball, table) {
  const t = { ...DEFAULT_TABLE, ...table };
  return t.pockets.some((p) => Math.hypot(ball.x - p.x, ball.y - p.y) < t.pocketR);
}

// Distance from point (px,py) to segment (x1,y1)-(x2,y2), used by the AI
// to test whether a shot path is clear.
export function distToSegment(px, py, x1, y1, x2, y2) {
  const dx = x2 - x1, dy = y2 - y1;
  const len2 = dx * dx + dy * dy;
  let t = len2 === 0 ? 0 : ((px - x1) * dx + (py - y1) * dy) / len2;
  t = Math.max(0, Math.min(1, t));
  return Math.hypot(px - (x1 + t * dx), py - (y1 + t * dy));
}

if (typeof window !== 'undefined') {
  window.LuckyPhysics = {
    DEFAULT_TABLE, makeBall, ballsAtRest, stepBalls, simulateUntilRest,
    ballInPocket, distToSegment,
  };
}
