// Drives the bus using only the player's own controls, to prove a route can be finished.
import { MAX_SPEED, MAX_STEER } from '../src/sim.js';
import { clamp, wrapAngle } from '../src/world.js';

export function drive(sim) {
  const b = sim.bus;
  if (sim.finished) return;
  if (sim.exchange) { if (sim.exchange.done) sim.closeDoors(); return; }
  if (sim.doorsWanted) return sim.closeDoors();

  const nav = sim.instruction(), at = sim.atStop();
  if (b.v === 0 && at.ok) return sim.openDoors();

  // Aim at a point on the guide line a little way ahead.
  let near = 0, best = Infinity;
  sim.guide.forEach((p, k) => {
    const d = Math.hypot(p.x - b.x, p.z - b.z);
    if (d < best) { best = d; near = k; }
  });
  const ahead = b.v > 7 ? 6 : 4, p = sim.guide[Math.min(near + ahead, sim.guide.length - 1)];
  const dist = Math.hypot(p.x - b.x, p.z - b.z);
  const alpha = wrapAngle(Math.atan2(p.x - b.x, -(p.z - b.z)) - b.h);
  const steer = dist < 5 ? 0 : Math.atan(2 * 5.5 * Math.sin(alpha) / dist);
  const lock = Math.min(MAX_STEER, Math.atan(5.5 * 2.8 / Math.max(b.v * b.v, 0.1)));
  const x = clamp(steer / lock, -1, 1);
  sim.requestSteer(Math.sign(x) * Math.abs(x) ** (1 / 1.5));

  let speed = MAX_SPEED;
  const slowFor = (distance, to) => { speed = Math.min(speed, Math.sqrt(to * to + 2 * 2 * Math.max(0, distance))); };
  if (nav.kind === 'stop') { if (nav.distance < 1.5) speed = 0; else slowFor(nav.distance - 2, 1); }
  else if (nav.kind !== 'straight') slowFor(nav.distance - 8, 4);
  if (Math.abs(b.steer) > 0.15) speed = Math.min(speed, 4);
  for (const c of sim.cars) {
    const dx = c.x - b.x, dz = c.z - b.z;
    const f = dx * Math.sin(b.h) - dz * Math.cos(b.h), r = dx * Math.cos(b.h) + dz * Math.sin(b.h);
    if (!c.ghost && f > 7 && f < 40 && Math.abs(r) < 2.8) speed = Math.min(speed, f < 14 ? 0 : Math.sqrt(4 * (f - 14)));
  }
  sim.requestSpeed(speed);
}
