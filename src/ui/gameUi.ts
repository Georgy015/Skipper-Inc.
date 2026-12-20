import * as THREE from 'three';
import { DOCK_MAX_SPEED, type Game } from '../game/game';
import { BOATS } from '../data/boats';
import { FUEL_PRICE, PLACES, missionDistance, nextUnlock, rankFor, UNLOCKS } from '../game/missions';

const $ = (id: string) => document.getElementById(id)!;
const money = (n: number) => '$' + Math.round(n).toLocaleString('en-US');

/** DOM side of the game loop: stats, objective, floating marker, job board, result card and toasts. */
export class GameUi {
  private readonly tmp = new THREE.Vector3();
  private last = '';

  constructor(private readonly game: Game) {
    // static tick marks on the reputation bar (boat unlocks)
    const bar = $('repbar');
    for (const u of UNLOCKS) {
      const t = document.createElement('span');
      t.className = 'tick';
      t.style.left = u.rep + '%';
      t.title = `${u.name} unlocks at ${u.rep} reputation`;
      bar.appendChild(t);
    }
    this.rebuild();
  }

  toast(msg: string, kind: 'info' | 'good' | 'bad' = 'info'): void {
    const el = document.createElement('div');
    el.className = 'toast ' + kind;
    el.textContent = msg;
    $('toasts').appendChild(el);
    setTimeout(() => el.remove(), 4600);
    while ($('toasts').children.length > 3) $('toasts').firstElementChild!.remove();
  }

  /** Phase or inventory changed: rebuild the modal cards. */
  rebuild(): void {
    const g = this.game;
    const board = $('board');
    const resultM = $('resultm');
    board.classList.toggle('show', g.phase === 'dock');
    resultM.classList.toggle('show', g.phase === 'result');
    if (g.phase === 'dock') this.buildBoard();
    if (g.phase === 'result') this.buildResult();
  }

  private buildBoard(): void {
    const g = this.game;
    const here = PLACES[g.port];
    const home = g.port === 'georgetown';
    const list = [...(g.offer ? [g.offer] : []), ...g.jobsHere()];
    const rows = list.map((m) => {
      const locked = !g.isUnlocked(m);
      const dist = Math.round(missionDistance(m));
      const fuelNeed = g.fuelEstimate(m);
      const warn = !locked && g.fuel < fuelNeed ? ` &middot; <span style="color:#c0262d">needs about ${fuelNeed} L, you have ${g.fuel.toFixed(0)}</span>` : '';
      const done = g.save.done[m.id] ? ` &middot; done ${g.save.done[m.id]}&times;` : '';
      if (m.rescue) {
        return `<button class="job rescue" data-job="${m.id}">
        <span class="jt">&#128680; ${m.title}</span>
        <span class="jp">${money(m.basePay)}<small>+${m.rep} rep</small></span>
        <span class="jd">${m.blurb}</span>
        <span class="jm">Reach them within ${m.rescue.limitSec} s &middot; ${dist} m round trip &middot; pays 30% extra &middot; miss it and you lose ${m.rescue.failRep} reputation${warn}</span>
      </button>`;
      }
      if (m.hazard && !locked) {
        return `<button class="job hazard" data-job="${m.id}">
        <span class="jt">&#9888; ${m.title}</span>
        <span class="jp">${money(m.basePay)}<small>+${m.rep} rep</small></span>
        <span class="jd">${m.blurb}</span>
        <span class="jm">Dangerous cargo: stay under ${m.hazard.maxKnots} kn and keep condition above ${m.hazard.minCondition}%, or the job is aborted (&minus;8 rep) &middot; pays 30% extra &middot; ${dist} m out${warn}</span>
      </button>`;
      }
      return `<button class="job${locked ? ' locked' : ''}" data-job="${m.id}" ${locked ? 'disabled' : ''}>
        <span class="jt">${locked ? '&#128274; ' : ''}${m.title}</span>
        <span class="jp">${money(m.basePay)}<small>+${m.rep} rep</small></span>
        <span class="jd">${locked ? `Needs reputation ${m.repRequired}` : m.blurb}</span>
        <span class="jm">${dist} m out &middot; ${m.load}${done}${warn}</span>
      </button>`;
    }).join('');
    const fleet = !home ? '' : BOATS.map((b) => {
      const owned = g.ownsBoat(b.id);
      const current = g.save.boat === b.id;
      const canBuy = !owned && g.rep >= b.reputationRequired;
      const state = current
        ? '<span class="jp" style="font-size:16px">In use</span>'
        : owned
          ? '<span class="jp" style="font-size:16px">Take out</span>'
          : canBuy
            ? `<span class="jp">${money(b.price)}<small>buy</small></span>`
            : `<span class="jp" style="font-size:15px;color:#c0262d">&#128274;<small>reputation ${b.reputationRequired}</small></span>`;
      const disabled = current || (!owned && !canBuy) || (!owned && g.money < b.price);
      const note = !owned && canBuy && g.money < b.price ? ` &middot; <span style="color:#c0262d">you need ${money(b.price - g.money)} more</span>` : '';
      return `<button class="job${disabled && !current ? ' locked' : ''}" data-boat="${b.id}" ${disabled ? 'disabled' : ''} style="${current ? 'background:#fff3e0' : ''}">
        <span class="jt">${b.name}</span>
        ${state}
        <span class="jd">${b.lengthM.toFixed(1)} m &middot; tank ${b.fuelTankL} L &middot; up to ${b.passengers} passengers</span>
        <span class="jm">${current ? 'Your boat right now' : owned ? 'You own this boat' : 'Longer, faster, thirstier'}${note}</span>
      </button>`;
    }).join('');
    const cost = g.refuelCost();
    const full = cost <= 0;
    const nu = nextUnlock(g.rep);
    $('boardcard').innerHTML = `
      <h1>${here.name}${home ? ' Harbour' : ''}</h1>
      <h2>${rankFor(g.rep)} &middot; ${money(g.money)} &middot; Fuel ${g.fuel.toFixed(1)} / ${g.tank} L${nu ? ` &middot; next boat: ${nu.name} at ${nu.rep} rep` : ''}</h2>
      <div class="rowflex" style="margin-top:0">
        <button class="btn alt" id="refuelbtn" ${full ? 'disabled' : ''}>${full ? 'Tank full' : `Refuel ${money(cost)}`}</button>
        <button class="btn" id="castoff2">Cast off, no job</button>
        <span class="sub">Fuel $${FUEL_PRICE.toFixed(2)}/L. Pick a job and head for the marker, or just sail around (Esc).</span>
      </div>
      ${home ? `<h2 style="margin-top:12px">Your boats</h2><div class="jobs">${fleet}</div>` : ''}
      <h2 style="margin-top:12px">${home ? 'Jobs' : `Jobs at ${here.name}`}</h2>
      <div class="jobs">${rows || '<span class="sub">Nothing to haul right now. Take a spin and come back in a couple of minutes: new jobs come in all the time.</span>'}</div>
      <div class="rowflex"><button class="linkbtn" id="newgame">Start a new game (erase progress)</button><button class="btn alt" id="castoff">Cast off, no job</button></div>`;
    $('boardcard').querySelectorAll<HTMLButtonElement>('[data-job]').forEach((b) => b.addEventListener('click', () => g.accept(b.dataset.job!)));
    $('boardcard').querySelectorAll<HTMLButtonElement>('[data-boat]').forEach((b) =>
      b.addEventListener('click', () => {
        const spec = BOATS.find((x) => x.id === b.dataset.boat)!;
        if (g.ownsBoat(spec.id)) g.useBoat(spec);
        else g.buyBoat(spec);
      }),
    );
    $('refuelbtn').addEventListener('click', () => g.refuel());
    $('castoff').addEventListener('click', () => g.castOff());
    $('castoff2').addEventListener('click', () => g.castOff());
    $('newgame').addEventListener('click', () => {
      if (confirm('Erase all progress and start over?')) g.resetProgress();
    });
  }

  private buildResult(): void {
    const g = this.game;
    const r = g.result;
    if (!r) return;
    const lines = r.lines.map((l) => `<li>${l}</li>`).join('');
    const sign = r.pay >= 0 ? 'pos' : 'neg';
    $('resultcard').innerHTML = `
      <h1>${r.title}</h1>
      <div class="big ${sign}">${r.pay >= 0 ? '+' : '-'}${money(Math.abs(r.pay))}</div>
      <ul class="rlines">${lines}</ul>
      <h2>Balance ${money(g.money)} &middot; Reputation ${g.rep.toFixed(0)} (${rankFor(g.rep)})</h2>
      <div class="rowflex"><span class="sub">${r.towed ? 'You are back at Georgetown.' : 'Head back to Georgetown for the next job.'}</span><button class="btn" id="contbtn">Continue</button></div>`;
    $('contbtn').addEventListener('click', () => g.continueFromResult());
  }

  /** Per-frame: numbers, bars, arrow and the floating marker. */
  update(camera: THREE.PerspectiveCamera, boatSpeed: number): void {
    const g = this.game;
    $('money').textContent = money(g.money);
    $('rank').textContent = rankFor(g.rep);
    $('repv').textContent = g.rep.toFixed(0);
    $('repfill').style.width = Math.min(100, g.rep) + '%';
    const nu = nextUnlock(g.rep);
    $('nextunlock').textContent = nu ? `Next boat: ${nu.name} at ${nu.rep}` : 'All boats unlocked';
    const fuelPct = (g.fuel / g.tank) * 100;
    $('fuelv').textContent = g.fuel.toFixed(1) + ' L';
    $('fuelfill').style.width = fuelPct + '%';
    $('fuelbar').classList.toggle('low', fuelPct < 20);

    // objective panel
    const obj = $('objective');
    const sailing = g.phase === 'sailing' && !!g.mission;
    const free = g.phase === 'free';
    obj.classList.toggle('show', sailing || free);
    if (sailing || free) {
      const m = g.mission;
      const pickup = sailing && !!m!.rescue && g.stage === 'pickup';
      obj.classList.toggle('rescue', pickup);
      $('objttl').textContent = sailing ? m!.title : 'Free sailing';
      $('objdist').textContent = g.distance >= 1000 ? (g.distance / 1000).toFixed(2) + ' km' : Math.round(g.distance) + ' m';
      // arrow: bearing relative to the boat's heading is applied by the caller through `arrowDeg`
      $('arrow').style.transform = `rotate(${this.arrowDeg.toFixed(0)}deg)`;
      const cond = Math.round(g.condition);
      $('condlbl').textContent = m ? m.conditionLabel : '';
      $('condv').textContent = cond + '%';
      const cf = $('condfill');
      cf.style.width = cond + '%';
      cf.className = cond < 35 ? 'warn' : '';
      (cf as HTMLElement).style.background = cond < 35 ? '' : cond < 65 ? '#ff6b2c' : '';
      ($('condlbl').parentElement!.parentElement as HTMLElement).style.display = sailing && !pickup ? '' : 'none';
      const hz = sailing && m!.hazard ? m!.hazard : undefined;
      $('condtick').style.display = hz ? '' : 'none';
      if (hz) $('condtick').style.left = hz.minCondition + '%';
      const kn = boatSpeed / 0.5144;
      $('unloadlbl').textContent = pickup ? 'Taking them aboard...' : 'Unloading...';
      const un = $('unloadrow');
      const show = sailing && g.unload > 0.05;
      un.style.display = show ? '' : 'none';
      if (show && m) $('unloadfill').style.width = Math.min(100, (g.unload / (pickup ? m.rescue!.pickupSec : m.unloadSec)) * 100) + '%';
      const slow = boatSpeed < DOCK_MAX_SPEED;
      $('objhint').textContent = g.dead
        ? 'Out of fuel! A tow boat is on its way...'
        : hz && kn > hz.maxKnots
          ? `OVER ${hz.maxKnots} KN: slow down now! (${kn.toFixed(0)} kn)`
        : hz && !g.inZone
          ? `Dangerous cargo: stay under ${hz.maxKnots} kn, keep above ${hz.minCondition}%`
        : pickup
          ? g.inZone ? 'Slow down and hold still to take them aboard' : `Hurry! ${Math.max(0, Math.ceil(g.rescueLeft))} s left to reach them`
        : sailing
          ? g.inZone ? (slow ? 'Hold still while unloading...' : 'Slow down and hold still at the buoys') : `Head for ${PLACES[m!.to].name}`
          : g.inZone ? 'Slow down to moor' : 'Slow down inside a harbour\'s buoys to open its job board (map: M)';
    }

    // floating label over the marker
    const mk = $('marker');
    const t = g.target.dock;
    this.tmp.set(t.x, 14, t.z).project(camera);
    const onScreen = this.tmp.z < 1 && Math.abs(this.tmp.x) < 1.05 && Math.abs(this.tmp.y) < 1.05 && (sailing || free);
    if (onScreen) {
      const txt = `${g.target.name} <b>${g.distance >= 1000 ? (g.distance / 1000).toFixed(1) + ' km' : Math.round(g.distance) + ' m'}</b>`;
      if (txt !== this.last) $('markertag').innerHTML = txt;
      this.last = txt;
      mk.style.display = 'block';
      mk.style.left = ((this.tmp.x * 0.5 + 0.5) * innerWidth).toFixed(0) + 'px';
      mk.style.top = ((-this.tmp.y * 0.5 + 0.5) * innerHeight).toFixed(0) + 'px';
    } else mk.style.display = 'none';
  }

  /** Arrow rotation in degrees (set by the caller from the boat's heading). */
  arrowDeg = 0;
}
