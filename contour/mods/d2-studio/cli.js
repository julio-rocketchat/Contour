import { helper, withInput } from "./platform.js";

// Keep diagram contents out of process arguments and avoid argv size limits.
// D2 reads stdin so local imports still resolve against the document folder.
export function compile(source, cwd, args, timeout, draft = false) {
  return withInput(source, input => helper("desktop",
    ["d2", input, cwd, String(timeout / 1000), draft ? "draft" : "file", ...args], timeout + 2000));
}
