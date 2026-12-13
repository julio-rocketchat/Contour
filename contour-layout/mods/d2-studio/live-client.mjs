import { randomBytes } from 'node:crypto';
import { link, readFile, readdir, rm, writeFile } from 'node:fs/promises';
import { join } from 'node:path';
import { setTimeout as sleep } from 'node:timers/promises';
import { home } from './agent-env.mjs';

const prefix = 'contour-live-';
export async function sessions() {
  const dirs = await readdir(home, { withFileTypes:true });
  return dirs.filter(d => d.isDirectory() && /^contour-live-[0-9a-f]{16}$/.test(d.name)).map(d => d.name.slice(prefix.length));
}

export async function request(session, message, consume) {
  const list = await sessions();
  if (!list.length) throw new Error('No shared canvas. Choose "Share this canvas with local agents" in Contour.');
  if (!session && list.length > 1) throw new Error('Multiple canvases. Use --session with the ID shown in Contour.');
  session ??= list[0];
  if (!list.includes(session)) throw new Error('That canvas is no longer shared.');
  const dir = join(home, prefix + session);
  const nonce = randomBytes(16).toString('hex');
  const inbox = join(dir, 'request.json'), temp = join(dir, nonce + '.tmp'), response = join(dir, nonce + '.json');
  const expires = Date.now() + (message.action === 'propose' ? 45000 : 6000);
  const text = JSON.stringify({ ...message, nonce, expires });
  if (Buffer.byteLength(text) > 1024 * 1024) throw new Error('Request exceeds Herdr’s 1 MiB limit.');
  try {
    await writeFile(temp, text, { flag:'wx', mode:0o600 });
    // Release the inbox before a follow-up select/propose. The snapshot's
    // temporary link stays visible until local work (e.g. rendering) ends.
    const data = await exchange(temp, inbox, response, expires);
    return consume ? await consume(data) : data;
  } finally {
    await rm(temp, {force:true});
  }
}

async function exchange(temp, inbox, response, expires) {
  let published = false;
  try {
    // Publish only complete requests. An agent can never replace a concurrent request.
    try { await link(temp, inbox); }
    catch (error) {
      if (error.code === 'EEXIST') throw new Error('Canvas inbox is busy. If a client quit unexpectedly, stop sharing and reconnect.');
      throw error;
    }
    published = true;
    while (Date.now() < expires) {
      await sleep(45);
      let reply;
      try { reply = JSON.parse(await readFile(response,'utf8')); }
      catch (error) { if (error.code === 'ENOENT') continue; throw error; }
      if (reply.error) throw new Error(reply.error);
      return reply.data;
    }
    throw new Error('No response from the canvas. Check the session ID and reopen the Contour tab.');
  } finally {
    if (published) await Promise.all([rm(inbox, {force:true}), rm(response, {force:true})]);
  }
}
