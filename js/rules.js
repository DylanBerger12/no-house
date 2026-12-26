// Pure game rules and AI thinking. No rendering in here, so it can be tested alone.
export const RANKS = ['A', '2', '3', '4', '5', '6', '7', '8', '9', 'T', 'J', 'Q', 'K'], SUITS = ['S', 'H', 'D', 'C'];
export const val = (c) => c[0] === 'A' ? 1 : 'TJQK'.includes(c[0]) ? 10 : +c[0];
// Best total: an ace is 11 when that helps, otherwise 1. Always automatic.
export function total(cards) { let s = 0, ace = false; for (const c of cards) { s += val(c); if (c[0] === 'A') ace = true; } const soft = ace && s + 10 <= 21; return { n: soft ? s + 10 : s, soft, bust: s > 21 }; }

// Crypto-strength fair random numbers, no bias, nothing scripted.
const buf = new Uint32Array(256); let bi = 256;
export function rnd() { if (bi >= 256) { crypto.getRandomValues(buf); bi = 0; } return buf[bi++] / 4294967296; }
export function rint(n) { const lim = Math.floor(4294967296 / n) * n; for (;;) { if (bi >= 256) { crypto.getRandomValues(buf); bi = 0; } const v = buf[bi++]; if (v < lim) return v % n; } }
export function shuffled() { const d = []; for (const s of SUITS) for (const r of RANKS) d.push(r + s); for (let i = 51; i > 0; i--) { const j = rint(i + 1); [d[i], d[j]] = [d[j], d[i]]; } return d; }

export class Deck {
  constructor(saved) { if (saved?.cards) { this.cards = saved.cards.slice(); this.out = saved.out.slice(); this.cut = saved.cut; } else this.fresh(); }
  fresh() { this.cards = shuffled(); this.out = []; this.cut = 13 + rint(6); }        // cut card sits 13 to 18 cards from the bottom
  get left() { return this.cards.length; }
  get due() { return this.cards.length <= this.cut; }
  draw() { return this.cards.pop(); }
  discard(list) { this.out.push(...list); }
  recycle() { const d = this.out.slice(); for (let i = d.length - 1; i > 0; i--) { const j = rint(i + 1); [d[i], d[j]] = [d[j], d[i]]; } this.cards = d.concat(this.cards); this.out = []; } // only when the deck runs dry in the middle of a round
  save() { return { cards: this.cards, out: this.out, cut: this.cut }; }
}

// ---- decision maths -------------------------------------------------------------
// w[v] = weight of value v (1..10) among the cards this player cannot see
export const fullDeck = () => { const w = Array(11).fill(4); w[0] = 0; w[10] = 16; return w; };
export function unseen(seen) { const w = fullDeck(); for (const c of seen) w[val(c)] = Math.max(0, w[val(c)] - 1); return w; }
const norm = (w) => { const s = w.reduce((a, b) => a + b, 0) || 1; return w.map((x) => x / s); };
// distribution of a rival's final total: index 0 = bust, 1..21. The rival hits until `stop`.
function finalDist(p, hard, ace, stop, memo = new Map()) {
  const k = hard * 2 + (ace ? 1 : 0); if (memo.has(k)) return memo.get(k); const best = ace && hard + 10 <= 21 ? hard + 10 : hard, r = Array(22).fill(0);
  if (hard > 21) r[0] = 1; else if (best >= stop) r[best] = 1; else for (let v = 1; v <= 10; v++) if (p[v]) { const d = finalDist(p, hard + v, ace || v === 1, stop, memo); for (let i = 0; i < 22; i++) r[i] += p[v] * d[i]; }
  memo.set(k, r); return r;
}
// rivals: [{done:true,total,bust} | {done:false, up:'9H'}]. Returns value of staying and of hitting (share of the pot, 0..1)
export function evaluate(hand, rivals, w) {
  const p = norm(w); let best = 0, tied = 0; const wait = [];
  for (const r of rivals) if (r.done) { if (!r.bust) { if (r.total > best) { best = r.total; tied = 1; } else if (r.total === best) tied++; } } else wait.push(r);
  const n = wait.length; const target = Math.max(best, 17 + (n > 1 ? 1 : 0));                                   // later players chase at least the best total on the table
  const dists = wait.map((r) => { const m = new Map(), out = Array(22).fill(0), u = val(r.up); for (let v = 1; v <= 10; v++) if (p[v]) { const d = finalDist(p, u + v, u === 1 || v === 1, Math.min(20, target), m); for (let i = 0; i < 22; i++) out[i] += p[v] * d[i]; } return out; });
  const share = (t) => { if (t < best || !t) return 0; let same = t === best ? tied : 0; let poly = [1]; for (const d of dists) { let lose = 0; for (let i = 0; i < t; i++) lose += d[i]; const tie = d[t], q = Array(poly.length + 1).fill(0); poly.forEach((c, i) => { q[i] += c * lose; q[i + 1] += c * tie; }); poly = q; } return poly.reduce((s, c, i) => s + c / (1 + same + i), 0); };
  const memo = new Map(), sh = Array.from({ length: 22 }, (_, t) => share(t));
  const go = (hard, ace) => { if (hard > 21) return 0; const k = hard * 2 + (ace ? 1 : 0); if (memo.has(k)) return memo.get(k); const b = ace && hard + 10 <= 21 ? hard + 10 : hard; const v = Math.max(sh[b], b === 21 ? 0 : hit(hard, ace)); memo.set(k, v); return v; };
  const hit = (hard, ace) => { let s = 0; for (let v = 1; v <= 10; v++) if (p[v]) s += p[v] * go(hard + v, ace || v === 1); return s; };
  const h = hand.reduce((s, c) => s + val(c), 0), a = hand.some((c) => c[0] === 'A'); return { stay: sh[total(hand).n], hit: total(hand).n === 21 ? 0 : hit(h, a) };
}

// ---- playing styles ---------------------------------------------------------------
// noise: how badly they judge odds, bias: + loves hitting, count: tracks the deck, call: how willing to match a stake, bet: size of opening stakes (share of the room's range)
export const STYLES = {
  careful:  { name: 'Careful',  noise: 0.05, bias: -0.07, count: 0,    call: 0.62, bet: [0.0, 0.25], think: 1.25, say: 'Stays early, bets small.' },
  steady:   { name: 'Steady',   noise: 0.03, bias: 0,     count: 0,    call: 0.8,  bet: [0.1, 0.45], think: 1.0,  say: 'Plays the odds.' },
  gambler:  { name: 'Gambler',  noise: 0.12, bias: 0.13,  count: 0,    call: 0.97, bet: [0.35, 1.0], think: 0.6,  say: 'Always one more card.' },
  streaky:  { name: 'Streaky',  noise: 0.08, bias: 0.03,  count: 0,    call: 0.85, bet: [0.05, 1.0], think: 0.85, say: 'Bets up when winning.' },
  counter:  { name: 'Counter',  noise: 0.01, bias: 0,     count: 1,    call: 0.78, bet: [0.1, 0.9],  think: 1.15, say: 'Remembers every card.' },
  shark:    { name: 'Shark',    noise: 0.0,  bias: 0,     count: 1,    call: 0.88, bet: [0.4, 1.0],  think: 0.75, say: 'Counts, and bets big for it.' },
};
export function decide(style, hand, rivals, seen, r = rnd, slip = 0) {
  const S = STYLES[style], t = total(hand); if (t.bust || t.n === 21) return 'stay'; if (t.n <= 11) return 'hit';
  const w = S.count ? unseen(seen) : unseen(hand), e = evaluate(hand, rivals, w); const bestDone = Math.max(0, ...rivals.filter((x) => x.done && !x.bust).map((x) => x.total));
  if (t.n < bestDone) return 'hit';                                     // staying below a finished hand can never win
  if (rivals.every((x) => x.done) && t.n > bestDone) return 'stay';     // already winning and last to act
  return e.hit + S.bias + (r() - .5) * 2 * (S.noise + slip) > e.stay ? 'hit' : 'stay';
}
export function winners(players) { const live = players.filter((p) => !total(p.cards).bust); if (!live.length) return []; const m = Math.max(...live.map((p) => total(p.cards).n)); return live.filter((p) => total(p.cards).n === m); }
// split a pot in whole $5 chips; odd chips go to the earliest seat left of the opener
export function split(pot, n) { const base = Math.floor(pot / 5 / n) * 5, out = Array(n).fill(base); let rest = pot - base * n; for (let i = 0; rest >= 5; i = (i + 1) % n) { out[i] += 5; rest -= 5; } out[0] += rest; return out; }

export const DENOM = [5000, 1000, 500, 100, 25, 5];
// chips for an amount; keeps small change so that stakes can always be paid
export function chipsFor(v, nice = false) { const out = {}; for (const d of DENOM) out[d] = 0; if (nice) { for (const [d, k] of [[5, 5], [25, 8], [100, 8], [500, 8], [1000, 8]]) { const n = Math.min(k, Math.floor(v / d)); out[d] += n; v -= n * d; } } for (const d of DENOM) { const n = Math.floor(v / d); out[d] += n; v -= n * d; } return out; }

// ---- career -------------------------------------------------------------------------
export const ROOMS = [
  { id: 0, name: 'Back Room',    sub: 'Behind the kitchen',  min: 5,   max: 50,    slip: .34, unlock: 0,      goal: 1500,   felt: [0.007, 0.080, 0.036], wood: 'walnut', lamp: 0xfff0de, styles: ['careful', 'gambler', 'streaky', 'careful', 'steady', 'gambler'] },
  { id: 1, name: 'The Lounge',   sub: 'Members after ten',   min: 25,  max: 250,   slip: .2, unlock: 1500,   goal: 7500,   felt: [0.005, 0.068, 0.042], wood: 'walnut', lamp: 0xffeeda, styles: ['steady', 'gambler', 'streaky', 'steady', 'careful', 'counter'] },
  { id: 2, name: 'Riverboat',    sub: 'Lower deck, no phones', min: 100, max: 1000, slip: .1, unlock: 7500,  goal: 40000,  felt: [0.004, 0.072, 0.058], wood: 'black',  lamp: 0xfff1e2, styles: ['steady', 'counter', 'gambler', 'streaky', 'steady', 'counter'] },
  { id: 3, name: 'High Limit',   sub: 'By name only',        min: 500, max: 5000,  slip: 0, unlock: 40000,  goal: 200000, felt: [0.012, 0.078, 0.022], wood: 'black',  lamp: 0xfff3e6, styles: ['counter', 'steady', 'shark', 'gambler', 'counter', 'streaky'] },
  { id: 4, name: 'The Penthouse', sub: 'Forty floors up',    min: 2500, max: 25000, slip: 0, unlock: 200000, goal: 1000000, felt: [0.008, 0.052, 0.030], wood: 'walnut', lamp: 0xfff4ea, styles: ['shark', 'counter', 'shark', 'counter', 'gambler', 'shark'] },
];
export const xpFor = (lvl) => Math.round(100 * lvl ** 1.45);
export function addXp(p, n) { p.xp += n; let up = 0; while (p.xp >= xpFor(p.level)) { p.xp -= xpFor(p.level); p.level++; up++; } return up; }
export const RANK = [[1, 'Guest'], [4, 'Regular'], [8, 'Player'], [13, 'High Roller'], [19, 'Card Sharp'], [26, 'Whale'], [35, 'Legend']];
export const rankName = (l) => RANK.filter(([n]) => l >= n).pop()[1];
