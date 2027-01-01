import '@fontsource-variable/sora';
import './style.css';
import { Sound } from './audio/sound.ts';
import { FORMATIONS, design, type FormationId } from './formations/index.ts';
import { readable } from './formations/font.ts';
import { Pilot } from './fpv/pilot.ts';
import { Race, loadBest, saveBest } from './fpv/race.ts';
import { Stage } from './render/stage.ts';
import { G } from './swarm/dynamics.ts';
import { STEP, Swarm } from './swarm/swarm.ts';
import { el, put, toast } from './ui/dom.ts';
import { formationButtons, showRace, showSplit, showTelemetry } from './ui/hud.ts';
import { Input } from './ui/input.ts';

const CYCLE = 8;
const FLEETS = [128, 256, 512];

function start(): void {
  const canvas = el<HTMLCanvasElement>('view');
  let stage: Stage;
  try { stage = new Stage(canvas); } catch (e) {
    // The page cannot do anything without WebGL 2.
    console.warn(e);
    el('broken').hidden = false;
    return;
  }

  const phrase = el<HTMLInputElement>('phrase'), auto = el<HTMLInputElement>('auto'), wind = el<HTMLInputElement>('wind');
  const sound = new Sound(), pilot = new Pilot(), race = new Race(loadBest());
  const asked = Number(new URLSearchParams(location.search).get('drones'));
  let fleet = FLEETS.includes(asked) ? asked : stage.software ? 128 : matchMedia('(pointer: coarse)').matches ? 256 : 512;
  let swarm = new Swarm(fleet);
  let view: 'show' | 'photo' | 'fpv' = 'show';
  let current: FormationId = 'jet';
  let text = phrase.value;
  let held = 0;
  stage.show(swarm);

  const fly = (id: FormationId, keep = false): void => {
    current = id;
    held = 0;
    swarm.morph(design(id, text), keep);
    buttons.mark(id);
  };
  const buttons = formationButtons(text, (id) => { auto.checked = false; fly(id); });
  const launch = (): void => {
    swarm = new Swarm(fleet);
    setWind();
    swarm.pilot = view === 'fpv' ? pilot : null;
    stage.show(swarm);
    fly(current);
  };
  const setWind = (): void => {
    const v = Number(wind.value);
    swarm.wind[0] = v;
    swarm.wind[2] = v * 0.25;
    put('wind-value', `${v} m/s`);
  };
  const gust = (): void => { swarm.gust(); toast('Gust: watch the swarm lean into it'); };
  const fail = (): void => {
    if (el<HTMLButtonElement>('fail').disabled) return;
    const lost = swarm.fail(0.1);
    held = 0;
    if (lost) { sound.fail(); toast(`${lost} drones lost. ${swarm.alive} redraw the figure.`); } else toast('The drones are still on the pad');
  };
  const relaunch = (): void => {
    held = 0;
    const back = swarm.relaunch();
    if (back) toast(`${back} new drones launched`);
  };
  const show = (next: typeof view): void => {
    if (next === view) return;
    input.release();
    if (next === 'fpv') { pilot.reset(); race.restart(); }
    view = next;
    document.body.dataset.view = view;
    swarm.pilot = view === 'fpv' ? pilot : null;
    el('race').hidden = view !== 'fpv';
    el('photo-bar').hidden = view !== 'photo';
    el('fpv').setAttribute('aria-pressed', String(view === 'fpv'));
    put('fpv', view === 'fpv' ? 'Leave race' : 'FPV race');
    canvas.focus();
  };
  const follow = (): void => {
    stage.rig.follow = !stage.rig.follow;
    stage.rig.recentre();
    el('follow').setAttribute('aria-pressed', String(stage.rig.follow));
  };
  const mute = (): void => { sound.setMuted(!sound.muted); el('mute').setAttribute('aria-pressed', String(sound.muted)); };
  const toggleAuto = (): void => { auto.checked = !auto.checked; held = 0; };
  const respawn = (): void => {
    if (race.previous < 0) race.restart();
    pilot.reset(race.previous);
  };

  const press = (code: string): void => {
    if (code === 'KeyF') show(view === 'fpv' ? 'show' : 'fpv');
    else if (code === 'KeyM') mute();
    else if (code === 'Escape') show('show');
    else if (code === 'KeyP' && view !== 'fpv') show(view === 'photo' ? 'show' : 'photo');
    else if (view === 'fpv') { if (code === 'KeyR') respawn(); }
    else if (view === 'show') {
      const digit = /^(?:Digit|Numpad)([1-6])$/.exec(code);
      if (digit) { auto.checked = false; fly(FORMATIONS[Number(digit[1]) - 1].id); }
      else if (code === 'KeyG') gust();
      else if (code === 'KeyX') fail();
      else if (code === 'KeyR') relaunch();
      else if (code === 'KeyC') follow();
      else if (code === 'KeyA') toggleAuto();
    }
  };
  const input = new Input(canvas, stage.rig, () => view === 'fpv', press);

  el('writer').addEventListener('submit', (e) => {
    e.preventDefault();
    const wanted = readable(phrase.value);
    if (!wanted) { phrase.focus(); return; }
    text = phrase.value = wanted;
    phrase.blur();
    auto.checked = false;
    buttons.redraw(text);
    fly('text');
  });
  el('gust').addEventListener('click', gust);
  el('fail').addEventListener('click', fail);
  el('relaunch').addEventListener('click', relaunch);
  el('follow').addEventListener('click', follow);
  el('mute').addEventListener('click', mute);
  el('photo').addEventListener('click', () => show('photo'));
  el('photo-close').addEventListener('click', () => show('show'));
  el('fpv').addEventListener('click', () => show(view === 'fpv' ? 'show' : 'fpv'));
  el('panel-toggle').addEventListener('click', () => el('panel-toggle').setAttribute('aria-expanded', String(el('panel').classList.toggle('open'))));
  wind.addEventListener('input', setWind);
  wind.addEventListener('change', () => wind.blur());
  auto.addEventListener('change', () => { held = 0; auto.blur(); });
  for (const radio of document.querySelectorAll<HTMLInputElement>('[name=fleet]')) {
    radio.checked = Number(radio.value) === fleet;
    radio.addEventListener('change', () => { fleet = Number(radio.value); radio.blur(); launch(); });
  }
  el('mute').setAttribute('aria-pressed', String(sound.muted));

  let saving = false;
  el('save').addEventListener('click', () => { saving = true; });
  const save = async (): Promise<void> => {
    const blob = await stage.snapshot();
    if (!blob) { toast('The picture could not be saved'); return; }
    const link = document.createElement('a');
    link.href = URL.createObjectURL(blob);
    link.download = `swarm-${current}.png`;
    link.click();
    setTimeout(() => URL.revokeObjectURL(link.href), 10_000);
  };

  let last = performance.now(), owed = 0, fps = 0, frames = 0, since = last;
  let launched = false;
  const tick = (now: number): void => {
    requestAnimationFrame(tick);
    const dt = Math.min(Math.max((now - last) / 1000, 0), 0.25);
    last = now;
    frames++;
    if (now - since > 500) { fps = (frames * 1000) / (now - since); frames = 0; since = now; }
    const moving = view === 'photo' ? 0 : dt;
    if (!launched && swarm.time > 1.2) { launched = true; if (!swarm.formation && !swarm.planning) fly(current); }

    if (moving) {
      swarm.think(stage.software ? 20 : 4);
      held += moving;
      if (auto.checked && launched && held > CYCLE && !swarm.planning) fly(FORMATIONS[(FORMATIONS.findIndex((f) => f.id === current) + 1) % FORMATIONS.length].id);
    }
    const sticks = input.read();
    if (view === 'fpv') {
      const [x, y] = input.look();
      pilot.yaw -= x;
      pilot.look = Math.min(Math.max(pilot.look - y, -1.1), 1.1);
    }
    owed += moving;
    while (owed >= STEP) {
      owed -= STEP;
      if (view === 'fpv') {
        const before = [...pilot.p];
        pilot.step(sticks, STEP);
        const e = race.step(before, pilot.p, STEP);
        if (e) {
          showSplit(e);
          if (e.kind === 'clip') { pilot.clip(); sound.clip(); }
          else if (e.kind === 'lap') { sound.lap(); if (e.best && race.best) saveBest(race.best); }
          else sound.gate();
        }
      }
      swarm.step();
    }
    stage.render(dt, moving, view === 'photo' ? 0 : owed, view === 'fpv' ? 'fpv' : 'show', swarm, pilot, race.next);
    if (saving) { saving = false; void save(); }
    if (view === 'fpv') showRace(race, pilot, stage);
    else if (frames % 6 === 0) showTelemetry(swarm, fps);
    sound.update(view !== 'photo' && swarm.formation !== null, swarm.meanSpeed(), swarm.wind[0] + (swarm.gusting ? 15 : 0), view === 'fpv' ? { thrust: pilot.thrust / G, speed: pilot.speed } : null);
  };
  requestAnimationFrame(tick);

  // For the browser test.
  if (new URLSearchParams(location.search).has('inspect')) Object.assign(window, { lab: { stage, pilot, race, get swarm() { return swarm; }, get fps() { return fps; }, get view() { return view; }, get current() { return current; } } });
}

start();
