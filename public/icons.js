// One small drawing per kind of aircraft, seen from above and pointing north,
// on a 24 x 24 grid. Drawn for this project. The map and the panel share them.
const LINER = 'M12 1.2c1 0 1.6 1.700 1.600 3.600v4l8.400 5v2.200l-8.400-2.500v4.700l2.700 2v1.800L12 20.700l-4.300 1.300v-1.800l2.700-2v-4.700L2 16v-2.200l8.400-5v-4c0-1.900.6-3.600 1.600-3.600z';
export const GLYPHS = {
  airline: `<path d="${LINER}"/>`,
  cargo: `<path d="${LINER}"/><path d="M6.300 8.600v3.800M17.700 8.600v3.800M3.900 10.600v2.800M20.100 10.600v2.800" stroke="currentColor" stroke-width="1.700" stroke-linecap="round"/>`,
  jet: '<path d="M12 1.500c.8 0 1.200 1.600 1.200 3.300v5.400l6.600 5.300v1.900l-6.600-2.500v2.900l3.300 1.500v1.700L12 20.600 7.500 21v-1.700l3.300-1.500v-2.900l-6.600 2.500v-1.900l6.600-5.300V4.800c0-1.700.4-3.300 1.200-3.300z"/><path d="M9.300 13.600v2.800M14.700 13.600v2.800" stroke="currentColor" stroke-width="1.500" stroke-linecap="round"/>',
  light: '<path d="M12 3c.9 0 1.300.9 1.400 2.300l.1 1.900h8.300c.6 0 .9.4.9 1v1.500c0 .5-.3.8-.9.900l-8.500.7-.5 6 3.200.8v1.800H8v-1.800l3.200-.8-.5-6-8.500-.7c-.6-.1-.9-.4-.9-.9V8.200c0-.6.3-1 .9-1h8.300l.1-1.900C10.700 3.900 11.100 3 12 3z"/><path d="M8.800 2.700h6.400" stroke="currentColor" stroke-width="1.200" stroke-linecap="round"/>',
  heli: '<path d="M12 5.200c2.100 0 3.200 1.800 3.200 4.300S14.100 13.900 12.900 15l-.2 4.800h2v1.600H9.300v-1.600h2L11.100 15C9.900 13.900 8.800 12 8.800 9.500s1.100-4.300 3.200-4.300z"/><path d="M4 2l16 15M20 2 4 17" stroke="currentColor" stroke-width="1.500" stroke-linecap="round"/>',
  military: '<path d="M12 1.200c.7 0 1.100 1.900 1.300 4.200l.5 3.700 7.500 8.200v1.800l-6.900-1.300.9 2.800v1.700l-3.300-1-3.300 1v-1.700l.9-2.800-6.900 1.300v-1.800l7.500-8.200.5-3.700c.2-2.300.6-4.200 1.300-4.200z"/>',
  glider: '<path d="M12 3c.7 0 1 1 1 2.500l.1 2.500 10.400.5v1.500l-10.400.6-.4 6.600 2.700.7v1.500H8.600v-1.500l2.700-.7-.4-6.600L.5 10V8.500L10.900 8l.1-2.500C11 4 11.300 3 12 3z"/>',
  other: '<path d="M12 3l7.500 17L12 16.400 4.500 20z"/>',
};
/** Inline icon for the panel and popups. */
export const icon = (kind) => `<svg class="icon" viewBox="0 0 24 24" fill="currentColor" aria-hidden="true">${GLYPHS[kind] ?? GLYPHS.other}</svg>`;

/** Pictures for the map: sprite(kind, colour), ready to be drawn turned to any heading. */
export async function sprites(colours, size = 72) {
  const made = new Map();
  await Promise.all(Object.keys(GLYPHS).flatMap((kind) => colours.map(async (colour) => {
    const img = new Image(size, size);
    // A dark edge keeps each one clear of its neighbours; the halo makes it glow a little.
    img.src = `data:image/svg+xml,${encodeURIComponent(`<svg xmlns="http://www.w3.org/2000/svg" width="${size}" height="${size}" viewBox="-6 -6 36 36"><defs><radialGradient id="g"><stop offset="0" stop-color="${colour}" stop-opacity=".42"/><stop offset="1" stop-color="${colour}" stop-opacity="0"/></radialGradient></defs><circle cx="12" cy="12" r="17.500" fill="url(#g)"/><g fill="#06101a" color="#06101a" stroke="#06101a" stroke-width="2.200" stroke-linejoin="round">${GLYPHS[kind].replaceAll(/stroke="currentColor" stroke-width="[\d.]+"/g, 'stroke-width="4"')}</g><g fill="${colour}" color="${colour}">${GLYPHS[kind]}</g></svg>`)}`;
    await img.decode();
    const c = Object.assign(document.createElement('canvas'), { width: size, height: size });
    c.getContext('2d').drawImage(img, 0, 0, size, size);
    made.set(`${kind}|${colour}`, c);
  })));
  return (kind, colour) => made.get(`${kind}|${colour}`);
}
