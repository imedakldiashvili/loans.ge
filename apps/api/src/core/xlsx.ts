import * as ExcelJS from 'exceljs';
import { validation } from './errors';

// Excel files (.xlsx) sent by users — opened with limits; cells read as text / numbers whatever way Excel stored them.

/** What the packed parts of the file may unpack to (an .xlsx is a zip — a tiny one can hide gigabytes). */
const MAX_UNPACKED = 40 * 1024 * 1024;

/** Sum of the unpacked sizes in the zip's directory. */
const unpackedSize = (b: Buffer) => {
  let total = 0;
  for (let i = b.indexOf('PK\x01\x02', 0, 'latin1'); i >= 0 && i + 46 <= b.length; i = b.indexOf('PK\x01\x02', i + 4, 'latin1')) total += b.readUInt32LE(i + 24);
  return total;
};

export async function openXlsx(file: { buffer: Buffer; size: number } | undefined, maxBytes: number): Promise<ExcelJS.Workbook> {
  const bad = (message: string) => validation([{ field: 'File', message }], message);
  if (!file?.size) throw bad('აირჩიე Excel ფაილი');
  if (file.size > maxBytes) throw bad(`ფაილი დიდია - მაქსიმუმ ${Math.round(maxBytes / 1024 / 1024)} MB`);
  if (file.buffer.subarray(0, 4).toString('latin1') !== 'PK\x03\x04') throw bad('საჭიროა Excel ფაილი (.xlsx)');
  if (unpackedSize(file.buffer) > MAX_UNPACKED) throw bad('ფაილი ძალიან დიდია');
  const wb = new ExcelJS.Workbook();
  try {
    // only the cells matter; a validation set on whole columns would be unrolled cell by cell
    await wb.xlsx.load(file.buffer as never, { ignoreNodes: ['dataValidations', 'conditionalFormatting', 'drawing', 'picture', 'hyperlinks'] } as never);
  } catch {
    throw bad('Excel ფაილი ვერ წავიკითხე');
  }
  return wb;
}

/** The cell's plain value: a formula → its result, rich text / links → the text. */
const plain = (cell: ExcelJS.Cell): unknown => {
  let v: unknown = cell.value;
  if (v && typeof v === 'object' && !(v instanceof Date)) {
    const o = v as { result?: unknown; richText?: { text: string }[]; text?: unknown; error?: string };
    if (o.richText) v = o.richText.map((x) => x.text).join('');
    else if ('result' in o) v = o.result;
    else if ('text' in o) v = o.text;
    else v = o.error ?? Symbol('unreadable');
  }
  return typeof v === 'string' ? v.trim() : v;
};

export const cellText = (cell: ExcelJS.Cell): string => {
  const v = plain(cell);
  return v === null || v === undefined ? '' : String(v);
};

/** A number, null when empty, or undefined when it is not a number (text, a date…). */
export const cellNumber = (cell: ExcelJS.Cell): number | null | undefined => {
  const v = plain(cell);
  if (v === null || v === undefined || v === '') return null;
  // "12%" typed in Excel is stored as 0.12
  if (typeof v === 'number') return /%/.test(cell.numFmt ?? '') ? Number((v * 100).toPrecision(12)) : v;
  if (typeof v !== 'string') return undefined;
  // numbers typed as text: "1 000", "12,5" ("1,000" could be a thousand or one — not guessed)
  const t = v.replace(/[\s\u00a0]/g, '').replace(/%$/, '');
  return /^-?\d+([.,]\d{1,2}|\.\d+)?$/.test(t) ? Number(t.replace(',', '.')) : undefined;
};
