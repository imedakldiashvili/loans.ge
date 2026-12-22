// Offer cards in Excel: export, check, import (all or nothing), roles. Leaves the cards as they were.
// Usage: node test/card-xlsx.mjs [baseUrl] [apiLogFile]
import { PrismaClient } from '@prisma/client';
import ExcelJS from 'exceljs';
import { B, call, done, forget, getCookie, login, ok } from './lib.mjs';

const prisma = new PrismaClient();
const get = () => fetch(`${B}/partner/card/export`, { headers: { Cookie: getCookie('partner') ?? '' } });
const post = async (action, file, token) => {
  const fd = new FormData();
  if (token) fd.append('Token', token);
  if (file) fd.append('File', new Blob([file]), 'cards.xlsx');
  const r = await fetch(`${B}/partner/card/${action}`, { method: 'POST', headers: { Cookie: getCookie('partner') ?? '' }, body: fd });
  return { status: r.status, json: await r.json() };
};
const open = async (buf) => {
  const wb = new ExcelJS.Workbook();
  await wb.xlsx.load(buf);
  return wb;
};
const errorsOf = (r) => r.json.Data?.Errors ?? [];

await login('partner', 'sales1@7.ge');
ok((await get()).status === 403 && (await post('importCheck', Buffer.from('x'))).status === 403 && (await post('import', Buffer.from('x'))).status === 403, 'sales: no export / import (403)');
forget('partner');
ok((await get()).status === 401, 'no session → 401');
await login('partner', 'office@7.ge');

const org = await prisma.organization.findFirst({ where: { nameKa: 'მისო A', isDeleted: false } });
const product = await prisma.partnerProduct.findFirst({ where: { organizationId: org.id, isDeleted: false, productType: { code: 'consumer_loan' } }, include: { productType: true } });
const where = { product: { organizationId: org.id } };
const before = await prisma.partnerOfferCard.findMany({ where, orderBy: { id: 'asc' }, include: { product: true } });
// the cards of a product the admin took away are not in the catalogue
const live = before.filter((c) => !c.isDeleted && !c.product.isDeleted);

// ── export
const res = await get();
const file = Buffer.from(await res.arrayBuffer());
ok(res.status === 200 && /spreadsheetml/.test(res.headers.get('content-type')) && file.subarray(0, 2).toString() === 'PK', 'export: an Excel file');
/** The exported workbook changed by `fn(sheet of the consumer loan, column number by key, workbook)`. */
const filled = async (fn) => {
  const wb = await open(file);
  const ws = wb.worksheets.find((s) => s.getCell(1, 1).value === `id|${product.uid}`);
  const col = {};
  ws.getRow(1).eachCell((c, i) => (col[String(c.value).split('|')[0].replace('f:', '')] = i));
  fn(ws, col, wb);
  return Buffer.from(await wb.xlsx.writeBuffer());
};
let last = 0;
let first = null;
await filled((ws, col) => {
  ok(ws.getRow(1).hidden && ws.getCell(2, 1).value === 'ID', 'export: hidden keys, then the column names');
  for (last = 2; ws.getCell(last + 1, 1).value; ) last++;
  first = live.find((c) => Number(c.id) === ws.getCell(3, 1).value);
  ok(ws.getCell(3, col.rate).value === first.values.rate && ws.getCell(3, col.minAmt).value === first.values.minAmt, 'export: the card values as numbers');
});
const exported = (await open(file)).worksheets.filter((s) => String(s.getCell(1, 1).value).startsWith('id|')).reduce((t, s) => { let r = 3; while (s.getCell(r, 1).value) r++; return t + r - 3; }, 0);
ok(exported === live.length, "export: all the organisation's cards, only its own", { exported, live: live.length });

const same = await post('importCheck', file);
ok(same.status === 200 && same.json.Data.Added === 0 && same.json.Data.Changed === 0 && same.json.Data.Unchanged === live.length && !errorsOf(same).length, 'check: the untouched file changes nothing', same.json);

// ── check + import: one changed, one new
const HI = 9_000_000;
/** A new row below the last card: a copy of the first one on a far amount range. */
const addRow = (ws, col, row, over = {}) => {
  ws.getRow(3).eachCell((c, i) => (ws.getCell(row, i).value = c.value));
  ws.getCell(row, col.id).value = null;
  for (const [k, v] of Object.entries({ minAmt: HI, maxAmt: HI + 1000, ...over })) ws.getCell(row, col[k]).value = v;
};
const good = await filled((ws, col) => {
  ws.getCell(3, col.rate).value = '17,5'; // typed as text with a comma
  addRow(ws, col, last + 1, { rate: 0.21 });
  ws.getCell(last + 1, col.rate).numFmt = '0%'; // 21% typed in Excel
});
const c1 = await post('importCheck', good);
const plan = c1.json.Data;
ok(plan?.Added === 1 && plan.Changed === 1 && plan.Errors.length === 0, 'check: one new, one changed', c1.json);
const edit = plan.Rows.find((r) => r.Kind === 'edit');
ok(edit.Changes.length === 1 && edit.Changes[0].From === String(first.values.rate) && edit.Changes[0].To === '17.5', 'check: shows only what changes, old → new', edit);
ok((await prisma.partnerOfferCard.count({ where })) === before.length, 'check: stores nothing');
ok((await post('import', good)).status === 409 && (await post('import', good, 'x')).status === 409, 'import without the token of a check → 409');
await prisma.partnerOfferCard.update({ where: { id: first.id }, data: { values: { ...first.values, rate: 18 } } });
ok((await post('import', good, plan.Token)).status === 409, 'import: a card changed since the check → 409');
await prisma.partnerOfferCard.update({ where: { id: first.id }, data: { values: first.values, updatedOn: first.updatedOn } });
const saved = await post('import', good, (await post('importCheck', good)).json.Data.Token);
const now = await prisma.partnerOfferCard.findMany({ where, orderBy: { id: 'asc' } });
const added = now.filter((c) => !before.some((b) => b.id === c.id));
ok(saved.status === 200 && saved.json.Data.Added === 1 && saved.json.Data.Changed === 1, 'import: saved', saved.json);
ok(now.find((c) => c.id === first.id).values.rate === 17.5 && now.find((c) => c.id === first.id).updatedBy !== null, 'import: the card has the new rate and who changed it');
ok(added.length === 1 && added[0].values.rate === 21 && added[0].values.minAmt === HI && added[0].productId === product.id && added[0].createdBy !== null, 'import: the new card (21% is 21, not 0.21)', added.map((c) => c.values));
ok(errorsOf(await post('importCheck', good)).length === 1, 'the same file again: its new card already exists (overlap)');

// ── mistakes: each with its place, nothing stored
const bad = await filled((ws, col) => {
  addRow(ws, col, last + 1, { minAmt: HI + 5000, maxAmt: HI + 6000, currency: 'XXX' });
  addRow(ws, col, last + 2, { minAmt: HI + 7000, maxAmt: HI + 8000, feePct: null });
  addRow(ws, col, last + 3, { minAmt: HI + 9000, maxAmt: '1,000' });
  addRow(ws, col, last + 4, { id: Number(first.id) });
  addRow(ws, col, last + 5, { minAmt: HI + 20000, maxAmt: HI + 21000 });
  addRow(ws, col, last + 6, { minAmt: HI + 20500, maxAmt: HI + 22000 });
  ws.getCell(3, col.rate).value = 'abc'; // after the copies
});
const c2 = await post('importCheck', bad);
const at = (row, text) => errorsOf(c2).some((e) => e.Row === row && e.Message.includes(text));
ok(at(3, 'რიცხვი არ არის'), 'error: text instead of a number', errorsOf(c2));
ok(at(last + 1, 'XXX'), 'error: a currency the product does not have');
ok(at(last + 2, 'ცარიელია'), 'error: an empty fee is not guessed');
ok(at(last + 3, 'რიცხვი არ არის'), 'error: "1,000" as text is not guessed');
ok(at(last + 4, 'მეორდება'), 'error: the same ID twice');
ok(at(last + 6, `სტრიქონი ${last + 5}`) && !errorsOf(c2).some((e) => e.Row === last + 5), 'error: two new rows with overlapping amounts');
const count = await prisma.partnerOfferCard.count({ where });
ok((await post('import', bad, c2.json.Data.Token)).status === 400 && (await prisma.partnerOfferCard.count({ where })) === count, 'import with mistakes → 400, nothing stored');

// ── another organisation
const foreign = await prisma.partnerOfferCard.findFirst({ where: { isDeleted: false, product: { organizationId: { not: org.id }, isDeleted: false } }, include: { product: true } });
const c3 = await post('importCheck', await filled((ws, col) => (ws.getCell(3, col.id).value = Number(foreign.id))));
ok(errorsOf(c3).some((e) => e.Row === 3 && e.Column === 'ID'), "another organisation's card ID is refused", c3.json);
const c4 = await post('importCheck', await filled((ws) => (ws.getCell(1, 1).value = `id|${foreign.product.uid}`)));
ok(errorsOf(c4).some((e) => e.Message.includes('კატალოგში არ არის')), "another organisation's product is refused", c4.json);

// ── files that are not ours
ok((await post('importCheck')).status === 400, 'no file → 400');
ok((await post('importCheck', Buffer.from('id;rate\n1;2'))).status === 400, 'not an Excel file → 400');
const alien = new ExcelJS.Workbook();
alien.addWorksheet('A').addRow(['x', 1]);
ok(errorsOf(await post('importCheck', Buffer.from(await alien.xlsx.writeBuffer()))).length === 1, 'an Excel file without card sheets → an error');

// put the cards back
await prisma.partnerOfferCard.deleteMany({ where: { id: { in: added.map((c) => c.id) } } });
await prisma.partnerOfferCard.update({ where: { id: first.id }, data: { values: first.values, updatedOn: first.updatedOn, updatedBy: first.updatedBy } });
ok((await call('POST', '/partner/card/find/1/50', {})).json.Data.TotalCount === live.length, 'the cards are as they were');
await prisma.$disconnect();
done();
