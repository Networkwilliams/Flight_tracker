/** Height as colour, from near the ground to the top of the sky. Each step is 5,000 ft. */
export const STEPS = ['#f2914a', '#efb950', '#c3d060', '#7fd07c', '#4cc7b0', '#4db3e6', '#7b97f5', '#a98cf7', '#d79cf5'];
export const step = (ft) => Math.min(STEPS.length - 1, Math.max(0, Math.floor((ft ?? 0) / 5000)));
export const gradient = `linear-gradient(90deg,${STEPS.map((c, i) => `${c} ${(i / STEPS.length) * 100}% ${((i + 1) / STEPS.length) * 100}%`)})`;
/** How busy the sky is, from dark to bright in one hue. `u` runs from 0 to 1. */
export const busy = (u) => { const [a, b] = [[13, 30, 46], [122, 226, 236]], k = Math.min(1, Math.max(0, u)) ** 1.15; return `rgb(${a.map((x, i) => Math.round(x + (b[i] - x) * k))})`; };
