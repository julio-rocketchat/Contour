import { execFile } from 'node:child_process';
import { homedir } from 'node:os';
import { mkdtemp, rm, writeFile } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { isAbsolute, join } from 'node:path';
import { promisify } from 'node:util';
import { normalizePath, volumeRoot } from './paths.js';

export const mod = import.meta.dirname;
export const home = process.env.HERDR_APP_HOME || join(process.env.XDG_CONFIG_HOME || join(homedir(), '.config'), 'herdr-app');
// win32.isAbsolute also accepts paths rooted on the current drive. The
// installer requires a fully qualified drive or share, independent of cwd.
if (!isAbsolute(home) || (process.platform === 'win32' && !volumeRoot(normalizePath(home)))) {
  throw new Error('Herdr home must be absolute.');
}

const run = promisify(execFile);
export async function helper(name, args, timeout = 30000) {
  const mac = process.platform === 'darwin';
  const swift = mac && name !== 'desktop' && name !== 'icon-packs';
  const program = swift ? 'swift' : mac ? 'python3' : join(home, 'contour-runtime', process.platform === 'win32' ? 'Scripts/python.exe' : 'bin/python');
  const script = swift ? name.replaceAll('_', '-') + '.swift' : name + '.py';
  const flags = swift ? [] : ['-B', '-E', '-s', '-X', 'utf8'];
  try {
    const result = await run(program, [...flags, join(mod, script), ...args], {
      env: { ...process.env, HERDR_APP_HOME: home }, timeout, maxBuffer: 8 * 1024 * 1024, windowsHide: true
    });
    return result.stdout;
  } catch (error) {
    if (error.code === 'ENOENT') throw new Error(`Missing ${program}. Check the Contour desktop prerequisites and runtime installation.`);
    throw new Error(error.stderr?.trim() || error.message);
  }
}

export async function withInput(text, run) {
  const folder = await mkdtemp(join(tmpdir(), 'contour-input-'));
  try {
    const input = join(folder, 'input.json');
    await writeFile(input, text, { mode: 0o600 });
    return await run(input);
  } finally {
    await rm(folder, { recursive: true, force: true });
  }
}
