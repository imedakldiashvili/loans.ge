import { Body, Controller, Get, Injectable, Post, Res, UploadedFile, UseInterceptors } from '@nestjs/common';
import { FileInterceptor } from '@nestjs/platform-express';
import { Prisma } from '@prisma/client';
import { createHash } from 'crypto';
import * as ExcelJS from 'exceljs';
import type { Response } from 'express';
import { conflict, validation } from '../core/errors';
import { PrismaService } from '../core/prisma.service';
import { currentUserId } from '../core/request-context';
import { cellNumber, cellText, openXlsx } from '../core/xlsx';
import { cardRange, cards, checkCardValues, clashMessage, products, rangesClash, requiredCardKeys } from './catalog';

// Offer cards in Excel (back office):
//   GET  /partner/card/export       — the organisation's cards, a sheet per product (its type decides the columns)
//   POST /partner/card/importCheck  — reads the filled file and answers what it would add / change and what is wrong; stores nothing
//   POST /partner/card/import       — the same file + the check's Token: stores all of it or nothing
// A row with an ID changes that card, a row without one is a new card, a card missing from the file stays as it is.
// The rules are the card form's (catalog.ts), applied to how the cards would look after the whole file.

const MAX_BYTES = 2 * 1024 * 1024;
const MAX_ROWS = 1000;
/** Row 1 (hidden) holds the column keys, row 2 their names; the cards start here. */
const FIRST_ROW = 3;
/** Rows with drop-downs in the exported file. */
const FORM_ROWS = 300;
const YES = 'კი';
const NO = 'არა';
const LISTS = 'სიები';

type Upload = { buffer: Buffer; size: number; originalname: string; mimetype: string };
type Values = Record<string, unknown>;
type PctMin = { pct?: number | null; min?: number | null };

const productInclude = {
  productType: { include: { fields: { where: { isDeleted: false, isEnable: true }, orderBy: [{ sort: 'asc' }, { id: 'asc' }] } } },
  cards: { where: { isDeleted: false }, orderBy: { id: 'asc' } },
} satisfies Prisma.PartnerProductInclude;
type Product = Prisma.PartnerProductGetPayload<{ include: typeof productInclude }>;
type Field = Product['productType']['fields'][number];
type OfferType = { id: bigint; nameKa: string };

interface Column {
  key: string;
  label: string;
  field?: Field;
  part?: 'pct' | 'min';
}
interface Change {
  label: string;
  from: string | null;
  to: string;
}
interface PlanRow {
  kind: 'add' | 'edit';
  sheet: string;
  row: number;
  title: string;
  changes: Change[];
  cardId: bigint | null;
  data: { productId: bigint; offerTypeId: bigint; currency: string; isEnable: boolean; values: Values };
}
interface Problem {
  sheet: string;
  row: number | null;
  column: string | null;
  message: string;
}

const columnsOf = (p: Product): Column[] => [
  { key: `id|${p.uid}`, label: 'ID' },
  { key: 'offerType', label: 'შეთავაზების ტიპი' },
  { key: 'currency', label: 'ვალუტა' },
  { key: 'enabled', label: 'აქტიური' },
  ...p.productType.fields.flatMap((f): Column[] =>
    f.kind === 'pctMin'
      ? [
          { key: `f:${f.key}.pct`, label: `${f.labelKa}, %`, field: f, part: 'pct' },
          { key: `f:${f.key}.min`, label: `${f.labelKa}: მინ. თანხა`, field: f, part: 'min' },
        ]
      : [{ key: `f:${f.key}`, label: f.labelKa, field: f }],
  ),
];

/** A value the card lacks shows as the field's default (the card form does the same). */
const effective = (f: Field, values: Values): unknown => values[f.key] ?? f.defaultValue ?? null;
const optionsOf = (f: Field) => ((f.options as string[] | null) ?? []).map(String);

const show = (f: Field, v: unknown): string => {
  if (v === null || v === undefined || v === '') return '-';
  if (f.kind === 'bool') return v ? YES : NO;
  if (f.kind === 'pctMin') return `${(v as PctMin).pct ?? '-'}%${(v as PctMin).min ? ` (მინ. ${(v as PctMin).min})` : ''}`;
  return String(v);
};
const same = (f: Field, a: unknown, b: unknown) => show(f, a) === show(f, b);

/** Excel: at most 31 characters, none of []:*?/\ and every name once. */
const sheetName = (name: string, used: Set<string>) => {
  const base = name.replace(/[[\]:*?/\\']/g, ' ').trim().slice(0, 27) || 'პროდუქტი';
  let n = base;
  for (let i = 2; used.has(n.toLowerCase()); i++) n = `${base} ${i}`;
  used.add(n.toLowerCase());
  return n;
};

@Injectable()
export class CardXlsxService {
  constructor(private readonly prisma: PrismaService) {}

  private async load(db: Prisma.TransactionClient) {
    const [list, offerTypes] = await Promise.all([
      db.partnerProduct.findMany({ where: { isDeleted: false, ...products.scopeFn!() }, include: productInclude, orderBy: { id: 'asc' } }),
      db.referenceItem.findMany({ where: { kind: 'offer_type', isDeleted: false }, select: { id: true, nameKa: true }, orderBy: [{ sort: 'asc' }, { id: 'asc' }] }),
    ]);
    return { list, offerTypes };
  }

  // ── export

  async export(): Promise<Buffer> {
    const { list, offerTypes } = await this.load(this.prisma);
    const wb = new ExcelJS.Workbook();
    const used = new Set([LISTS]);
    const guide = wb.addWorksheet(sheetName('ინსტრუქცია', used));
    guide.getColumn(1).width = 100;
    guide.addRows([
      ['შეთავაზების ბარათები'],
      ['თითო პროდუქტს თავისი ფურცელი აქვს, თითო სტრიქონი ერთი ბარათია.'],
      ['არსებული ბარათი: შეცვალე საჭირო უჯრები, ID არ შეცვალო.'],
      ['ახალი ბარათი: დაამატე სტრიქონი და ID ცარიელი დატოვე. თუ სტრიქონს აკოპირებ, ასლში ID წაშალე.'],
      ['სტრიქონის წაშლა ბარათს არ შლის - ბარათი საიტზე იშლება ან „აქტიური“ სვეტში ირთვება „არა“.'],
      ['ყველა უჯრა უნდა შეივსოს: თუ საკომისიო ან დაზღვევა არ არის, ჩაწერე 0.'],
      ['ატვირთვისას ჯერ ნახავ, რა შეიცვლება, და მხოლოდ დადასტურების შემდეგ შეინახება.'],
    ]);
    guide.getRow(1).font = { bold: true, size: 14 };

    const lists = wb.addWorksheet(LISTS, { state: 'veryHidden' });
    let listCol = 0;
    /** Puts the choices on the hidden sheet, returns the reference (a list typed into the rule can't hold commas or be long). */
    const listRef = (items: string[]) => {
      const col = lists.getColumn(++listCol);
      items.forEach((x, i) => (lists.getCell(i + 1, listCol).value = x));
      return `'${LISTS}'!$${col.letter}$1:$${col.letter}$${Math.max(items.length, 1)}`;
    };
    const typesRef = listRef(offerTypes.map((o) => o.nameKa));
    const yesNoRef = listRef([YES, NO]);

    for (const p of list) {
      const ws = wb.addWorksheet(sheetName(p.productType.nameKa, used), { views: [{ state: 'frozen', xSplit: 1, ySplit: 2 }] });
      const cols = columnsOf(p);
      ws.addRow(cols.map((c) => c.key)).hidden = true;
      const head = ws.addRow(cols.map((c) => c.label));
      head.height = 32;
      head.eachCell((c) => {
        c.font = { bold: true };
        c.alignment = { wrapText: true, vertical: 'middle' };
        c.fill = { type: 'pattern', pattern: 'solid', fgColor: { argb: 'FFE9F6E5' } };
      });
      for (const k of p.cards) {
        const values = (k.values ?? {}) as Values;
        ws.addRow(
          cols.map((c) => {
            if (c.key.startsWith('id|')) return Number(k.id);
            if (c.key === 'offerType') return offerTypes.find((o) => o.id === k.offerTypeId)?.nameKa ?? '';
            if (c.key === 'currency') return k.currency;
            if (c.key === 'enabled') return k.isEnable ? YES : NO;
            const v = effective(c.field!, values);
            if (c.part) return (v as PctMin | null)?.[c.part] ?? null;
            return c.field!.kind === 'bool' ? (v ? YES : NO) : (v as string | number | null);
          }),
        );
      }
      const curRef = listRef(p.currencies);
      cols.forEach((c, i) => {
        const col = ws.getColumn(i + 1);
        col.width = i === 0 ? 8 : Math.min(Math.max(c.label.length * 0.75, 12), 24);
        if (i === 0) ws.getRow(2).getCell(1).note = 'ახალი ბარათისთვის ცარიელი დატოვე';
        const ref =
          c.key === 'offerType' ? typesRef : c.key === 'currency' ? curRef : c.key === 'enabled' || c.field?.kind === 'bool' ? yesNoRef : c.field?.kind === 'select' ? listRef(optionsOf(c.field)) : null;
        if (!ref) return;
        for (let r = FIRST_ROW; r < FIRST_ROW + Math.max(FORM_ROWS, p.cards.length); r++)
          ws.getCell(r, i + 1).dataValidation = { type: 'list', allowBlank: true, formulae: [ref], showErrorMessage: true, errorTitle: c.label, error: 'აირჩიე სიიდან' };
      });
    }
    return Buffer.from(await wb.xlsx.writeBuffer());
  }

  // ── import

  /** Reads the file against the current cards: what it adds / changes, and every problem with its place. */
  private async plan(db: Prisma.TransactionClient, wb: ExcelJS.Workbook) {
    const { list, offerTypes } = await this.load(db);
    const rows: PlanRow[] = [];
    const errors: Problem[] = [];
    const seen = new Map<string, string>();
    let unchanged = 0;
    let read = 0;
    let sheets = 0;

    for (const ws of wb.worksheets) {
      const keys = new Map<string, number>();
      ws.getRow(1).eachCell((c, i) => keys.set(cellText(c), i));
      const idKey = [...keys.keys()].find((k) => k.startsWith('id|'));
      if (!idKey) {
        // the guide and the lists have no keys; a sheet with cards but without them can't be read
        if (ws.state === 'visible' && ws.rowCount && cellText(ws.getCell(2, 1)) === 'ID') errors.push({ sheet: ws.name, row: 1, column: null, message: 'პირველი (დამალული) სტრიქონი აკლია - ჩამოტვირთე ფაილი თავიდან' });
        continue;
      }
      sheets++;
      const p = list.find((x) => `id|${x.uid}` === idKey);
      if (!p) {
        errors.push({ sheet: ws.name, row: null, column: null, message: 'ეს პროდუქტი შენს კატალოგში არ არის' });
        continue;
      }
      const cols = columnsOf(p);
      const missing = cols.filter((c) => !keys.has(c.key));
      if (missing.length) {
        errors.push({ sheet: ws.name, row: null, column: null, message: `სვეტი აკლია: ${missing.map((c) => c.label).join('; ')} - ჩამოტვირთე ფაილი თავიდან` });
        continue;
      }
      ws.eachRow((r, n) => {
        if (n < FIRST_ROW || cols.every((c) => cellText(r.getCell(keys.get(c.key)!)) === '')) return;
        if (++read > MAX_ROWS) return;
        this.planRow({ p, cols, offerTypes, sheet: ws.name, n, cell: (key) => r.getCell(keys.get(key)!), idKey, seen, rows, errors, same: () => unchanged++ });
      });
    }
    if (!sheets && !errors.length) errors.push({ sheet: '', row: null, column: null, message: 'ფაილში ბარათების ფურცელი ვერ ვიპოვე - გამოიყენე ექსპორტით ჩამოტვირთული ფაილი' });
    if (read > MAX_ROWS) errors.push({ sheet: '', row: null, column: null, message: `ერთ ფაილში მაქსიმუმ ${MAX_ROWS} სტრიქონი შეიძლება` });
    this.checkRanges(list, rows, errors);

    // the plan with the values it replaces: an equal token means the same file over the same cards
    const before = new Map(list.flatMap((p) => p.cards.map((k) => [k.id, k] as const)));
    const token = createHash('sha256')
      .update(JSON.stringify(rows.map((r) => [r.cardId, r.data, r.cardId ? before.get(r.cardId) : null]), (_k, v) => (typeof v === 'bigint' ? String(v) : v)))
      .digest('hex');
    return { rows, errors, unchanged, token };
  }

  private planRow(x: {
    p: Product; cols: Column[]; offerTypes: OfferType[]; sheet: string; n: number; cell: (key: string) => ExcelJS.Cell; idKey: string;
    seen: Map<string, string>; rows: PlanRow[]; errors: Problem[]; same: () => void;
  }) {
    const { p, cols, offerTypes, sheet, n, cell } = x;
    const errors: Problem[] = [];
    const fail = (column: string | null, message: string) => errors.push({ sheet, row: n, column, message });

    // whose row it is
    const idText = cellText(cell(x.idKey));
    const card = idText ? p.cards.find((k) => String(k.id) === idText) ?? null : null;
    if (idText && !card) fail('ID', `ბარათი ${idText} ამ პროდუქტზე არ არის - ახალი ბარათისთვის ID ცარიელი დატოვე`);
    if (card) {
      const first = x.seen.get(idText);
      if (first) fail('ID', `ID ${idText} მეორდება (${first}) - ახალი ბარათისთვის ID ცარიელი დატოვე`);
      else x.seen.set(idText, `${sheet}, სტრიქონი ${n}`);
    }

    const typeText = cellText(cell('offerType'));
    // names may repeat: the card's own type wins
    const type = offerTypes.find((o) => o.id === card?.offerTypeId && o.nameKa === typeText) ?? offerTypes.find((o) => o.nameKa === typeText);
    if (!type) fail('შეთავაზების ტიპი', typeText ? `„${typeText}“ სიაში არ არის` : 'აირჩიე ტიპი');
    const currency = cellText(cell('currency')).toUpperCase();
    // a card may stay in a currency that was switched off later
    if (!p.currencies.includes(currency) && currency !== card?.currency) fail('ვალუტა', currency ? `${currency} პროდუქტზე ჩართული არ არის` : 'აირჩიე ვალუტა');

    const yesNo = (c: Column): boolean | null | undefined => {
      const t = cellText(cell(c.key)).toLowerCase();
      return t === '' ? null : [YES, 'true', '1'].includes(t) ? true : [NO, 'false', '0'].includes(t) ? false : undefined;
    };
    const enabled = yesNo(cols.find((c) => c.key === 'enabled')!);
    if (enabled === undefined) fail('აქტიური', `${YES} ან ${NO}`);
    const isEnable = enabled ?? card?.isEnable ?? true;

    const old = (card?.values ?? {}) as Values;
    const required = requiredCardKeys(p.productType.fields, p.productType.noTerm);
    const values: Values = {};
    for (const f of p.productType.fields) {
      const own = cols.filter((c) => c.field === f);
      const c = own[0];
      const num = (col: Column) => {
        const v = cellNumber(cell(col.key));
        if (v === undefined) fail(col.label, `„${cellText(cell(col.key))}“ რიცხვი არ არის`);
        return v ?? null;
      };
      let v: unknown;
      let empty = false;
      if (f.kind === 'pctMin') {
        const [pct, min] = own.map((col) => (cellText(cell(col.key)) === '' ? null : num(col)));
        empty = pct === null && min === null;
        v = empty ? null : { pct, min };
      } else if (f.kind === 'bool') {
        v = yesNo(c);
        if (v === undefined) fail(c.label, `${YES} ან ${NO}`);
        empty = v === null;
      } else if (f.kind === 'select') {
        v = cellText(cell(c.key)) || null;
        empty = v === null;
      } else {
        empty = cellText(cell(c.key)) === '';
        v = num(c);
      }
      // an empty cell is not guessed: a missing fee counts as 0 in an offer but shows as the default on the card
      if (empty && (required.includes(f.key) || f.defaultValue !== null)) fail(c.label, ['select', 'bool'].includes(f.kind) ? 'აირჩიე მნიშვნელობა' : 'ცარიელია - თუ არ არის, ჩაწერე 0');
      values[f.key] = v ?? null;
    }
    if (errors.length) return void x.errors.push(...errors);

    const changes: Change[] = [];
    const typeName = (id: bigint) => offerTypes.find((o) => o.id === id)?.nameKa ?? '-';
    if (card) {
      if (card.offerTypeId !== type!.id) changes.push({ label: 'შეთავაზების ტიპი', from: typeName(card.offerTypeId), to: type!.nameKa });
      if (card.currency !== currency) changes.push({ label: 'ვალუტა', from: card.currency, to: currency });
      if (card.isEnable !== isEnable) changes.push({ label: 'აქტიური', from: card.isEnable ? YES : NO, to: isEnable ? YES : NO });
    }
    for (const f of p.productType.fields) {
      if (card && same(f, effective(f, old), values[f.key])) continue;
      changes.push({ label: f.labelKa, from: card ? show(f, effective(f, old)) : null, to: show(f, values[f.key]) });
    }
    if (card && !changes.length) return x.same();

    // a card in a switched-off currency can't be edited in the form either
    if (!p.currencies.includes(currency)) fail('ვალუტა', `${currency} პროდუქტზე ჩართული არ არის`);
    for (const d of checkCardValues(p.productType.fields, values, p.productType.noTerm)) {
      const [, key, part] = d.field.split('.');
      const col = cols.find((c) => c.field?.key === key && (!part || c.part === part));
      fail(col?.label ?? key, d.message);
    }
    x.errors.push(...errors);
    const [lo, hi] = cardRange(values);
    x.rows.push({
      kind: card ? 'edit' : 'add', sheet, row: n, title: `${type!.nameKa} · ${currency} · ${lo}–${hi === Infinity ? '∞' : hi}`, changes, cardId: card?.id ?? null,
      data: { productId: p.id, offerTypeId: type!.id, currency, isEnable, values },
    });
  }

  /** Amount ranges as they would be after the file (so ranges can be moved around in one go). */
  private checkRanges(list: Product[], rows: PlanRow[], errors: Problem[]) {
    const edited = new Set(rows.map((r) => r.cardId));
    rows.forEach((r, i) => {
      const alike = (o: { productId: bigint; offerTypeId: bigint; currency: string }) => o.productId === r.data.productId && o.offerTypeId === r.data.offerTypeId && o.currency === r.data.currency;
      const mine = cardRange(r.data.values);
      const stored = list.find((p) => p.id === r.data.productId)!.cards.filter((k) => !edited.has(k.id) && alike(k)).map((k) => ({ values: k.values as unknown, row: null as number | null }));
      // each pair of file rows is reported once, on the later one
      const inFile = rows.slice(0, i).filter((o) => alike(o.data)).map((o) => ({ values: o.data.values as unknown, row: o.row as number | null }));
      const clash = [...stored, ...inFile].find((o) => rangesClash(mine, cardRange(o.values)));
      if (clash) errors.push({ sheet: r.sheet, row: r.row, column: null, message: `${clashMessage(r.data.currency, cardRange(clash.values))}${clash.row ? ` - სტრიქონი ${clash.row}` : ''}` });
    });
  }

  async check(file: Upload | undefined) {
    const { rows, errors, unchanged, token } = await this.plan(this.prisma, await openXlsx(file, MAX_BYTES));
    return {
      added: rows.filter((r) => r.kind === 'add').length,
      changed: rows.filter((r) => r.kind === 'edit').length,
      unchanged,
      errors,
      rows: rows.map(({ kind, sheet, row, title, changes }) => ({ kind, sheet, row, title, changes })),
      token,
    };
  }

  async import(file: Upload | undefined, token: unknown) {
    const wb = await openXlsx(file, MAX_BYTES);
    return this.prisma.$transaction(
      async (tx) => {
        const { rows, errors, token: now } = await this.plan(tx, wb);
        if (errors.length) throw validation(errors.map((e) => ({ field: [e.sheet, e.row, e.column].filter(Boolean).join(' / ') || 'File', message: e.message })));
        if (token !== now) throw conflict('ბარათები ან ფაილი შემოწმების შემდეგ შეიცვალა - შეამოწმე თავიდან');
        const by = currentUserId();
        for (const r of rows) {
          const data = { ...r.data, values: r.data.values as Prisma.InputJsonValue };
          if (r.cardId) {
            // the scope again: only a live card of the caller's organisation
            const { count } = await tx.partnerOfferCard.updateMany({ where: { id: r.cardId, isDeleted: false, ...cards.scopeFn!() }, data: { ...data, updatedBy: by, updatedOn: new Date() } });
            if (!count) throw conflict('ბარათი შემოწმების შემდეგ წაიშალა - შეამოწმე თავიდან');
          } else await tx.partnerOfferCard.create({ data: { ...data, createdBy: by } });
        }
        return { added: rows.filter((r) => !r.cardId).length, changed: rows.filter((r) => r.cardId).length };
      },
      { timeout: 30_000, maxWait: 5_000 },
    );
  }
}

// multer stops only beyond the limit — a merely too large file gets our own message
const upload = () => UseInterceptors(FileInterceptor('File', { limits: { fileSize: 2 * MAX_BYTES, files: 1 } }));

@Controller('partner/card')
export class CardXlsxController {
  constructor(private readonly svc: CardXlsxService) {}

  @Get('export')
  async export(@Res() res: Response) {
    const file = await this.svc.export();
    res.setHeader('Content-Type', 'application/vnd.openxmlformats-officedocument.spreadsheetml.sheet');
    res.setHeader('Content-Disposition', 'attachment; filename="cards.xlsx"');
    res.setHeader('Cache-Control', 'no-store');
    res.send(file);
  }

  @Post('importCheck')
  @upload()
  check(@UploadedFile() file: Upload | undefined) {
    return this.svc.check(file);
  }

  @Post('import')
  @upload()
  import(@UploadedFile() file: Upload | undefined, @Body('Token') token: unknown) {
    return this.svc.import(file, token);
  }
}
