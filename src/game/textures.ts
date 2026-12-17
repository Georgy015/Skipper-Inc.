import * as THREE from 'three';

/** Procedural textures drawn once at start-up (no image files to ship). Browser only (uses canvas). */

function rng(seed: number): () => number {
  let s = seed >>> 0 || 1;
  return () => {
    s = (s * 1664525 + 1013904223) >>> 0;
    return s / 4294967296;
  };
}

function canvas(w: number, h: number): [HTMLCanvasElement, CanvasRenderingContext2D] {
  const c = document.createElement('canvas');
  c.width = w;
  c.height = h;
  return [c, c.getContext('2d')!];
}

function finish(c: HTMLCanvasElement, srgb: boolean, repeat = true): THREE.CanvasTexture {
  const t = new THREE.CanvasTexture(c);
  t.colorSpace = srgb ? THREE.SRGBColorSpace : THREE.NoColorSpace;
  if (repeat) t.wrapS = t.wrapT = THREE.RepeatWrapping;
  t.anisotropy = 8;
  t.needsUpdate = true;
  return t;
}

// tileable value noise on an integer lattice
function lattice(size: number, seed: number): (x: number, y: number) => number {
  const r = rng(seed);
  const g = new Float32Array(size * size);
  for (let i = 0; i < g.length; i++) g[i] = r();
  const at = (x: number, y: number) => g[((y % size) + size) % size * size + ((x % size) + size) % size];
  return (x, y) => {
    const ix = Math.floor(x);
    const iy = Math.floor(y);
    let fx = x - ix;
    let fy = y - iy;
    fx = fx * fx * (3 - 2 * fx);
    fy = fy * fy * (3 - 2 * fy);
    const a = at(ix, iy);
    const b = at(ix + 1, iy);
    const c = at(ix, iy + 1);
    const d = at(ix + 1, iy + 1);
    return a + (b - a) * fx + (c - a) * fy + (a - b - c + d) * fx * fy;
  };
}

/** Tileable grey noise: octaves at cell sizes cells, cells*2, ... */
function greyNoise(size: number, seed: number, baseCells: number, octaves: number, lo: number, hi: number): ImageData {
  const [, ctx] = canvas(size, size);
  const img = ctx.createImageData(size, size);
  const layers: ((x: number, y: number) => number)[] = [];
  for (let o = 0; o < octaves; o++) layers.push(lattice(baseCells * 2 ** o, seed + o * 13));
  for (let y = 0; y < size; y++) {
    for (let x = 0; x < size; x++) {
      let v = 0;
      let a = 0.5;
      let norm = 0;
      for (let o = 0; o < octaves; o++) {
        const cells = baseCells * 2 ** o;
        v += a * layers[o]((x / size) * cells, (y / size) * cells);
        norm += a;
        a *= 0.55;
      }
      v = lo + (hi - lo) * (v / norm);
      const b = Math.max(0, Math.min(255, Math.round(v * 255)));
      const k = (y * size + x) * 4;
      img.data[k] = img.data[k + 1] = img.data[k + 2] = b;
      img.data[k + 3] = 255;
    }
  }
  return img;
}

function fromImage(img: ImageData, srgb: boolean): THREE.CanvasTexture {
  const [c, ctx] = canvas(img.width, img.height);
  ctx.putImageData(img, 0, 0);
  return finish(c, srgb);
}

/** Fine grey detail multiplied into ground colours. */
export const detailMap = (): THREE.CanvasTexture => fromImage(greyNoise(256, 5, 8, 5, 0.62, 1.0), true);
/** Bump for ground and rock. */
export const detailBump = (): THREE.CanvasTexture => fromImage(greyNoise(256, 21, 12, 5, 0.0, 1.0), false);

export function woodPlankTexture(): THREE.CanvasTexture {
  const [c, ctx] = canvas(256, 64);
  const r = rng(7);
  ctx.fillStyle = '#b8966a';
  ctx.fillRect(0, 0, 256, 64);
  for (let i = 0; i < 90; i++) {
    const y = r() * 64;
    ctx.strokeStyle = `rgba(${40 + r() * 40},${28 + r() * 25},${14 + r() * 14},${0.08 + r() * 0.22})`;
    ctx.lineWidth = 0.6 + r() * 1.8;
    ctx.beginPath();
    ctx.moveTo(0, y);
    for (let x = 0; x <= 256; x += 32) ctx.lineTo(x, y + (r() - 0.5) * 2.5);
    ctx.stroke();
  }
  // weathering: pale bleached streaks and a few dark knots
  for (let i = 0; i < 24; i++) {
    ctx.fillStyle = `rgba(215,205,185,${0.03 + r() * 0.07})`;
    ctx.fillRect(r() * 256, r() * 64, 20 + r() * 80, 1 + r() * 3);
  }
  for (let i = 0; i < 3; i++) {
    const x = r() * 256;
    const y = 8 + r() * 48;
    const g = ctx.createRadialGradient(x, y, 0, x, y, 5);
    g.addColorStop(0, 'rgba(40,26,14,0.75)');
    g.addColorStop(1, 'rgba(40,26,14,0)');
    ctx.fillStyle = g;
    ctx.fillRect(x - 6, y - 6, 12, 12);
  }
  return finish(c, true);
}

/** Vertical wood grain with a green-brown marine band towards the bottom (v = 0). */
export function pileTexture(): THREE.CanvasTexture {
  const [c, ctx] = canvas(64, 256);
  const r = rng(11);
  ctx.fillStyle = '#8c7253';
  ctx.fillRect(0, 0, 64, 256);
  for (let i = 0; i < 70; i++) {
    const x = r() * 64;
    ctx.strokeStyle = `rgba(${20 + r() * 30},${14 + r() * 20},${8 + r() * 10},${0.15 + r() * 0.3})`;
    ctx.lineWidth = 0.7 + r() * 1.6;
    ctx.beginPath();
    ctx.moveTo(x, 0);
    for (let y = 0; y <= 256; y += 32) ctx.lineTo(x + (r() - 0.5) * 3, y);
    ctx.stroke();
  }
  const g = ctx.createLinearGradient(0, 256, 0, 0); // canvas y=256 is v=0 (bottom of the pile)
  g.addColorStop(0, 'rgba(30,48,26,0.85)');
  g.addColorStop(0.35, 'rgba(36,52,30,0.55)');
  g.addColorStop(0.55, 'rgba(50,60,40,0.0)');
  ctx.fillStyle = g;
  ctx.fillRect(0, 0, 64, 256);
  ctx.fillStyle = 'rgba(215,215,205,0.12)'; // barnacles / salt crust at the waterline
  for (let i = 0; i < 180; i++) ctx.fillRect(r() * 64, 120 + r() * 70, 1 + r() * 2, 1 + r() * 2);
  return finish(c, true);
}

export function barkTexture(): THREE.CanvasTexture {
  const [c, ctx] = canvas(128, 256);
  const r = rng(3);
  ctx.fillStyle = '#7b6a55';
  ctx.fillRect(0, 0, 128, 256);
  for (let i = 0; i < 160; i++) {
    const x = r() * 128;
    ctx.strokeStyle = `rgba(${40 + r() * 30},${32 + r() * 24},${24 + r() * 16},${0.12 + r() * 0.3})`;
    ctx.lineWidth = 0.8 + r() * 2;
    ctx.beginPath();
    ctx.moveTo(x, 0);
    for (let y = 0; y <= 256; y += 32) ctx.lineTo(x + (r() - 0.5) * 4, y);
    ctx.stroke();
  }
  // ring scars from old fronds
  for (let y = 6; y < 256; y += 14 + r() * 6) {
    ctx.strokeStyle = 'rgba(35,26,18,0.55)';
    ctx.lineWidth = 1.6;
    ctx.beginPath();
    ctx.moveTo(0, y);
    for (let x = 0; x <= 128; x += 16) ctx.lineTo(x, y + (r() - 0.5) * 2);
    ctx.stroke();
    ctx.strokeStyle = 'rgba(190,175,150,0.25)';
    ctx.lineWidth = 1;
    ctx.beginPath();
    ctx.moveTo(0, y + 2.5);
    ctx.lineTo(128, y + 2.5);
    ctx.stroke();
  }
  return finish(c, true);
}

export function plasterTexture(): THREE.CanvasTexture {
  const [c, ctx] = canvas(256, 256);
  const r = rng(17);
  ctx.fillStyle = '#e9e4d8';
  ctx.fillRect(0, 0, 256, 256);
  for (let i = 0; i < 1800; i++) {
    ctx.fillStyle = `rgba(${r() < 0.5 ? '120,110,95' : '255,255,250'},${0.015 + r() * 0.05})`;
    const s = 1 + r() * 5;
    ctx.fillRect(r() * 256, r() * 256, s, s);
  }
  // damp stains rising from the ground, and runs from the roof
  const g = ctx.createLinearGradient(0, 256, 0, 150);
  g.addColorStop(0, 'rgba(70,62,50,0.35)');
  g.addColorStop(1, 'rgba(70,62,50,0)');
  ctx.fillStyle = g;
  ctx.fillRect(0, 150, 256, 106);
  for (let i = 0; i < 14; i++) {
    const x = r() * 256;
    const g2 = ctx.createLinearGradient(0, 0, 0, 90);
    g2.addColorStop(0, 'rgba(60,55,45,0.22)');
    g2.addColorStop(1, 'rgba(60,55,45,0)');
    ctx.fillStyle = g2;
    ctx.fillRect(x, 0, 2 + r() * 5, 60 + r() * 60);
  }
  return finish(c, true);
}

export function corrugatedTexture(): THREE.CanvasTexture {
  const [c, ctx] = canvas(128, 128);
  const r = rng(29);
  ctx.fillStyle = '#9a9a98';
  ctx.fillRect(0, 0, 128, 128);
  for (let x = 0; x < 128; x += 8) {
    const g = ctx.createLinearGradient(x, 0, x + 8, 0);
    g.addColorStop(0, 'rgba(0,0,0,0.30)');
    g.addColorStop(0.5, 'rgba(255,255,255,0.22)');
    g.addColorStop(1, 'rgba(0,0,0,0.30)');
    ctx.fillStyle = g;
    ctx.fillRect(x, 0, 8, 128);
  }
  for (let i = 0; i < 160; i++) {
    ctx.fillStyle = `rgba(${110 + r() * 40},${55 + r() * 25},${30},${0.03 + r() * 0.1})`; // rust
    ctx.fillRect(r() * 128, r() * 128, 2 + r() * 8, 1 + r() * 14);
  }
  return finish(c, true);
}
export function corrugatedBump(): THREE.CanvasTexture {
  const [c, ctx] = canvas(128, 16);
  for (let x = 0; x < 128; x++) {
    const v = 0.5 + 0.5 * Math.sin((x / 8) * Math.PI * 2);
    ctx.fillStyle = `rgb(${Math.round(v * 255)},${Math.round(v * 255)},${Math.round(v * 255)})`;
    ctx.fillRect(x, 0, 1, 16);
  }
  return finish(c, false);
}

/** A feathery palm frond (alpha-cut): midrib plus fine drooping leaflets. */
export function frondTexture(): THREE.CanvasTexture {
  const W = 128;
  const H = 512;
  const [c, ctx] = canvas(W, H);
  const r = rng(41);
  ctx.clearRect(0, 0, W, H);
  const cx = W / 2;
  // leaflets (v along the frond: canvas y = H is the base, y = 0 the tip)
  const N = 70;
  for (let i = 0; i < N; i++) {
    const t = i / (N - 1); // 0 base .. 1 tip
    const y = H - 14 - t * (H - 24);
    const span = (W * 0.47) * Math.pow(Math.sin(Math.PI * Math.min(1, 0.12 + 0.88 * t)), 0.55) * (0.25 + 0.75 * Math.min(1, t * 4));
    for (const side of [-1, 1]) {
      const len = span * (0.85 + r() * 0.25);
      const sweep = 8 + (1 - t) * 14; // leaflets angle towards the tip
      const g = 90 + r() * 55;
      ctx.strokeStyle = `rgb(${38 + r() * 18},${g},${28 + r() * 14})`;
      ctx.lineWidth = 3.6 - t * 1.6;
      ctx.lineCap = 'round';
      ctx.beginPath();
      ctx.moveTo(cx, y);
      ctx.quadraticCurveTo(cx + side * len * 0.55, y - sweep * 0.2, cx + side * len, y - sweep);
      ctx.stroke();
    }
  }
  ctx.strokeStyle = '#4d6b2c'; // midrib
  ctx.lineWidth = 3.2;
  ctx.beginPath();
  ctx.moveTo(cx, H);
  ctx.lineTo(cx, 4);
  ctx.stroke();
  return finish(c, true, false);
}

/** A card of overlapping broad leaves for scrub and bushes. */
export function leafTexture(): THREE.CanvasTexture {
  const [c, ctx] = canvas(128, 128);
  const r = rng(53);
  ctx.clearRect(0, 0, 128, 128);
  for (let i = 0; i < 46; i++) {
    const x = 10 + r() * 108;
    const y = 10 + r() * 108;
    const a = r() * Math.PI;
    const l = 11 + r() * 12;
    const w = 4.5 + r() * 4;
    ctx.save();
    ctx.translate(x, y);
    ctx.rotate(a);
    const g = 70 + r() * 70;
    ctx.fillStyle = `rgb(${28 + r() * 40},${g},${24 + r() * 20})`;
    ctx.beginPath();
    ctx.ellipse(0, 0, l, w, 0, 0, Math.PI * 2);
    ctx.fill();
    ctx.strokeStyle = 'rgba(20,40,14,0.55)';
    ctx.lineWidth = 0.8;
    ctx.beginPath();
    ctx.moveTo(-l, 0);
    ctx.lineTo(l, 0);
    ctx.stroke();
    ctx.restore();
  }
  return finish(c, true, false);
}

export function grassTexture(): THREE.CanvasTexture {
  const [c, ctx] = canvas(64, 64);
  const r = rng(61);
  ctx.clearRect(0, 0, 64, 64);
  for (let i = 0; i < 26; i++) {
    const x = 6 + r() * 52;
    const h = 28 + r() * 32;
    const bend = (r() - 0.5) * 22;
    ctx.strokeStyle = `rgb(${70 + r() * 50},${100 + r() * 60},${34 + r() * 26})`;
    ctx.lineWidth = 1.6 + r() * 1.4;
    ctx.lineCap = 'round';
    ctx.beginPath();
    ctx.moveTo(x, 64);
    ctx.quadraticCurveTo(x + bend * 0.3, 64 - h * 0.6, x + bend, 64 - h);
    ctx.stroke();
  }
  return finish(c, true, false);
}
