// Reads Samsung Notes files. From Obsidian's importer (github.com/obsidianmd/obsidian-importer,
// src/formats/samsung-notes/parse.ts at fa9444a), with its types taken out and each page's size kept.
// MIT License, Copyright (c) 2023 Obsidian. Permission is hereby granted, free of charge, to any person obtaining a copy of
// this software and associated documentation files (the "Software"), to deal in the Software without restriction, including
// without limitation the rights to use, copy, modify, merge, publish, distribute, sublicense, and/or sell copies of the
// Software, and to permit persons to whom the Software is furnished to do so, subject to the following conditions: the above
// copyright notice and this permission notice shall be included in all copies or substantial portions of the Software.
// THE SOFTWARE IS PROVIDED "AS IS", WITHOUT WARRANTY OF ANY KIND, EXPRESS OR IMPLIED, INCLUDING BUT NOT LIMITED TO THE
// WARRANTIES OF MERCHANTABILITY, FITNESS FOR A PARTICULAR PURPOSE AND NONINFRINGEMENT. IN NO EVENT SHALL THE AUTHORS OR
// COPYRIGHT HOLDERS BE LIABLE FOR ANY CLAIM, DAMAGES OR OTHER LIABILITY, WHETHER IN AN ACTION OF CONTRACT, TORT OR OTHERWISE,
// ARISING FROM, OUT OF OR IN CONNECTION WITH THE SOFTWARE OR THE USE OR OTHER DEALINGS IN THE SOFTWARE.
const OBJECT_CHARACTER = "￼";
const SpanType = {
  Bold: 5,
  Italic: 6,
  Underline: 7,
  Link: 9,
  Highlight: 17,
  Strikethrough: 20
};
const ParagraphType = {
  Indent: 2,
  Bullet: 5,
  Style: 10
};
const ObjectType = {
  Image: 3,
  Table: 22,
  CodeBlock: 23
};
const RecordType = {
  Base: 0,
  ShapeBase: 6,
  Shape: 7
};
const FORMAT_WITH_OBJECT_SPANS = 2035;
const MAX_NESTING = 2;
const SHAPE_HAS_TEXT = 1;
const SHAPE_HAS_FILL = 32;
const FILL_IMAGE = 2;
const PAGE_HAS_DRAWING = 1;
const PAGE_HAS_PDF = 256;
const LAYER_HIDDEN = 1;
const PageObjectType = {
  Stroke: 1,
  Shape: 7,
  Line: 8,
  GroupedStroke: 15
};
const ShapeRecord = {
  ShapeBase: 6,
  Shape: 7,
  Line: 8
};
const SHAPE_PATH_AT = 57;
const PathCommand = {
  Move: 1,
  Line: 2,
  Quadratic: 3,
  Close: 6
};
const CURVE_SEGMENTS = 12;
const SHAPE_COLOR = 4278190080;
const STROKE_RECORD = 1;
const STROKE_COMPACT = 1;
const STROKE_HAS_ANGLES = 4;
const StrokeStyle = {
  AdvancedSetting: 2,
  Color: 4,
  Size: 8
};
const DEFAULT_STROKE_COLOR = 4278190080;
const DEFAULT_STROKE_SIZE = 2;
class UnreadableNoteError extends Error {
}
const UTF16 = new TextDecoder("utf-16le", { ignoreBOM: true });
class Reader {
  constructor(bytes, pos = 0) {
    this.bytes = bytes;
    this.pos = pos;
    this.view = new DataView(bytes.buffer, bytes.byteOffset, bytes.byteLength);
    this.length = bytes.byteLength;
  }
  bytes;
  pos;
  view;
  length;
  need(count) {
    if (count < 0 || this.pos + count > this.length) {
      throw new RangeError(`Samsung Notes data ends early at ${this.pos} (wanted ${count} bytes of ${this.length})`);
    }
  }
  u8() {
    this.need(1);
    return this.view.getUint8(this.pos++);
  }
  u16() {
    this.need(2);
    const value = this.view.getUint16(this.pos, true);
    this.pos += 2;
    return value;
  }
  u32() {
    this.need(4);
    const value = this.view.getUint32(this.pos, true);
    this.pos += 4;
    return value;
  }
  i32() {
    this.need(4);
    const value = this.view.getInt32(this.pos, true);
    this.pos += 4;
    return value;
  }
  f32() {
    this.need(4);
    const value = this.view.getFloat32(this.pos, true);
    this.pos += 4;
    return value;
  }
  f64() {
    this.need(8);
    const value = this.view.getFloat64(this.pos, true);
    this.pos += 8;
    return value;
  }
  /** A little-endian unsigned integer of up to four bytes. */
  uint(bytes) {
    let value = 0;
    for (let i = 0; i < bytes; i++) value += this.u8() * 2 ** (8 * i);
    return value;
  }
  u64() {
    const low = this.u32();
    return this.u32() * 4294967296 + low;
  }
  utf16(units) {
    this.need(units * 2);
    const text = UTF16.decode(this.bytes.subarray(this.pos, this.pos + units * 2));
    this.pos += units * 2;
    return text;
  }
  shortString() {
    const units = this.u16();
    return units === 65535 ? "" : this.utf16(units);
  }
  slice(count) {
    this.need(count);
    const sub = new Reader(this.bytes.subarray(this.pos, this.pos + count));
    this.pos += count;
    return sub;
  }
  u16At(at) {
    return at + 2 <= this.length ? this.view.getUint16(at, true) : -1;
  }
  u32At(at) {
    return at + 4 <= this.length ? this.view.getUint32(at, true) : -1;
  }
}
function toMilliseconds(microseconds) {
  return microseconds > 0 ? Math.floor(microseconds / 1e3) : void 0;
}
function parseSamsungNote(archive) {
  const reader = new Reader(new Uint8Array(archive.note));
  reader.pos = 14;
  const formatVersion = reader.u32();
  reader.shortString();
  reader.u32();
  const created = reader.u64();
  const modified = reader.u64();
  reader.pos += 20;
  const titleObject = reader.slice(reader.u32());
  const bodyObject = reader.slice(reader.u32());
  const body = textObjectAt(bodyObject, 0, formatVersion)?.text ?? null;
  if (!body && bodyObject.length > 0) throw new UnreadableNoteError("Samsung Notes body object could not be read");
  const drawings = [];
  let unsupportedPages = 0;
  for (const data of orderedPages(archive)) {
    const page = parsePage(data);
    if (page.strokes.length > 0) drawings.push({ strokes: page.strokes, width: page.width, height: page.height });
    if (page.unsupported) unsupportedPages++;
  }
  return {
    title: textObjectAt(titleObject, 0, formatVersion)?.text.text.trim() ?? "",
    body,
    ctime: toMilliseconds(created),
    mtime: toMilliseconds(modified),
    media: archive.mediaInfo ? parseMediaInfo(archive.mediaInfo) : /* @__PURE__ */ new Map(),
    drawings,
    unsupportedPages
  };
}
function textObjectAt(reader, at, formatVersion, depth = 0) {
  const shape = shapeRecordAt(reader, at);
  if (!shape || (shape.mask & SHAPE_HAS_TEXT) === 0) return null;
  const sizeAt = shape.at + shape.ownOffset;
  const size = reader.u32At(sizeAt);
  if (size < 0 || sizeAt + 4 + size > reader.length) return null;
  const block = new Reader(reader.bytes.subarray(sizeAt + 4, sizeAt + 4 + size));
  try {
    const text = parseTextCommon(block, formatVersion, depth);
    if (block.pos !== block.length) return null;
    return { text, end: sizeAt + 4 + size };
  } catch (error) {
    if (error instanceof RangeError) return null;
    throw error;
  }
}
function shapeRecordAt(reader, at) {
  const baseSize = reader.u32At(at);
  if (baseSize < 6 || reader.u16At(at + 4) !== RecordType.Base) return null;
  const shapeBaseAt = at + baseSize;
  const shapeBaseSize = reader.u32At(shapeBaseAt);
  if (shapeBaseSize < 6 || reader.u16At(shapeBaseAt + 4) !== RecordType.ShapeBase) return null;
  const shapeAt = shapeBaseAt + shapeBaseSize;
  if (reader.u16At(shapeAt + 4) !== RecordType.Shape) return null;
  const ownOffset = reader.u32At(shapeAt + 6);
  const mask = reader.u32At(shapeAt + 13);
  if (ownOffset < 0 || mask < 0) return null;
  return { at: shapeAt, ownOffset, mask };
}
function parseTextCommon(reader, formatVersion, depth) {
  const text = reader.utf16(reader.u32());
  const spans = [];
  const spanCount = reader.u32();
  for (let i = 0; i < spanCount; i++) {
    const record = reader.slice(reader.u16());
    const type = record.u32();
    const start = record.u32();
    const end = record.u32();
    record.u32();
    spans.push(parseSpanValue(record, type, start, end));
  }
  const paragraphs = [];
  const paragraphCount = reader.u32();
  for (let i = 0; i < paragraphCount; i++) {
    const record = reader.slice(reader.u16());
    const type = record.u32();
    const start = record.u32();
    const end = record.u32();
    const first = record.length - record.pos >= 4 ? record.u32() : 0;
    const second = record.length - record.pos >= 4 ? record.u32() : 0;
    paragraphs.push({ type, start, end, first, second });
  }
  reader.pos += 16 + 1;
  const sections = reader.u16();
  reader.pos += sections * 8;
  const objects = [];
  if (formatVersion >= FORMAT_WITH_OBJECT_SPANS) {
    const flags = reader.u32();
    reader.u32();
    if (flags & 1) {
      const count = reader.u32();
      for (let i = 0; i < count; i++) {
        const record = reader.slice(reader.u32());
        const size = record.u32();
        const type = record.u32();
        const blob = record.slice(size);
        const offset = record.u32();
        objects.push(parseObject(blob, type, offset, formatVersion, depth));
      }
    }
  }
  return { text, spans, paragraphs, objects };
}
function parseSpanValue(record, type, start, end) {
  const span = { type, start, end, value: 0 };
  if (type === SpanType.Highlight) {
    span.value = record.i32();
  } else if (type === SpanType.Link) {
    record.u32();
    record.u32();
    const units = record.length - record.pos >= 4 ? record.u32() : 0;
    if (units > 0 && units !== 4294967295) span.url = record.utf16(units);
  } else if (record.pos < record.length) {
    span.value = record.u8();
  }
  return span;
}
function parseObject(blob, type, offset, formatVersion, depth) {
  if (type === ObjectType.Image) {
    const bindId = imageBindId(blob);
    if (bindId !== null) return { kind: "image", offset, bindId };
  } else if (type === ObjectType.Table && depth < MAX_NESTING) {
    const columns = tableColumnCount(blob);
    const cells = nestedTextObjects(blob, formatVersion, depth + 1);
    if (columns > 0 && cells.length > 0 && cells.length % columns === 0) {
      const rows = [];
      for (let i = 0; i < cells.length; i += columns) rows.push(cells.slice(i, i + columns));
      return { kind: "table", offset, rows };
    }
  } else if (type === ObjectType.CodeBlock && depth < MAX_NESTING) {
    const [label, code] = nestedTextObjects(blob, formatVersion, depth + 1);
    if (label && code) return { kind: "code", offset, language: label.text.trim(), code: code.text };
  }
  return { kind: "other", offset, type };
}
function imageBindId(blob) {
  const shape = shapeRecordAt(blob, 0);
  if (!shape || (shape.mask & (SHAPE_HAS_FILL | SHAPE_HAS_FILL - 1)) !== SHAPE_HAS_FILL) return null;
  const fillAt = shape.at + shape.ownOffset;
  if (blob.bytes[fillAt + 4] !== FILL_IMAGE) return null;
  const bindId = blob.u32At(fillAt + 6);
  return bindId < 0 ? null : bindId;
}
function tableColumnCount(blob) {
  const shape = shapeRecordAt(blob, 0);
  if (!shape) return 0;
  const tableAt = shape.at + blob.u32At(shape.at);
  if (blob.u16At(tableAt + 4) !== ObjectType.Table) return 0;
  const own = blob.u32At(tableAt + 6);
  return own < 0 ? 0 : Math.max(0, blob.u32At(tableAt + own));
}
function nestedTextObjects(blob, formatVersion, depth) {
  const found = [];
  const container = shapeRecordAt(blob, 0);
  let at = container ? container.at + blob.u32At(container.at) : 0;
  while (at < blob.length - 6) {
    const child = textObjectAt(blob, at, formatVersion, depth);
    if (child) {
      found.push(child.text);
      at = child.end;
    } else {
      at++;
    }
  }
  return found;
}
function parseMediaInfo(data) {
  const media = /* @__PURE__ */ new Map();
  const reader = new Reader(new Uint8Array(data));
  try {
    reader.u32();
    const count = reader.u16();
    for (let i = 0; i < count; i++) {
      const entry = reader.slice(reader.u32());
      const bindId = entry.u32();
      media.set(bindId, entry.shortString());
    }
  } catch (error) {
    if (!(error instanceof RangeError)) throw error;
  }
  return media;
}
function orderedPages(archive) {
  const order = [];
  if (archive.pageOrder) {
    const reader = new Reader(new Uint8Array(archive.pageOrder), 32);
    try {
      const count = reader.u16();
      for (let i = 0; i < count; i++) {
        order.push(reader.shortString());
        reader.pos += 32;
      }
    } catch (error) {
      if (!(error instanceof RangeError)) throw error;
    }
  }
  const names = [.../* @__PURE__ */ new Set([...order, ...[...archive.pages.keys()].sort()])];
  return names.flatMap((name) => archive.pages.get(name) ?? []);
}
function parsePage(data) {
  const reader = new Reader(new Uint8Array(data));
  if (reader.length < 18) return { strokes: [], width: 0, height: 0, unsupported: reader.length > 0 };
  const mask = reader.u32At(14);
  const width = Math.max(0, reader.u32At(22));
  const height = Math.max(0, reader.u32At(26));
  let unsupported = (mask & PAGE_HAS_PDF) !== 0;
  let decoded = false;
  const layers = [];
  const readObject = (layer) => {
    const type = reader.u8();
    const children = reader.u16();
    const payload = reader.slice(reader.u32() - 32);
    reader.pos += 32;
    if (type === PageObjectType.Stroke || type === PageObjectType.GroupedStroke) {
      const stroke = parseStrokeObject(payload);
      if (!stroke) unsupported = true;
      else decoded = true;
      if (stroke && layer) layer.push(stroke);
    } else if (type === PageObjectType.Shape || type === PageObjectType.Line) {
      const lines = parseShapeObject(payload, type);
      if (!lines) unsupported = true;
      else decoded = true;
      if (lines && layer) layer.push(...lines);
    } else {
      unsupported = true;
    }
    for (let i = 0; i < children; i++) readObject(layer);
  };
  try {
    reader.pos = reader.u32At(0);
    const layerCount = reader.u16();
    reader.u16();
    for (let i = 0; i < layerCount; i++) {
      const start = reader.pos;
      const headerSize = reader.u32();
      const hidden = (reader.bytes[start + 9] & LAYER_HIDDEN) !== 0;
      const number = reader.u32At(start + 12);
      reader.pos = start + headerSize;
      const strokes = [];
      const objectCount = reader.u32();
      for (let j = 0; j < objectCount; j++) readObject(hidden ? null : strokes);
      reader.pos += 32;
      layers.push({ number, strokes });
    }
  } catch (error) {
    if (!(error instanceof RangeError)) throw error;
    unsupported = true;
  }
  if (mask & PAGE_HAS_DRAWING && !decoded) unsupported = true;
  layers.sort((a, b) => a.number - b.number);
  return { strokes: layers.flatMap((layer) => layer.strokes), width, height, unsupported };
}
function parseStrokeObject(payload) {
  let at = 0;
  while (at + 6 <= payload.length) {
    const size = payload.u32At(at);
    if (size < 6 || at + size > payload.length) return null;
    if (payload.u16At(at + 4) === STROKE_RECORD) {
      try {
        return parseStroke(new Reader(payload.bytes.subarray(at, at + size)));
      } catch (error) {
        if (error instanceof RangeError) return null;
        throw error;
      }
    }
    at += size;
  }
  return null;
}
function parseStroke(reader) {
  reader.pos = 6;
  const styleAt = reader.u32();
  const geometry = reader.uint(reader.u8());
  const style = reader.uint(reader.u8());
  const count = reader.u16();
  if (count === 0 || styleAt > reader.length) return null;
  const points = geometry & STROKE_COMPACT ? compactPoints(reader, count) : rawPoints(reader, count, styleAt - reader.pos, (geometry & STROKE_HAS_ANGLES) !== 0);
  if (!points || points.some((point) => !Number.isFinite(point.x) || !Number.isFinite(point.y))) return null;
  reader.pos = styleAt;
  if (style & StrokeStyle.AdvancedSetting) reader.u32();
  const color = style & StrokeStyle.Color ? reader.u32() : DEFAULT_STROKE_COLOR;
  const size = style & StrokeStyle.Size ? reader.f32() : DEFAULT_STROKE_SIZE;
  if (!(size > 0 && Number.isFinite(size))) return null;
  return { points, color, size, kind: "pen" };
}
function parseShapeObject(payload, type) {
  let width = null;
  let path = null;
  let at = 0;
  try {
    while (at + 6 <= payload.length) {
      const size = payload.u32At(at);
      if (size < 6 || at + size > payload.length) return null;
      const record = new Reader(payload.bytes.subarray(at, at + size));
      const recordType = payload.u16At(at + 4);
      const own = record.u32At(6);
      if (own < 0) return null;
      if (recordType === ShapeRecord.ShapeBase) {
        record.pos = own + 4;
        width = record.f32();
      } else if (recordType === ShapeRecord.Shape && type === PageObjectType.Shape) {
        if (record.bytes[10] !== 1 || record.bytes[12] !== 4 || record.u32At(SHAPE_PATH_AT - 4) !== 0) return null;
        if (record.u32At(own + 4) !== 0) return null;
        record.pos = SHAPE_PATH_AT + 4;
        path = readPath(record);
        if (path && record.pos !== SHAPE_PATH_AT + 4 + record.u32At(SHAPE_PATH_AT)) return null;
      } else if (recordType === ShapeRecord.Line && type === PageObjectType.Line) {
        record.pos = own;
        path = readPath(record);
        if (record.pos !== record.length) return null;
      }
      at += size;
    }
  } catch (error) {
    if (error instanceof RangeError) return null;
    throw error;
  }
  if (!path || width === null || !(width > 0 && Number.isFinite(width))) return null;
  return path.map((points) => ({ points, color: SHAPE_COLOR, size: width, kind: "shape" }));
}
function readPath(reader) {
  const subpaths = [];
  let current = [];
  const point = () => ({ x: reader.f64(), y: reader.f64() });
  const count = reader.u32();
  for (let i = 0; i < count; i++) {
    const command = reader.u8();
    if (command === PathCommand.Move) {
      if (current.length > 0) subpaths.push(current);
      current = [point()];
    } else if (command === PathCommand.Line && current.length > 0) {
      current.push(point());
    } else if (command === PathCommand.Quadratic && current.length > 0) {
      const from = current[current.length - 1];
      const control = point();
      const to = point();
      for (let step = 1; step <= CURVE_SEGMENTS; step++) {
        const t = step / CURVE_SEGMENTS;
        current.push({
          x: (1 - t) ** 2 * from.x + 2 * (1 - t) * t * control.x + t ** 2 * to.x,
          y: (1 - t) ** 2 * from.y + 2 * (1 - t) * t * control.y + t ** 2 * to.y
        });
      }
    } else if (command === PathCommand.Close && current.length > 0) {
      current.push(current[0]);
    } else {
      return null;
    }
  }
  if (current.length > 0) subpaths.push(current);
  const points = subpaths.flat();
  return subpaths.length > 0 && points.every((p) => Number.isFinite(p.x) && Number.isFinite(p.y)) ? subpaths : null;
}
function compactPoints(reader, count) {
  let x = reader.f64();
  let y = reader.f64();
  const points = [{ x, y }];
  for (let i = 1; i < count; i++) {
    x += unpackStep(reader.u16());
    y += unpackStep(reader.u16());
    points.push({ x, y });
  }
  return points;
}
function unpackStep(word) {
  const magnitude = (word & 32767) / 32;
  return word & 32768 ? -magnitude : magnitude;
}
function rawPoints(reader, count, available, angles) {
  const rest = count * (8 + (angles ? 8 : 0)) + 2;
  const coordinate = available === count * 8 + rest ? 4 : available === count * 16 + rest ? 8 : 0;
  if (coordinate === 0) return null;
  const points = [];
  for (let i = 0; i < count; i++) {
    points.push(coordinate === 4 ? { x: reader.f32(), y: reader.f32() } : { x: reader.f64(), y: reader.f64() });
  }
  return points;
}
function imageBindIds(source) {
  if (!source) return [];
  const ids = [];
  for (const object of source.objects) {
    if (object.kind === "image") ids.push(object.bindId);
    else if (object.kind === "table") ids.push(...object.rows.flat().flatMap(imageBindIds));
  }
  return [...new Set(ids)];
}
function mediaDisplayName(filename) {
  return filename.replace(/^\d+@/, "") || filename;
}
export {
  OBJECT_CHARACTER,
  ParagraphType,
  SpanType,
  UnreadableNoteError,
  imageBindIds,
  mediaDisplayName,
  parseSamsungNote
};
