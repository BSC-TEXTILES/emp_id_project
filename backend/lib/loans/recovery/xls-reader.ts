/**
 * Reader for legacy Excel 97-2003 workbooks (.xls, BIFF8 inside an OLE2
 * compound file). Read-only and dependency-free: it extracts cell values
 * (text, numbers, booleans, dates and cached formula results) from every
 * worksheet. Macros, charts, styles and formulas themselves are ignored.
 */

export type XlsCell = string | number | boolean | Date | null;
export type XlsSheet = { name: string; rows: XlsCell[][] };

const SIGNATURE = [0xd0, 0xcf, 0x11, 0xe0, 0xa1, 0xb1, 0x1a, 0xe1];
const END_OF_CHAIN = 0xfffffffe;
const FREE_SECT = 0xffffffff;
const MAX_ROWS = 65536;
const MAX_COLS = 256;

export function isXlsBuffer(buffer: Buffer): boolean {
  return buffer.length >= 512 && SIGNATURE.every((byte, i) => buffer[i] === byte);
}

class XlsError extends Error {}

/** Minimal compound-file (CFB) reader: returns the bytes of a named stream. */
function readCompoundStream(buffer: Buffer, names: string[]): { name: string; data: Buffer } {
  if (!isXlsBuffer(buffer)) throw new XlsError("Not an Excel 97-2003 (.xls) file");
  const sectorShift = buffer.readUInt16LE(0x1e);
  const miniShift = buffer.readUInt16LE(0x20);
  if (sectorShift !== 9 && sectorShift !== 12) throw new XlsError("Unsupported .xls sector size");
  const sectorSize = 1 << sectorShift;
  const miniSize = 1 << miniShift;
  const numFatSectors = buffer.readUInt32LE(0x2c);
  const firstDirSector = buffer.readUInt32LE(0x30);
  const miniCutoff = buffer.readUInt32LE(0x38);
  const firstMiniFatSector = buffer.readUInt32LE(0x3c);
  const firstDifatSector = buffer.readUInt32LE(0x44);
  const numDifatSectors = buffer.readUInt32LE(0x48);
  const sectorOffset = (n: number) => {
    const offset = (n + 1) * sectorSize;
    if (offset >= buffer.length) throw new XlsError("Corrupt .xls file (sector out of range)");
    return offset;
  };
  const sector = (n: number) => {
    const start = sectorOffset(n);
    return buffer.subarray(start, Math.min(start + sectorSize, buffer.length));
  };

  // DIFAT: 109 entries in the header, then a chain of DIFAT sectors.
  const fatSectors: number[] = [];
  for (let i = 0; i < 109 && fatSectors.length < numFatSectors; i++) {
    const s = buffer.readUInt32LE(0x4c + i * 4);
    if (s !== FREE_SECT) fatSectors.push(s);
  }
  let difat = firstDifatSector;
  for (let d = 0; d < numDifatSectors && difat !== END_OF_CHAIN && difat !== FREE_SECT; d++) {
    const data = sector(difat);
    const perSector = sectorSize / 4 - 1;
    for (let i = 0; i < perSector && fatSectors.length < numFatSectors; i++) {
      const s = data.readUInt32LE(i * 4);
      if (s !== FREE_SECT) fatSectors.push(s);
    }
    difat = data.readUInt32LE(perSector * 4);
  }
  const fat: number[] = [];
  for (const s of fatSectors) {
    const data = sector(s);
    for (let i = 0; i + 4 <= data.length; i += 4) fat.push(data.readUInt32LE(i));
  }

  const chain = (start: number, table: number[]): number[] => {
    const out: number[] = [];
    const seen = new Set<number>();
    for (let s = start; s !== END_OF_CHAIN && s !== FREE_SECT; s = table[s]) {
      if (s === undefined || seen.has(s) || s >= table.length) throw new XlsError("Corrupt .xls file (broken sector chain)");
      seen.add(s);
      out.push(s);
    }
    return out;
  };
  const readChain = (start: number) => Buffer.concat(chain(start, fat).map(sector));

  const dir = readChain(firstDirSector);
  type Entry = { name: string; type: number; start: number; size: number };
  const entries: Entry[] = [];
  for (let off = 0; off + 128 <= dir.length; off += 128) {
    const nameLen = dir.readUInt16LE(off + 64);
    const type = dir[off + 66];
    if (type === 0 || nameLen < 2) {
      entries.push({ name: "", type, start: 0, size: 0 });
      continue;
    }
    const name = dir.toString("utf16le", off, off + Math.min(64, nameLen) - 2);
    entries.push({ name, type, start: dir.readUInt32LE(off + 116), size: dir.readUInt32LE(off + 120) });
  }
  const root = entries.find((e) => e.type === 5);
  const wanted = entries.find((e) => e.type === 2 && names.some((n) => n.toLowerCase() === e.name.toLowerCase()));
  if (!wanted) throw new XlsError("The .xls file has no workbook stream");

  if (wanted.size < miniCutoff) {
    if (!root) throw new XlsError("Corrupt .xls file (no root entry)");
    const miniStream = readChain(root.start);
    const miniFatData = firstMiniFatSector === END_OF_CHAIN ? Buffer.alloc(0) : readChain(firstMiniFatSector);
    const miniFat: number[] = [];
    for (let i = 0; i + 4 <= miniFatData.length; i += 4) miniFat.push(miniFatData.readUInt32LE(i));
    const parts = chain(wanted.start, miniFat).map((s) => miniStream.subarray(s * miniSize, (s + 1) * miniSize));
    return { name: wanted.name, data: Buffer.concat(parts).subarray(0, wanted.size) };
  }
  return { name: wanted.name, data: readChain(wanted.start).subarray(0, wanted.size) };
}

type BiffRecord = { type: number; data: Buffer; offset: number };

function* records(stream: Buffer, start = 0): Generator<BiffRecord> {
  let pos = start;
  while (pos + 4 <= stream.length) {
    const type = stream.readUInt16LE(pos);
    const len = stream.readUInt16LE(pos + 2);
    const data = stream.subarray(pos + 4, pos + 4 + len);
    yield { type, data, offset: pos };
    pos += 4 + len;
  }
}

/** Reads strings that may continue across CONTINUE records (SST, STRING). */
class SegmentReader {
  private seg = 0;
  private pos = 0;
  constructor(private segments: Buffer[]) {}
  private ensure() {
    while (this.seg < this.segments.length && this.pos >= this.segments[this.seg].length) {
      this.seg++;
      this.pos = 0;
    }
    if (this.seg >= this.segments.length) throw new XlsError("Corrupt .xls string table");
  }
  atSegmentEnd() {
    return this.seg >= this.segments.length || this.pos >= this.segments[this.seg].length;
  }
  u8() {
    this.ensure();
    return this.segments[this.seg][this.pos++];
  }
  u16() {
    return this.u8() | (this.u8() << 8);
  }
  u32() {
    return (this.u16() | (this.u16() << 16)) >>> 0;
  }
  skip(n: number) {
    for (let left = n; left > 0; ) {
      this.ensure();
      const take = Math.min(left, this.segments[this.seg].length - this.pos);
      this.pos += take;
      left -= take;
    }
  }
  /** XLUnicodeRichExtendedString / XLUnicodeString body after cch. */
  unicodeString(cch: number, rich = true): string {
    const flags = this.u8();
    let high = (flags & 0x01) !== 0;
    const runs = rich && flags & 0x08 ? this.u16() : 0;
    const ext = rich && flags & 0x04 ? this.u32() : 0;
    let out = "";
    let left = cch;
    while (left > 0) {
      if (this.atSegmentEnd()) {
        this.seg++;
        this.pos = 0;
        // A string split across CONTINUE records restarts with a flags byte.
        high = (this.u8() & 0x01) !== 0;
      }
      const buf = this.segments[this.seg];
      const width = high ? 2 : 1;
      const available = Math.floor((buf.length - this.pos) / width);
      const take = Math.min(left, available);
      if (take <= 0) throw new XlsError("Corrupt .xls string");
      out += high ? buf.toString("utf16le", this.pos, this.pos + take * 2) : buf.toString("latin1", this.pos, this.pos + take);
      this.pos += take * width;
      left -= take;
    }
    if (runs) this.skip(runs * 4);
    if (ext) this.skip(ext);
    return out;
  }
}

function shortString(data: Buffer, offset: number): string {
  const cch = data[offset];
  const high = data[offset + 1] & 0x01;
  return high ? data.toString("utf16le", offset + 2, offset + 2 + cch * 2) : data.toString("latin1", offset + 2, offset + 2 + cch);
}

function longString(data: Buffer, offset: number): string {
  const cch = data.readUInt16LE(offset);
  const high = data[offset + 2] & 0x01;
  return high ? data.toString("utf16le", offset + 3, offset + 3 + cch * 2) : data.toString("latin1", offset + 3, offset + 3 + cch);
}

function rkValue(rk: number): number {
  let value: number;
  if (rk & 0x02) {
    value = (rk | 0) >> 2;
  } else {
    const buf = Buffer.alloc(8);
    buf.writeUInt32LE(0, 0);
    buf.writeUInt32LE(rk & 0xfffffffc, 4);
    value = buf.readDoubleLE(0);
  }
  return rk & 0x01 ? value / 100 : value;
}

const BUILTIN_DATE_FORMATS = new Set([14, 15, 16, 17, 18, 19, 20, 21, 22, 45, 46, 47]);

export function isDateFormatCode(code: string): boolean {
  const cleaned = code
    .replace(/"[^"]*"/g, "")
    .replace(/\\./g, "")
    .replace(/\[[^\]]*\]/g, "")
    .toLowerCase()
    .replace("general", "");
  // d / y always mean a date; m alone is a month unless the format also has hours or seconds (then it is minutes).
  return /[dy]/.test(cleaned) || (/m/.test(cleaned) && !/[hs]/.test(cleaned));
}

function serialToDate(serial: number, date1904: boolean): Date {
  const base = date1904 ? Date.UTC(1904, 0, 1) : Date.UTC(1899, 11, 30);
  return new Date(base + Math.round(serial * 86_400_000));
}

/** Parses every worksheet of a BIFF8 workbook into a dense grid of cell values. */
export function readXls(buffer: Buffer): XlsSheet[] {
  let stream: Buffer;
  try {
    const found = readCompoundStream(buffer, ["Workbook", "Book"]);
    if (found.name.toLowerCase() === "book") {
      throw new XlsError("This .xls file uses the Excel 5.0/95 format. Save it as Excel 97-2003 or .xlsx and upload again.");
    }
    stream = found.data;
  } catch (error) {
    if (error instanceof XlsError) throw new Error(error.message);
    throw new Error("The .xls file could not be read");
  }

  const sheets: { name: string; offset: number }[] = [];
  const formats = new Map<number, string>();
  const xfFormats: number[] = [];
  let sst: string[] = [];
  let date1904 = false;

  const globals = [...records(stream)];
  for (let i = 0; i < globals.length; i++) {
    const rec = globals[i];
    if (i === 0) {
      if (rec.type !== 0x0809 || rec.data.readUInt16LE(0) !== 0x0600) {
        throw new Error("Only Excel 97-2003 (.xls) workbooks are supported; save the file as .xlsx and upload again.");
      }
      continue;
    }
    if (rec.type === 0x000a) break; // EOF of globals
    switch (rec.type) {
      case 0x002f:
        throw new Error("The .xls file is password protected. Remove the password and upload again.");
      case 0x0022:
        date1904 = rec.data.readUInt16LE(0) === 1;
        break;
      case 0x0085:
        if (rec.data[5] === 0x00) sheets.push({ name: shortString(rec.data, 6), offset: rec.data.readUInt32LE(0) });
        break;
      case 0x041e:
        formats.set(rec.data.readUInt16LE(0), longString(rec.data, 2));
        break;
      case 0x00e0:
        xfFormats.push(rec.data.readUInt16LE(2));
        break;
      case 0x00fc: {
        const segments = [rec.data];
        while (globals[i + 1]?.type === 0x003c) segments.push(globals[++i].data);
        const reader = new SegmentReader(segments);
        reader.u32();
        const unique = reader.u32();
        sst = [];
        for (let s = 0; s < unique; s++) {
          const cch = reader.u16();
          sst.push(reader.unicodeString(cch));
        }
        break;
      }
    }
  }

  const isDateXf = (ixfe: number) => {
    const fmt = xfFormats[ixfe];
    if (fmt === undefined) return false;
    if (BUILTIN_DATE_FORMATS.has(fmt)) return true;
    const code = formats.get(fmt);
    return code ? isDateFormatCode(code) : false;
  };
  const numberCell = (value: number, ixfe: number): XlsCell => (isDateXf(ixfe) ? serialToDate(value, date1904) : value);

  return sheets.map((sheet) => {
    const grid: XlsCell[][] = [];
    const set = (row: number, col: number, value: XlsCell) => {
      if (row >= MAX_ROWS || col >= MAX_COLS) return;
      while (grid.length <= row) grid.push([]);
      const r = grid[row];
      while (r.length <= col) r.push(null);
      r[col] = value;
    };
    let pendingFormula: { row: number; col: number } | null = null;
    let first = true;
    const sheetRecords = records(stream, sheet.offset);
    const buffered: BiffRecord[] = [];
    for (const rec of sheetRecords) {
      buffered.push(rec);
      if (rec.type === 0x000a) break;
    }
    for (let i = 0; i < buffered.length; i++) {
      const rec = buffered[i];
      const d = rec.data;
      if (first) {
        first = false;
        if (rec.type !== 0x0809) break;
        continue;
      }
      switch (rec.type) {
        case 0x00fd: // LABELSST
          set(d.readUInt16LE(0), d.readUInt16LE(2), sst[d.readUInt32LE(6)] ?? "");
          break;
        case 0x0204: // LABEL
          set(d.readUInt16LE(0), d.readUInt16LE(2), longString(d, 6));
          break;
        case 0x0203: // NUMBER
          set(d.readUInt16LE(0), d.readUInt16LE(2), numberCell(d.readDoubleLE(6), d.readUInt16LE(4)));
          break;
        case 0x027e: // RK
          set(d.readUInt16LE(0), d.readUInt16LE(2), numberCell(rkValue(d.readUInt32LE(6)), d.readUInt16LE(4)));
          break;
        case 0x00bd: {
          // MULRK
          const row = d.readUInt16LE(0);
          const colFirst = d.readUInt16LE(2);
          const count = (d.length - 6) / 6;
          for (let k = 0; k < count; k++) {
            const off = 4 + k * 6;
            set(row, colFirst + k, numberCell(rkValue(d.readUInt32LE(off + 2)), d.readUInt16LE(off)));
          }
          break;
        }
        case 0x0205: // BOOLERR
          set(d.readUInt16LE(0), d.readUInt16LE(2), d[7] === 0 ? d[6] === 1 : null);
          break;
        case 0x0006: {
          // FORMULA: cached result only
          const row = d.readUInt16LE(0);
          const col = d.readUInt16LE(2);
          const ixfe = d.readUInt16LE(4);
          if (d.readUInt16LE(12) === 0xffff) {
            const kind = d[6];
            if (kind === 0) pendingFormula = { row, col };
            else if (kind === 1) set(row, col, d[8] === 1);
            else if (kind === 3) set(row, col, "");
            else set(row, col, null);
          } else {
            set(row, col, numberCell(d.readDoubleLE(6), ixfe));
          }
          break;
        }
        case 0x0207: {
          // STRING (result of the preceding string formula)
          if (pendingFormula) {
            const segments = [d];
            while (buffered[i + 1]?.type === 0x003c) segments.push(buffered[++i].data);
            const reader = new SegmentReader(segments);
            const cch = reader.u16();
            set(pendingFormula.row, pendingFormula.col, reader.unicodeString(cch, false));
            pendingFormula = null;
          }
          break;
        }
      }
    }
    return { name: sheet.name, rows: grid };
  });
}
