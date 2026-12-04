/**
 * XMP packet editor.
 *
 * Rewrites real XMP packets (RDF/XML) for the dc:title, dc:description,
 * dc:creator, dc:subject (keywords), and xmp:Rating properties. The packet
 * is parsed with @xmldom/xmldom, edited as a DOM, and re-serialized — an
 * existing packet's other properties, namespaces, and structure are
 * preserved; when a file has no XMP packet, a standards-compliant packet
 * is created from scratch.
 *
 * Container-specific writers (JPEG APP1, WebP "XMP " chunk, PNG iTXt)
 * live in their format editors and call editXmpPacket here. Verification
 * re-parses the written packet and confirms every edit survived; see
 * compareXmpEdits (used by verify-edit.ts).
 */

import { DOMParser, XMLSerializer } from "@xmldom/xmldom";
import { EDITABLE_FIELDS, findEditableField, type EditableFieldDef } from "./editable-fields";
import { EditError, type FieldEdits } from "./jpeg-editor";

const DC_NS = "http://purl.org/dc/elements/1.1/";
const XMP_NS = "http://ns.adobe.com/xap/1.0/";
const RDF_NS = "http://www.w3.org/1999/02/22-rdf-syntax-ns#";

/** XMP packet padding marker strings. */
const XPACKET_BEGIN = `<?xpacket begin="\uFEFF" id="W5M0MpCehiHzreSzNTczkc9d"?>`;
const XPACKET_END = `<?xpacket end="w"?>`;

interface PropSpec {
  ns: string;
  prefix: string;
  local: string;
  structure: "alt" | "seq" | "bag" | "simple";
}

const PROP_SPECS: Record<
  NonNullable<EditableFieldDef["xmpProp"]>,
  PropSpec
> = {
  title: { ns: DC_NS, prefix: "dc", local: "title", structure: "alt" },
  description: { ns: DC_NS, prefix: "dc", local: "description", structure: "alt" },
  creator: { ns: DC_NS, prefix: "dc", local: "creator", structure: "seq" },
  subject: { ns: DC_NS, prefix: "dc", local: "subject", structure: "bag" },
  rating: { ns: XMP_NS, prefix: "xmp", local: "Rating", structure: "simple" },
};

/** xmpProp → field key (e.g. "title" → "xmp.title"). */
const PROP_KEYS: Record<string, string> = Object.fromEntries(
  EDITABLE_FIELDS.filter((f) => f.xmpProp !== undefined).map((f) => [
    f.xmpProp as string,
    f.key,
  ])
);

/** A standards-compliant empty packet (no properties). */
export function emptyXmpPacket(): string {
  return `${XPACKET_BEGIN}
<x:xmpmeta xmlns:x="adobe:ns:meta/" x:xmptk="MetaLens">
 <rdf:RDF xmlns:rdf="${RDF_NS}">
  <rdf:Description rdf:about="" xmlns:dc="${DC_NS}" xmlns:xmp="${XMP_NS}"/>
 </rdf:RDF>
</x:xmpmeta>
${XPACKET_END}`;
}

// ---------------------------------------------------------------------------
// Reading
// ---------------------------------------------------------------------------

function elementText(node: Node): string {
  let out = "";
  for (let child = node.firstChild; child; child = child.nextSibling) {
    if (
      child.nodeType === 3 /* TEXT */ ||
      child.nodeType === 4 /* CDATA */
    ) {
      out += child.nodeValue ?? "";
    }
  }
  return out;
}

function firstLiValue(propEl: Node): string | null {
  const lis = descendantsByLocalName(propEl, "li");
  for (const li of lis) {
    const value = elementText(li);
    if (value !== "") return value;
  }
  const direct = elementText(propEl);
  return direct === "" ? null : direct;
}

function allLiValues(propEl: Node): string[] {
  const values: string[] = [];
  for (const li of descendantsByLocalName(propEl, "li")) {
    const value = elementText(li);
    if (value !== "") values.push(value);
  }
  if (values.length === 0) {
    const direct = elementText(propEl);
    if (direct !== "") values.push(direct);
  }
  return values;
}

function descendantsByLocalName(root: Node, localName: string): Node[] {
  const found: Node[] = [];
  const walk = (node: Node): void => {
    for (let child = node.firstChild; child; child = child.nextSibling) {
      if (
        child.nodeType === 1 /* ELEMENT */ &&
        (child as Element).localName === localName
      ) {
        found.push(child);
      }
      walk(child);
    }
  };
  walk(root);
  return found;
}

/**
 * Reads the editable XMP values (field key → display string) from a packet.
 * Missing properties are absent from the result. Returns {} for packets
 * that cannot be parsed (no fabrication).
 */
export function readXmpValues(packet: string): Record<string, string> {
  const doc = tryParsePacket(packet);
  if (!doc) return {};
  const out: Record<string, string> = {};
  for (const [prop, spec] of Object.entries(PROP_SPECS)) {
    const key = PROP_KEYS[prop];
    if (!key) continue;
    const els = elementsByNamespace(doc, spec.ns, spec.local);
    if (els.length === 0) continue;
    const el = els[0];
    let value: string | null;
    if (spec.structure === "bag") {
      const items = allLiValues(el);
      value = items.length > 0 ? items.join(", ") : null;
    } else if (spec.structure === "seq") {
      value = firstLiValue(el);
    } else if (spec.structure === "alt") {
      value = firstLiValue(el);
    } else {
      const text = elementText(el).trim();
      value = text === "" ? null : text;
    }
    if (value !== null) out[key] = value;
  }
  return out;
}

function elementsByNamespace(
  doc: Document,
  ns: string,
  local: string
): Element[] {
  const out: Element[] = [];
  const walk = (node: Node): void => {
    for (let child = node.firstChild; child; child = child.nextSibling) {
      if (child.nodeType === 1) {
        const el = child as Element;
        if (el.namespaceURI === ns && el.localName === local) out.push(el);
      }
      walk(child);
    }
  };
  walk(doc);
  return out;
}

// ---------------------------------------------------------------------------
// Writing
// ---------------------------------------------------------------------------

function tryParsePacket(packet: string): Document | null {
  try {
    // xmldom returns its own Document implementation; structurally it
    // satisfies the standard DOM interfaces we use here.
    const doc = new DOMParser().parseFromString(
      packet,
      "application/xml"
    ) as unknown as Document;
    if (doc.getElementsByTagName("parsererror").length > 0) return null;
    return doc;
  } catch {
    return null;
  }
}

/**
 * Applies XMP edits to a packet and returns the rewritten packet text.
 * When packet is null (file has no XMP), a fresh packet is created.
 * Throws EditError when the existing packet cannot be parsed — the edit
 * is refused rather than risking destruction of unrelated XMP data.
 */
export function editXmpPacket(packet: string | null, edits: FieldEdits): string {
  let doc: Document | null = null;
  let hadPacket = false;
  if (packet !== null && packet.trim() !== "") {
    doc = tryParsePacket(packet);
    if (!doc) {
      throw new EditError(
        "The existing XMP packet could not be parsed, so it cannot be edited safely."
      );
    }
    hadPacket = true;
  }
  if (!doc) {
    doc = tryParsePacket(emptyXmpPacket());
    if (!doc) {
      throw new EditError("The XMP template could not be parsed (internal error).");
    }
  }

  // Find (or create) the rdf:Description element that receives properties.
  let description = firstRdfDescription(doc);
  if (!description) {
    description = createRdfDescription(doc);
  }
  ensureXmlns(doc, description, "dc", DC_NS);
  ensureXmlns(doc, description, "xmp", XMP_NS);

  for (const [key, value] of Object.entries(edits)) {
    const def = findEditableField(key);
    if (!def || def.xmpProp === undefined) {
      throw new EditError(`"${key}" is not an XMP-editable field.`);
    }
    const spec = PROP_SPECS[def.xmpProp];

    // Remove existing property elements (delete + replace semantics).
    for (const el of elementsByNamespace(doc, spec.ns, spec.local)) {
      el.parentNode?.removeChild(el);
    }
    if (value === null) continue;

    const text = value.replace(/\0/g, "").trim();
    if (text === "") {
      throw new EditError(`"${def.label}" cannot be empty; clear it instead.`);
    }
    description.appendChild(buildPropElement(doc, spec, text));
  }

  const serialized = new XMLSerializer().serializeToString(doc);
  const trimmed = serialized.trim();
  if (trimmed.startsWith("<?xml")) {
    // Strip an XML declaration; XMP packets start with the xpacket PI.
    const declarationEnd = trimmed.indexOf("?>");
    if (declarationEnd !== -1) {
      return ensureWrapper(trimmed.slice(declarationEnd + 2).trim(), hadPacket);
    }
  }
  return ensureWrapper(trimmed, hadPacket);
}

function ensureWrapper(packet: string, hadPacket: boolean): string {
  let out = packet;
  if (!out.startsWith("<?xpacket")) {
    out = `${XPACKET_BEGIN}\n${out}`;
  }
  if (!out.includes('id="W5M0MpCehiHzreSzNTczkc9d"')) {
    out = out.replace(/id="[^"]*"/, 'id="W5M0MpCehiHzreSzNTczkc9d"');
  }
  if (!out.includes("<?xpacket end")) {
    out = `${out}\n${XPACKET_END}`;
  }
  void hadPacket;
  return out;
}

function firstRdfDescription(doc: Document): Element | null {
  const descriptions = elementsByNamespace(doc, RDF_NS, "Description");
  return descriptions.length > 0 ? descriptions[0] : null;
}

function createRdfDescription(doc: Document): Element {
  const rdf = elementsByNamespace(doc, RDF_NS, "RDF")[0];
  if (!rdf) {
    throw new EditError(
      "The existing XMP packet has no rdf:RDF element, so it cannot be edited safely."
    );
  }
  const description = doc.createElementNS(RDF_NS, "rdf:Description");
  description.setAttribute("rdf:about", "");
  rdf.appendChild(description);
  return description;
}

function ensureXmlns(
  doc: Document,
  description: Element,
  prefix: string,
  ns: string
): void {
  void doc;
  const attr = `xmlns:${prefix}`;
  const existing = description.getAttribute(attr);
  // Existing declaration: only fill in an empty one.
  if (existing === null || existing === "") {
    description.setAttribute(attr, ns);
  }
}

function buildPropElement(
  doc: Document,
  spec: PropSpec,
  text: string
): Element {
  const prop = doc.createElementNS(spec.ns, `${spec.prefix}:${spec.local}`);
  if (spec.structure === "simple") {
    prop.appendChild(doc.createTextNode(text));
    return prop;
  }
  const container = doc.createElementNS(
    RDF_NS,
    `rdf:${
      spec.structure === "alt" ? "Alt" : spec.structure === "seq" ? "Seq" : "Bag"
    }`
  );
  const items =
    spec.structure === "bag"
      ? text
          .split(",")
          .map((part) => part.trim())
          .filter((part) => part !== "")
      : [text];
  for (const item of items) {
    const li = doc.createElementNS(RDF_NS, "rdf:li");
    if (spec.structure === "alt") {
      li.setAttribute("xml:lang", "x-default");
    }
    li.appendChild(doc.createTextNode(item));
    container.appendChild(li);
  }
  prop.appendChild(container);
  return prop;
}

// ---------------------------------------------------------------------------
// Verification helper
// ---------------------------------------------------------------------------

function normalizeKeywords(value: string): string[] {
  return value
    .split(",")
    .map((part) => part.trim())
    .filter((part) => part !== "");
}

/**
 * Compares a re-read packet against the requested XMP edits and returns
 * the keys that did not survive the write. Shared by the format verifiers.
 */
export function compareXmpEdits(packet: string, edits: FieldEdits): string[] {
  const actual = readXmpValues(packet);
  const mismatches: string[] = [];
  for (const [key, expected] of Object.entries(edits)) {
    const def = findEditableField(key);
    if (!def || def.xmpProp === undefined) {
      mismatches.push(key);
      continue;
    }
    const present = Object.prototype.hasOwnProperty.call(actual, key);
    if (expected === null) {
      if (present) mismatches.push(key);
      continue;
    }
    if (!present) {
      mismatches.push(key);
      continue;
    }
    const actualValue = actual[key];
    if (def.kind === "rating") {
      if (Number(actualValue) !== Number(expected)) mismatches.push(key);
    } else if (def.xmpProp === "subject") {
      const a = normalizeKeywords(actualValue);
      const e = normalizeKeywords(expected);
      if (a.length !== e.length || a.some((v, i) => v !== e[i])) {
        mismatches.push(key);
      }
    } else if (actualValue !== expected.replace(/\0/g, "").trim()) {
      mismatches.push(key);
    }
  }
  return mismatches;
}
