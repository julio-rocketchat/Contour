import { exec } from "herdr";
import { resolveImagePath } from "./image-paths.js";

export const IMAGE_EXTENSIONS = /\.(?:png|jpe?g|webp|gif|svg|tiff?|hei[cf]|bmp)$/i;

export function imageSize(asset) {
  const scale = Math.min(1, 400 / asset.width, 280 / asset.height);
  return { width: Math.max(32, Math.round(asset.width * scale)), height: Math.max(32, Math.round(asset.height * scale)) };
}

export class ImageStore {
  constructor(home, cx) {
    this.home = home;
    this.cx = cx;
    this.records = new Map();
    this.closed = false;
  }

  async process(action, file, diagramPath) {
    if (/^[A-Za-z][A-Za-z0-9+.-]*:/.test(file)) throw new Error("Import a local image file. Remote URLs and embedded image URIs are not supported by this canvas.");
    const result = await exec("/usr/bin/swift", [`${this.home}/mods/d2-studio/image-assets.swift`, action, file, diagramPath, this.home, "data/d2-studio-images"], { timeout: 30000 });
    if (result.code !== 0) throw new Error(result.stderr.trim() || "Could not load the image.");
    return JSON.parse(result.stdout);
  }

  state(icon, diagramPath) {
    let file;
    try { file = resolveImagePath(icon, diagramPath); }
    catch (error) { return { asset: null, error: error.message, loading: false, promise: Promise.resolve(null) }; }
    let record = this.records.get(file);
    if (record) return record;
    record = { asset: null, error: null, loading: true, promise: null };
    this.records.set(file, record);
    record.promise = this.process("read", file, diagramPath).then(asset => {
      record.asset = asset;
      return asset;
    }, error => {
      record.error = error.message || String(error);
      return null;
    }).finally(() => { record.loading = false; });
    this.cx.spawn(async cx => { await record.promise; if (!this.closed) cx.notify(); });
    return record;
  }

  async importFile(file, diagramPath) {
    const asset = await this.process("import", resolveImagePath(file, diagramPath), diagramPath);
    const record = { asset, error: null, loading: false, promise: Promise.resolve(asset) };
    this.records.set(resolveImagePath(asset.icon, diagramPath), record);
    return asset;
  }

  async ready(nodes) {
    const images = nodes.filter(node => node.icon || node.shape === "image");
    await Promise.all(images.map(node => node.imageState?.promise));
    for (const node of images) if (!node.imageState?.asset) throw new Error(`Image ${node.id}: ${node.imageState?.error || "The image has not loaded."}`);
  }

  invalidate(icon, diagramPath) { this.records.delete(resolveImagePath(icon, diagramPath)); }
  close() { this.closed = true; }
}
