import { BED_BOX, groundHeight } from '../game/terrain';
import { MISSIONS, PLACES, missionOrigin, type Place } from '../game/missions';
import type { Game } from '../game/game';

const $ = (id: string) => document.getElementById(id)!;

/** Full-screen chart of the islands: ports, dive sites, the boat and the current destination. */
export class MapView {
  open = false;
  private readonly modal = $('mapm');
  private readonly canvas = $('mapcanvas') as HTMLCanvasElement;
  private readonly ctx = this.canvas.getContext('2d')!;
  private chart?: HTMLCanvasElement;
  private readonly w = BED_BOX.x1 - BED_BOX.x0;
  private readonly h = BED_BOX.z1 - BED_BOX.z0;
  private sc = 1;
  private readonly hits: { p: Place; x: number; y: number }[] = [];

  constructor(private readonly game: Game) {
    $('mapbtn').addEventListener('click', () => this.toggle());
    $('mapclose').addEventListener('click', () => this.toggle(false));
    this.modal.addEventListener('click', (e) => {
      if (e.target === this.modal) this.toggle(false);
    });
  }

  toggle(force?: boolean): void {
    this.open = force ?? !this.open;
    this.modal.classList.toggle('show', this.open);
    if (this.open) {
      this.chart = this.chart ?? this.bake();
      this.fit();
    }
  }

  /** Shaded sea-floor chart, baked once. */
  private bake(): HTMLCanvasElement {
    const step = 6;
    const cw = Math.round(this.w / step);
    const ch = Math.round(this.h / step);
    const c = document.createElement('canvas');
    c.width = cw;
    c.height = ch;
    const cx = c.getContext('2d')!;
    const img = cx.createImageData(cw, ch);
    for (let j = 0; j < ch; j++) {
      for (let i = 0; i < cw; i++) {
        const g = groundHeight(BED_BOX.x0 + i * step, BED_BOX.z0 + j * step);
        let col: [number, number, number];
        if (g > 3.5) col = [112, 140, 88];
        else if (g > 0.3) col = [222, 204, 150];
        else if (g > -0.8) col = [196, 240, 226];
        else if (g > -2.5) col = [112, 214, 220];
        else if (g > -8) col = [38, 150, 205];
        else col = [18, 74, 150];
        const k = (j * cw + i) * 4;
        img.data[k] = col[0];
        img.data[k + 1] = col[1];
        img.data[k + 2] = col[2];
        img.data[k + 3] = 255;
      }
    }
    cx.putImageData(img, 0, 0);
    return c;
  }

  private fit(): void {
    const maxW = Math.min(innerWidth - 40, 1100);
    const maxH = innerHeight - 210;
    const k = Math.min(maxW / this.w, maxH / this.h);
    const dpr = Math.min(2, devicePixelRatio || 1);
    this.canvas.style.width = Math.round(this.w * k) + 'px';
    this.canvas.style.height = Math.round(this.h * k) + 'px';
    this.canvas.width = Math.round(this.w * k * dpr);
    this.canvas.height = Math.round(this.h * k * dpr);
    this.sc = k * dpr;
  }

  private toPx(x: number, z: number): [number, number] {
    return [(x - BED_BOX.x0) * this.sc, (z - BED_BOX.z0) * this.sc];
  }

  /** Redraw (only while the map is open). `heading` in radians, 0 = north, clockwise. */
  update(x: number, z: number, heading: number): void {
    if (!this.open || !this.chart) return;
    const c = this.ctx;
    c.imageSmoothingEnabled = true;
    c.drawImage(this.chart, 0, 0, this.canvas.width, this.canvas.height);
    const f = Math.max(11, Math.round(this.canvas.width / 70));
    c.font = `800 ${f}px Nunito, system-ui, sans-serif`;
    c.textBaseline = 'middle';

    // grid lines every 500 m
    c.strokeStyle = 'rgba(255,255,255,0.18)';
    c.lineWidth = 1;
    c.beginPath();
    for (let gx = Math.ceil(BED_BOX.x0 / 500) * 500; gx < BED_BOX.x1; gx += 500) {
      const [a] = this.toPx(gx, 0);
      c.moveTo(a, 0);
      c.lineTo(a, this.canvas.height);
    }
    for (let gz = Math.ceil(BED_BOX.z0 / 500) * 500; gz < BED_BOX.z1; gz += 500) {
      const [, b] = this.toPx(0, gz);
      c.moveTo(0, b);
      c.lineTo(this.canvas.width, b);
    }
    c.stroke();

    // route from the boat to the target
    const g = this.game;
    const target = g.phase === 'sailing' && g.mission ? g.target : undefined;
    if (target) {
      const [bx, by] = this.toPx(x, z);
      const [tx, ty] = this.toPx(target.dock.x, target.dock.z);
      c.setLineDash([f * 0.7, f * 0.5]);
      c.strokeStyle = '#ff6b2c';
      c.lineWidth = Math.max(2, f * 0.22);
      c.beginPath();
      c.moveTo(bx, by);
      c.lineTo(tx, ty);
      c.stroke();
      c.setLineDash([]);
    }

    // places
    this.hits.length = 0;
    for (const p of Object.values(PLACES)) {
      const [ px, py ] = this.toPx(p.dock.x, p.dock.z);
      const isTarget = target?.id === p.id;
      const r = (p.kind === 'home' ? 0.55 : p.kind === 'port' ? 0.42 : 0.32) * f;
      c.lineWidth = Math.max(2, f * 0.2);
      c.strokeStyle = '#0b2a6b';
      c.fillStyle = p.kind === 'home' ? '#ffc42e' : p.kind === 'port' ? '#ff6b2c' : p.kind === 'rig' ? '#9aa6b2' : '#ffffff';
      c.beginPath();
      if (p.kind === 'site' || p.kind === 'rig') {
        c.moveTo(px, py - r * 1.2);
        c.lineTo(px + r * 1.2, py);
        c.lineTo(px, py + r * 1.2);
        c.lineTo(px - r * 1.2, py);
        c.closePath();
      } else c.arc(px, py, r, 0, Math.PI * 2);
      c.fill();
      c.stroke();
      if (isTarget) {
        c.strokeStyle = '#ff6b2c';
        c.lineWidth = Math.max(2, f * 0.22);
        c.beginPath();
        c.arc(px, py, r * 2.1 + ((performance.now() / 60) % 6), 0, Math.PI * 2);
        c.stroke();
      }
      const jobs = MISSIONS.filter((m) => missionOrigin(m) === p.id);
      const label = p.name + (p.kind === 'home' ? ' (home)' : p.kind === 'port' ? ` \u00b7 ${jobs.length} job${jobs.length === 1 ? '' : 's'}` : '');
      const tw = c.measureText(label).width;
      const lx = Math.min(this.canvas.width - tw - f * 1.2, Math.max(f * 0.4, px - tw / 2));
      const ly = py - r - f * 1.2;
      c.fillStyle = 'rgba(11,42,107,0.88)';
      c.beginPath();
      c.roundRect(lx - f * 0.5, ly - f * 0.7, tw + f, f * 1.4, f * 0.5);
      c.fill();
      c.fillStyle = '#fff';
      c.fillText(label, lx, ly);
      this.hits.push({ p, x: px, y: py });
    }

    // rescue: the survivors' position (a boat in trouble pulses red), also for a call still on the board
    const call = g.phase === 'sailing' && g.mission?.rescue && g.stage === 'pickup' ? g.mission : g.phase === 'dock' ? g.offer : undefined;
    if (call?.rescue) {
      const [rx, ry] = this.toPx(call.rescue.spot.dock.x, call.rescue.spot.dock.z);
      const k = (performance.now() / 500) % 2;
      const r0 = f * 0.5;
      c.fillStyle = `rgba(214,40,40,${(0.35 * (2 - k) / 2).toFixed(2)})`;
      c.beginPath();
      c.arc(rx, ry, r0 * (1.6 + k * 1.6), 0, Math.PI * 2);
      c.fill();
      c.fillStyle = '#d62828';
      c.strokeStyle = '#ffffff';
      c.lineWidth = Math.max(2, f * 0.2);
      c.beginPath();
      c.arc(rx, ry, r0 * 1.15, 0, Math.PI * 2);
      c.fill();
      c.stroke();
      c.fillStyle = '#fff';
      c.textAlign = 'center';
      c.fillText('!', rx, ry + 1);
      c.textAlign = 'start';
      const label = call.rescue.boat ? 'Boat in trouble' : 'Rescue';
      const tw = c.measureText(label).width;
      c.fillStyle = 'rgba(214,40,40,0.92)';
      c.beginPath();
      c.roundRect(rx - tw / 2 - f * 0.5, ry - r0 * 2.4 - f * 0.7, tw + f, f * 1.4, f * 0.5);
      c.fill();
      c.fillStyle = '#fff';
      c.fillText(label, rx - tw / 2, ry - r0 * 2.4);
    }

    // compass rose, north up
    c.fillStyle = 'rgba(11,42,107,0.88)';
    c.beginPath();
    c.roundRect(f * 0.6, f * 0.6, f * 2.2, f * 2.2, f * 0.5);
    c.fill();
    c.fillStyle = '#fff';
    c.textAlign = 'center';
    c.fillText('N', f * 1.7, f * 1.1);
    c.strokeStyle = '#ffc42e';
    c.lineWidth = Math.max(2, f * 0.2);
    c.beginPath();
    c.moveTo(f * 1.7, f * 2.5);
    c.lineTo(f * 1.7, f * 1.6);
    c.stroke();
    c.textAlign = 'start';

    // the boat: an arrow pointing along its heading
    const [bx, by] = this.toPx(x, z);
    c.save();
    c.translate(bx, by);
    c.rotate(heading);
    const q = f * 0.9;
    c.fillStyle = '#ffffff';
    c.strokeStyle = '#d62828';
    c.lineWidth = Math.max(2.5, f * 0.28);
    c.lineJoin = 'round';
    c.beginPath();
    c.moveTo(0, -q * 1.3);
    c.lineTo(q * 0.75, q);
    c.lineTo(0, q * 0.5);
    c.lineTo(-q * 0.75, q);
    c.closePath();
    c.fill();
    c.stroke();
    c.restore();
    const pulse = 1 + ((performance.now() / 900) % 1);
    c.strokeStyle = `rgba(214,40,40,${(2 - pulse).toFixed(2)})`;
    c.lineWidth = 2;
    c.beginPath();
    c.arc(bx, by, q * 1.4 * pulse, 0, Math.PI * 2);
    c.stroke();
    const tag = 'You';
    c.fillStyle = '#d62828';
    c.fillText(tag, bx + q * 1.2, by - q * 1.2);
  }
}
