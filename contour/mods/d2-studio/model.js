import { SEP, parent, leaf, depth, child, frameBounds, selectedTree } from "./hierarchy.js";
// A source-preserving editor for flat D2 documents. Unsupported syntax is kept,
// reported by parseDocument, and never silently rewritten by a mutation.
import { shapeNames as SHAPES } from "./shapes.js";
const ATTRS = new Set([
  "label", "shape", "width", "height", "top", "left", "style", "icon", "tooltip", "link", "near", "class",
  "direction", "constraint", "grid-rows", "grid-columns", "grid-gap", "vertical-gap", "horizontal-gap",
]);
const RESERVED = new Set([
  ...ATTRS, "vars", "classes", "layers", "scenarios", "steps", "legend", "suspend", "animated", "theme", "layout-engine", "source-arrowhead", "target-arrowhead",
]);
const SIMPLE_ID = /^[A-Za-z_][A-Za-z0-9_-]*$/;
const own = (object, key) => Object.prototype.hasOwnProperty.call(object, key);
import { distributeRoutes } from "./connectors.js";
const EDGE_DEFAULTS = { routing: "adaptive", bend: 60, via: null, sourcePort: null, targetPort: null };
const TEXT_METADATA = new Set(["textAlign", "verticalAlign", "wrap", "sketch"]);
const EDGE_METADATA = new Set([...Object.keys(EDGE_DEFAULTS), ...TEXT_METADATA, "labelOffset", "waypoints", "cornerRadius", "headSize", "labelPlate"]);
const EDGE_ATTRIBUTES = { label: "label", stroke: "style.stroke", width: "style.stroke-width", dash: "style.stroke-dash", startHead: "source-arrowhead.shape", endHead: "target-arrowhead.shape" };
const PORTS = new Set(["top", "right", "bottom", "left"]);
const ANCHOR_MARKER = /#[ \t]*@d2-studio-anchor(?=[ \t]|$)/;
const TEXT_ATTRIBUTES = { fontFamily: "style.font", fontSize: "style.font-size", fontColor: "style.font-color", bold: "style.bold", italic: "style.italic" };
const TEXT_ALIASES = Object.fromEntries(Object.entries(TEXT_ATTRIBUTES).map(([field, path]) => [path, field]));
const COLOR_NAMES = new Set(("aliceblue antiquewhite aqua aquamarine azure beige bisque black blanchedalmond blue blueviolet brown burlywood cadetblue chartreuse chocolate coral cornflowerblue cornsilk crimson cyan darkblue darkcyan darkgoldenrod darkgray darkgreen darkgrey darkkhaki darkmagenta darkolivegreen darkorange darkorchid darkred darksalmon darkseagreen darkslateblue darkslategray darkslategrey darkturquoise darkviolet deeppink deepskyblue dimgray dimgrey dodgerblue firebrick floralwhite forestgreen fuchsia gainsboro ghostwhite gold goldenrod gray green greenyellow grey honeydew hotpink indianred indigo ivory khaki lavender lavenderblush lawngreen lemonchiffon lightblue lightcoral lightcyan lightgoldenrodyellow lightgray lightgreen lightgrey lightpink lightsalmon lightseagreen lightskyblue lightslategray lightslategrey lightsteelblue lightyellow lime limegreen linen magenta maroon mediumaquamarine mediumblue mediumorchid mediumpurple mediumseagreen mediumslateblue mediumspringgreen mediumturquoise mediumvioletred midnightblue mintcream mistyrose moccasin navajowhite navy oldlace olive olivedrab orange orangered orchid palegoldenrod palegreen paleturquoise palevioletred papayawhip peachpuff peru pink plum powderblue purple rebeccapurple red rosybrown royalblue saddlebrown salmon sandybrown seagreen seashell sienna silver skyblue slateblue slategray slategrey snow springgreen steelblue tan teal thistle tomato transparent turquoise violet wheat white whitesmoke yellow yellowgreen").split(" "));

export function validateColor(value, field) {
  if (typeof value !== "string" || !/^#[0-9a-f]{3}(?:[0-9a-f]{3})?$/i.test(value) && !COLOR_NAMES.has(value.toLowerCase())) {
    throw new Error(`${field} must be a supported CSS color name or a 3- or 6-digit hex color.`);
  }
}

function validateText(field, value) {
  if (field === "fontFamily" && !["sans", "mono"].includes(value)) throw new Error("fontFamily must be sans or mono.");
  if (field === "fontSize" && (!Number.isInteger(value) || value < 8 || value > 100)) throw new Error("fontSize must be an integer from 8 to 100.");
  if (field === "fontColor") validateColor(value, field);
  if (["bold", "italic", "wrap", "sketch"].includes(field) && typeof value !== "boolean") throw new Error(field+" must be a boolean.");
  if (field === "textAlign" && !["left", "center", "right"].includes(value)) throw new Error("textAlign must be left, center, or right.");
  if (field === "verticalAlign" && !["top", "middle", "bottom"].includes(value)) throw new Error("verticalAlign must be top, middle, or bottom.");
  return value;
}

function validateIcon(value) {
  if (typeof value !== "string" || !value.trim()) throw new Error("icon must be a nonempty image reference string.");
  return value;
}

function textChange(key, value, attributes, metadata) {
  const field = TEXT_ALIASES[key] || key;
  if (!own(TEXT_ATTRIBUTES, field) && !TEXT_METADATA.has(field)) return false;
  validateText(field, value);
  if (TEXT_METADATA.has(field)) metadata[field] = value;
  else attributes.set(TEXT_ATTRIBUTES[field], field === "fontFamily" && value === "sans" ? null : JSON.stringify(value));
  return true;
}

function readTextAttribute(target, path, value, warn) {
  const field = TEXT_ALIASES[path];
  if (!field) return false;
  try {
    const parsed = field === "fontSize" ? Number(value) : field === "bold" || field === "italic" ? value === "true" ? true : value === "false" ? false : value : value;
    // D2 itself permits mono only; a source sans value is not a valid native style.
    if (field === "fontFamily" && parsed !== "mono") throw new Error("Native style.font must be mono.");
    target[field] = validateText(field, parsed);
  } catch (error) { warn(`Invalid ${path} uses a canvas default; its source is preserved. ${error.message}`); }
  return true;
}

function pointCoordinates(point, name) {
  if (!point || typeof point !== "object" || Array.isArray(point) ||
    Object.keys(point).length !== 2 || !own(point, "x") || !own(point, "y") ||
    typeof point.x !== "number" || !Number.isFinite(point.x) ||
    typeof point.y !== "number" || !Number.isFinite(point.y)) {
    throw new Error(`${name} must contain only finite numeric x and y coordinates.`);
  }
  return point;
}

function validateMetadata(value) {
  if (!value || typeof value !== "object" || Array.isArray(value)) throw new Error("Contour edge metadata must be a JSON object.");
  for (const [key, item] of Object.entries(value)) {
    if (!EDGE_METADATA.has(key)) throw new Error(`Unsupported Contour edge metadata field: ${key}.`);
    if (TEXT_METADATA.has(key)) validateText(key, item);
    if (key === "routing" && !["adaptive", "straight", "curved"].includes(item)) throw new Error("Edge routing must be adaptive, straight, or curved.");
    if (key==="cornerRadius" && (!Number.isFinite(item) || item<0 || item>100)) throw new Error("Corner radius must be 0-100.");
    if (key==="headSize" && (!Number.isFinite(item) || item<1 || item>50)) throw new Error("Arrowhead size must be 1-50.");
    if (key==="labelPlate" && typeof item!=="boolean") throw new Error("Invalid label background.");
    if (key === "bend" && (typeof item !== "number" || !Number.isFinite(item))) throw new Error("Edge bend must be a finite number.");
    if ((key === "via" || key === "labelOffset") && item !== null) pointCoordinates(item, `Edge ${key}`);
    if (key === "waypoints") {
      if (!Array.isArray(item)) throw new Error("Expected a list of waypoints.");
      for (const point of item) pointCoordinates(point, "Arrow waypoint");
    }
    if ((key === "sourcePort" || key === "targetPort") && item !== null && !PORTS.has(item)) throw new Error(`${key} must be null, top, right, bottom, or left.`);
  }
  return value;
}

function edgeChanges(changes, endpoints = true) {
  if (!changes || typeof changes !== "object" || Array.isArray(changes)) throw new Error("Edge changes must be an attribute object.");
  const attributes = new Map(), metadata = {};
  function put(key, value) {
    if (textChange(key, value, attributes, metadata)) return;
    if (key === "operator") {
      if (!["->", "--", "<->"].includes(value)) throw new Error("Invalid D2 connection type.");
      return;
    }
    if (["startHead","endHead"].includes(key) && !["triangle","diamond","circle","arrow","box", "cf-one", "cf-many"].includes(value)) throw new Error("Unsupported arrowhead.");
    if (EDGE_METADATA.has(key)) metadata[key] = value;
    else if (own(EDGE_ATTRIBUTES, key)) {
      if ((key === "label" || key === "stroke") && typeof value !== "string") throw new Error(`Edge ${key} must be a string.`);
      if (key === "width" && value === null) { attributes.set(EDGE_ATTRIBUTES.width, null); return; }
      if (key === "width" && (typeof value !== "number" || !Number.isFinite(value) || value < 0)) throw new Error("Edge width must be a nonnegative finite number.");
      if (key === "dash" && typeof value !== "boolean") throw new Error("Edge dash must be a boolean.");
      attributes.set(EDGE_ATTRIBUTES[key], key === "dash" ? (value ? "4" : "0") : JSON.stringify(value));
    } else if (endpoints && (key === "source" || key === "target")) idText(value);
    else if (endpoints && (key === "sourcePoint" || key === "targetPoint")) pointCoordinates(value, key);
    else throw new Error(`Unsupported edge attribute: ${key}.`);
  }
  for (const [key, value] of Object.entries(changes)) {
    if (key === "style") {
      if (!value || typeof value !== "object" || Array.isArray(value)) throw new Error("style must be an attribute object.");
      for (const [name, item] of Object.entries(value)) put(`style.${name}`, item);
    } else put(key, value);
  }
  validateMetadata(metadata);
  return { attributes, metadata };
}

function decode(text) {
  const quote = text[0];
  if ((quote === '"' || quote === "'") && text[text.length - 1] === quote) {
    text = text.slice(1, -1);
    return text.replace(/\\(u[0-9a-fA-F]{4}|[\s\S])/g, (_, c) => c.length === 5 && c[0] === "u" ? String.fromCharCode(parseInt(c.slice(1), 16)) : ({ n: "\n", r: "\r", t: "\t", b: "\b", f: "\f" }[c] ?? c));
  }
  return text.replace(/\\([\s\S])/g, "$1");
}

function lex(source) {
  const tokens = [], comments = [], warnings = [];
  let fatal = false, i = 0;
  const push = (kind, start, end) => tokens.push({ kind, start, end, text: source.slice(start, end) });
  while (i < source.length) {
    const start = i, c = source[i];
    if (c === " " || c === "\t" || c === "\r") { i++; continue; }
    if (c === "\\" && (source[i + 1] === "\n" || source.slice(i + 1, i + 3) === "\r\n")) {
      i += source[i + 1] === "\r" ? 3 : 2;
      continue;
    }
    if (source.slice(i, i + 3) === '"""') {
      const end = source.indexOf('"""', i + 3);
      if (end < 0) { warnings.push("Unterminated block comment; source edits are disabled."); fatal = true; break; }
      i = end + 3;
      continue;
    }
    if (c === "#") {
      while (i < source.length && source[i] !== "\n" && !(source[i] === "\r" && source[i + 1] === "\n")) i++;
      comments.push({ start, end: i });
      continue;
    }
    if (c === '"' || c === "'") {
      i++;
      while (i < source.length && source[i] !== c) { if (source[i] === "\\") i++; i++; }
      if (i >= source.length) { warnings.push("Unterminated quoted string; source edits are disabled."); fatal = true; }
      else i++;
      push("string", start, i);
      continue;
    }
    // D2 block strings use a run of pipes as their delimiter, optionally
    // followed by a language tag. Keep their contents opaque to the scanner.
    if (c === "|") {
      while (source[i] === "|") i++;
      const delimiter = source.slice(start, i), end = source.indexOf(delimiter, i);
      if (end < 0) { warnings.push("Unterminated block string; source edits are disabled."); fatal = true; i = source.length; }
      else i = end + delimiter.length;
      push("blockString", start, i);
      continue;
    }
    const arrow = ["<->", "->", "<-", "--"].find(value => source.startsWith(value, i));
    if (arrow) { i += arrow.length; push("arrow", start, i); continue; }
    if ("{}:.;\n()[]".includes(c)) { i++; push(c, start, i); continue; }
    while (i < source.length) {
      if (source[i] === "\\" && i + 1 < source.length) { i += 2; continue; }
      if (/[\s{}:.;#'"|()[\]]/.test(source[i]) || ["<->", "->", "<-", "--"].some(value => source.startsWith(value, i))) break;
      i++;
    }
    if (i === start) i++;
    push("word", start, i);
  }
  return { tokens, comments, warnings, fatal };
}

function scan(source) {
  const result = lex(source), { tokens, warnings } = result;
  let cursor = 0;
  function scope(nested) {
    const statements = [];
    while (cursor < tokens.length) {
      if (tokens[cursor].kind === "\n" || tokens[cursor].kind === ";") { cursor++; continue; }
      if (tokens[cursor].kind === "}") {
        if (nested) break;
        warnings.push("Unmatched closing brace; source edits are disabled."); result.fatal = true; cursor++; continue;
      }
      const statement = { head: [], children: null, open: null, close: null, start: tokens[cursor].start, end: tokens[cursor].end };
      while (cursor < tokens.length) {
        const token = tokens[cursor];
        if (token.kind === "\n" || token.kind === ";" || token.kind === "}") break;
        if (token.kind === "{") {
          statement.open = token;
          cursor++;
          statement.children = scope(true);
          if (tokens[cursor]?.kind === "}") { statement.close = tokens[cursor++]; statement.end = statement.close.end; }
          else { warnings.push("Unterminated block; source edits are disabled."); result.fatal = true; }
          // A block ends its declaration; a following declaration may share a line.
          break;
        }
        statement.head.push(token); statement.end = token.end; cursor++;
      }
      const colon = statement.head.findIndex(token => token.kind === ":");
      statement.key = colon < 0 ? statement.head : statement.head.slice(0, colon);
      statement.value = colon < 0 ? [] : statement.head.slice(colon + 1);
      statement.hasColon = colon >= 0;
      statements.push(statement);
    }
    return statements;
  }
  result.statements = scope(false);
  return result;
}

function keyParts(tokens) {
  if (!tokens.length || tokens.length % 2 === 0) return null;
  const parts = [];
  for (let i = 0; i < tokens.length; i++) {
    const token = tokens[i];
    if (i % 2) { if (token.kind !== ".") return null; }
    else {
      if (token.kind !== "string" && (token.kind !== "word" || !SIMPLE_ID.test(token.text))) return null;
      parts.push(decode(token.text));
    }
  }
  return parts;
}

function scalar(source, tokens) {
  if (!tokens.length || tokens.some(token => token.kind === "blockString")) return null;
  return decode(source.slice(tokens[0].start, tokens[tokens.length - 1].end).trim());
}

function reference(tokens) {
  const parts = keyParts(tokens);
  return parts?.length && parts.every(p=>!RESERVED.has(p) && p !== "_") ? {id:parts.join(SEP),start:tokens[0].start,end:tokens[tokens.length-1].end} : null;
}

function edgeStatement(statement) {
  if (!statement.key.some(token => token.kind === "arrow")) return null;
  const endpoints = [], operators = [];
  let start = 0;
  for (let i = 0; i <= statement.key.length; i++) {
    if (i === statement.key.length || statement.key[i].kind === "arrow") {
      const endpoint = reference(statement.key.slice(start, i));
      if (!endpoint) return { unsupported: true };
      endpoints.push(endpoint);
      if (i < statement.key.length) operators.push(statement.key[i].text);
      start = i + 1;
    }
  }
  return { statement, endpoints, operators, segments: [] };
}

function nodeBlockSupported(statement) {
  return !statement.children || statement.children.every(child => {
    const parts = keyParts(child.key);
    return parts && ATTRS.has(parts[0]) && !child.key.some(token => token.kind === "arrow");
  });
}

function trailingComment(source, comments, end) {
  let low = 0, high = comments.length;
  while (low < high) {
    const middle = (low + high) >>> 1;
    if (comments[middle].start < end) low = middle + 1;
    else high = middle;
  }
  const comment = comments[low];
  return comment && /^[ \t;]*$/.test(source.slice(end, comment.start)) ? comment : null;
}

function inspectEdge(source, chain, document, warn) {
  chain.attributes = new Map();
  chain.fontAttributes = [];
  chain.metadata = {};
  chain.widthAttributes = [];
  chain.comment = trailingComment(source, document.comments, chain.statement.end);
  chain.marker = null;
  if (chain.comment) {
    const text = source.slice(chain.comment.start, chain.comment.end), marker = /#[ \t]*@d2-studio(?=[ \t]|$)/.exec(text);
    if (marker) {
      chain.marker = chain.comment.start + marker.index;
      try { chain.metadata = validateMetadata(JSON.parse(text.slice(marker.index + marker[0].length).trim())); }
      catch (error) {
        document.fatal = true;
        warn(`Invalid # @d2-studio edge metadata: ${error.message} Source edits are disabled; correct the trailing metadata comment first.`);
      }
    }
  }
  const values = { label: scalar(source, chain.statement.value) ?? "" };
  if (chain.statement.value.length) chain.attributes.set("label", { tokens: chain.statement.value, value: scalar(source, chain.statement.value) });
  function attribute(statement, prefix = "") {
    const parts = keyParts(statement.key);
    if (!parts) { warn("Unknown edge attributes are preserved but not represented on the canvas."); return; }
    const path = prefix + parts.join(".");
    if (statement.value.length) {
      const value = scalar(source, statement.value);
      chain.attributes.set(path, { statement, tokens: statement.value, value });
      if (path === "style.font") chain.fontAttributes.push(statement);
      if (path === "style.stroke-width") chain.widthAttributes.push(statement);
      if (value === null) warn(`Block-string edge ${path} is preserved but not displayed or editable.`);
      else if (path === "label") values.label = value;
      else if (path === "style.stroke") values.stroke = value;
      else if (path === "source-arrowhead.shape") values.startHead = value;
      else if (path === "target-arrowhead.shape") values.endHead = value;
      else if (path === "style.stroke-width" || path === "style.stroke-dash") {
        const number = Number(value);
        if (value === "" || !Number.isFinite(number) || number < 0) warn(`Invalid edge ${path} uses a canvas default; its source is preserved.`);
        else if (path === "style.stroke-width") values.width = number;
        else { values.dash = number > 0; values.dashLength = number; }
      } else if (!readTextAttribute(values, path, value, warn)) warn(`Edge attribute ${path} is preserved but not represented on the canvas.`);
    }
    if (statement.children) {
      if (!["style","source-arrowhead","target-arrowhead"].includes(path)) warn("Custom edge attributes are preserved in source.");
      for (const child of statement.children) attribute(child, `${path}.`);
    }
  }
  for (const child of chain.statement.children || []) attribute(child);
  if (chain.statement.value.some(token => token.kind === "blockString")) warn("Block-string edge labels are preserved but not displayed or editable.");
  return values;
}

function inspectNodeText(source, statement, record, document, warn) {
  const comment = trailingComment(source, document.comments, statement.end);
  const text = comment && source.slice(comment.start, comment.end);
  const marker = text && /#[ \t]*@d2-studio-text(?=[ \t]|$)/.exec(text);
  if (!marker) return;
  try {
    const metadata = JSON.parse(text.slice(marker.index + marker[0].length).trim());
    if (!metadata || typeof metadata !== "object" || Array.isArray(metadata)) throw new Error("Expected an object.");
    for (const [field, value] of Object.entries(metadata)) {
      if (!TEXT_METADATA.has(field)) throw new Error(`Unsupported text metadata field: ${field}.`);
      validateText(field, value);
    }
    record.textMarkers.push({ start: comment.start + marker.index, valueStart: comment.start + marker.index + marker[0].length, end: comment.end, metadata });
    Object.assign(record.node, metadata);
  } catch (error) {
    document.fatal = true;
    warn(`Invalid # @d2-studio-text metadata: ${error.message} Source edits are disabled; correct the trailing metadata comment first.`);
  }
}

let lastSource, lastModel;
function inspect(source) {
  if (lastModel && source === lastSource) return lastModel;
  const model = indexDocument(source);
  lastSource = source;
  lastModel = model;
  return model;
}

function indexDocument(source) {
  if (typeof source !== "string") throw new Error("D2 source must be a string.");
  const document = scan(source), warnings = document.warnings;
  const nodes = new Map(), blocked = new Set(), used = new Set(), edges = [], chains = [], unsupported = [];
  const events = [];
  const warn = message => { if (!warnings.includes(message)) warnings.push(message); };
  for (const statement of document.statements) {
    const parts = keyParts(statement.key), edge = edgeStatement(statement);
    if (edge) {
      if (edge.unsupported) {
        unsupported.push(statement);
        for (const token of statement.key) if (token.kind === "word" || token.kind === "string") used.add(decode(token.text));
        warn("Nested endpoints, ports, and edge selectors are not editable; their source is preserved.");
      }
      else { chains.push(edge); events.push({ edge }); for (const endpoint of edge.endpoints) used.add(endpoint.id); }
      continue;
    }
    if (!parts) {
      if (statement.key.length && statement.key.every(token => token.kind === "word" || token.kind === "string")) {
        used.add(decode(source.slice(statement.key[0].start, statement.key[statement.key.length - 1].end)));
      }
      unsupported.push(statement);
      warn("Unsupported declaration or unquoted complex ID is preserved; use quoted flat IDs for canvas editing.");
      continue;
    }
    const id = parts[0];
    if (RESERVED.has(id)) {
      const layoutConfigOnly = id === "vars" && (
        (parts.join(".") === "vars.d2-config.layout-engine" && statement.value.length > 0) ||
        (parts.length === 1 && statement.children?.length === 1 &&
          keyParts(statement.children[0].key)?.join(".") === "d2-config" &&
          statement.children[0].children?.every(child => keyParts(child.key)?.join(".") === "layout-engine"))
      );
      if (!layoutConfigOnly && ["vars", "classes", "style", "layers", "scenarios", "steps", "legend", "theme", "grid-rows", "grid-columns", "near", "constraint"].includes(id)) {
        warn(`Root ${id} is preserved but not evaluated by the flat canvas.`);
      }
      continue;
    }
    const attrIndex = parts.findIndex((part,i)=>i>0 && ATTRS.has(part));
    const path = attrIndex < 0 ? parts : parts.slice(0,attrIndex);
    const fullId = path.join(SEP);
    used.add(fullId);
    if (attrIndex < 0 && !nodeBlockSupported(statement)) {
      blocked.add(id); unsupported.push(statement);
      warn("Nested block " + id + " preserved. Use Insert & arrange → Edit nested blocks to convert to dotted keys and arrange the diagram.");
      continue;
    }
    events.push({ id:fullId, parts:[fullId,...parts.slice(path.length)], statement });
  }
  function ensure(id) {
    if (blocked.has(id)) return null;
    if (!nodes.has(id)) {
      const scope = parent(id);
      if (scope) {
        const outer = ensure(scope);
        if (!outer) return null;
        outer.node.container = true;
        used.add(scope);
      }
      const index = nodes.size;
      nodes.set(id, { node: { id, label: id, shape: "rectangle", x: (index % 3) * 260 + 80, y: Math.floor(index / 3) * 180 + 80, width: 160, height: 80 }, declarations: [], attributes: new Map(), anchorMarkers: [], fontAttributes: [], iconAttributes: [], textMarkers: [] });
      nodes.get(id).node.label = leaf(id);
    }
    return nodes.get(id);
  }
  function attribute(record, path, statement) {
    if (path === "icon" || path.startsWith("icon.")) record.iconAttributes.push(statement);
    if (statement.value.length) {
      const value = scalar(source, statement.value);
      if (path === "label" && statement.value.length === 1 && statement.value[0].kind === "blockString") {
        const block = /^(\|+)([a-zA-Z0-9_+-]+)[ \t]*\r?\n([\s\S]*?)\r?\n[ \t]*\1$/.exec(statement.value[0].text);
        if (block) {
          const lines = block[3].split(/\r?\n/);
          const indent = lines.filter(s=>s.trim()).reduce((min,s)=>Math.min(min,s.search(/\S/)),Infinity);
          record.node.label = lines.map(s=>s.slice(indent)).join("\n");
          record.node.blockLanguage = block[2];
          record.attributes.set(path,{statement,tokens:statement.value,value:record.node.label});
          return;
        }
      }
      record.attributes.set(path, { statement, tokens: statement.value, value });
      if (path === "style.font") record.fontAttributes.push(statement);
      if (value === null) warn(`Block-string ${path} on ${record.node.id} is preserved but not rendered or editable.`);
      else if (["left", "top", "width", "height"].includes(path)) {
        const number = Number(value);
        if (Number.isFinite(number) && value !== "" && (!["width", "height"].includes(path) || number > 0)) {
          record.node[({ left: "x", top: "y" })[path] || path] = number;
        } else warn(`Non-numeric or invalid ${path} on ${record.node.id} uses a canvas default; source is preserved.`);
      } else if (path === "label") {
        record.node.label = value;
        delete record.node.blockLanguage;
        if (value.includes("${") || statement.value[0].text.startsWith("@")) warn(`Variables and imports on ${record.node.id} are preserved but not evaluated.`);
      }
      else if (path === "icon") {
        record.node.icon = value;
        if (value.includes("${")) warn(`Classes and variable substitutions on ${record.node.id} are preserved but not evaluated.`);
      }
      else if (path === "shape") {
        if (SHAPES.has(value)) record.node.shape = value;
        else warn(`Shape ${value} on ${record.node.id} is shown as a rectangle; its original source is preserved.`);
      } else if (path === "style.fill") record.node.fill = value;
      else if (path === "style.stroke") record.node.stroke = value;
      else if (path === "style.stroke-width") record.node.strokeWidth = Number(value);
      else if (path==="style.opacity" && value!=="" && Number(value)>=0 && Number(value)<=1) record.node.opacity=Number(value);
      else if (path === "style.stroke-dash") {
        record.node.dashLength = Number(value);
        record.node.dashed = record.node.dashLength > 0;
      }
      else if (path === "style.shadow") record.node.shadow = value === "true";
      else if (path === "style.border-radius") {
        const radius = Number(value);
        if (value !== "" && Number.isFinite(radius) && radius >= 0) record.node.borderRadius = radius;
      }
      else if (!readTextAttribute(record.node, path, value, warn) && !["link", "tooltip", "direction"].includes(path)) {
        warn(`Attribute ${path} on ${record.node.id} is preserved but not represented on the canvas.`);
      }
    }
    if (statement.children) {
      // Attribute blocks are traversed only as attributes, never as node blocks.
      for (const child of statement.children) {
        const parts = keyParts(child.key);
        if (parts) attribute(record, `${path}.${parts.join(".")}`, child);
        else warn(`Unsupported ${path} attribute syntax on ${record.node.id} is preserved.`);
      }
    }
  }
  for (const event of events) {
    if (event.edge) {
      const chain = event.edge;
      for (const endpoint of chain.endpoints) ensure(endpoint.id);
      const values = inspectEdge(source, chain, document, warn);
      for (let i = 0; i < chain.operators.length; i++) {
        const a = chain.endpoints[i].id, b = chain.endpoints[i + 1].id, operator = chain.operators[i];
        const edge = { id: `edge-${edges.length}`, source: operator === "<-" ? b : a, target: operator === "<-" ? a : b, ...values, ...EDGE_DEFAULTS, ...chain.metadata };
        edge.operator = operator === "<-" ? "->" : operator;
        chain.segments.push(edge);
        edges.push(edge);
        if (blocked.has(a) || blocked.has(b)) warn("Connections to unsupported containers are omitted from the canvas; source is preserved.");
      }
      // Supported native edge attributes are reflected above; unknown ones remain untouched.
      continue;
    }
    const record = ensure(event.id);
    if (!record) continue;
    record.declarations.push(event.statement);
    inspectNodeText(source, event.statement, record, document, warn);
    if (event.parts.length > 1) attribute(record, event.parts.slice(1).join("."), event.statement);
    else {
      if (event.statement.children) {
        const comment = trailingComment(source, document.comments, event.statement.end);
        const marker = comment && ANCHOR_MARKER.exec(source.slice(comment.start, comment.end));
        if (marker) {
          record.node.anchor = true;
          record.anchorMarkers.push({ comment, start: comment.start + marker.index, end: comment.start + marker.index + marker[0].length });
        }
      }
      if (event.statement.hasColon && event.statement.value.length) attribute(record, "label", { ...event.statement, children: null });
      for (const child of event.statement.children || []) {
        const parts = keyParts(child.key);
        if (parts) attribute(record, parts.join("."), child);
      }
    }
  }
  const frames=[], membersByScope=new Map();
  for (const record of nodes.values()) {
    if (record.node.container) frames.push(record);
    const scope=parent(record.node.id);
    if (!scope) continue;
    if (!membersByScope.has(scope)) membersByScope.set(scope,[]);
    membersByScope.get(scope).push(record.node);
  }
  for (const {node,attributes} of frames.reverse()) {
    const members=membersByScope.get(node.id) || [];
    if (members.length && !attributes.has("left")) Object.assign(node,frameBounds(members));
    node.fill ??= "transparent";
  }
  // Grid layout is intentional; asset availability is checked for the exported
  // selection. Everything omitted or substituted above must be surfaced first.
  const renderIssues = warnings.slice();
  for (const { node } of nodes.values()) {
    if (node.shape === "image" && (typeof node.icon !== "string" || !node.icon.trim())) {
      warn(`Image ${node.id} has no usable icon. Set its icon to a local image path or import an image; a missing-image placeholder is shown.`);
    }
  }
  if ([...nodes.values()].some(record => !record.attributes.has("left") || !record.attributes.has("top"))) {
    warn("Unpositioned nodes use a deterministic editor grid, not the D2 layout engine. Moving a node writes native left/top attributes.");
  }
  return { document, nodes, edges, chains, warnings, renderIssues, blocked, used, unsupported };
}

export function declarationRange(source,nodeId,edgeId) {
  const model=inspect(source);
  const span=edgeId?model.chains.find(c=>c.segments.some(e=>e.id===edgeId))?.statement:
    model.nodes.get(nodeId)?.declarations[0] ?? model.chains.flatMap(c=>c.endpoints).find(e=>e.id===nodeId);
  return span && {start:span.start,end:span.end};
}

/** Flat node coordinates are source coordinates or a deterministic grid, not auto-layout. */
export function parseDocument(source) {
  const model = inspect(source);
  return {
    nodes: [...model.nodes.values()].map(record => ({ ...record.node, pinned: record.attributes.has("left") && record.attributes.has("top") })),
    edges: distributeRoutes(model.edges.filter(edge => model.nodes.has(edge.source) && model.nodes.has(edge.target)).map(edge => ({ ...edge,
      ...(edge.via && { via: { ...edge.via } }), ...(edge.labelOffset && { labelOffset: { ...edge.labelOffset } }),
      ...(edge.waypoints && { waypoints: edge.waypoints.map(p=>({...p})) }),
    }))),
    warnings: model.warnings,
    renderIssues: model.renderIssues,
  };
}

// Dagre and ELK reject locked coordinates. Strip only position declarations,
// never matching words inside labels, comments, styles or arbitrary data.
export function autoLayoutSource(source) {
  const { nodes, chains, document } = editable(source);
  const edits = [];
  function remove(statement) {
    let end = statement.end;
    if (source[end] === ";") {
      end++;
      while (source[end] === " " || source[end] === "\t") end++;
    }
    edits.push({ start: statement.start, end, text: "" });
  }
  const position = token => token.kind === "word" && (token.text === "left" || token.text === "top");
  for (const record of nodes.values()) {
    const keyLength = depth(record.node.id)*2-1;
    const manual = token=>position(token) || record.node.container && ["width","height"].includes(token.text);
    const dotted = record.declarations.filter(s=>s.key.length === keyLength+2 && manual(s.key[keyLength+1]));
    for (const statement of record.declarations) {
      if (statement.key.length !== keyLength) continue;
      for (const child of statement.children || []) {
        if (child.key.length === 1 && manual(child.key[0])) remove(child);
      }
    }
    // A dotted position can be the sole declaration of an otherwise empty node.
    if (dotted.length && dotted.length === record.declarations.length) {
      const first = dotted.shift();
      edits.push({start:first.key[keyLength-1].end,end:first.end,text:""});
    }
    for (const statement of dotted) remove(statement);
    for (const marker of record.textMarkers) edits.push({ start: marker.start, end: marker.end, text: "" });
  }
  for (const chain of chains) {
    if (chain.marker != null) edits.push({ start: chain.marker, end: chain.comment.end, text: "" });
  }
  function layout(statements, prefix = "") {
    for (const statement of statements) {
      const path = prefix + keyParts(statement.key)?.join(".");
      if (path === "vars.d2-config.layout-engine" && scalar(source, statement.value) === "tala") {
        edits.push({ start: statement.value[0].start, end: statement.value[statement.value.length - 1].end, text: "dagre" });
      } else if (statement.children && (path === "vars" || path === "vars.d2-config")) {
        layout(statement.children, `${path}.`);
      }
    }
  }
  layout(document.statements);
  return applyEdits(source, edits);
}

function editable(source) {
  const model = inspect(source);
  if (model.document.fatal) throw new Error(model.warnings.join(" "));
  return model;
}

export function assertEditable(source, reindexEdges = false) {
  const model = editable(source);
  if (reindexEdges && model.unsupported.some(statement => statement.key.some(token => token.kind === "arrow"))) {
    throw new Error("Cannot safely renumber arrows while unsupported edge selectors or endpoints may reference them.");
  }
}

// Keep a quoted literal dot distinct from a container path. A double
// hyphen is a D2 operator even between two otherwise simple identifiers.
export function nodeKey(id) {
  return id.split(SEP).map(part => SIMPLE_ID.test(part) && !part.includes("--") ? part : JSON.stringify(part)).join(".");
}

export function parseNodeKey(key) {
  if (typeof key !== "string" || !key || /[\x00-\x1f]|\$\{/.test(key)) throw new Error("Expected a nonempty D2 node ID.");
  const { tokens, fatal } = lex(key);
  const ref = reference(tokens);
  if (fatal || !ref || idText(ref.id) !== key) {
    throw new Error(`Invalid or reserved node ID ${key}. Use a dotted D2 key, quoting complex names.`);
  }
  return ref.id;
}

function idText(id) {
  if (typeof id !== "string") throw new Error("Node IDs must be strings.");
  for (const part of id.split(SEP)) {
    if (!part || /[\x00-\x1f]/.test(part)) throw new Error("Node IDs must be nonempty strings without control characters.");
    if (RESERVED.has(part)) throw new Error(`Node ID ${part} is a reserved D2 declaration; choose another ID.`);
  }
  return nodeKey(id);
}

function changesToAttributes(changes) {
  if (!changes || typeof changes !== "object" || Array.isArray(changes)) throw new Error("Node changes must be an attribute object.");
  const values = new Map(), metadata = {};
  const aliases = { x: "left", y: "top", fill: "style.fill", stroke: "style.stroke", borderRadius: "style.border-radius" };
  function put(key, value) {
    if (textChange(key, value, values, metadata)) return;
    if (key==="opacity") {
      if (!Number.isFinite(value) || value<0 || value>1) throw new Error("Opacity must be between 0 and 1.");
      values.set("style.opacity",String(value));return;
    }
    if (key === "strokeWidth") {
      if (!Number.isInteger(value) || value < 0 || value > 15) throw new Error("Stroke width must be 0-15.");
      values.set("style.stroke-width", String(value)); return;
    }
    if (key === "dashed" || key === "shadow") {
      if (typeof value !== "boolean") throw new Error("Expected a boolean style.");
      values.set(key === "dashed" ? "style.stroke-dash" : "style.shadow", key === "dashed" ? value ? "4" : "0" : String(value)); return;
    }
    const path = aliases[key] || key;
    if (["left", "top", "width", "height", "style.border-radius"].includes(path)) {
      if (typeof value !== "number" || !Number.isFinite(value)) throw new Error(`${key} must be a finite number.`);
      if ((path === "width" || path === "height") && value <= 0) throw new Error(`${key} must be positive.`);
      if (path === "style.border-radius" && value < 0) throw new Error("Border radius must not be negative.");
      values.set(path, String(value));
    } else if (path === "shape") {
      if (!SHAPES.has(value)) throw new Error(`Unsupported canvas shape: ${value}. Supported: ${[...SHAPES].join(", ")}.`);
      values.set(path, value);
    } else if (path === "icon") {
      values.set(path, value === null ? null : JSON.stringify(validateIcon(value)));
    } else if (["label", "style.fill", "style.stroke"].includes(path)) {
      if (typeof value !== "string") throw new Error(`${key} must be a string.`);
      values.set(path, JSON.stringify(value));
    } else throw new Error(`Unsupported node attribute: ${key}.`);
  }
  for (const [key, value] of Object.entries(changes)) {
    if (key === "blockLanguage") continue;
    if (key === "style") {
      if (!value || typeof value !== "object" || Array.isArray(value)) throw new Error("style must be an attribute object.");
      for (const [name, styleValue] of Object.entries(value)) put(`style.${name}`, styleValue);
    } else put(key, value);
  }
  if (changes.blockLanguage) {
    const tag=changes.blockLanguage;
    if (typeof tag!=="string" || !/^[a-zA-Z0-9_+-]+$/.test(tag) || typeof changes.label!=="string") throw new Error("Invalid block label or language.");
    let fence="|";
    while (changes.label.includes(fence)) fence+="|";
    const body=changes.label.split(/\r?\n/).map(line=>"    "+line).join("\n");
    values.set("label",fence+tag+"\n"+body+"\n  "+fence);
  }
  return { attributes: values, metadata };
}

function append(source, lines) {
  if (!lines.length) return source;
  const newline = source.includes("\r\n") ? "\r\n" : "\n";
  return source + (source && !source.endsWith("\n") ? newline : "") + lines.join(newline) + newline;
}

function applyEdits(source, edits) {
  if (!edits.length) return source;
  edits.sort((a, b) => a.start - b.start || a.end - b.end);
  const parts = [];
  let cursor = 0;
  for (const edit of edits) {
    if (edit.start < cursor) throw new Error("Overlapping source edits; nothing was applied.");
    parts.push(source.slice(cursor, edit.start), edit.text);
    cursor = edit.end;
  }
  parts.push(source.slice(cursor));
  return parts.join("");
}

function imageReferenceSpans(source) {
  if (typeof source !== "string") throw new Error("D2 source must be a string.");
  if (!source) return [];
  const references = [];
  function visit(statements) {
    for (const statement of statements) {
      const parts = keyParts(statement.key), tokens = statement.value;
      if (parts?.[parts.length - 1] === "icon" && !statement.children && tokens.length) {
        const complete = tokens.every(token => {
          if (token.kind !== "string") return true;
          const text = token.text;
          if (text.length < 2 || text[text.length - 1] !== text[0]) return false;
          let escapes = 0;
          for (let i = text.length - 2; i >= 0 && text[i] === "\\"; i--) escapes++;
          return escapes % 2 === 0;
        });
        const value = complete ? scalar(source, tokens) : null;
        if (value && !value.includes("${")) references.push({ value, start: tokens[0].start, end: tokens[tokens.length - 1].end });
      }
      if (statement.children) visit(statement.children);
    }
  }
  visit(scan(source).statements);
  return references;
}

export function imageReferences(source) {
  return imageReferenceSpans(source).map(reference => reference.value);
}

export function rebaseImageReferences(source, replacements) {
  if (!replacements.size) return source;
  const edits = [];
  for (const reference of imageReferenceSpans(source)) {
    if (replacements.has(reference.value)) edits.push({ start: reference.start, end: reference.end, text: JSON.stringify(replacements.get(reference.value)) });
  }
  return applyEdits(source, edits);
}
function segmentText(source, chain, index, changes = {}, attributes = new Map()) {
  const statement = chain.statement, first = chain.endpoints[index], last = chain.endpoints[index + 1];
  const suffixStart = chain.endpoints[chain.endpoints.length - 1].end;
  const text = source.slice(first.start, last.end) + source.slice(suffixStart, statement.end), edits = [], additions = [];
  const offset = position => position >= suffixStart ? last.end - first.start + position - suffixStart : position - first.start;
  const reverse = chain.operators[index] === "<-";
  if (changes.operator) {
    const token = statement.key.find(t=>t.kind === "arrow" && t.start >= first.end && t.end <= last.start);
    edits.push({start:offset(token.start),end:offset(token.end),text:reverse && changes.operator === "->" ? "<-" : changes.operator});
  }
  for (const [key, endpoint] of [["source", reverse ? last : first], ["target", reverse ? first : last]]) {
    if (own(changes, key)) edits.push({ start: endpoint.start - first.start, end: endpoint.end - first.start, text: idText(changes[key]) });
  }
  for (const [path, value] of attributes) {
    const existing = chain.attributes.get(path);
    if (value === null) {
      const removals = path === "style.stroke-width" ? chain.widthAttributes : chain.fontAttributes;
      for (const attr of removals) edits.push({ start: offset(attr.start), end: offset(attr.end), text: "" });
      continue;
    }
    if (existing?.value === null) throw new Error(`Cannot replace block-string edge ${path}; edit that value in the source.`);
    if (existing) edits.push({ start: offset(existing.tokens[0].start), end: offset(existing.tokens[existing.tokens.length - 1].end), text: value });
    else additions.push(`${path}: ${value}`);
  }
  if (additions.length) {
    const newline = source.includes("\r\n") ? "\r\n" : "\n";
    if (statement.children) edits.push({ start: offset(statement.open.end), end: offset(statement.open.end), text: `${newline}  ${additions.join(`;${newline}  `)}${newline}` });
    else edits.push({ start: text.length, end: text.length, text: `${statement.hasColon ? "" : ":"} { ${additions.join("; ")} }` });
  }
  return applyEdits(text, edits);
}

function replaceChain(source, chain, indices, changedIndex = -1, changes = {}, attributes = new Map(), metadata = {}) {
  const newline = source.includes("\r\n") ? "\r\n" : "\n";
  const lineStart = source.lastIndexOf("\n", chain.statement.start - 1) + 1;
  const prefix = source.slice(lineStart, chain.statement.start), indent = /^[ \t]*$/.test(prefix) ? prefix : "";
  const regularComment = chain.comment ? source.slice(chain.comment.start, chain.marker ?? chain.comment.end) : "";
  const lines = indices.map((index, position) => {
    const edited = changedIndex instanceof Set ? changedIndex.has(chain.segments[index].id) : index === changedIndex;
    let text = segmentText(source, chain, index, edited ? changes : {}, edited ? attributes : new Map());
    const final = position === indices.length - 1;
    if (final && regularComment) text += source.slice(chain.statement.end, chain.comment.start) + regularComment;
    const routing = edited ? { ...chain.metadata, ...metadata } : chain.metadata;
    if (edited && metadata.labelOffset === null) delete routing.labelOffset;
    if (Object.keys(routing).length) text += `${final && regularComment && /[ \t]$/.test(text) ? "" : " "}# @d2-studio ${JSON.stringify(routing)}`;
    return text;
  });
  // Ordinary comments belong to the declaration, not to an individual segment.
  if (!lines.length && regularComment) lines.push(regularComment);
  let text = lines.join(newline + indent);
  const end = chain.comment?.end ?? chain.statement.end;
  // A new trailing comment must not swallow a following same-line declaration.
  const lineEnd = source.indexOf("\n", end);
  if (!chain.comment && indices.length && Object.keys({ ...chain.metadata, ...metadata }).length &&
    /[^ \t\r]/.test(source.slice(end, lineEnd < 0 ? source.length : lineEnd))) text += newline + indent;
  return { start: chain.statement.start, end, text };
}

function preserveImplicitNodes(source, model, removedNodes = new Set()) {
  const remaining = inspect(source).nodes, declarations = [];
  for (const [id, record] of model.nodes) if (!record.node.anchor && !removedNodes.has(id) && !remaining.has(id)) declarations.push(idText(id));
  return append(source, declarations);
}

function nodeAttributeEdits(record, id, attributes) {
  const edits = [], additions = [];
  for (const [path, value] of attributes) {
    const existing = record.attributes.get(path);
    if (value === null) {
      // Retain a bare declaration when a dotted native font was the node's only source.
      for (const font of record.fontAttributes) edits.push({ start: font.start, end: font.end, text: record.declarations.includes(font) ? idText(id) : "" });
      continue;
    }
    if (existing?.value === null) throw new Error(`Cannot replace block-string ${path} on ${id}; edit that value in the source.`);
    if (existing) edits.push({ start: existing.tokens[0].start, end: existing.tokens[existing.tokens.length - 1].end, text: value });
    else additions.push(`${idText(id)}.${path}: ${value}`);
  }
  return { edits, additions };
}

function nodeTextEdits(source, model, record, metadata) {
  if (!Object.keys(metadata).length) return [];
  const marker = record.textMarkers[record.textMarkers.length - 1];
  if (marker) return [{ start: marker.valueStart, end: marker.end, text: ` ${JSON.stringify({ ...marker.metadata, ...metadata })}` }];
  const statement = record.declarations[record.declarations.length - 1];
  // An implicit node has no declaration to annotate.
  if (!statement) return [];
  const comment = trailingComment(source, model.document.comments, statement.end), end = comment?.end ?? statement.end;
  const lineEnd = source.indexOf("\n", end), newline = source.includes("\r\n") ? "\r\n" : "\n";
  const suffix = !comment && /[^ \t\r]/.test(source.slice(end, lineEnd < 0 ? source.length : lineEnd)) ? newline : "";
  return [{ start: end, end, text: ` # @d2-studio-text ${JSON.stringify(metadata)}${suffix}` }];
}

function allocateAnchor(model, point, additions) {
  let index = 1;
  while (model.used.has(`d2_studio_anchor${index}`)) index++;
  const id = `d2_studio_anchor${index}`;
  model.used.add(id);
  additions.push(`${id}: { label: ""; shape: rectangle; left: ${point.x}; top: ${point.y}; width: 1; height: 1; style.opacity: 0 } # @d2-studio-anchor`);
  return id;
}

function anchorRemovalEdits(source, model, record) {
  const edits = record.declarations.map(statement => {
    // Keep user comments inside an owned block even when its native attributes go.
    const comments = model.document.comments.filter(comment => comment.start > statement.start && comment.end < statement.end);
    return { start: statement.start, end: statement.end, text: comments.map(comment => source.slice(comment.start, comment.end)).join(source.includes("\r\n") ? "\r\n" : "\n") };
  });
  for (const marker of record.anchorMarkers) {
    // A suffix after the ownership token is still an ordinary user comment.
    const suffix = source.slice(marker.end, marker.comment.end);
    edits.push({ start: marker.start, end: marker.end, text: marker.start === marker.comment.start && suffix.trim() ? "#" : "" });
  }
  return edits;
}

function cleanOrphanAnchors(source, candidates) {
  if (!candidates.size) return source;
  const model = inspect(source);
  // Unsupported declarations may contain references that the flat parser cannot see.
  if (model.unsupported.length) return source;
  const referenced = new Set(model.chains.flatMap(chain => chain.endpoints.map(endpoint => endpoint.id)));
  const edits = [];
  for (const id of candidates) {
    const record = model.nodes.get(id);
    if (record?.node.anchor && !referenced.has(id)) edits.push(...anchorRemovalEdits(source, model, record));
  }
  return applyEdits(source, edits);
}

// A position-only edit cannot change topology. Keep a separate, per-canvas
// index of numeric tokens; never mutate the parser's shared source spans.
export function positionEditor(source) {
  const model = editable(source), slots = [], byId = new Map();
  for (const { node, attributes } of model.nodes.values()) {
    // Implicit parent frames depend on child positions. Negative coordinates
    // require a document-wide rebase, including absolute routing handles.
    if (node.container && !attributes.has("left") || node.x < 0 || node.y < 0) return null;
    if (node.anchor || node.shape === "image" && !attributes.has("label.near")) continue;
    const left = attributes.get("left"), top = attributes.get("top");
    if (!left || !top || left.tokens.length !== 1 || top.tokens.length !== 1 ||
        !left.value || !top.value || Number(left.value) !== node.x || Number(top.value) !== node.y) continue;
    const x = { start:left.tokens[0].start, end:left.tokens[0].end };
    const y = { start:top.tokens[0].start, end:top.tokens[0].end };
    slots.push(x,y);
    byId.set(node.id, { x,y });
  }
  slots.sort((a,b) => a.start-b.start);
  return {
    source,
    move(plan) {
      if (!plan.nodes.length || plan.edges.some(e => e.via || e.sourcePoint || e.targetPoint)) return null;
      const dx = Math.round(plan.dx), dy = Math.round(plan.dy), edits = [];
      for (const item of plan.nodes) {
        const pair = byId.get(item.node.id), x = item.x + dx, y = item.y + dy;
        if (!pair || item.split || !Number.isFinite(x) || !Number.isFinite(y) || x < 0 || y < 0) return null;
        edits.push({ ...pair.x, text:String(x) }, { ...pair.y, text:String(y) });
      }
      this.source = applyEdits(this.source, edits);
      // applyEdits orders the replacements. Account for digit count changes
      // in every later coordinate, including nodes outside this selection.
      let delta = 0, index = 0;
      for (const slot of slots) {
        const edit = edits[index], prior = delta;
        if (edit?.start === slot.start) {
          delta += edit.text.length - (slot.end - slot.start);
          index++;
        } else if (!delta && !edit) break;
        slot.start += prior;
        slot.end += delta;
      }
      return this.source;
    },
  };
}

export function patchNode(source, id, changes) {
  return patchNodes(source, [[id, changes]]);
}

export function patchNodes(source, updates) {
  const model = editable(source), edits = [], additions = [];
  for (const [id, changes] of updates) {
    const result = nodePatch(source, model, id, changes);
    edits.push(...result.edits);
    additions.push(...result.additions);
  }
  return append(applyEdits(source, edits), additions);
}

function nodePatch(source, model, id, changes) {
  const record = model.nodes.get(id);
  if (!record) throw new Error(model.blocked.has(id) ? `Cannot edit ${id}: nested containers and paths are not supported.` : `Node ${id} does not exist. Use addNode to create it.`);
  if (own(changes,"blockLanguage") || (record.node.blockLanguage && own(changes,"label"))) {
    changes={label:record.node.label,blockLanguage:record.node.blockLanguage,...changes};
  }
  const { attributes, metadata } = changesToAttributes(changes);
  const shape = attributes.get("shape") ?? record.node.shape, removeIcon = attributes.has("icon") && attributes.get("icon") === null;
  if (shape === "image") {
    validateIcon(attributes.has("icon") ? attributes.get("icon") === null ? null : JSON.parse(attributes.get("icon")) : record.node.icon);
    if (!record.attributes.has("label.near")) attributes.set("label.near", "bottom-center");
  }
  if (removeIcon) attributes.delete("icon");
  const { edits, additions } = nodeAttributeEdits(record, id, attributes);
  if (removeIcon) {
    const statements = record.iconAttributes.filter(statement => !record.iconAttributes.some(parent =>
      parent !== statement && parent.start <= statement.start && parent.end >= statement.end));
    for (const statement of statements) edits.push({ start: statement.start, end: statement.end,
      text: record.declarations.includes(statement) ? idText(id) : "" });
  }
  if (Object.keys(metadata).length && !record.declarations.length) additions.push(`${idText(id)}: {} # @d2-studio-text ${JSON.stringify(metadata)}`);
  else edits.push(...nodeTextEdits(source, model, record, metadata));
  return { edits, additions };
}

export function addNode(source, node) {
  const model = editable(source);
  return append(source, nodeLines(node, model.used, model.nodes.size));
}

function nodeLines(node, used, index) {
  if (!node || typeof node !== "object") throw new Error("A node object with an ID is required.");
  const key = idText(node.id);
  if (used.has(node.id)) throw new Error(`Node ${node.id} already exists or is reserved by an unsupported declaration.`);
  const changes = {
    label: node.shape === "image" ? "" : node.id, shape: "rectangle", x: (index % 3) * 260 + 80, y: Math.floor(index / 3) * 180 + 80, width: 160, height: 80,
  };
  for (const [name, value] of Object.entries(node)) if (name !== "id") changes[name] = value;
  const { attributes, metadata } = changesToAttributes(changes);
  if (changes.blockLanguage) attributes.delete("shape");
  if (changes.shape === "image") {
    validateIcon(changes.icon);
    attributes.set("label.near", "bottom-center");
  }
  const lines = [...attributes].filter(([, value]) => value !== null).map(([path, value]) => `  ${path}: ${value}`);
  return [`${key}: {`, ...lines, `}${Object.keys(metadata).length ? ` # @d2-studio-text ${JSON.stringify(metadata)}` : ""}`];
}

export function addArrow(source, start, end, options = {}) {
  const model = editable(source), additions = [];
  const allocator = { used: new Set(model.used) };
  edgeChanges(options, false);
  const endpoint = (ref, name) => {
    if (!ref || typeof ref !== "object" || Array.isArray(ref) || Object.keys(ref).length !== 1 ||
      (!own(ref, "node") && !own(ref, "point"))) throw new Error(`${name} must be { node: id } or { point: { x, y } }.`);
    if (own(ref, "point")) return allocateAnchor(allocator, pointCoordinates(ref.point, name + ".point"), additions);
    idText(ref.node);
    if (!model.nodes.has(ref.node)) throw new Error(`Cannot connect missing or unsupported node ${ref.node}.`);
    return ref.node;
  };
  const sourceId = endpoint(start, "Arrow start"), targetId = endpoint(end, "Arrow end");
  const { label = "", ...edgeOptions } = options;
  return connectNodes(append(source, additions), sourceId, targetId, label, edgeOptions);
}

export function connectNodes(source, sourceId, targetId, label = "", options = {}) {
  const model = editable(source);
  for (const id of [sourceId, targetId]) if (!model.nodes.has(id)) throw new Error(`Cannot connect missing or unsupported node ${id}.`);
  return append(source, [connectionLine(sourceId, targetId, label, options)]);
}

function connectionLine(sourceId, targetId, label, options) {
  if (typeof label !== "string") throw new Error("Connection labels must be strings.");
  const { attributes, metadata } = edgeChanges(options, false);
  if (own(options, "label")) throw new Error("Pass the connection label as connectNodes' fourth argument, not in options.");
  let text = idText(sourceId) + " " + (options.operator || "->") + " " + idText(targetId) + (label ? ": " + JSON.stringify(label) : "");
  const native = [...attributes].filter(([, value]) => value !== null);
  if (native.length) text += `${label ? "" : ":"} { ${native.map(([path, value]) => `${path}: ${value}`).join("; ")} }`;
  if (Object.keys(metadata).length) text += ` # @d2-studio ${JSON.stringify(metadata)}`;
  return text;
}

// Explicitly placed nodes and connections need IDs, not the geometry of every
// preceding declaration. Keep the cached document immutable until the flush.
export function declarationWriter(source) {
  const model = editable(source), lines = [], added = new Set();
  function visible(name) {
    const id = parseNodeKey(name);
    if (added.has(id)) return id;
    const record = model.nodes.get(id);
    if (!record) throw new Error(`Unknown diagram ID ${JSON.stringify(name)}. Inspect the diagram for available IDs.`);
    if (record.node.anchor) throw new Error(`Expected a visible node ID, got ${name}.`);
    return id;
  }
  return {
    add(node) {
      const scope = parent(node.id);
      if (scope) visible(nodeKey(scope));
      if (added.has(node.id)) throw new Error(`Node ${node.id} already exists.`);
      lines.push(...nodeLines(node, model.used, model.nodes.size + added.size));
      added.add(node.id);
    },
    connect(from, to, label = "", options) {
      lines.push(connectionLine(visible(from), visible(to), label, options));
    },
    finish() { return append(source, lines); },
  };
}

// Reparse once for an entire diagram, including chains with shared attributes.
export function patchAppearance(source,nodes,edgeIds,edgeStyle) {
  if (nodes.length) source=patchNodes(source,nodes);
  if (!edgeIds.size) return source;
  const model=editable(source),edits=[],{attributes,metadata}=edgeChanges(edgeStyle);
  for (const chain of model.chains) {
    if (!chain.segments.some(e=>edgeIds.has(e.id))) continue;
    edits.push(replaceChain(source,chain,chain.segments.map((_,i)=>i),edgeIds,{},attributes,metadata));
  }
  return applyEdits(source,edits);
}

export function patchEdge(source, edgeId, changes) {
  const model = editable(source), parsed = edgeChanges(changes);
  const chain = model.chains.find(item => item.segments.some(edge => edge.id === edgeId));
  if (!chain) throw new Error(`Connection ${edgeId} no longer exists; reparse before editing.`);
  const index = chain.segments.findIndex(edge => edge.id === edgeId), edge = chain.segments[index];
  const endpoints = {}, moves = new Map(), additions = [], edits = [];
  if (changes.operator) endpoints.operator = changes.operator;
  const allocator = { used: new Set(model.used) };
  for (const key of ["source", "target"]) {
    const pointKey = `${key}Point`;
    if (own(changes, key) && own(changes, pointKey)) throw new Error(`Choose ${key} or ${pointKey}, not both.`);
    if (own(changes, key)) {
      if (!model.nodes.has(changes[key])) throw new Error(`Cannot connect missing or unsupported node ${changes[key]}.`);
      endpoints[key] = changes[key];
    } else if (own(changes, pointKey)) {
      const record = model.nodes.get(edge[key]), point = changes[pointKey];
      const shared = model.unsupported.length > 0 || edge.source === edge.target ||
        model.edges.some(other => other.id !== edge.id && (other.source === edge[key] || other.target === edge[key]));
      if (record?.node.anchor && !shared) moves.set(edge[key], point);
      else endpoints[key] = allocateAnchor(allocator, point, additions);
    }
  }
  if (!Object.keys(changes).length) return source;
  for (const [id, point] of moves) {
    const position = nodeAttributeEdits(model.nodes.get(id), id, new Map([["left", String(point.x)], ["top", String(point.y)]]));
    edits.push(...position.edits);
    additions.push(...position.additions);
  }
  edits.push(replaceChain(source, chain, chain.segments.map((_, i) => i), index, endpoints, parsed.attributes, parsed.metadata));
  if (!moves.size && !Object.keys(endpoints).length) return applyEdits(source, edits);
  const result = preserveImplicitNodes(append(applyEdits(source, edits), additions), model);
  return cleanOrphanAnchors(result, new Set([edge.source, edge.target]));
}

export function deleteItems(source, nodeIds, edgeIds = []) {
  const model = editable(source);
  if (!Array.isArray(nodeIds) || !Array.isArray(edgeIds)) throw new Error("deleteItems expects arrays of node IDs and edge IDs.");
  const removedNodes = new Set(nodeIds), removedEdges = new Set(edgeIds), edits = [], anchorCandidates = new Set();
  for (const id of selectedTree([...model.nodes.values()].map(r=>r.node),removedNodes)) removedNodes.add(id);
  for (const id of removedNodes) if (!model.nodes.has(id)) throw new Error(`Cannot delete missing or unsupported node ${id}.`);
  for (const id of removedEdges) if (!model.edges.some(edge => edge.id === id)) throw new Error(`Connection ${id} no longer exists; reparse before deleting.`);
  if (removedNodes.size && model.unsupported.length) throw new Error("Cannot safely delete nodes while unsupported containers, paths, or edge declarations may reference them. Edit those structures in the source first.");
  for (const id of removedNodes) {
    const record = model.nodes.get(id);
    if (record.node.anchor) edits.push(...anchorRemovalEdits(source, model, record));
    else for (const statement of record.declarations) edits.push({ start: statement.start, end: statement.end, text: "" });
    for (const marker of record.textMarkers) edits.push({ start: marker.start, end: marker.end, text: "" });
  }
  for (const chain of model.chains) {
    const keep = chain.segments.map(edge => !removedEdges.has(edge.id) && !removedNodes.has(edge.source) && !removedNodes.has(edge.target));
    if (keep.every(Boolean)) continue;
    for (let i = 0; i < keep.length; i++) if (!keep[i]) {
      anchorCandidates.add(chain.segments[i].source);
      anchorCandidates.add(chain.segments[i].target);
    }
    const indices = [];
    for (let i = 0; i < keep.length; i++) if (keep[i]) indices.push(i);
    edits.push(replaceChain(source, chain, indices));
  }
  const result = preserveImplicitNodes(applyEdits(source, edits), model, removedNodes);
  return cleanOrphanAnchors(result, anchorCandidates);
}

// Explicit import only. Editing an unrelated object never reformats a block.
export function expandContainers(source) {
  const {document}=editable(source), edits=[];
  const newline=source.includes("\r\n")?"\r\n":"\n";
  function visit(statement,scope) {
    const edge=edgeStatement(statement);
    if (edge) {
      if (!scope) return;
      if (edge.unsupported) throw new Error("Resolve relative endpoints and edge selectors in Source before converting.");
      for (const end of edge.endpoints) edits.push({start:end.start,end:end.start,text:idText(scope)+"."});
      return;
    }
    const parts=keyParts(statement.key);
    if (!parts || (scope && (parts.includes("_") || (RESERVED.has(parts[0]) && !ATTRS.has(parts[0]))))) {
      throw new Error("Complex nested keys or directives must be edited in Source.");
    }
    if (scope) edits.push({start:statement.start,end:statement.start,text:idText(scope)+"."});
    if (parts.some(key=>RESERVED.has(key)) || nodeBlockSupported(statement)) return;
    const path=child(scope,parts.join(SEP));
    edits.push({start:statement.open.end,end:statement.open.end,text:"}"+newline});
    for (const nested of statement.children) visit(nested,path);
    edits.push({start:statement.close.start,end:statement.close.end,text:newline});
  }
  for (const statement of document.statements) visit(statement,"");
  return applyEdits(source,edits);
}

// Reparent key spans, not labels, strings, or whole declarations. Selectors and
// implicit references outside our editable grammar are a reason to decline.
export function regroup(source,selection,operation) {
  const model = editable(source);
  if (model.unsupported.length) throw new Error("Resolve unsupported nested blocks or edge selectors in Source before grouping.");
  const roots = [...selection].filter(id=>{
    for (let p=parent(id);p;p=parent(p)) if (selection.has(p)) return false;
    return true;
  });
  if (!roots.length || roots.some(id=>parent(id)!==parent(roots[0]))) throw new Error("Select shapes in the same container.");
  const ungroup = operation === "ungroup", boundary = operation === "boundary";
  const scope = parent(roots[0]);
  let frame = roots[0];
  if (ungroup) {
    if (roots.length !== 1 || !model.nodes.get(frame)?.node.container) throw new Error("Select one container to ungroup.");
    if (model.edges.some(e=>[e.source,e.target].includes(frame))) throw new Error("Reconnect arrows attached to the container first.");
  } else {
    let n=1;
    while (model.used.has(frame=child(scope,(boundary?"boundary":"group")+n))) n++;
  }
  const edits=[], ids=new Map(), selected=[];
  for (const [id, record] of model.nodes) {
    if (ungroup && id===frame) {
      for (const s of record.declarations) edits.push({start:s.start,end:s.end,text:""});
      for (const s of record.textMarkers) edits.push({start:s.start,end:s.end,text:""});
      continue;
    }
    if (!roots.some(root=>id===root || id.startsWith(root+SEP))) continue;
    const next = ungroup ? child(scope,id.slice(frame.length+1)) : child(frame,id.slice(scope ? scope.length+1 : 0));
    if (model.used.has(next)) throw new Error("A shape with this key already exists outside the group.");
    ids.set(id,next);
    if (ungroup && parent(next)===scope) selected.push(next);
    for (const s of record.declarations) edits.push({start:s.key[0].start,end:s.key[depth(id)*2-2].end,text:idText(next)});
    if (!record.declarations.length && !record.node.container) edits.push({start:source.length,end:source.length,text:"\n"+idText(next)+"\n"});
  }
  for (const chain of model.chains) for (const end of chain.endpoints) {
    if (ids.has(end.id)) edits.push({start:end.start,end:end.end,text:idText(ids.get(end.id))});
  }
  if (ungroup) return {source:applyEdits(source,edits),selected};
  const box=frameBounds(roots.map(id=>model.nodes.get(id).node));
  const framed=addNode(source,{id:frame,shape:"rectangle",label:boundary?"Trust boundary":"Group",fill:"transparent",stroke:boundary?"#d97706":"#64748b",dashed:boundary,borderRadius:12,...box});
  return {source:applyEdits(framed,edits),selected:[frame]};
}

export function nextId(source, prefix = "shape") {
  if (!SIMPLE_ID.test(prefix)) throw new Error("ID prefixes must be simple identifiers (letters, digits, underscores, and hyphens; not starting with a digit).");
  const model = editable(source);
  let index = 1;
  while (model.used.has(`${prefix}${index}`)) index++;
  return `${prefix}${index}`;
}
