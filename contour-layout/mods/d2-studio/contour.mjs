#!/usr/bin/env node
import { parseArgs } from 'node:util';
import { hash, randomUUID } from 'node:crypto';
import { spawnSync } from 'node:child_process';
import { access, link, lstat, readFile, rename, rm, writeFile } from 'node:fs/promises';
import { existsSync } from 'node:fs';
import { dirname, extname, join, parse, resolve } from 'node:path';
import { text } from 'node:stream/consumers';
import { assertEditable, nodeKey, parseDocument } from './model.js';
import { applyOperations, inspectDiagram } from './operations.js';
import { analyze, improve } from './quality.js';
import { PALETTES } from './design.js';
import { resolveImagePath } from './image-paths.js';
import { request, sessions } from './live-client.mjs';
import { searchIcons, iconFile, portableImages } from './icons.mjs';

const help = `Contour | plain D2 files and opt-in live canvas reviews

  contour design [TOPIC | obsidian | paper | midnight | graphite]    Offline guides, images and editable D2
  contour inspect FILE [--id ID ...] [--source]
  contour validate FILE [--visual]
  contour create FILE --ops JSON
  contour edit FILE (--ops JSON | --fix [--id ID ...]) [--write | -o NEW.d2] [--preview FILE.png]
  contour icons search [QUERY] [--pack NAME] [--category NAME] [--limit N] [--offset N]
  contour render FILE [-o FILE.png] [--theme midnight] [--scale 2]
  contour export FILE [--format svg|png|pdf] [-o PATH] [--id ID ...] [--transparent]
  contour capture FILE [-o FILE.png] [--scale 1..6]    Native Herdr window with toolbar

  contour live list
  contour live inspect [--selection | --id ID ...] [--source]
  contour live select --id ID [--id ID ...] [--fit]
  contour live validate [--visual]
  contour live render|export [-o PATH] [--selection]
  contour live preview (--ops JSON | --fix [--selection]) --revision ID -o candidate.png
  contour live propose (--ops JSON | --fix [--selection]) [--title TEXT] [--revision ID]

Choose Share this canvas with local agents in Contour. Use --session ID if several
are shared. Proposals stay in review until you apply or discard them in Contour.
For diagram work, start with contour design. Open the nearest reference image,
preserve the existing layout and inspect a rendered candidate before proposing.

JSON: an array, @file.json or - for stdin. Use public IDs returned by inspect.
  [{"op":"add","id":"db","near":"api","shape":"cylinder","icon":"security:database"},
   {"op":"connect","from":"api","to":"db","label":"SQL"},
   {"op":"update","id":"(api -> db)[0]","labelOffset":{"x":0,"y":-8}},
   {"op":"move","id":"db","x":420,"y":80},
   {"op":"update","id":"db","style":{"fill":"#17272F","foreground":"#BCEDFC"}},
   {"op":"delete","id":"old"}]

Edit previews by default; --write updates the file. --revision guards against stale
edits. Icon IDs or local paths are imported next to the file, including for previews.
Themes: ${Object.keys(PALETTES).join(', ')}. Paper: plain, dots, grid, iso, cross.
Render/export accept --scale, --theme, --paper, --padding, --transparent, --id.
JSON output. Exit 1: command or D2 error. Exit 2: visual errors. Trusted D2 only.`;

const imageOptions = 'output theme paper scale';
const commands = {
  inspect:'source id', validate:'visual', create:'ops theme', edit:'ops fix id write output preview theme revision',
  render:`${imageOptions} format id transparent padding`, export:`${imageOptions} format id transparent padding`,
  capture:imageOptions, icons:'pack category limit offset', list:'', select:'id fit revision', design:'',
  preview:'ops fix id revision output', propose:'ops fix id title revision'
};
const flags = new Set(['source','selection','fit','visual','fix','transparent','write']);
function options(argv, command, live) {
  const allowed = commands[command].split(' ').filter(Boolean);
  if (live) allowed.push('session');
  if (live && allowed.includes('id') && command !== 'select') allowed.push('selection');
  const options = Object.fromEntries(allowed.map(k => [k, {type:flags.has(k)?'boolean':'string',multiple:k==='id',...(k==='output'?{short:'o'}:{})}]));
  const {values,positionals} = parseArgs({args:argv, options, allowPositionals:true});
  if (values.selection && values.id) throw new Error('Use either --selection or --id.');
  if (values.theme) values.theme = ({paper:'light',obsidian:'dark'})[values.theme] ?? values.theme;
  if (values.theme !== undefined && !Object.hasOwn(PALETTES,values.theme)) throw new Error('Unknown theme. See contour --help.');
  if (values.paper !== undefined && !['plain','dots','grid','iso','cross'].includes(values.paper)) throw new Error('Unknown paper. See contour --help.');
  for (const key of ['limit','offset','scale','padding']) if (values[key] !== undefined) {
    values[key] = Number(values[key]);
    if (!Number.isFinite(values[key])) throw new Error(`Invalid --${key}.`);
  }
  return {values, positionals};
}

function validate(source, path, draft = false) {
  const cwd = draft && !existsSync(dirname(path)) ? process.cwd() : dirname(path);
  const result = spawnSync('d2',['validate','-'], {input:source, encoding:'utf8', cwd, timeout:15000, windowsHide:true});
  if (result.error) throw result.error;
  if (result.status !== 0) throw new Error(result.stderr.trim() || 'D2 validation failed.');
}

async function diagnostics(source, path) {
  const graph = parseDocument(source), issues = analyze(graph);
  for (const message of graph.renderIssues) issues.push({kind:'incomplete-render', severity:'error', ids:[], message});
  for (const ref of new Set(graph.nodes.map(n => n.icon).filter(Boolean))) {
    try { await access(resolveImagePath(ref,path)); }
    catch (error) {
      issues.push({kind:'image', severity:'error', ids:graph.nodes.filter(n=>n.icon===ref).map(n=>nodeKey(n.id)), message:`${ref}: ${error.message}`});
    }
  }
  return issues;
}

async function readOps(arg, path, theme) {
  if (!arg) throw new Error('Provide --ops JSON, --ops @file.json or --ops - for stdin.');
  const ops = JSON.parse(arg === '-' ? await text(process.stdin) : arg.startsWith('@') ? await readFile(arg.slice(1),'utf8') : arg);
  if (!Array.isArray(ops) || !ops.length) throw new Error('Expected a non-empty array of operations.');
  const files = new Map(), placements = ops.filter(op => op?.icon && ['add','update'].includes(op.op));
  for (const {icon} of placements) if (!files.has(icon)) files.set(icon, await iconFile(icon,path,theme));
  const unique = [...new Set(files.values())];
  const assets = await portableImages.prepare(unique,path,'copy');
  const imported = new Map(unique.map((file,i)=>[file,assets[i]]));
  for (const op of placements) op.icon = imported.get(files.get(op.icon)).icon;
  return {operations:ops, assets};
}

async function publish(path, source, expected) {
  const temp = join(dirname(path), `.contour-${randomUUID()}.tmp`);
  const info = expected === undefined ? null : await lstat(path);
  if (info && !info.isFile()) throw new Error('Only regular D2 files can be updated in place.');
  try {
    await writeFile(temp, source, {flag:'wx',mode:info?.mode ?? 0o600});
    if (info) {
      if (await readFile(path,'utf8') !== expected) throw new Error('File changed during editing. Inspect it again.');
      await rename(temp,path);
    } else await link(temp,path);
  } finally { await rm(temp,{force:true}); }
}

async function draw(command, source, path, ids, opts) {
  const {theme,scale,paper,padding,strength} = opts;
  const format = opts.format ?? (opts.output && extname(opts.output).slice(1).toLowerCase() || (command === 'export' ? 'svg' : 'png'));
  const output = resolve(opts.output ?? `${parse(path).name}${command==='capture' ? '-Contour':''}.${format}`);
  if (extname(output).toLowerCase() !== '.'+format) throw new Error('Output extension must match the format.');
  if (command === 'capture') {
    if (format !== 'png') throw new Error('Canvas captures require a PNG destination.');
    const { captureDiagram } = await import('./capture.mjs');
    return captureDiagram({path,output,theme,scale,paper});
  }
  const { renderDiagram } = await import('./render.mjs');
  return renderDiagram({source,path,ids,output,format,theme,colors:opts.colors,scale,paper,padding,strength,background:!opts.transparent});
}

async function designGuide(args) {
  const root = join(import.meta.dirname, 'agent-design');
  const topics = ['principles','composition','typography','colors','iconography','connectors','editing','quality-review'];
  const references = {
    obsidian:'rocket-chat-obsidian', paper:'gitops-paper', midnight:'observability-midnight', graphite:'checkout-graphite'
  };
  const [topic = 'principles'] = args;
  if (args.length > 1 || !(topics.includes(topic) || Object.hasOwn(references,topic))) {
    throw new Error(`Choose one design topic: ${[...topics,...Object.keys(references)].join(', ')}.`);
  }
  if (topics.includes(topic)) {
    const path = join(root, 'design', topic + '.md');
    return { topic, topics, references, path, guide:await readFile(path, 'utf8') };
  }
  const folder = join(root, 'references', references[topic]);
  const image = join(folder, 'preview.png'), source = join(folder, 'diagram.d2');
  const path = join(folder, 'README.md');
  await Promise.all([access(image), access(source)]);
  const comparison = {};
  for (const [key, file] of [['before','before.png'], ['firstPass','first-pass.png']]) {
    const example = join(folder, file);
    if (existsSync(example)) comparison[key] = example;
  }
  return { theme:topic, image, source, path, ...comparison, guide:await readFile(path, 'utf8') };
}

async function main(argv) {
  if (!argv.length || argv.includes('--help') || argv.includes('-h') || argv[0]==='help') return help;
  const live = argv[0] === 'live';
  if (live) argv.shift();
  const command = argv.shift();
  if (!Object.hasOwn(commands,command) || (live ? !['inspect','render','export','validate','preview','propose','select','list'].includes(command) : ['select','preview','propose','list'].includes(command))) {
    throw new Error('Unknown command. Run contour --help.');
  }
  const {values:opts,positionals:args} = options(argv,command,live);
  if (command === 'design') return designGuide(args);
  if (command === 'icons') {
    if (args.shift() !== 'search') throw new Error('Use contour icons search QUERY.');
    return searchIcons(args.join(' '), opts);
  }
  if (args.length !== (live ? 0 : 1)) throw new Error(live?'Live commands take no file.':'Specify one D2 file.');
  if (command === 'list') return {sessions:await sessions()};
  if (command === 'preview' && (!opts.revision || extname(opts.output ?? '').toLowerCase() !== '.png')) {
    throw new Error('Use live preview with --revision ID and -o candidate.png.');
  }
  if (live) {
    return request(opts.session, {action:'snapshot', activity:command, revision:opts.revision},
      state => runCommand(command, opts, state.path, state));
  }
  return runCommand(command, opts, resolve(args[0]), null);
}

async function runCommand(command, opts, path, state) {
  const live = state !== null;
  const source = live ? state.source : command === 'create' ? '' : await readFile(path,'utf8');
  const revision = state?.revision ?? hash('sha256',source);
  if (opts.revision !== undefined && opts.revision !== revision) throw new Error('Stale revision. Inspect the document again.');
  const ids = opts.selection ? state.selection : opts.id;
  if (opts.selection && !ids.length) throw new Error('Nothing is selected.');
  if (live) {
    if (command === 'preview' && state.pending) throw new Error('Finish the pending review before previewing another change.');
    if (opts.theme === undefined) opts.colors = state.colors;
    opts.theme ??= state.theme;
    opts.paper ??= state.paper;
    opts.strength = state.strength;
  }
  if (command === 'inspect') {
    const meta = live ? {...state} : {path,revision};
    if (opts.source) meta.source=source; else delete meta.source;
    return {...meta, ...inspectDiagram(source,ids)};
  }
  if (command === 'validate') {
    validate(source,path,live && !state.saved);
    const issues = opts.visual ? await diagnostics(source,path) : [];
    const valid = !issues.some(issue => issue.severity === 'error');
    if (!valid) process.exitCode = 2;
    return {path,revision,valid,issues,warnings:parseDocument(source).warnings};
  }
  if (command === 'select') {
    if (!ids?.length) throw new Error('Specify at least one --id.');
    return request(state.session,{action:'select',ids,revision,fit:opts.fit});
  }
  if (['render','export','capture'].includes(command)) {
    assertEditable(source);
    return draw(command,source,path,ids,opts);
  }
  if (opts.fix && opts.ops || ids && !opts.fix) throw new Error('Choose --ops or --fix. A selection narrows --fix only.');
  if (opts.write && opts.output) throw new Error('Use either --write or --output.');
  const target = !live && opts.output ? resolve(opts.output) : path;
  if (extname(target).toLowerCase() !== '.d2') throw new Error('Use a .d2 destination.');
  if (dirname(target) !== dirname(path)) throw new Error('Keep a copy beside its source to preserve asset paths.');
  assertEditable(source);
  const {operations,assets} = opts.fix ? {assets:[]} : await readOps(opts.ops,target,opts.theme);
  const rasterized = assets.filter(asset=>asset.rasterized).map(asset=>asset.icon);
  const imports = rasterized.length ? {rasterized} : {};
  if (command === 'propose') {
    const proposal = await request(state.session,{action:'propose',revision,operations,fix:opts.fix,ids,title:opts.title});
    return {...proposal,...imports};
  }
  const candidate = opts.fix ? improve(source,ids) : applyOperations(source,operations);
  const checked = new Map(assets.map(asset=>[resolveImagePath(asset.icon,target),asset]));
  const {source:next,notices} = await portableImages.document(candidate,target,'repair',target,checked);
  validate(next,target,live && !state.saved);
  const result = {path:target, revision, changed:source!==next, issues:await diagnostics(next,target), ...imports,
    ...(notices.length && {imageNotices:notices})};
  if (command === 'preview') {
    result.preview = await draw('render',next,target,undefined,opts);
    return result;
  }
  if (opts.preview) result.preview = await draw('render',next,target,undefined,{output:opts.preview,theme:opts.theme});
  if (command==='create' || opts.output || opts.write) {
    if (!opts.write || result.changed) await publish(target,next,opts.write ? source : undefined);
    result.written = true;
    result.revision = hash('sha256',next);
  } else result.source = next;
  return result;
}

try {
  const result = await main(process.argv.slice(2));
  console.log(typeof result === 'string' ? result : JSON.stringify(result,null,2));
} catch (error) {
  console.error(JSON.stringify({error:error.message}));
  process.exitCode = 1;
}
