// Every chip on the table is a rigid body. Units outside: metres. Inside Rapier: metres * K.
import * as THREE from 'three';
import RAPIER from 'rapier';
import { T, CHIP, DENOM, SEAT_DEG, at, inFelt, inTable, chipSpot } from './layout.js';
const K = 10, G = 9.81, V = THREE.Vector3, Q = THREE.Quaternion, UP = new V(0, 1, 0);
export const ease = { io: (t) => t < .5 ? 4 * t * t * t : 1 - (-2 * t + 2) ** 3 / 2, out: (t) => 1 - (1 - t) ** 3, in: (t) => t * t * t, mj: (t) => t * t * t * (10 - 15 * t + 6 * t * t) };
const rr = (a, b) => a + Math.random() * (b - a);
const MASS = 0.0115;
let uid = 1;
export class Chips {
  static async init() { await RAPIER.init(); }
  constructor(onHit = () => {}) {
    this.onHit = onHit; this.list = []; this.byH = new Map(); this.acc = 0; this.time = 0; this.sceneMeshes = {};
    const w = this.world = new RAPIER.World({ x: 0, y: -G * K, z: 0 }); w.lengthUnit = 0.25; this.dt = w.timestep = 1 / 240; w.numSolverIterations = 8; w.integrationParameters.contact_natural_frequency = 480; w.maxCcdSubsteps = 2; this.ev = new RAPIER.EventQueue(true);
    const fix = (d, tag, f = .5, e = .1) => { d.setFriction(f).setRestitution(e).setActiveEvents(RAPIER.ActiveEvents.COLLISION_EVENTS); const c = w.createCollider(d); this.byH.set(c.handle, { tag }); return c; };
    // felt: soft and grippy. wood: hard and lively. Same height, so only the material changes.
    // one thick, perfectly flat top; felt or wood comes from the position (see sub). Chips past the rim stop colliding with it and drop to the floor.
    this.top = fix(RAPIER.ColliderDesc.cuboid(1.6 * K, .4 * K, 1.6 * K).setTranslation(0, -.4 * K, 0).setCollisionGroups(0x00020001).setFrictionCombineRule(RAPIER.CoefficientCombineRule.Min).setRestitutionCombineRule(RAPIER.CoefficientCombineRule.Min), 'top', 1, 1);
    // thin leather trim, then the solid wood edge
    const ring = (o0, o1, y, tag, f, e) => { const X0 = T.hx + o0, X1 = T.hx + o1, Z0 = T.hz + o0, Z1 = T.hz + o1, w2 = (o1 - o0) / 2; for (const s of [-1, 1]) { fix(RAPIER.ColliderDesc.cuboid(w2 * K, .1 * K, Z1 * K).setTranslation(s * (X0 + X1) / 2 * K, (y - .1) * K, 0).setCollisionGroups(0x00020001), tag, f, e); fix(RAPIER.ColliderDesc.cuboid(X0 * K, .1 * K, w2 * K).setTranslation(0, (y - .1) * K, s * (Z0 + Z1) / 2 * K).setCollisionGroups(0x00020001), tag, f, e); } };
    ring(0, T.wood, T.woodY, 'rail', .8, .15); ring(T.wood, T.wood + T.rail, .028, 'wood', .34, .42);
    this.floor = fix(RAPIER.ColliderDesc.cuboid(4 * K, .5, 4 * K).setTranslation(0, T.floor * K - .5, 0), 'floor', .8, .15);
  }
  // ---- rendering: one instanced mesh per value
  attach(scene, geo, mats, cap = 420) { for (const d of DENOM) { const m = new THREE.InstancedMesh(geo, mats[d], cap); m.castShadow = m.receiveShadow = true; m.frustumCulled = false; m.count = 0; m.name = 'chips' + d; m.instanceMatrix.setUsage(THREE.DynamicDrawUsage); scene.add(m); this.sceneMeshes[d] = m; } }
  sync(felt) { const M = new THREE.Matrix4(), one = new V(1, 1, 1), n = {}; for (const d of DENOM) n[d] = 0; for (const c of this.list) { const m = this.sceneMeshes[c.d]; if (!m || n[c.d] >= m.instanceMatrix.count) continue; if (felt && felt.awake && c.st !== 'anim' && c.st !== 'held' && c.p.y < .09 && inFelt(c.p.x, c.p.z)) M.compose(felt.carry(c.p, this.tmp ||= new V()), c.q, one); else M.compose(c.p, c.q, one); m.setMatrixAt(n[c.d], M); c.idx = n[c.d]++; } for (const d of DENOM) { const m = this.sceneMeshes[d]; if (!m) continue; m.count = n[d]; m.instanceMatrix.needsUpdate = true; } }
  pick(ray, filter) { let best = null, bd = 1e9; const s = new THREE.Sphere(new V(), CHIP.r * 1.05), h = new V(); for (const c of this.list) { if (!filter(c)) continue; s.center.copy(c.p); if (!ray.intersectSphere(s, h)) continue; const pl = new THREE.Plane(UP, -(c.p.y + CHIP.h / 2)), p = ray.intersectPlane(pl, h), d = p && Math.hypot(p.x - c.p.x, p.z - c.p.z) < CHIP.r * 1.25 ? p.distanceTo(ray.origin) : ray.distanceToPoint(c.p) + 10; if (d < bd - 1e-5) { bd = d; best = c; } } return best; }
  // ---- life of a chip
  add(d, p, q, owner = null) { const c = { id: uid++, d, p: new V().copy(p), q: q ? new Q().copy(q) : new Q().setFromAxisAngle(UP, rr(0, 6.28)), owner, st: 'still', b: null, pp: new V().copy(p), pq: new Q() }; c.pq.copy(c.q); this.list.push(c); return c; }
  remove(c) { this.unbody(c); const o = c.an; c.an = null; o?.ok(c); const i = this.list.indexOf(c); if (i >= 0) this.list.splice(i, 1); }
  unbody(c) { if (c.b) { this.byH.delete(c.col.handle); this.world.removeRigidBody(c.b); c.b = c.col = null; } }
  body(c, vel, ang, asleep = false) {
    this.unbody(c); const b = RAPIER.RigidBodyDesc.dynamic().setTranslation(c.p.x * K, c.p.y * K, c.p.z * K).setRotation(c.q).setCcdEnabled(true).setLinearDamping(.05).setAngularDamping(.35).setCanSleep(true); if (vel) b.setLinvel(vel.x * K, vel.y * K, vel.z * K); if (ang) b.setAngvel(ang);
    c.b = this.world.createRigidBody(b); c.surf = null; const h = CHIP.h * K / 2, rd = .004; c.col = this.world.createCollider(RAPIER.ColliderDesc.roundCylinder(h - rd, CHIP.r * K - rd, rd).setMass(MASS).setFriction(.42).setRestitution(.26).setCollisionGroups(0x00010003).setActiveEvents(RAPIER.ActiveEvents.COLLISION_EVENTS), c.b);
    this.byH.set(c.col.handle, { c }); c.st = 'dyn'; c.rest = 0; c.hit = 0; c.lv = vel ? vel.clone() : new V(); c.pp.copy(c.p); c.pq.copy(c.q); c.fix = false; if (asleep) this.pin(c); return c;
  }
  pin(c) { c.fix = true; c.rest = 9; c.lv.set(0, 0, 0); c.wv = 0; c.b.setBodyType(RAPIER.RigidBodyType.Fixed, false); }
  unpin(c) { if (!c.fix || !c.b) return; c.fix = false; c.rest = 0; c.b.setBodyType(RAPIER.RigidBodyType.Dynamic, true); }
  // resting chips are pinned (rock solid, free to compute); anything moving close by sets them loose again, so a wild throw can knock them over
  settle(c) { this.body(c, null, null, true); }
  freeze(c) { this.unbody(c); c.st = 'still'; }
  throwChip(c, vel, spin) { c.st = 'dyn'; this.body(c, vel, spin); return c; }
  // ---- slots: neat stacks for a player
  slots(where, amount, perStack = 20, maxStacks = 12) { // -> [{d,p}] ; where = {x,z,rx,rz} centre and right-hand direction
    const L = []; for (const d of [...DENOM].reverse()) { let n = amount[d] || 0; while (n > 0) { L.push([d, Math.min(perStack, n)]); n -= perStack; } } const st = L.slice(0, maxStacks), out = [], C = st.length > 9 ? 6 : st.length === 4 ? 2 : 3, rows = Math.ceil(st.length / C), s = CHIP.r * 2 + .0035;
    st.forEach(([d, n], i) => { const row = Math.floor(i / C), col = i % C, off = (col - (Math.min(C, st.length - row * C) - 1) / 2) * s, dr = (row - (rows - 1) / 2) * s * .96, x = where.x + where.rx * off + where.rz * dr, z = where.z + where.rz * off - where.rx * dr; for (let k = 0; k < n; k++) out.push({ d, p: new V(x + rr(-.0005, .0005), (where.y || 0) + CHIP.h * (k + .5) + .00004 * k, z + rr(-.0005, .0005)), k, stack: i }); }); return out;
  }
  // fly along a small arc into place. Returns a promise. Sounds come from the caller through onLand.
  fly(c, to, { t = .38, delay = 0, arc = .05, onLand, slide = false, end = 'settle', q = null, e = ease.mj } = {}) { this.unbody(c); const old = c.an; c.an = null; old?.ok(c); c.st = 'anim'; return new Promise((ok) => { c.an = { a: c.p.clone(), b: to.clone(), qa: c.q.clone(), qb: q || new Q().setFromAxisAngle(UP, rr(0, 6.28)), t, w: delay, k: 0, arc, onLand, slide, end, ok, e }; }); }
  still() { return !this.list.some((c) => c.st === 'dyn' && c.b && !c.fix); }
  moving(filter = () => true) { return this.list.filter((c) => filter(c) && c.st === 'dyn' && c.b && !c.fix && c.rest < .1); }
  // a hard hit shakes the wood: chips close by hop a little
  thump(x, z, power) { for (const c of this.list) if (c.b && c.st === 'dyn') { const d = Math.hypot(c.p.x - x, c.p.z - z); if (d < .22 && d > .001) { const f = power * (1 - d / .22) ** 2; if (f > .02) { this.unpin(c); c.b.applyImpulse({ x: rr(-.2, .2) * f * MASS * K, y: f * MASS * K, z: rr(-.2, .2) * f * MASS * K }, true); } } } }
  step(dt) {
    this.time += dt; for (const c of this.list) if (c.an) { const a = c.an; if (a.w > 0) { a.w -= dt; continue; } a.k = Math.min(1, a.k + dt / a.t); const s = a.e(a.k); c.p.lerpVectors(a.a, a.b, s); if (!a.slide) c.p.y += Math.sin(Math.PI * s) * a.arc; c.q.slerpQuaternions(a.qa, a.qb, s); if (a.k >= 1) { c.an = null; c.p.copy(a.b); if (a.end === 'settle') this.settle(c); else c.st = 'still'; a.onLand?.(c); a.ok(c); } }
    this.acc += Math.min(dt, .05); let n = 0; while (this.acc >= this.dt && n < 14) { this.acc -= this.dt; n++; this.sub(); } if (n >= 14) this.acc = 0;
    const al = this.acc / this.dt; for (const c of this.list) if (c.b && !c.fix) { const p = c.b.translation(), r = c.b.rotation(); c.p.set(p.x / K, p.y / K, p.z / K); c.q.set(r.x, r.y, r.z, r.w); c.ct = (c.ct || 0) + dt; if (c.b.isSleeping()) c.rest += dt; else if (c.ct > .16) { const mv = c.sp ? c.sp.distanceTo(c.p) : 1, tw = c.sq ? Math.abs(c.sq.dot(c.q)) : 0; (c.sp ||= new V()).copy(c.p); (c.sq ||= new Q()).copy(c.q); c.rest = mv < .0006 && tw > .9998 ? c.rest + c.ct : 0; c.ct = 0; } if (c.rest > .3) { this.pin(c); continue; } if (c.held === undefined && (Math.abs(c.p.x) > 3.6 || Math.abs(c.p.z) > 3.6)) { c.b.setLinvel({ x: 0, y: 0, z: 0 }, true); } }
  }
  sub() {
    const mv = []; for (const c of this.list) if (c.b && !c.fix && c.rest < .15) mv.push(c);
    if (mv.length) for (const s of this.list) if (s.fix && s.b) for (const m of mv) { const dx = s.p.x - m.p.x, dz = s.p.z - m.p.z, dy = s.p.y - m.p.y, sp = Math.hypot(m.lv.x, m.lv.z); if (sp + Math.abs(m.lv.y) < .06 && m.rest > .05) continue; const r = CHIP.r * 2.02 + sp * .012; if (dx * dx + dz * dz < r * r && dy > -.012 - Math.abs(m.lv.y) * .012 && dy < .08) { this.unpin(s); break; } }
    for (const c of this.list) if (c.b && !c.fix) { const v = c.b.linvel(), w = c.b.angvel(); c.lv.set(v.x / K, v.y / K, v.z / K); c.wv = Math.hypot(w.x, w.y, w.z);
      if (c.soak) { const k = c.soak; c.soak = 0; c.b.setLinvel({ x: v.x * k, y: v.y > 0 ? v.y * k * .7 : v.y, z: v.z * k }, true); c.b.setAngvel({ x: w.x * k, y: w.y * .9, z: w.z * k }, true); } // clay and felt swallow energy
      // felt drag: a chip lying flat stops sliding, spinning chips lose energy like real clay
      const p = c.b.translation(); c.p.set(p.x / K, p.y / K, p.z / K); const out = !inTable(c.p.x, c.p.z), sf = out ? 'out' : inFelt(c.p.x, c.p.z) ? 'felt' : 'wood';
      if (sf !== c.surf) { c.surf = sf; c.col.setCollisionGroups(out ? 0x00010001 : 0x00010003); c.col.setFriction(sf === 'felt' ? .62 : .34); c.col.setRestitution(sf === 'felt' ? .12 : .38); }
      if (c.p.y < .004 && inFelt(c.p.x, c.p.z)) { c.b.setLinearDamping(3.2); c.b.setAngularDamping(3.5); } else if (c.p.y < .024) { c.b.setLinearDamping(1.5); c.b.setAngularDamping(3); } else { c.b.setLinearDamping(.05); c.b.setAngularDamping(.5); } } else if (c.b) { c.lv.set(0, 0, 0); c.wv = 0; }
    this.world.step(this.ev);
    this.ev.drainCollisionEvents((h1, h2, on) => { if (!on) return; const a = this.byH.get(h1), b = this.byH.get(h2); if (!a || !b) return; const c = a.c || b.c; if (!c) return; const o = a.c && b.c ? (a.c === c ? b.c : a.c) : null, t0 = a.tag || b.tag, tag = o ? 'chip' : t0 === 'top' ? (inFelt(c.p.x, c.p.z) ? 'felt' : 'wood') : t0;
      const lin = o ? Math.hypot(c.lv.x - o.lv.x, c.lv.y - o.lv.y, c.lv.z - o.lv.z) : Math.abs(c.lv.y) + .15 * Math.hypot(c.lv.x, c.lv.z), sp = lin + Math.max(c.wv || 0, o?.wv || 0) * CHIP.r * .3; if (sp > .12) for (const x of [c, o]) if (x && !x.fix) x.soak = Math.min(x.soak || 1, tag === 'felt' ? .5 : tag === 'chip' ? .78 : tag === 'wood' ? .84 : .7);
      if (sp > .035) this.onHit(tag, sp, c.p, c, o); });
  }
}
// velocity that carries a chip from a to b under gravity in time t
export const lob = (a, b, t) => new V((b.x - a.x) / t, (b.y - a.y + .5 * G * t * t) / t, (b.z - a.z) / t);
