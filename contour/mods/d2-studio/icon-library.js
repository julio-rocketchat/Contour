import { readTextFile } from "herdr";
import { helper } from "./platform.js";
import { isAbsolutePath, normalizePath } from "./paths.js";
import { iconAsset, iconKeywords, iconQuery, metadata, readIconIndex, readPages } from "./icon-catalog.js";

const FAVORITES_KEY = "iconLibrary:favorites:v1";
const RECENTS_KEY = "iconLibrary:recents:v1";
const MAX_FAVORITES = 20000;
const MAX_RECENTS = 100;
function storedIds(key, maximum) {
  try {
    const value = JSON.parse(localStorage.getItem(key) || "[]");
    return Array.isArray(value) ? Array.from(new Set(value.filter(id => typeof id === "string" && id.length <= 200))).slice(0, maximum) : [];
  } catch (_) { return []; }
}

export class IconLibrary {
  constructor(home) {
    this.home = home.replace(/\/+$/, "");
    this.icons = [];
    this.packs = [];
    this.loaded = false;
    this._loading = null;
    this._mutations = Promise.resolve();
    this._favorites = new Set(storedIds(FAVORITES_KEY, MAX_FAVORITES));
    this._recents = storedIds(RECENTS_KEY, MAX_RECENTS);
    this._byId = new Map();
    this._search = new Map();
    this._categories = new Map();
  }

  async _command(action, value) {
    const args = [action, this.home];
    if (value !== undefined) args.push(value);
    const descriptor = JSON.parse(await helper("icon-packs", args, 600000));
    if (!isAbsolutePath(descriptor.home)) throw new Error("Invalid canonical icon-library home.");
    this.home = normalizePath(descriptor.home);
    return descriptor;
  }

  async _adopt(indexPath) {
    const { icons, packs } = await readIconIndex(this.home, indexPath, readTextFile);
    const packsById = new Map(packs.map(pack => [pack.id, pack]));
    const byId = new Map(), search = new Map(), categories = new Map([["all", new Set()]]);
    for (const icon of icons) {
      const pack = packsById.get(icon.packId);
      if (!pack || byId.has(icon.id)) throw new Error("Invalid or duplicate icon-library record.");
      byId.set(icon.id, icon);
      search.set(icon.id, iconKeywords(icon, pack));
      if (!categories.has(icon.packId)) categories.set(icon.packId, new Set());
      categories.get(icon.packId).add(icon.category);
      categories.get("all").add(icon.category);
    }
    // Nothing observable changes until every page and search record is ready.
    Object.assign(this, { icons, packs, _byId: byId, _search: search, _categories: categories, loaded: true });
  }

  async load() {
    if (this.loaded) return this;
    if (!this._loading) {
      this._loading = (async () => {
        const descriptor = await this._command("load");
        await this._adopt(descriptor.indexPath);
        return this;
      })().finally(() => { this._loading = null; });
    }
    return this._loading;
  }

  categories(pack = "all") {
    return Array.from(this._categories.get(pack) || []).sort((a, b) => a < b ? -1 : a > b ? 1 : 0);
  }

  search({ query = "", pack = "all", category = "all", mode = "all", offset = 0, limit = 48 } = {}) {
    const matches = iconQuery(query);
    const recent = mode === "recent" || mode === "recents";
    const favorite = mode === "favorite" || mode === "favorites";
    const source = recent ? this._recents.map(id => this._byId.get(id)).filter(Boolean) : this.icons;
    offset = Number.isFinite(offset) ? Math.max(0, Math.floor(offset)) : 0;
    limit = Number.isFinite(limit) ? Math.max(1, Math.min(240, Math.floor(limit))) : 48;
    const items = [];
    let total = 0;
    for (const icon of source) {
      if (pack !== "all" && icon.packId !== pack || category !== "all" && icon.category !== category) continue;
      if (favorite && !this._favorites.has(icon.id)) continue;
      if (!matches(this._search.get(icon.id))) continue;
      if (total >= offset && items.length < limit) items.push(icon);
      total++;
    }
    return { items, total };
  }

  toggleFavorite(id) {
    if (this._favorites.has(id)) this._favorites.delete(id);
    else {
      if (typeof id !== "string" || id.length > 200 || this._favorites.size >= MAX_FAVORITES) return false;
      this._favorites.add(id);
    }
    localStorage.setItem(FAVORITES_KEY, JSON.stringify(Array.from(this._favorites)));
    return this._favorites.has(id);
  }

  isFavorite(id) { return this._favorites.has(id); }

  recordUse(id) {
    if (typeof id !== "string" || id.length > 200) return;
    this._recents = [id, ...this._recents.filter(value => value !== id)].slice(0, MAX_RECENTS);
    localStorage.setItem(RECENTS_KEY, JSON.stringify(this._recents));
  }

  asset(icon, appearance) {
    const record = typeof icon === "string" ? this._byId.get(icon) : icon;
    return iconAsset(record, appearance);
  }

  _mutate(operation) {
    const result = this._mutations.then(operation);
    this._mutations = result.catch(() => {});
    return result;
  }

  _import(action, path) {
    return this._mutate(async () => {
      await this.load();
      const descriptor = await this._command(action, path);
      try {
        const report = await metadata(this.home, descriptor.reportPath, readTextFile);
        const skipped = await readPages(this.home, report.skippedPages, readTextFile);
        const warnings = await readPages(this.home, report.warningPages, readTextFile);
        await this._adopt(descriptor.indexPath);
        return { pack: report.pack, imported: report.imported, skipped, warnings };
      } catch (cause) {
        this.loaded = false;
        const error = new Error(`Icons were imported, but the library could not refresh: ${cause.message || cause}. Reopen the library to reload.`);
        error.committed = true;
        throw error;
      }
    });
  }

  importFolder(path) { return this._import("import-folder", path); }
  importZip(path) { return this._import("import-zip", path); }

  removePack(id) {
    return this._mutate(async () => {
      await this.load();
      const descriptor = await this._command("remove", id);
      try {
        await this._adopt(descriptor.indexPath);
      } catch (cause) {
        this.loaded = false;
        const error = new Error(`The pack was removed, but the library could not refresh: ${cause.message || cause}. Reopen the library to reload.`);
        error.committed = true;
        throw error;
      }
    });
  }
}
