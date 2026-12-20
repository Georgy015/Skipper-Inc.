import GUI from 'lil-gui';
import { DEFAULTS, P, type Params } from '../params';
import { PRESETS, type SeaState, type Weather } from '../game/weather';

export interface DebugHooks {
  onSea: () => void;
  onReset: () => void;
  /** Testing shortcut: enough reputation and money to try every boat. */
  onTestFunds: () => void;
  onTestRescue: () => void;
  onTestTraffic: (on: boolean) => void;
  onTestBoatAhead: () => void;
  /** Testing: show every job on the boards instead of a few. */
  onTestShowAll: (on: boolean) => void;
  onVisuals: () => void;
}

export function createDebug(h: DebugHooks, weather: Weather): GUI {
  const gui = new GUI({ title: 'Boat feel tuning  (H)' });
  const num = (f: GUI, key: keyof Params, min: number, max: number, step: number, name?: string, cb?: () => void) => {
    const c = f.add(P, key, min, max, step).name(name ?? key);
    if (cb) c.onChange(cb);
  };

  const sea = gui.addFolder('Sea & weather');
  const presetState = { preset: 'Auto (changing weather)' };
  sea.add(presetState, 'preset', ['Auto (changing weather)', ...Object.keys(PRESETS)]).name('Weather').onChange((k: string) => {
    if (k.startsWith('Auto')) weather.setAuto();
    else weather.setManual(k as SeaState);
    h.onSea();
    sea.controllersRecursive().forEach((c) => c.updateDisplay());
  });
  num(sea, 'waveScale', 0, 3.4, 0.01, 'Wave size (m)', h.onSea);
  num(sea, 'choppiness', 0, 1, 0.01, 'Choppiness', h.onSea);
  num(sea, 'windDir', -180, 180, 1, 'Wave dir (°)', h.onSea);
  num(sea, 'windSpeed', 0, 30, 0.5, 'Wind (m/s)');
  num(sea, 'waveSpeed', 0, 3, 0.05, 'Sea speed ×');
  num(sea, 'cloudCover', 0, 1, 0.01, 'Cloud cover', h.onSea);
  num(sea, 'waveSlope', 0, 1.5, 0.05, 'Wave wallow');

  const vis = gui.addFolder('Look').close();
  num(vis, 'exposure', 0.3, 2, 0.01, 'Exposure', h.onVisuals);
  num(vis, 'bloom', 0, 1.5, 0.01, 'Bloom', h.onVisuals);

  const stab = gui.addFolder('Stability').close();
  num(stab, 'rollSoftDeg', 8, 40, 1, 'Roll: stiffens (°)');
  num(stab, 'rollHardDeg', 15, 60, 1, 'Roll: hard stop (°)');
  num(stab, 'pitchSoftDeg', 8, 40, 1, 'Pitch: stiffens (°)');
  num(stab, 'pitchHardDeg', 15, 60, 1, 'Pitch: hard stop (°)');
  num(stab, 'rightingK', 0, 600000, 5000, 'Righting strength');

  const eng = gui.addFolder('Engine & helm').close();
  num(eng, 'enginePower', 1000, 12000, 50, 'Thrust (N)');
  num(eng, 'maxSteerDeg', 5, 45, 1, 'Max steer (°)');
  num(eng, 'throttleRate', 0.2, 3, 0.05, 'Lever speed');
  num(eng, 'throttleReturn', 0.05, 2, 0.05, 'Lever ease-off');
  num(eng, 'steerRate', 0.5, 6, 0.1, 'Wheel speed');
  num(eng, 'steerReturn', 0.5, 6, 0.1, 'Wheel centring');
  num(eng, 'rudderGain', 0, 80, 0.5, 'Rudder force');
  num(eng, 'yawDamp', 500, 20000, 100, 'Yaw damping');
  num(eng, 'heel', 0, 3000, 25, 'Banking');

  const hull = gui.addFolder('Hull & water').close();
  num(hull, 'mass', 800, 4000, 10, 'Mass (kg)');
  num(hull, 'buoyK', 2000, 14000, 50, 'Buoyancy stiffness');
  num(hull, 'buoyDamp', 100, 4000, 25, 'Buoyancy damping');
  num(hull, 'inertiaRoll', 600, 8000, 50, 'Roll inertia');
  num(hull, 'inertiaPitch', 1500, 20000, 100, 'Pitch inertia');
  num(hull, 'inertiaYaw', 1500, 20000, 100, 'Yaw inertia');
  num(hull, 'angDamp', 0, 2000, 10, 'Roll/pitch damping');
  num(hull, 'dragLin', 0, 600, 5, 'Drag (linear)');
  num(hull, 'dragQuad', 0, 80, 0.5, 'Drag (quadratic)');
  num(hull, 'hullSpeed', 1.5, 6, 0.1, 'Hump speed (m/s)');
  num(hull, 'humpGain', 0, 3, 0.05, 'Hump resistance');
  num(hull, 'planeStart', 2, 10, 0.1, 'Plane start (m/s)');
  num(hull, 'planeFull', 4, 16, 0.1, 'Plane full (m/s)');
  num(hull, 'planeDragCut', 0, 0.9, 0.01, 'Plane drag cut');
  num(hull, 'planeLift', 0, 0.9, 0.01, 'Plane lift');
  num(hull, 'trimHump', 0, 1, 0.01, 'Hump trim');
  num(hull, 'latDragLin', 0, 8000, 50, 'Keel grip (lin)');
  num(hull, 'latDragQuad', 0, 8000, 50, 'Keel grip (quad)');
  num(hull, 'windage', 0, 6, 0.05, 'Windage');

  const cam = gui.addFolder('Camera').close();
  num(cam, 'camDist', 5, 30, 0.5, 'Distance');
  num(cam, 'camHeight', 1, 14, 0.25, 'Height');
  num(cam, 'camLag', 0.5, 10, 0.1, 'Follow speed');
  num(cam, 'fovBase', 40, 90, 1, 'FOV');
  num(cam, 'fovSpeed', 0, 1.5, 0.01, 'FOV per m/s');

  const tools = {
    reset: () => h.onReset(),
    defaults: () => { Object.assign(P, DEFAULTS); h.onSea(); gui.controllersRecursive().forEach((c) => c.updateDisplay()); },
    copy: () => void navigator.clipboard?.writeText(JSON.stringify(P, null, 2)),
  };
  gui.add(tools, 'reset').name('Reset boat (R)');
  gui.add({ funds: () => h.onTestFunds() }, 'funds').name('Testing: rep 30 + $5000');
  gui.add({ all: false }, 'all').name('Testing: show all jobs').onChange((v: boolean) => h.onTestShowAll(v));
  gui.add({ t: true }, 't').name('Sea traffic').onChange((v: boolean) => h.onTestTraffic(v));
  gui.add({ ahead: () => h.onTestBoatAhead() }, 'ahead').name('Testing: boat crossing ahead');
  gui.add({ rescue: () => h.onTestRescue() }, 'rescue').name('Testing: trigger a rescue call');
  gui.add(tools, 'defaults').name('Restore defaults');
  gui.add(tools, 'copy').name('Copy params as JSON');
  return gui;
}
