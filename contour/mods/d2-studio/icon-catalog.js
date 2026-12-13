import { normalizePath } from "./paths.js";

const ALIASES = {
  k8s: "kubernetes", kube: "kubernetes", aws: "amazon web services", amazon: "aws",
  gcp: "google cloud", google: "gcp", azure: "microsoft azure", msft: "microsoft",
  cncf: "cloud native computing foundation", db: "database", databases: "database",
  postgres: "postgresql", postgre: "postgresql", js: "javascript", ts: "typescript",
  auth: "authentication authorization identity", iam: "identity access management",
  s3: "simple storage service", ec2: "elastic compute cloud", vpc: "virtual private cloud",
};

function normalized(value) {
  return String(value || "").normalize("NFKD").replace(/[\u0300-\u036f]/g, "")
    .toLowerCase().replace(/[^a-z0-9\u0080-\uffff]+/g, " ").trim();
}

export function iconKeywords(icon, pack) {
  const words = normalized([icon.id, icon.name, icon.category, pack.name, ...(icon.tags || [])].join(" "));
  const expanded = [];
  for (const word of words.split(" ")) if (Object.hasOwn(ALIASES, word)) expanded.push(ALIASES[word]);
  return expanded.length ? `${words} ${expanded.join(" ")}` : words;
}

export function iconQuery(query) {
  const tokens = normalized(query).split(" ").filter(Boolean);
  return words => tokens.every(token => words.includes(token) || Object.hasOwn(ALIASES, token) && words.includes(ALIASES[token]));
}

export function iconAsset(icon, appearance) {
  return icon?.variants?.[appearance] || icon?.asset || null;
}

export async function metadata(home, path, readTextFile) {
  const root = `${home}/data/d2-studio-icon-packs/`;
  if (typeof path === "string") path = normalizePath(path);
  if (typeof path !== "string" || !path.startsWith(root) || path.slice(root.length).split("/").some(part => !part || part === "." || part === "..")) {
    throw new Error("Invalid icon-library metadata path.");
  }
  const source = await readTextFile(path);
  if (source === null) throw new Error("Icon-library metadata is missing. Reopen the library to prepare it again.");
  return JSON.parse(source);
}

export async function readPages(home, paths, readTextFile) {
  if (!Array.isArray(paths) || paths.length > 2000) throw new Error("Invalid icon-library metadata pages.");
  const result = [];
  for (const path of paths) {
    const page = await metadata(home, path, readTextFile);
    if (!Array.isArray(page)) throw new Error("Invalid icon-library metadata page.");
    for (const item of page) result.push(item);
  }
  return result;
}

export async function readIconIndex(home, indexPath, readTextFile) {
  const index = await metadata(home, indexPath, readTextFile);
  if (index.version !== 1 || !Array.isArray(index.packs) || index.packs.length > 100) throw new Error("Unsupported icon-library index.");
  const icons = await readPages(home, index.pages, readTextFile);
  if (icons.length > 20000) throw new Error("The local icon library exceeds its size limit.");
  return { packs: index.packs, icons };
}
