// @ts-check
import { lmn, op } from "../src/lmnop.js";

const nextPaint = () =>
  new Promise((r) => requestAnimationFrame(() => setTimeout(() => r(undefined), 0)));

const adjectives = [
  "pretty",
  "large",
  "big",
  "small",
  "tall",
  "short",
  "long",
  "handsome",
  "plain",
  "quaint",
  "clean",
  "elegant",
  "easy",
  "angry",
  "crazy",
  "helpful",
  "mushy",
  "odd",
  "unsightly",
  "adorable",
  "important",
  "inexpensive",
  "cheap",
  "expensive",
  "fancy",
];
const colours = [
  "red",
  "yellow",
  "blue",
  "green",
  "pink",
  "brown",
  "purple",
  "brown",
  "white",
  "black",
  "orange",
];
const nouns = [
  "table",
  "chair",
  "house",
  "bbq",
  "desk",
  "car",
  "pony",
  "cookie",
  "sandwich",
  "burger",
  "pizza",
  "mouse",
  "keyboard",
];

let nextId = 1;

/** @param {number} count */
function buildData(count) {
  const out = new Array(count);
  for (let i = 0; i < count; i += 1) {
    out[i] = {
      id: nextId++,
      label: `${adjectives[(i * 7) % adjectives.length]} ${colours[(i * 5) % colours.length]} ${nouns[(i * 3) % nouns.length]}`,
    };
  }
  return out;
}

function getTbody() {
  const el = document.getElementById("tbody");
  if (!el) throw new Error("Missing #tbody mount");
  return el;
}

function createVanillaDriver() {
  const tbody = getTbody();
  /** @type {Array<{ tr: HTMLTableRowElement, a: HTMLAnchorElement, item: { id: number, label: string } }>} */
  let rows = [];
  /** @type {{ tr: HTMLTableRowElement, a: HTMLAnchorElement, item: { id: number, label: string } } | null} */
  let selected = null;

  /** @param {{ id: number, label: string }} item */
  const makeRow = (item) => {
    const tr = document.createElement("tr");
    const td1 = document.createElement("td");
    td1.textContent = String(item.id);
    const td2 = document.createElement("td");
    const a = document.createElement("a");
    a.textContent = item.label;
    td2.appendChild(a);
    tr.append(td1, td2);
    return { tr, a, item };
  };

  return {
    create(/** @type {number} */ n) {
      rows = buildData(n).map(makeRow);
      const frag = document.createDocumentFragment();
      for (const r of rows) frag.appendChild(r.tr);
      tbody.replaceChildren(frag);
    },
    append(/** @type {number} */ n) {
      const added = buildData(n).map(makeRow);
      const frag = document.createDocumentFragment();
      for (const r of added) {
        rows.push(r);
        frag.appendChild(r.tr);
      }
      tbody.appendChild(frag);
    },
    partialUpdate() {
      for (let i = 0; i < rows.length; i += 10) {
        rows[i].item.label += " !!!";
        rows[i].a.textContent = rows[i].item.label;
      }
    },
    select(/** @type {number} */ idx) {
      if (selected) selected.tr.className = "";
      selected = rows[idx] ?? null;
      if (selected) selected.tr.className = "danger";
    },
    swap() {
      if (rows.length > 998) {
        const a = rows[1];
        const b = rows[998];
        const bNext = b.tr.nextSibling;
        tbody.insertBefore(b.tr, a.tr);
        tbody.insertBefore(a.tr, bNext);
        rows[1] = b;
        rows[998] = a;
      }
    },
    remove(/** @type {number} */ idx) {
      const [removed] = rows.splice(idx, 1);
      removed?.tr.remove();
    },
    clear() {
      rows = [];
      selected = null;
      tbody.textContent = "";
    },
  };
}

function createLmnopDriver() {
  const tbody = getTbody();
  /** @type {Array<{ tr: Element, a: Element, item: { id: number, label: string } }>} */
  let rows = [];
  /** @type {{ tr: Element, a: Element, item: { id: number, label: string } } | null} */
  let selected = null;
  const rowTpl = document.createElement("template");
  rowTpl.content.appendChild(
    lmn("tr", null, [
      lmn("td", { "data-lmn": "id" }),
      lmn("td", null, [lmn("a", { "data-lmn": "label" })]),
    ]),
  );

  /** @param {{ id: number, label: string }} item */
  const makeRow = (item) => {
    /** @type {Element | undefined} */
    let labelEl;
    const tr = lmn(rowTpl, {
      do(_el, slots) {
        lmn(slots.id, null, String(item.id));
        lmn(slots.label, null, item.label);
        labelEl = slots.label[0];
      },
    });
    return { tr, a: /** @type {Element} */ (labelEl), item };
  };

  return {
    create(/** @type {number} */ n) {
      rows = buildData(n).map(makeRow);
      const frag = document.createDocumentFragment();
      for (const r of rows) frag.appendChild(r.tr);
      tbody.replaceChildren(frag);
    },
    append(/** @type {number} */ n) {
      const added = buildData(n).map(makeRow);
      const frag = document.createDocumentFragment();
      for (const r of added) {
        rows.push(r);
        frag.appendChild(r.tr);
      }
      tbody.appendChild(frag);
    },
    partialUpdate() {
      for (let i = 0; i < rows.length; i += 10) {
        rows[i].item.label += " !!!";
        lmn(rows[i].a, null, rows[i].item.label);
      }
    },
    select(/** @type {number} */ idx) {
      if (selected) lmn(selected.tr, { class: false });
      selected = rows[idx] ?? null;
      if (selected) lmn(selected.tr, { class: "danger" });
    },
    swap() {
      if (rows.length > 998) {
        const a = rows[1];
        const b = rows[998];
        const bNext = b.tr.nextSibling;
        tbody.insertBefore(b.tr, a.tr);
        tbody.insertBefore(a.tr, bNext);
        rows[1] = b;
        rows[998] = a;
      }
    },
    remove(/** @type {number} */ idx) {
      const [removed] = rows.splice(idx, 1);
      removed?.tr.remove();
    },
    clear() {
      rows = [];
      selected = null;
      tbody.replaceChildren();
    },
  };
}

/** @param {() => void} fn */
async function measure(fn) {
  const t0 = performance.now();
  fn();
  await nextPaint();
  return performance.now() - t0;
}

/** @param {"lmnop" | "vanilla"} mode */
export async function runSuite(mode) {
  await op();
  const d = mode === "lmnop" ? createLmnopDriver() : createVanillaDriver();
  d.clear();
  await nextPaint();

  const res = {
    create1k: await measure(() => d.create(1000)),
    replace1k: await measure(() => d.create(1000)),
    partialUpdate: await measure(() => d.partialUpdate()),
    selectRow: await measure(() => d.select(5)),
    swapRows: await measure(() => d.swap()),
    removeRow: await measure(() => d.remove(5)),
    append1k: await measure(() => d.append(1000)),
    clear: await measure(() => d.clear()),
    create10k: await measure(() => d.create(10000)),
  };
  d.clear();
  await nextPaint();
  return res;
}
