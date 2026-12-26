// One place that knows how big the picture is. Phones are always landscape: held upright, the whole game is turned by 90 degrees.
const Q = new URLSearchParams(location.search);
export const PHONE = Q.has('phone') || (!window.nh && matchMedia('(pointer:coarse)').matches);
export const view = { w: innerWidth, h: innerHeight, rot: false, small: false };
export function measure() {
  const W = innerWidth, H = innerHeight, rot = PHONE && H > W, b = document.body; view.rot = rot; view.w = rot ? H : W; view.h = rot ? W : H; view.small = view.h < 521;
  document.documentElement.classList.toggle('rot', rot); document.documentElement.classList.toggle('ph', view.small);
  b.style.cssText = rot ? `width:${H}px;height:${W}px;right:auto;bottom:auto;transform-origin:0 0;transform:translateX(${W}px) rotate(90deg)` : '';
}
// screen point -> point in the (possibly turned) game
export const local = (e) => view.rot ? [e.clientY, innerWidth - e.clientX] : [e.clientX, e.clientY];
measure(); addEventListener('resize', measure); addEventListener('orientationchange', () => setTimeout(() => { measure(); dispatchEvent(new Event('resize')); }, 250));
