// @ts-check

/**
 * Compact whitespace on a single-line TypeScript type/signature snippet.
 * @param {string} text
 * @returns {string}
 */
function compactCode(text) {
  return text.replace(/\s+/g, " ").trim();
}

/**
 * Clean raw JSDoc body (between `/**` and `*\/`) into a single-line plain summary.
 * @param {string | undefined} rawDoc
 * @returns {string}
 */
function cleanJsDoc(rawDoc) {
  if (!rawDoc) return "";
  return rawDoc
    .split("\n")
    .map((line) => line.replace(/^\s*\*\s?/, "").trim())
    .filter((line) => line && !line.startsWith("@"))
    .join(" ");
}

/**
 * Find the matching closing brace `}` starting from `openIdx` (ignoring comments & strings).
 * @param {string} text
 * @param {number} openIdx
 * @returns {number}
 */
function findClosingBrace(text, openIdx) {
  let depth = 0;
  let inStr = "";
  for (let i = openIdx; i < text.length; i += 1) {
    const ch = text[i];
    const next = text[i + 1];
    if (inStr) {
      if (ch === "\\") i += 1;
      else if (ch === inStr) inStr = "";
      continue;
    }
    if (ch === "/" && next === "*") {
      const end = text.indexOf("*/", i + 2);
      if (end === -1) break;
      i = end + 1;
      continue;
    }
    if (ch === "/" && next === "/") {
      const end = text.indexOf("\n", i + 2);
      if (end === -1) break;
      i = end;
      continue;
    }
    if (ch === '"' || ch === "'" || ch === "`") {
      inStr = ch;
      continue;
    }
    if (ch === "{") depth += 1;
    else if (ch === "}") {
      depth -= 1;
      if (depth === 0) return i;
    }
  }
  return text.length - 1;
}

/**
 * Read until the top-level terminating `;` (ignoring nested `{}`, `()`, `<>` depth).
 * @param {string} text
 * @param {number} startIdx
 * @returns {{ body: string, endIdx: number }}
 */
function readUntilTopSemicolon(text, startIdx) {
  let brace = 0;
  let paren = 0;
  let angle = 0;
  for (let i = startIdx; i < text.length; i += 1) {
    const ch = text[i];
    const prev = text[i - 1];
    if (ch === "{") brace += 1;
    else if (ch === "}") brace = Math.max(0, brace - 1);
    else if (ch === "(") paren += 1;
    else if (ch === ")") paren = Math.max(0, paren - 1);
    else if (ch === "<") angle += 1;
    else if (ch === ">" && prev !== "=") angle = Math.max(0, angle - 1);
    else if (ch === ";" && brace === 0 && paren === 0 && angle === 0) {
      return { body: text.slice(startIdx, i), endIdx: i };
    }
  }
  return { body: text.slice(startIdx), endIdx: text.length - 1 };
}

/**
 * Summarize top-level members inside an `interface { ... }` block and extract callable methods.
 * @param {string} blockText
 * @returns {{ summary: string, methods: Array<{ name: string, signature: string, doc: string }> }}
 */
function parseInterfaceBody(blockText) {
  /** @type {string[]} */
  const summaryTokens = [];
  /** @type {Array<{ name: string, signature: string, doc: string }>} */
  const methods = [];

  /** @type {string[]} */
  const rawMembers = [];
  let start = 0;
  let brace = 0;
  let paren = 0;
  let angle = 0;
  for (let i = 0; i < blockText.length; i += 1) {
    const ch = blockText[i];
    const next = blockText[i + 1];
    const prev = blockText[i - 1];
    if (ch === "/" && next === "*") {
      const end = blockText.indexOf("*/", i + 2);
      if (end === -1) break;
      i = end + 1;
      continue;
    }
    if (ch === "/" && next === "/") {
      const end = blockText.indexOf("\n", i + 2);
      if (end === -1) break;
      i = end;
      continue;
    }
    if (ch === "{") brace += 1;
    else if (ch === "}") brace = Math.max(0, brace - 1);
    else if (ch === "(") paren += 1;
    else if (ch === ")") paren = Math.max(0, paren - 1);
    else if (ch === "<") angle += 1;
    else if (ch === ">" && prev !== "=") angle = Math.max(0, angle - 1);
    else if (ch === ";" && brace === 0 && paren === 0 && angle === 0) {
      rawMembers.push(blockText.slice(start, i));
      start = i + 1;
    }
  }

  for (const chunk of rawMembers) {
    const docMatch = chunk.match(/\/\*\*([\s\S]*?)\*\//);
    const doc = cleanJsDoc(docMatch?.[1]);
    const codeOnly = compactCode(
      chunk
        .replace(/\/\*\*[\s\S]*?\*\//g, "")
        .replace(/\/\/[^\n]*/g, "")
        .replace(/^\s*readonly\s+/, ""),
    );
    if (!codeOnly) continue;

    if (codeOnly.startsWith("[")) {
      summaryTokens.push("[key]");
    } else if (codeOnly.startsWith("(") || codeOnly.startsWith("<")) {
      summaryTokens.push("()");
    } else {
      const nameMatch = codeOnly.match(/^([A-Za-z0-9_$]+)\??\s*(.*)$/);
      if (!nameMatch) continue;
      const [, mName, rest] = nameMatch;
      if (rest.startsWith("(") || rest.startsWith("<")) {
        let pIdx = 0;
        if (rest.startsWith("<")) {
          let d = 0;
          for (let j = 0; j < rest.length; j += 1) {
            if (rest[j] === "<") d += 1;
            else if (rest[j] === ">" && rest[j - 1] !== "=") {
              d -= 1;
              if (d === 0) {
                pIdx = j + 1;
                break;
              }
            }
          }
        }
        const afterGen = rest.slice(pIdx).trim();
        const openP = afterGen.indexOf("(");
        let closeP = -1;
        let pd = 0;
        for (let j = openP; j < afterGen.length; j += 1) {
          if (afterGen[j] === "(") pd += 1;
          else if (afterGen[j] === ")") {
            pd -= 1;
            if (pd === 0) {
              closeP = j;
              break;
            }
          }
        }
        const params = openP !== -1 && closeP !== -1 ? afterGen.slice(openP + 1, closeP) : "";
        const ret = closeP !== -1 ? afterGen.slice(closeP + 1).replace(/^\s*:\s*/, "") : "void";
        summaryTokens.push(`${mName}()`);
        methods.push({
          name: mName,
          signature: `(${compactCode(params)}) => ${compactCode(ret)}`,
          doc,
        });
      } else {
        summaryTokens.push(mName);
      }
    }
  }

  return {
    summary: `{ ${[...new Set(summaryTokens)].join(", ")} }`,
    methods,
  };
}

/**
 * Find the top-level `=` of a `type Foo<T = Bar> = ...` declaration (skipping `<...>`).
 * @param {string} text
 * @param {number} startIdx
 * @returns {number}
 */
function findTopLevelEquals(text, startIdx) {
  let angle = 0;
  for (let i = startIdx; i < text.length; i += 1) {
    const ch = text[i];
    const prev = text[i - 1];
    if (ch === "<") angle += 1;
    else if (ch === ">" && prev !== "=") angle = Math.max(0, angle - 1);
    else if (ch === "=" && angle === 0) return i;
  }
  return text.indexOf("=", startIdx);
}

/**
 * Find the opening `{` of an `interface Foo<T = { a: 1 }> { ... }` body (skipping `<...>`).
 * @param {string} text
 * @param {number} startIdx
 * @returns {number}
 */
function findTopLevelBrace(text, startIdx) {
  let angle = 0;
  for (let i = startIdx; i < text.length; i += 1) {
    const ch = text[i];
    const prev = text[i - 1];
    if (ch === "<") angle += 1;
    else if (ch === ">" && prev !== "=") angle = Math.max(0, angle - 1);
    else if (ch === "{" && angle === 0) return i;
  }
  return text.indexOf("{", startIdx);
}

/**
 * Parse TypeScript `.d.ts` source text into exported definition rows (TS 7 compatible, zero deps).
 * @param {string} srcText
 * @returns {Array<{ Symbol: string, Kind: string, Signature: string, Description: string }>}
 */
export function parseDefinitions(srcText, fileLabel = "src/lmnop.d.ts") {
  /** @type {Map<string, string>} */
  const constTypeToName = new Map();
  for (const m of srcText.matchAll(
    /export\s+(?:declare\s+)?const\s+([A-Za-z0-9_$]+)\s*:\s*([A-Za-z0-9_$]+)\s*;/g,
  )) {
    constTypeToName.set(m[2], m[1]);
  }

  /** @type {Array<{ Symbol: string, Kind: string, Signature: string, Description: string }>} */
  const rows = [];
  /** @type {string[]} */
  const missingDocs = [];

  const topExportRe =
    /(?:\/\*\*([\s\S]*?)\*\/\s*)?export\s+(?:declare\s+)?(type|interface|const|function)\s+([A-Za-z0-9_$]+)/g;

  let match = topExportRe.exec(srcText);
  while (match !== null) {
    const doc = cleanJsDoc(match[1]);
    const kind = match[2];
    const name = match[3];
    const afterNameIdx = topExportRe.lastIndex;

    if (!doc) missingDocs.push(name);

    if (kind === "type") {
      const eqIdx = findTopLevelEquals(srcText, afterNameIdx);
      const typeParams = compactCode(srcText.slice(afterNameIdx, eqIdx));
      const { body, endIdx } = readUntilTopSemicolon(srcText, eqIdx + 1);
      rows.push({
        Symbol: `\`${name}${typeParams}\``,
        Kind: "`type`",
        Signature: `\`${compactCode(body)}\``,
        Description: doc,
      });
      topExportRe.lastIndex = endIdx + 1;
    } else if (kind === "interface") {
      const openIdx = findTopLevelBrace(srcText, afterNameIdx);
      const rawHeader = compactCode(srcText.slice(afterNameIdx, openIdx));
      const headerExtra = rawHeader.startsWith("<")
        ? rawHeader.slice(0, rawHeader.lastIndexOf(">") + 1)
        : "";
      const closeIdx = findClosingBrace(srcText, openIdx);
      const inner = srcText.slice(openIdx + 1, closeIdx);
      const parsed = parseInterfaceBody(inner);

      rows.push({
        Symbol: `\`${name}${headerExtra}\``,
        Kind: "`interface`",
        Signature: `\`${parsed.summary}\``,
        Description: doc,
      });

      const ownerConst = constTypeToName.get(name);
      if (ownerConst) {
        for (const method of parsed.methods) {
          const fullMethod = `${ownerConst}.${method.name}`;
          if (!method.doc) missingDocs.push(fullMethod);
          rows.push({
            Symbol: `\`${fullMethod}\``,
            Kind: "`method`",
            Signature: `\`${method.signature}\``,
            Description: method.doc,
          });
        }
      }
      topExportRe.lastIndex = closeIdx + 1;
    } else if (kind === "const") {
      const colonIdx = srcText.indexOf(":", afterNameIdx);
      const { body, endIdx } = readUntilTopSemicolon(srcText, colonIdx + 1);
      rows.push({
        Symbol: `\`${name}\``,
        Kind: "`const`",
        Signature: `\`${compactCode(body)}\``,
        Description: doc,
      });
      topExportRe.lastIndex = endIdx + 1;
    } else if (kind === "function") {
      const { body, endIdx } = readUntilTopSemicolon(srcText, afterNameIdx);
      rows.push({
        Symbol: `\`${name}\``,
        Kind: "`function`",
        Signature: `\`${compactCode(body)}\``,
        Description: doc,
      });
      topExportRe.lastIndex = endIdx + 1;
    }

    match = topExportRe.exec(srcText);
  }

  if (missingDocs.length > 0) {
    throw new Error(
      `[X08] Exported symbol(s) in ${fileLabel} missing /** ... */ JSDoc comments: ${missingDocs.join(", ")}`,
    );
  }

  return rows;
}
