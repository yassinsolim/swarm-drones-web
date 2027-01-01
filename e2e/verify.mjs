// Uses the built page in a real browser with real clicks, keys, touch and a simulated gamepad.
//   node e2e/verify.mjs [--smoke] [--shots <dir>] [--url <live site>] [--only <text>]
// Without --url it serves dist/. --smoke is for software-rendered CI machines: no frame rate check and no full race lap.
import { createServer } from 'node:http';
import { mkdir, readFile } from 'node:fs/promises';
import { extname, join, normalize } from 'node:path';
import { chromium } from 'playwright';
import { autopilot } from '../src/__tests__/autopilot.ts';

const args = process.argv.slice(2);
const option = (name) => (args.includes(name) ? args[args.indexOf(name) + 1] : undefined);
const smoke = args.includes('--smoke');
const shots = option('--shots') ?? 'shots';
await mkdir(shots, { recursive: true });

let url = option('--url'), server;
if (!url) {
  const TYPES = { '.html': 'text/html', '.js': 'text/javascript', '.css': 'text/css', '.svg': 'image/svg+xml', '.woff2': 'font/woff2' };
  server = createServer(async (req, res) => {
    const path = normalize(new URL(req.url, 'http://x').pathname).replace(/^[\\/]+/, '') || 'index.html';
    try {
      const body = await readFile(join('dist', path));
      res.writeHead(200, { 'content-type': TYPES[extname(path)] ?? 'application/octet-stream' }).end(body);
    } catch { res.writeHead(404).end(); }
  });
  await new Promise((r) => server.listen(0, '127.0.0.1', r));
  url = `http://127.0.0.1:${server.address().port}/`;
}

const browser = await chromium.launch({
  channel: 'chromium',
  args: smoke ? ['--use-angle=swiftshader', '--enable-unsafe-swiftshader'] : ['--enable-gpu', '--ignore-gpu-blocklist'],
});
const errors = [];
let failed = 0, passed = 0;
const check = (name, ok, detail = '') => {
  ok ? passed++ : failed++;
  console.log(`${ok ? 'PASS' : 'FAIL'}  ${name}${detail === '' ? '' : `  (${detail})`}`);
};
const only = option('--only');
const part = (name) => !only || name.includes(only);

async function open(options = {}, script) {
  const context = await browser.newContext({ viewport: smoke ? { width: 960, height: 640 } : { width: 1600, height: 900 }, ...options });
  if (script) await context.addInitScript(script);
  const page = await context.newPage();
  page.setDefaultTimeout(smoke ? 120_000 : 30_000);
  page.on('pageerror', (e) => errors.push(`pageerror: ${e.message}`));
  page.on('console', (m) => {
    // Chromium reports the test's own screenshots as a stall.
    if (m.text().includes('GPU stall due to ReadPixels')) return;
    if (['error', 'warning'].includes(m.type())) errors.push(`${m.type()}: ${m.text()}`);
  });
  page.on('response', (r) => r.status() >= 400 && errors.push(`http ${r.status()}: ${r.url()}`));
  page.on('requestfailed', (r) => errors.push(`failed: ${r.url()}`));
  await page.goto(`${url}?inspect`);
  await page.waitForFunction(() => window.lab?.swarm.formation);
  return page;
}
const shot = (page, name) => page.screenshot({ path: join(shots, `${name}.png`) });
const look = (page) => page.evaluate(() => {
  const { swarm: s, pilot: p, race: r, fps, view, current } = window.lab;
  const lean = [0, 0, 0];
  for (let i = 0, k = 0; i < s.n; i++) if (s.state[i] === 1) { k++; const [x, y, z, w] = s.quat.subarray(i * 4, i * 4 + 4); lean[0] += (2 * (x * y - w * z) - lean[0]) / k; }
  return {
    time: s.time, alive: s.alive, n: s.n, converged: s.convergence(), morphing: s.morphing, collisions: s.collisions, separation: s.separation, lean: lean[0],
    low: Math.max(...Array.from(s.state, (v, i) => (v >= 2 ? s.pos[i * 3 + 1] : 0))),
    p: [...p.p], v: [...p.v], yaw: p.yaw, next: r.next, lap: r.time, laps: r.laps, best: r.best, fps, view, current,
  };
});
/** Waits for simulated time, so slow machines get the same number of steps. */
const until = async (page, test, seconds) => {
  const end = Date.now() + seconds * 1000 * (smoke ? 12 : 1.5);
  for (;;) {
    const s = await look(page);
    if (test(s)) return s;
    if (Date.now() > end) return null;
    await page.waitForTimeout(40);
  }
};
const settled = (page) => until(page, (s) => !s.morphing && s.converged >= 0.99, 14);
/** Brightness spread and share of lit pixels of a screenshot: 0 for a blank picture. */
const picture = async (page) => {
  const png = (await page.screenshot()).toString('base64');
  return page.evaluate(async (data) => {
    const img = new Image();
    img.src = `data:image/png;base64,${data}`;
    await img.decode();
    const c = new OffscreenCanvas(320, 180).getContext('2d');
    c.drawImage(img, 0, 0, 320, 180);
    const d = c.getImageData(0, 0, 320, 180).data;
    const v = Array.from({ length: d.length / 4 }, (_, i) => d[i * 4] * 0.3 + d[i * 4 + 1] * 0.6 + d[i * 4 + 2] * 0.1);
    const mean = v.reduce((a, b) => a + b) / v.length;
    return { spread: Math.sqrt(v.reduce((a, b) => a + (b - mean) ** 2, 0) / v.length), lit: v.filter((x) => x > 60).length / v.length };
  }, png);
};

if (part('show')) {
  const page = await open();
  const first = await look(page);
  check('fleet fits the renderer', first.n === (smoke ? 128 : 512), `${first.n} drones`);
  await page.locator('#auto').uncheck();
  for (const id of ['jet', 'saturn', 'dna', 'coupe', 'globe']) {
    await page.locator(`[data-formation=${id}]`).click();
    await until(page, (s) => s.morphing, 2);
    if (id === 'dna') { await page.waitForTimeout(smoke ? 500 : 2200); await shot(page, 'morph'); }
    const s = await settled(page);
    const pic = await picture(page);
    check(`${id} forms`, s && pic.spread > 6, s ? `${Math.round(s.converged * 100)}% in position, spread ${pic.spread.toFixed(1)}` : 'did not settle');
    if (!smoke) await page.waitForTimeout(1500);
    await shot(page, id);
  }
  await page.locator('#phrase').fill('2027');
  await page.locator('#morph').click();
  await until(page, (s) => s.morphing, 2);
  let s = await settled(page);
  check('writes 2027', s?.current === 'text');
  if (!smoke) await page.waitForTimeout(1500);
  await shot(page, 'text-2027');
  await page.locator('#phrase').fill('happy new year');
  await page.keyboard.press('Enter');
  await until(page, (x) => x.morphing, 2);
  check('writes a long phrase', await settled(page));
  if (!smoke) await page.waitForTimeout(1500);
  await shot(page, 'text-long');

  await page.locator('[data-formation=coupe]').click();
  await until(page, (x) => x.morphing, 2);
  const calm = await settled(page);
  await page.locator('#gust').click();
  s = await until(page, (x) => x.lean < -0.25, 5);
  check('swarm leans into the gust', s, `calm ${calm?.lean.toFixed(3)}, gust ${s?.lean.toFixed(3)}`);
  if (!smoke) await page.waitForTimeout(800);
  await shot(page, 'gust');
  const after = await until(page, (x) => x.time > s.time + 7 && x.converged >= 0.99, 12);
  check('swarm settles after the gust', after);
  await page.locator('#wind').fill('12');
  s = await until(page, (x) => x.time > after.time + 5 && x.converged >= 0.97, 10);
  check('holds position in 12 m/s wind', s && s.lean < -0.15, `lean ${s?.lean.toFixed(3)}`);
  await page.locator('#wind').fill('0');

  await page.locator('[data-formation=globe]').click();
  await until(page, (x) => x.morphing, 2);
  await settled(page);
  await page.locator('#fail').click();
  await page.waitForTimeout(smoke ? 800 : 900);
  await shot(page, 'failure');
  await until(page, (x) => x.morphing, 2);
  s = await until(page, (x) => !x.morphing && x.converged >= 0.99 && x.low < 2, 16);
  check('10% fail and the others redraw the figure', s && s.alive === s.n - Math.round(s.n * 0.1), `${s?.alive} / ${s?.n}`);
  await shot(page, 'recovered');
  await page.locator('#relaunch').click();
  s = await until(page, (x) => x.alive === x.n && !x.morphing && x.converged >= 0.99, 16);
  check('relaunch fills the fleet', s);
  check('no collisions', s?.collisions === 0, `${s?.collisions}`);
  check('telemetry shows the fleet', (await page.locator('#t-active').textContent()) === `${first.n} / ${first.n}`);

  await page.keyboard.press('c');
  await page.waitForTimeout(smoke ? 3000 : 2500);
  await shot(page, 'follow');
  await page.keyboard.press('c');

  await page.keyboard.press('p');
  const frozen = await look(page);
  await page.waitForTimeout(600);
  check('photo mode freezes time', (await look(page)).time === frozen.time && (await page.locator('#panel').isHidden()));
  const [file] = await Promise.all([page.waitForEvent('download'), page.locator('#save').click()]);
  const png = await readFile(await file.path());
  check('saves a PNG', file.suggestedFilename().endsWith('.png') && png.length > 20_000 && png.readUInt32BE(0) === 0x89504e47, `${png.length >> 10} KB, ${png.readUInt32BE(16)}×${png.readUInt32BE(20)}`);
  await file.saveAs(join(shots, 'photo-mode.png'));
  await page.keyboard.press('Escape');
  check('leaves photo mode', await page.locator('#panel').isVisible());

  if (!smoke) {
    await page.waitForTimeout(3000);
    const fps = (await look(page)).fps;
    check('runs at 60 FPS with 512 drones', fps > 57, fps.toFixed(1));
  }
  await page.locator('#auto').check();
  const was = (await look(page)).current;
  s = await until(page, (x) => x.current !== was, 12);
  check('auto show moves on', s, `${was} to ${s?.current}`);
  await page.locator('#fleet label', { hasText: '256' }).click();
  s = await until(page, (x) => x.n === 256 && !x.morphing && x.converged >= 0.99, 16);
  check('changes the fleet size', s);
  await page.context().close();
}

if (part('race')) {
  const page = await open();
  await page.locator('#auto').uncheck();
  await page.locator('[data-formation=globe]').click();
  await settled(page);
  await page.keyboard.press('f');
  check('enters the race', (await look(page)).view === 'fpv' && (await page.locator('#lap').isVisible()));
  await shot(page, 'fpv-start');
  // The start run needs only the throttle and a little climb.
  const held = new Set();
  const hold = async (key, on) => {
    if (on === held.has(key)) return;
    on ? held.add(key) : held.delete(key);
    await (on ? page.keyboard.down(key) : page.keyboard.up(key));
  };
  const goal = smoke ? (s) => s.next >= 2 : (s) => s.laps >= 1;
  const end = Date.now() + (smoke ? 400_000 : 110_000);
  let s = await look(page), seen = 0, top = 0;
  const frames = [];
  while (!goal(s) && Date.now() < end) {
    const want = autopilot(s, s.next);
    await hold('w', want.pitch > 0);
    await hold('e', want.yaw > 0.22);
    await hold('q', want.yaw < -0.22);
    await hold('Space', want.climb > 0.12);
    await hold('c', want.climb < -0.12);
    await page.waitForTimeout(12);
    s = await look(page);
    top = Math.max(top, Math.hypot(...s.v) * 3.6);
    frames.push(s.fps);
    if (s.next !== seen) { seen = s.next; if ([2, 3, 8].includes(seen)) await shot(page, `fpv-gate-${seen}`); }
  }
  for (const key of [...held]) await hold(key, false);
  check(smoke ? 'flies through the first gates with the keyboard' : 'flies a whole lap of 12 gates with the keyboard', goal(s), smoke ? `next gate ${s.next + 1}` : `lap ${s.best?.time.toFixed(2)} s, top ${Math.round(top)} km/h, ${s.collisions} collisions`);
  if (!smoke) {
    frames.sort((a, b) => a - b);
    check('race runs at 60 FPS', frames[frames.length >> 1] > 57, `median ${frames[frames.length >> 1].toFixed(1)}`);
    check('best lap is stored', await page.evaluate(() => JSON.parse(localStorage.getItem('swarm-command-best-lap'))?.time > 5));
  }
  const yaw = (await look(page)).yaw;
  await page.mouse.move(400, 220);
  await page.mouse.down();
  await page.mouse.move(520, 220, { steps: 4 });
  await page.mouse.up();
  s = await until(page, (x) => x.yaw < yaw - 0.1, 3);
  check('mouse look turns right', s);
  await page.keyboard.press('r');
  s = await until(page, (x) => Math.hypot(...x.v) < 1, 3);
  check('returns to the last gate', s);
  await page.keyboard.press('f');
  check('leaves the race', (await look(page)).view === 'show' && (await page.locator('#panel').isVisible()));
  await page.context().close();
}

if (part('pad')) {
  const page = await open({}, () => {
    window.pad = { connected: true, mapping: 'standard', axes: [0, 0, 0, 0], buttons: Array.from({ length: 17 }, () => ({ pressed: false, value: 0 })) };
    navigator.getGamepads = () => [window.pad];
  });
  await page.keyboard.press('f');
  await page.evaluate(() => { window.pad.axes[3] = -1; });
  check('gamepad flies forward', await until(page, (s) => s.v[2] < -8, 4));
  await page.context().close();
}

if (part('phone')) {
  const page = await open({ viewport: { width: 390, height: 844 }, hasTouch: true, isMobile: true, deviceScaleFactor: smoke ? 1 : 2 });
  await page.locator('#auto').uncheck();
  await page.locator('#panel-toggle').tap();
  await page.locator('#phrase').fill('hello');
  await page.locator('#morph').tap();
  await until(page, (s) => s.morphing, 2);
  await page.locator('#panel-toggle').tap();
  check('phone writes HELLO', await settled(page));
  await shot(page, 'phone');
  const inside = await page.evaluate(() => ['tools', 'dock', 'status'].every((id) => { const r = document.getElementById(id).getBoundingClientRect(); return r.left >= 0 && r.right <= innerWidth && r.bottom <= innerHeight; }) && document.documentElement.scrollWidth <= innerWidth);
  check('phone layout fits the screen', inside);
  await page.locator('#fpv').tap();
  const box = await page.locator('[data-stick=right]').boundingBox();
  const touch = await page.context().newCDPSession(page);
  const x = box.x + box.width / 2, y = box.y + box.height / 2;
  await touch.send('Input.dispatchTouchEvent', { type: 'touchStart', touchPoints: [{ x, y }] });
  await touch.send('Input.dispatchTouchEvent', { type: 'touchMove', touchPoints: [{ x, y: y - 50 }] });
  check('touch stick flies forward', await until(page, (s) => s.v[2] < -8, 4));
  await shot(page, 'phone-fpv');
  await touch.send('Input.dispatchTouchEvent', { type: 'touchEnd', touchPoints: [] });
  await page.context().close();
}

check('no console, page or network errors', errors.length === 0, [...new Set(errors)].slice(0, 8).join(' | '));
console.log(`${passed} passed, ${failed} failed`);
await browser.close();
server?.close();
process.exit(failed ? 1 : 0);
