import { MS_TO_KN } from '../params';
import type { BoatPhysics } from '../boat/physics';

const $ = (id: string) => document.getElementById(id)!;

export class Hud {
  private el = {
    kn: $('kn'), hdg: $('hdg'), pitch: $('pitch'), roll: $('roll'), waveh: $('waveh'), mode: $('mode'),
    comfort: $('comfort'), comfortv: $('comfortv'), thfill: $('thfill'), thzero: $('thzero'), wheel: $('wheelg'),
  };
  private last = '';

  update(b: BoatPhysics, waveHeight: number): void {
    const e = this.el;
    e.kn.textContent = String(Math.round(Math.max(0, b.forwardSpeed) * MS_TO_KN));
    e.hdg.textContent = String(Math.round((b.heading * 180) / Math.PI) % 360).padStart(3, '0') + '°';
    e.pitch.textContent = ((b.pitch * 180) / Math.PI).toFixed(1) + '°';
    e.roll.textContent = ((b.roll * 180) / Math.PI).toFixed(1) + '°';
    e.waveh.textContent = waveHeight.toFixed(1) + ' m';
    e.mode.textContent = b.planing > 0.6 ? 'Planing' : b.forwardSpeed > 1 ? 'Displacement' : 'Idle';

    const c = Math.round(b.comfort);
    e.comfort.style.width = c + '%';
    (e.comfort as HTMLElement).style.background = c > 66 ? '#ffc42e' : c > 33 ? '#ff6b2c' : '#d62828';
    e.comfortv.textContent = String(c);

    // throttle lever: range -0.5..1, zero line at 1/3 from the bottom
    const zero = (0.5 / 1.5) * 100;
    const top = (b.throttle >= 0 ? zero + b.throttle * (100 - zero) : zero + b.throttle * zero);
    const f = e.thfill as HTMLElement;
    if (b.throttle >= 0) { f.style.bottom = zero + '%'; f.style.height = top - zero + '%'; }
    else { f.style.bottom = top + '%'; f.style.height = zero - top + '%'; }
    (e.thzero as HTMLElement).style.bottom = zero + '%';
    const wheel = `rotate(${(b.steer * 270).toFixed(1)}deg)`;
    if (wheel !== this.last) (e.wheel as unknown as HTMLElement).style.transform = wheel;
    this.last = wheel;
  }
}
