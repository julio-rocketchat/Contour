import { helper, withInput } from "./platform.js";
import { d2Images } from "./d2-images.js";
import { isAbsolutePath } from "./paths.js";
import { resolveImagePath } from "./image-paths.js";

export const IMAGE_EXTENSIONS = /\.(?:png|jpe?g|webp|gif|svg|tiff?|hei[cf]|bmp)$/i;

export function imageSize(asset) {
  const scale = Math.min(1, 400 / asset.width, 280 / asset.height);
  return { width: Math.max(32, Math.round(asset.width * scale)), height: Math.max(32, Math.round(asset.height * scale)) };
}

export class ImageStore {
  constructor(home, cx) {
    this.home = home;
    this.d2 = d2Images(home, helper, withInput);
    this.cx = cx;
    this.records = new Map();
    this.closed = false;
  }

  async read(file, diagramPath) {
    if (!isAbsolutePath(file)) throw new Error("Choose an absolute local image path.");
    return JSON.parse(await helper("image_assets", ["read", file, diagramPath, this.home, "data/d2-studio-images"]));
  }

  state(icon, diagramPath) {
    let file;
    try { file = resolveImagePath(icon, diagramPath); }
    catch (error) { return { asset: null, error: error.message, loading: false, promise: Promise.resolve(null) }; }
    let record = this.records.get(file);
    if (record) return record;
    record = { asset: null, error: null, loading: true, promise: null };
    this.records.set(file, record);
    record.promise = this.read(file, diagramPath).then(asset => {
      record.asset = asset;
      return asset;
    }, error => {
      record.error = error.message || String(error);
      return null;
    }).finally(() => { record.loading = false; });
    this.cx.spawn(async cx => { await record.promise; if (!this.closed) cx.notify(); });
    return record;
  }

  async importFile(file, diagramPath, sourcePath = diagramPath) {
    const [asset] = await this.d2.prepare([resolveImagePath(file, sourcePath)], diagramPath, "copy");
    const record = { asset, error: null, loading: false, promise: Promise.resolve(asset) };
    this.records.set(resolveImagePath(asset.icon, diagramPath), record);
    return asset;
  }

  async ready(nodes) {
    const images = nodes.filter(node => node.icon || node.shape === "image");
    await Promise.all(images.map(node => node.imageState?.promise));
    for (const node of images) if (!node.imageState?.asset) throw new Error(`Image ${node.id}: ${node.imageState?.error || "The image has not loaded."}`);
  }

  invalidate(icon, diagramPath) {
    // Rejected references never entered the cache; state() reports their error.
    let file;
    try { file = resolveImagePath(icon, diagramPath); } catch { return; }
    this.records.delete(file);
  }
  close() { this.closed = true; }
}
