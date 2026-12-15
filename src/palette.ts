/** Colours sampled from the cover art. See docs/STYLE_GUIDE.md. */
export const C = {
  skyCyan: 0x00cde9,
  skyHaze: 0x9be8f5,
  sun: 0xffc42e,
  cloud: 0xfef0c3,
  waterBright: 0x0297e3,
  waterMid: 0x009de3,
  waterDeep: 0x0057ab,
  navy: 0x0b2a6b,
  orange: 0xff6b2c,
  foam: 0xffffff,
  steel: 0xc8cfd8,
  leather: 0x1e232b,
} as const;

/** Direction towards the sun (normalised in shaders). */
export const SUN_DIR: [number, number, number] = [-0.30, 0.47, -0.83];
