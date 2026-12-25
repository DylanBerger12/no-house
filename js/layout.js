// Shared table geometry (v3: ALL GREEN rectangular table seen from above at a slight angle; no people). Units: metres.
// Origin = middle of the felt surface. +Y up, +Z towards YOU (bottom of the screen), dealer side at -Z (top of the screen).
export const T = {
  hx: 0.95, hz: 0.64,              // felt: rectangle x -hx..hx, z -hz..hz, corner radius .06. Everything lies on it.
  wood: 0.018, woodY: 0.004,       // thin stitched LEATHER trim strip between felt and edge, 18 mm wide, top 4 mm above the felt
  rail: 0.080,                     // solid WOOD edge all around, rounded, crown at y=+0.030, outer corner radius .14, leather caps on the four corners
  corner: 0.06, floor: -0.92,
  tray: { x0: -0.26, x1: 0.26, z0: -0.605, z1: -0.500, y: 0.0215 },  // chip rack standing on the felt; y = centre line of the chips lying in it
  deck: [0.36, -0.52], discard: [-0.36, -0.52],
  pot: [0, -0.05], potR: 0.15,
};
export const CHIP = { r: 0.0195, h: 0.0033 };
export const CARD = { w: 0.063, h: 0.088, t: 0.00030, r: 0.0035 };
// seats in dealing order (clockwise from the dealer's left hand). x,z = point on the felt edge, n = direction pointing away from the table. Seat 3 is always YOU.
export const SEATS = [
  { x: 0.60, z: -T.hz, nx: 0, nz: -1 }, { x: T.hx, z: -0.16, nx: 1, nz: 0 }, { x: T.hx, z: 0.27, nx: 1, nz: 0 },
  { x: 0, z: T.hz, nx: 0, nz: 1 },
  { x: -T.hx, z: 0.27, nx: -1, nz: 0 }, { x: -T.hx, z: -0.16, nx: -1, nz: 0 }, { x: -0.60, z: -T.hz, nx: 0, nz: -1 },
];
export const SEAT_DEG = [0, 1, 2, 3, 4, 5, 6];                 // seat ids (kept under the old name)
export const at = (seat, off) => { const s = SEATS[seat]; return [s.x + s.nx * off, s.z + s.nz * off]; };   // off > 0 = away from the felt
export const facing = (seat) => Math.atan2(SEATS[seat].nx, SEATS[seat].nz);   // rotation.y so that an object whose front is -Z looks straight at the table
export const cardSpot = (seat) => at(seat, seat === 3 ? -0.235 : SEATS[seat].nx ? -0.225 : -0.21);   // middle of the 0.14 x 0.11 card box
export const chipSpot = (seat) => at(seat, seat === 3 ? -0.075 : -0.07);                                    // middle of the seat's chip area, on the felt
export const bodySpot = (seat) => at(seat, 0.40);
export const DEALER = [0, -0.89];
export const DENOM = [5, 25, 100, 500, 1000, 5000];
export const inFelt = (x, z) => Math.abs(x) <= T.hx && Math.abs(z) <= T.hz;
export const inTable = (x, z, o = T.wood + T.rail) => Math.abs(x) <= T.hx + o && Math.abs(z) <= T.hz + o;
export const surface = (x, z) => inFelt(x, z) ? 'felt' : 'wood';
