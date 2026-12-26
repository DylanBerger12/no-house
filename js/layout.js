// Shared table geometry (v4: small, close table; everything readable from above). Units: metres.
// Origin = middle of the felt surface. +Y up, +Z towards YOU (bottom of the screen), -Z = top of the screen. Every card lies upright for YOU.
export const T = {
  hx: 0.68, hz: 0.40,              // felt: rectangle x -hx..hx, z -hz..hz, corner radius .05
  wood: 0.014, woodY: 0.004,       // stitched LEATHER trim strip between felt and edge
  rail: 0.055,                     // solid WOOD edge, rounded, crown at y=+0.026, outer corner radius .11, leather caps on the four corners
  corner: 0.05, floor: -0.92,
  tray: { x0: -0.13, x1: 0.13, z0: -0.375, z1: -0.275, y: 0.0215 },  // chip rack standing on the felt, 6 lanes; y = centre line of the chips
  deck: [0.385, 0.295], discard: [-0.385, 0.295],
  pot: [0, 0.022], potR: 0.088, chipR: 0.066,                          // chipR = printed chip circle of a seat
  box: [0.232, 0.160],                                               // printed card box of a seat (x, z)
};
export const CHIP = { r: 0.0195, h: 0.0033 };
export const CARD = { w: 0.105, h: 0.147, t: 0.00036, r: 0.0058 };   // jumbo cards, easy to read from above
// seats clockwise. c = middle of the card box, k = middle of the chip circle, n = direction pointing away from the table. Seat 3 is always YOU.
export const SEATS = [
  { c: [0.145, -0.180], k: [0.205, -0.327], nx: 0, nz: -1 }, { c: [0.415, -0.180], k: [0.415, -0.327], nx: 0, nz: -1 }, { c: [0.548, 0.080], k: [0.595, 0.232], nx: 1, nz: 0 },
  { c: [0, 0.232], k: [0.196, 0.305], nx: 0, nz: 1 },
  { c: [-0.548, 0.080], k: [-0.595, 0.232], nx: -1, nz: 0 }, { c: [-0.415, -0.180], k: [-0.415, -0.327], nx: 0, nz: -1 }, { c: [-0.145, -0.180], k: [-0.205, -0.327], nx: 0, nz: -1 },
];
export const SEAT_DEG = [0, 1, 2, 3, 4, 5, 6];
export const facing = () => 0;                                 // everything is laid out upright for the player
export const cardSpot = (seat) => SEATS[seat].c;
export const chipSpot = (seat) => SEATS[seat].k;
export const DENOM = [5, 25, 100, 500, 1000, 5000];
export const inFelt = (x, z) => Math.abs(x) <= T.hx && Math.abs(z) <= T.hz;
export const inTable = (x, z, o = T.wood + T.rail) => Math.abs(x) <= T.hx + o && Math.abs(z) <= T.hz + o;
export const surface = (x, z) => inFelt(x, z) ? 'felt' : 'wood';
