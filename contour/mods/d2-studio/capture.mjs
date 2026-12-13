import { execFile, spawn } from 'node:child_process';
import { constants, copyFile, lstat, mkdir, mkdtemp, readFile, readdir, rm, stat, symlink, unlink, writeFile } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { extname, isAbsolute, join } from 'node:path';
import { setTimeout as sleep } from 'node:timers/promises';
import { promisify } from 'node:util';
import { helper, home, mod } from './agent-env.mjs';
import { PALETTES } from './design.js';
import { backgrounds } from './paper.js';

const run = promisify(execFile);
const width = 1296, height = 708;

function environment(folder, profile) {
  const env = { ...process.env };
  // In particular, never inherit an agent terminal's core connection.
  for (const key of Object.keys(env)) if (/^(HC_|HERDR_)/i.test(key)) delete env[key];
  return Object.assign(env, {
    HERDR_APP_HOME: profile, HERDR_APP_NO_UPDATE: '1', HERDR_TELEMETRY: '0',
    HC_SESSION: 'capture' + folder.slice(-6), HOME: folder, USERPROFILE: folder,
    APPDATA: join(folder, 'roaming'), LOCALAPPDATA: join(folder, 'local'),
    XDG_CONFIG_HOME: join(folder, 'config'), XDG_CACHE_HOME: join(folder, 'cache'),
    XDG_DATA_HOME: join(folder, 'data'), XDG_STATE_HOME: join(folder, 'state'),
  });
}

async function prepare(profile, version, path, theme, paper, scale) {
  const destination = join(profile, 'mods', 'd2-studio');
  await mkdir(destination, { recursive: true });
  await mkdir(join(profile, 'layouts'));
  // Herdr writes generated declarations beside the mod. Never symlink that
  // directory, or load its user settings, gallery or storage in this window.
  for (const file of await readdir(mod)) {
    if (/\.(js|svg|swift|py)$/.test(file) || file === 'mod.json' || file === 'icon-catalog.json') {
      await copyFile(join(mod, file), join(destination, file));
    }
  }
  const store = (name, value) => writeFile(join(profile, name + '.json'), JSON.stringify(value));
  const props = { path, transient: true, capture: { theme, paper, width, height } };
  await store('layouts/capture', { id: 'surface', type: 'block', titlebar: 'none', content: { mod: 'd2-studio', props } });
  await store('shared', { layout: 'capture', 'frame.welcomed': 'skipped' });
  await store('update-notes', { last_run: version, presented: [] });
  await store('window', { state: 'windowed', bounds: [20, 40, 1500, 930] });
  await store('settings', { zoom: process.platform === 'darwin' ? Math.max(1, scale / 2) : scale });
}

async function captureTiles(options, profile, signal) {
  const app = (...args) => run('herdr-app', args, { ...options, signal });
  const window = spawn('herdr-app', [], { cwd: options.cwd, env: options.env, stdio: 'ignore' });
  let failure;
  const closed = new Promise(resolve => {
    window.once('error', error => { failure = error; });
    window.once('close', resolve);
  });
  async function check() {
    const { errors, overlays } = JSON.parse((await app('status')).stdout);
    if (errors?.length) throw new Error(`Herdr: ${JSON.stringify(errors)}`);
    if (overlays?.length) throw new Error(`Unexpected overlay in capture window: ${JSON.stringify(overlays)}`);
  }
  async function frame(index) {
    const deadline = Date.now() + (index ? 10000 : 60000);
    let nextCheck = Date.now() + 3000;
    for (;;) {
      signal.throwIfAborted();
      if (failure) throw failure;
      if (window.exitCode !== null || window.signalCode) throw new Error('Herdr closed before capture. A working desktop session is required.');
      let text;
      try { text = await readFile(join(profile, `capture-${index}.json`), 'utf8'); }
      catch (error) { if (error.code !== 'ENOENT') throw error; }
      if (text) {
        const reply = JSON.parse(text);
        if (reply.error) throw new Error(reply.error);
        return reply;
      }
      if (Date.now() >= deadline) throw new Error(`Timed out waiting for Herdr to draw tile ${index + 1}.`);
      if (Date.now() >= nextCheck) { await check(); nextCheck = Date.now() + 3000; }
      await sleep(40, null, { signal });
    }
  }
  try {
    const first = await frame(0);
    await check();
    // The workspace is fixed, but a window manager can retile its viewport
    // while drawing. Advance by the measured crop, using the shortest tile
    // in each row. Keep integral strides for fractional desktop scales.
    const tiles = [];
    let x = 0, y = 0, row = 0, rowHeight = height;
    while (y < height) {
      const index = tiles.length;
      if (index) await app('do', `d2-studio.capture-${index}-${x}-${y}`);
      const current = index ? await frame(index) : first;
      const dx = Math.floor((current.width - 32) / 16) * 16;
      const dy = Math.floor((current.height - 64) / 8) * 8;
      if (!(dx >= 128 && dy >= 64)) throw new Error('The desktop window is too small. Lower the capture scale.');
      const file = join(options.cwd, `${index}.png`);
      await app('shot', file);
      if (first.images) {
        // ImageStore has validated every asset. GPUI still decodes visible
        // textures asynchronously on first paint, including newly exposed tiles.
        const deadline = Date.now() + 5000;
        let previous = await readFile(file);
        for (;;) {
          await sleep(100, null, { signal });
          await app('shot', file);
          const next = await readFile(file);
          if (previous.equals(next)) break;
          if (Date.now() >= deadline) throw new Error('Herdr images did not settle.');
          previous = next;
        }
      }
      rowHeight = Math.min(rowHeight, dy);
      tiles.push({ file, x, y, width: Math.min(dx, width - x) });
      x += dx;
      if (x >= width) {
        for (; row < tiles.length; row++) tiles[row].height = rowHeight;
        x = 0;
        y += rowHeight;
        rowHeight = height - y;
      }
    }
    await check();
    return { tiles, warnings: first.warnings };
  } catch (error) {
    failure = error;
    throw error;
  } finally {
    if (window.pid) {
      if (window.exitCode === null && !window.signalCode) {
        await run('herdr-app', ['do', 'window.close'], { ...options, timeout: 3000 }).catch(() => window.kill());
        const kill = setTimeout(() => window.kill('SIGKILL'), 3000);
        await closed;
        clearTimeout(kill);
      }
      try { await run('herdr-core', ['server', 'stop'], options); }
      catch (error) {
        if (!failure) throw error;
        throw new AggregateError([failure, error], `${failure.message} Could not stop the private core: ${error.message}`);
      }
    }
  }
}

export async function captureDiagram({ path, output, theme = 'dark', paper = 'plain', scale = 2 }) {
  if (typeof path !== 'string' || !isAbsolute(path)) throw new Error('An absolute diagram path is required.');
  if (typeof output !== 'string' || !isAbsolute(output) || extname(output).toLowerCase() !== '.png') throw new Error('An absolute .png destination is required.');
  if (typeof theme !== 'string' || !Object.hasOwn(PALETTES, theme)) throw new Error('Choose a canvas theme: ' + Object.keys(PALETTES).join(', ') + '.');
  if (!backgrounds.some(([kind]) => kind === paper)) throw new Error('Choose a paper: ' + backgrounds.map(([kind]) => kind).join(', ') + '.');
  if (!Number.isInteger(scale) || scale < 1 || scale > 6) throw new Error('Choose an integer capture scale from 1 to 6.');
  const existing = await lstat(output).catch(error => { if (error.code !== 'ENOENT') throw error; });
  if (existing) throw new Error(`Output already exists: ${output}`);
  if (!(await stat(path)).isFile()) throw new Error(`Not a diagram file: ${path}`);

  // macOS's per-user temp directory can exceed the 103-byte Unix socket limit.
  const folder = await mkdtemp(join(process.platform === 'win32' ? tmpdir() : '/tmp', 'contour-'));
  const profile = join(folder, 'app'), runtime = join(profile, 'contour-runtime');
  const options = { cwd: folder, env: environment(folder, profile), windowsHide: true, timeout: 12000 };
  const controller = new AbortController();
  const cancel = () => controller.abort(new Error('Capture interrupted.'));
  const signals = ['SIGINT', 'SIGTERM', 'SIGHUP'];
  for (const signal of signals) process.once(signal, cancel);
  let linked = false;
  try {
    const version = (await run('herdr-app', ['--version'], options)).stdout.trim().split(/\s+/).at(-1);
    await run('herdr-core', ['--version'], options);
    await prepare(profile, version, path, theme, paper, scale);
    if (process.platform !== 'darwin') {
      await symlink(join(home, 'contour-runtime'), runtime, process.platform === 'win32' ? 'junction' : 'dir');
      linked = true;
    }
    controller.signal.throwIfAborted();
    const { tiles, warnings } = await captureTiles(options, profile, controller.signal);
    const plan = join(folder, 'plan.json'), image = join(folder, 'capture.png');
    await writeFile(plan, JSON.stringify({ width, height, scale, tiles }));
    const nativeScale = Number(await helper('capture', [plan, image], 120000));
    controller.signal.throwIfAborted();
    await copyFile(image, output, constants.COPYFILE_EXCL);
    return { path, output, theme, paper, scale, nativeScale, width: width * scale, height: height * scale, warnings };
  } finally {
    for (const signal of signals) process.off(signal, cancel);
    // Detach the runtime before any recursive operation, especially on Windows.
    if (linked) await unlink(runtime);
    await rm(folder, { recursive: true, force: true, maxRetries: 3 });
  }
}
