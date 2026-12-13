import { strFromU8, unzipSync } from 'fflate';
import { parseCsv } from './csvImport';

const unxml = (s: string) =>
  s.replace(/&(#x?[0-9a-f]+|amp|lt|gt|quot|apos);/gi, (_, e: string) =>
    e[0] === '#' ? String.fromCodePoint(e[1].toLowerCase() === 'x' ? parseInt(e.slice(2), 16) : Number(e.slice(1))) : ({ amp: '&', lt: '<', gt: '>', quot: '"', apos: "'" } as Record<string, string>)[e.toLowerCase()],
  );
const texts = (xml: string) => [...xml.matchAll(/<t\b[^>]*>([\s\S]*?)<\/t>/g)].map((m) => unxml(m[1])).join('');
const colIndex = (letters: string) => [...letters].reduce((n, c) => n * 26 + c.charCodeAt(0) - 64, 0) - 1;

/** First sheet of an .xlsx file as rows of text. Dates stay Excel day numbers; parseDateText reads those. */
export function xlsxRows(bytes: Uint8Array): string[][] {
  const files = unzipSync(bytes, { filter: (f) => f.name === 'xl/sharedStrings.xml' || f.name.startsWith('xl/worksheets/sheet') });
  const shared = files['xl/sharedStrings.xml'] ? [...strFromU8(files['xl/sharedStrings.xml']).matchAll(/<si>([\s\S]*?)<\/si>/g)].map((m) => texts(m[1])) : [];
  const sheet = Object.keys(files).filter((n) => n.endsWith('.xml') && n.startsWith('xl/worksheets/sheet')).sort((a, b) => a.length - b.length || a.localeCompare(b))[0];
  if (!sheet) return [];
  const rows: string[][] = [];
  for (const r of strFromU8(files[sheet]).matchAll(/<row\b[^>]*>([\s\S]*?)<\/row>/g)) {
    const row: string[] = [];
    for (const c of r[1].matchAll(/<c\b([^>]*?)(?:\/>|>([\s\S]*?)<\/c>)/g)) {
      const attrs = c[1];
      const body = c[2] ?? '';
      const type = attrs.match(/\bt="(\w+)"/)?.[1];
      const v = unxml(body.match(/<v>([\s\S]*?)<\/v>/)?.[1] ?? '');
      const ref = attrs.match(/\br="([A-Z]+)/)?.[1];
      row[ref ? colIndex(ref) : row.length] = (type === 's' ? shared[Number(v)] : type === 'inlineStr' ? texts(body) : v)?.trim() ?? '';
    }
    const full = Array.from(row, (x) => x ?? '');
    if (full.some(Boolean)) rows.push(full);
  }
  return rows;
}

/** Rows from a picked file: Excel (.xlsx) or CSV text. Old .xls and PDF can't be read, and say so. */
export function readImportFile(bytes: Uint8Array): string[][] | 'xls' | 'pdf' {
  if (bytes[0] === 0x50 && bytes[1] === 0x4b) return xlsxRows(bytes);
  if (bytes[0] === 0xd0 && bytes[1] === 0xcf) return 'xls';
  if (strFromU8(bytes.subarray(0, 4), true) === '%PDF') return 'pdf';
  // UTF-16 (little-endian, with its marker) from some Windows exports
  if (bytes[0] === 0xff && bytes[1] === 0xfe) {
    let s = '';
    for (let i = 2; i + 1 < bytes.length; i += 2) s += String.fromCharCode(bytes[i] | (bytes[i + 1] << 8));
    return parseCsv(s);
  }
  return parseCsv(strFromU8(bytes));
}
