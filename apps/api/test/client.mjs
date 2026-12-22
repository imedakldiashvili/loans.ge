// Client gateway: first login creates the account, application with phone confirmation, my applications,
// accept / decline per organisation, closing the whole application, profile, isolation between customers.
// Usage: node test/client.mjs [baseUrl] [apiLogFile]
import { PrismaClient } from '@prisma/client';
import { call, done, forget, login, ok, otpFromLog, setCookie } from './lib.mjs';

const prisma = new PrismaClient();
const stamp = Date.now().toString().slice(-8);
const email = `client.test.${stamp}@example.com`;
const phone = `5${stamp}`;

// ── public: home numbers, organisations with the product types they accept
const stats = (await call('GET', '/public/stats/summary')).json.Data;
ok(stats.Applications > 0 && stats.Organizations > 0, 'public stats: applications / organisations', stats);
const pt = await prisma.productType.findFirst({ where: { code: 'consumer_loan' } });
const orgs = (await call('POST', '/public/organization/find/1/100', {})).json.Data.Items;
const accepting = orgs.filter((o) => o.IsPartner && o.ProductTypes.some((x) => x.ProductTypeID === Number(pt.id)));
ok(accepting.length >= 2, 'public organisations carry their accepted product types');
const notAccepting = orgs.find((o) => o.IsPartner && !o.ProductTypes.some((x) => x.ProductTypeID === Number(pt.id)));

// ── first login creates the customer
const l = await login('client', email);
ok(l.verify?.status === 200, 'client: first login creates the account');
const me = (await call('GET', '/client/auth/me')).json.Data;
ok(me.Profile?.ProfileType === 'customer', 'client: customer profile');

const city = await prisma.city.findFirst({ where: { nameKa: 'თბილისი' } });
const district = await prisma.district.findFirst({ where: { cityId: city.id } });
const otherCityDistrict = await prisma.district.findFirst({ where: { NOT: { cityId: city.id } } });
/** The application with a fresh SMS code for its phone (waits out the resend interval of the previous one). */
const withCode = async (b) => {
  for (let i = 0; i < 15; i++) {
    const r = await call('POST', '/client/application/sendPhoneOtp', { Phone: b.Phone });
    if (r.status === 200) return { ...b, Otp: { ID: r.json.Data.ID, UID: r.json.Data.UID, Code: await otpFromLog(b.Phone) } };
    await new Promise((x) => setTimeout(x, 1000));
  }
  throw new Error('no SMS code');
};
const body = {
  ProductTypeID: Number(pt.id), Amount: 5000, Currency: 'GEL', CreditHistory: 'პოზიტიური', Sector: 'კერძო სექტორი',
  Incomes: [{ Src: 'ხელფასი', Amount: 2500 }], Banks: ['საქართველოს ბანკი'], OrganizationIDs: accepting.slice(0, 2).map((o) => o.ID),
  Pid: '01001012345', FirstName: 'ტესტ', LastName: 'კლიენტი', BirthDate: '1990-05-01', Phone: phone, CityID: Number(city.id), DistrictID: Number(district.id),
};

// phone confirmation: required for a phone the account doesn't have yet
ok((await call('POST', '/client/application/add', body)).status === 400, 'add without the SMS code → 400');
if (notAccepting) ok((await call('POST', '/client/application/add', { ...body, OrganizationIDs: [notAccepting.ID] })).status === 400, 'organisation that does not take this product → 400');
if (otherCityDistrict) ok((await call('POST', '/client/application/add', { ...body, DistrictID: Number(otherCityDistrict.id) })).status === 400, 'district of another city → 400');
const s = await call('POST', '/client/application/sendPhoneOtp', { Phone: phone });
ok(s.status === 200, 'SMS code to the application phone');
const code = await otpFromLog(phone);
ok((await call('POST', '/client/application/add', { ...body, Otp: { ID: s.json.Data.ID, UID: s.json.Data.UID, Code: code === '0000' ? '1111' : '0000' } })).status === 400, 'wrong code → 400');
const add = await call('POST', '/client/application/add', { ...body, Otp: { ID: s.json.Data.ID, UID: s.json.Data.UID, Code: code } });
ok(add.status === 200 && add.json.Data.ID && add.json.Data.UID, 'application sent', add.json);
const app = add.json.Data;

// the confirmed phone and the personal data went to the account
const u = await prisma.user.findFirst({ where: { email } });
ok(u.phone === phone, 'confirmed phone saved on the account');
const prof = (await call('GET', `/client/profile/detail/${me.Profile.ID}/${me.Profile.UID}`)).json.Data;
ok(prof.Customer?.Pid === body.Pid && prof.Customer.FirstName === 'ტესტ' && prof.Customer.CityID === Number(city.id), 'profile filled from the first application', prof);

// every application needs its own code — also with the account's own phone
ok((await call('POST', '/client/application/add', { ...body, Amount: 7000, OrganizationIDs: [accepting[0].ID] })).status === 400, 'second application with the account phone, no code → 400');
ok((await call('POST', '/client/application/add', { ...body, Amount: 7000, OrganizationIDs: [accepting[0].ID], Otp: { ID: s.json.Data.ID, UID: s.json.Data.UID, Code: code } })).status !== 200, 'a used code does not work again');
const add2 = await call('POST', '/client/application/add', await withCode({ ...body, Amount: 7000, OrganizationIDs: [accepting[0].ID] }));
ok(add2.status === 200, 'second application with the account phone and a new code', add2.json);

// ── auto loan: the vehicle is required there and kept; the other loans drop it
const auto = await prisma.productType.findFirst({ where: { code: 'auto_loan' } });
const autoOrg = orgs.find((o) => o.IsPartner && o.ProductTypes.some((x) => x.ProductTypeID === Number(auto.id)));
const vehicle = { Condition: 'used', Make: 'Toyota', Model: 'Prius', Year: 2015 };
if (autoOrg) {
  const autoBody = { ...body, ProductTypeID: Number(auto.id), Amount: 5000, OrganizationIDs: [autoOrg.ID] };
  const noCar = await call('POST', '/client/application/add', await withCode(autoBody));
  ok(noCar.status === 400 && noCar.json.Error.Details.some((d) => d.Field === 'Vehicle'), 'auto loan without the vehicle → 400', noCar.json);
  const badYear = await call('POST', '/client/application/add', await withCode({ ...autoBody, Vehicle: { ...vehicle, Year: 1900 } }));
  ok(badYear.status === 400, 'auto loan: a year before 1950 → 400');
  const badMake = await call('POST', '/client/application/add', await withCode({ ...autoBody, Vehicle: { ...vehicle, Make: 'Zaporozhets' } }));
  ok(badMake.status === 400, 'auto loan: a make not on the list → 400', badMake.json);
  const badModel = await call('POST', '/client/application/add', await withCode({ ...autoBody, Vehicle: { ...vehicle, Model: 'Golf' } }));
  ok(badModel.status === 400, "auto loan: a model not the make's → 400", badModel.json);
  const car = await call('POST', '/client/application/add', await withCode({ ...autoBody, Vehicle: vehicle }));
  ok(car.status === 200, 'auto loan with the vehicle sent', car.json);
  const carDet = (await call('GET', `/client/application/detail/${car.json.Data.ID}/${car.json.Data.UID}`)).json.Data;
  ok(Object.entries(vehicle).every(([k, v]) => carDet.Vehicle?.[k] === v), 'auto loan: the vehicle comes back as sent', carDet.Vehicle);
  // out of the way of the counts below
  await prisma.application.update({ where: { id: BigInt(car.json.Data.ID) }, data: { isDeleted: true } });
}
const plain = await prisma.application.findFirst({ where: { id: BigInt(add2.json.Data.ID) } });
ok(plain.vehicle === null, 'consumer loan: no vehicle kept');

// ── my applications
const active = (await call('POST', '/client/application/find/1/10', { Filter: { State: 'active' } })).json.Data;
ok(active.TotalCount === 2 && active.Counts.Active === 2 && active.Counts.Done === 0, 'find: 2 active, 0 done', active.Counts);
const first = active.Items.find((a) => a.ID === app.ID);
ok(first.Orgs.length === 2 && first.Orgs.every((o) => o.Status === 'sent' && o.ExpiresOn && o.Organization.NameKa), 'each organisation: sent, with a deadline');
const det = (await call('GET', `/client/application/detail/${app.ID}/${app.UID}`)).json.Data;
ok(det.Orgs.every((o) => o.Next.includes('withdrawn') && !o.Next.includes('accepted')), 'detail: next steps for the customer (decline only while sent — before an offer: withdrawn)');

// partner makes an offer (directly in the database — the partner API has its own suite)
const [o1, o2] = det.Orgs;
await prisma.applicationOrg.update({ where: { id: BigInt(o1.ID) }, data: { status: 'offer', statusOn: new Date() } });
await prisma.offer.create({ data: { applicationOrgId: BigInt(o1.ID), amount: 5000, currency: 'GEL', months: 24, rate: 14, fee: 50, insMonth: 15 } });
const chg = (o, st) => call('PUT', `/client/applicationOrg/changeStatus/${o.ID}/${o.UID}`, { Status: st });
ok((await chg(o2, 'accepted')).status === 409, 'cannot accept without an offer (409)');
const closedBefore = await prisma.applicationOrg.findUnique({ where: { id: BigInt(o1.ID) } });
ok(closedBefore.contactsOpenedOn === null, 'before accepting: the partner has no contacts');
ok((await chg(o1, 'accepted')).status === 200, 'accept the offer');
const openedAfter = await prisma.applicationOrg.findUnique({ where: { id: BigInt(o1.ID) } });
const other = await prisma.applicationOrg.findUnique({ where: { id: BigInt(o2.ID) } });
ok(openedAfter.contactsOpenedOn !== null && other.contactsOpenedOn === null, 'accepting opens the contacts to that organisation only');
const det2 = (await call('GET', `/client/application/detail/${app.ID}/${app.UID}`)).json.Data;
const ev = await prisma.statusEvent.findFirst({ where: { applicationOrgId: BigInt(o1.ID) }, orderBy: { id: 'desc' } });
ok(det2.Orgs.find((o) => o.ID === o1.ID).Status === 'accepted' && det2.Orgs.find((o) => o.ID === o1.ID).Offers.length === 1 && ev.actor === 'customer', 'accepted, offer visible, history by the customer');

// close the whole application: the rest moves to the customer's cancel status
ok((await call('PUT', `/client/application/cancel/${app.ID}/${app.UID}`)).status === 200, 'close the application');
const det3 = (await call('GET', `/client/application/detail/${app.ID}/${app.UID}`)).json.Data;
// an offer → declined; no offer yet → withdrawn
ok(det3.Orgs.every((o) => o.Status === (o.Offers.length ? 'declined' : 'withdrawn')), 'every organisation in progress → declined / withdrawn', det3.Orgs.map((o) => o.Status));
ok((await call('PUT', `/client/application/cancel/${app.ID}/${app.UID}`)).status === 409, 'closing again → 409');
const counts = (await call('POST', '/client/application/find/1/10', { Filter: { State: 'done' } })).json.Data;
ok(counts.Counts.Active === 1 && counts.Counts.Done === 1 && counts.Items[0].ID === app.ID, 'closed application moves to "done"', counts.Counts);
// the period: applications sent since then — the list and the counts follow it
const later = (await call('POST', '/client/application/find/1/10', { Filter: { State: 'active', From: new Date(Date.now() + 864e5).toISOString() } })).json.Data;
const since = (await call('POST', '/client/application/find/1/10', { Filter: { State: 'active', From: new Date(Date.now() - 864e5).toISOString() } })).json.Data;
ok(later.TotalCount === 0 && later.Counts.Active === 0 && later.Counts.Done === 0 && since.TotalCount === counts.Counts.Active, 'period: only the applications sent since then (counts too)');
const both = (await call('POST', '/client/application/find/1/10', { Filter: { State: 'all' } })).json.Data;
ok(both.TotalCount === both.Counts.Active + both.Counts.Done, 'both ticked: active and done together');
const split = (await call('POST', '/client/application/find/1/10', { Filter: { States: ['cancelled'] } })).json.Data;
ok(split.Counts.Complete + split.Counts.Cancelled === split.Counts.Done && split.TotalCount === split.Counts.Cancelled, 'closed ones split: complete (a loan issued) / cancelled', split.Counts);
const three = (await call('POST', '/client/application/find/1/10', { Filter: { States: ['active', 'complete', 'cancelled'] } })).json.Data;
ok(three.TotalCount === three.Counts.Active + three.Counts.Done && (await call('POST', '/client/application/find/1/10', { Filter: { States: [] } })).json.Data.TotalCount === 0, 'checkboxes: all three = everything, none = nothing');

// ── the customer's answer: offers marked "choose" / "cancel" change together on "send"; unmarked ones stay
// an organisation shows / takes only the amounts it lends for the product
const link = await prisma.organizationProductType.findFirst({ where: { organizationId: BigInt(accepting[0].ID), productTypeId: pt.id, isDeleted: false } });
const pubOrg = (await call('POST', '/public/organization/find/1/100', {})).json.Data.Items.find((o) => o.ID === accepting[0].ID);
ok(pubOrg && pubOrg.ProductTypes.every((x) => 'MinAmount' in x && 'MaxAmount' in x), 'public organisations: the amounts per product', pubOrg);
await prisma.organizationProductType.update({ where: { id: link.id }, data: { maxAmount: 3000 } });
const tooMuch = await call('POST', '/client/application/add', await withCode({ ...body, OrganizationIDs: [accepting[0].ID] }));
ok(tooMuch.status === 400 && tooMuch.json.Error.Details.some((d) => d.Field === 'OrganizationIDs'), 'amount above what the organisation lends → 400', tooMuch.json);
await prisma.organizationProductType.update({ where: { id: link.id }, data: { maxAmount: link.maxAmount } });
// … and by its own offer cards: an amount or a currency none of them covers
const lend = (await call('GET', '/public/stats/lendRanges')).json.Data;
const own = lend.filter((r) => r.OrganizationID === accepting[0].ID && r.ProductTypeID === Number(pt.id));
ok(own.length > 0 && own.every((r) => r.MaxAmt >= r.MinAmt && Object.keys(r).sort().join() === 'Currency,MaxAmt,MinAmt,OrganizationID,ProductTypeID'), 'public lend ranges: the amounts only', own);
const below = Math.min(...own.filter((r) => r.Currency === 'GEL').map((r) => r.MinAmt)) - 100;
const tooLittle = await call('POST', '/client/application/add', await withCode({ ...body, Amount: below, OrganizationIDs: [accepting[0].ID] }));
ok(below >= Number(pt.minAmount) && tooLittle.status === 400 && tooLittle.json.Error.Details.some((d) => d.Field === 'OrganizationIDs'), 'amount no offer card covers → 400', { below, r: tooLittle.json });
const noCur = await call('POST', '/client/application/add', await withCode({ ...body, Currency: 'EUR', OrganizationIDs: [accepting[0].ID] }));
ok(!own.some((r) => r.Currency === 'EUR') && noCur.status === 400 && noCur.json.Error.Details.some((d) => d.Field === 'OrganizationIDs'), 'currency no offer card has → 400', noCur.json);
const add3 = await call('POST', '/client/application/add', await withCode({ ...body, Amount: 8000, OrganizationIDs: accepting.slice(0, 3).map((o) => o.ID) }));
const app3 = (await call('GET', `/client/application/detail/${add3.json.Data.ID}/${add3.json.Data.UID}`)).json.Data;
const [p1, p2, p3] = app3.Orgs;
const makeOffer = async (o) => {
  await prisma.applicationOrg.update({ where: { id: BigInt(o.ID) }, data: { status: 'offer' } });
  await prisma.offer.create({ data: { applicationOrgId: BigInt(o.ID), amount: 8000, currency: 'GEL', months: 24, rate: 14 } });
};
await makeOffer(p1);
await makeOffer(p2);
const offers3first = await prisma.offer.findFirst({ where: { applicationOrgId: BigInt(p1.ID) } });
const respond = (b) => call('PUT', `/client/application/respond/${app3.ID}/${app3.UID}`, b);
const st3 = async () => Object.fromEntries((await prisma.applicationOrg.findMany({ where: { applicationId: BigInt(app3.ID) } })).map((x) => [Number(x.id), x]));
ok((await respond({})).status === 400, 'nothing marked → 400');
ok((await respond({ AcceptIDs: [p1.ID], DeclineIDs: [p1.ID] })).status === 400, 'the same offer in both lists → 400');
ok((await respond({ AcceptIDs: [o1.ID] })).status === 400, "another application's record → 400");
if (p3) ok((await respond({ AcceptIDs: [p1.ID, p3.ID] })).status === 409, 'an organisation without an offer cannot be accepted → 409');
ok((await st3())[p1.ID].status === 'offer', 'all or none: nothing moved');
const r3 = await respond({ AcceptIDs: [p1.ID] });
let s3 = await st3();
ok(r3.status === 200 && s3[p1.ID].status === 'accepted' && s3[p1.ID].contactsOpenedOn, 'marked "choose" → accepted, contacts opened', r3.json);
ok(s3[p2.ID].status === 'offer', 'an unmarked offer stays waiting');
if (p3) ok(s3[p3.ID].status === 'sent', 'organisation without an offer yet is not touched');
// finishing the comparison: the other offers and the organisations still without an offer are cancelled
ok((await respond({ DeclineIDs: [p2.ID, ...(p3 ? [p3.ID] : [])] })).status === 200, 'later: the rest cancelled together');
s3 = await st3();
ok(s3[p2.ID].status === 'declined' && !s3[p2.ID].contactsOpenedOn, '→ cancelled by the customer, contacts stay closed');
if (p3) ok(s3[p3.ID].status === 'withdrawn', 'an organisation that had not sent its offer yet is cancelled too (withdrawn)');

// one organisation, two offers: the customer chooses one of them (OfferIDs)
const add4 = await call('POST', '/client/application/add', await withCode({ ...body, Amount: 9000, OrganizationIDs: accepting.slice(0, 1).map((o) => o.ID) }));
const app4 = (await call('GET', `/client/application/detail/${add4.json.Data.ID}/${add4.json.Data.UID}`)).json.Data;
const [q1] = app4.Orgs;
await makeOffer(q1);
await prisma.offer.create({ data: { applicationOrgId: BigInt(q1.ID), amount: 9000, currency: 'GEL', months: 36, rate: 15 } });
const offers4 = await prisma.offer.findMany({ where: { applicationOrgId: BigInt(q1.ID) }, orderBy: { id: 'asc' } });
const respond4 = (b) => call('PUT', `/client/application/respond/${app4.ID}/${app4.UID}`, b);
ok((await respond4({ AcceptIDs: [q1.ID] })).status === 400, 'two offers: accepting the organisation without naming the offer → 400');
ok((await respond4({ OfferIDs: [Number(offers3first.id)] })).status === 400, "another application's offer → 400");
const r4 = await respond4({ OfferIDs: [Number(offers4[1].id)] });
const chosen4 = await prisma.offer.findMany({ where: { applicationOrgId: BigInt(q1.ID) }, orderBy: { id: 'asc' } });
ok(r4.status === 200 && (await prisma.applicationOrg.findUnique({ where: { id: BigInt(q1.ID) } })).status === 'accepted', 'the chosen offer → its organisation accepted', r4.json);
ok(!chosen4[0].chosenOn && chosen4[1].chosenOn, 'only the chosen offer is marked chosen');
const seen4 = (await call('GET', `/client/application/detail/${app4.ID}/${app4.UID}`)).json.Data.Orgs[0].Offers;
ok(seen4.find((x) => x.ID === Number(offers4[1].id)).ChosenOn && !seen4.find((x) => x.ID === Number(offers4[0].id)).ChosenOn, 'the customer sees which one was chosen');

// ── profile
const edit = await call('PUT', `/client/profile/edit/${me.Profile.ID}/${me.Profile.UID}`, { UserName: 'tester', Pid: '01001012345', FirstName: 'ტესტი', LastName: 'კლიენტი', BirthDate: '1990-05-01', CityID: Number(city.id), DistrictID: null, Village: null });
const prof2 = (await call('GET', `/client/profile/detail/${me.Profile.ID}/${me.Profile.UID}`)).json.Data;
ok(edit.status === 200 && prof2.User.UserName === 'tester' && prof2.Customer.FirstName === 'ტესტი' && prof2.Customer.IsVerified === false, 'profile edit (a changed name → not verified)');
ok((await call('PUT', `/client/profile/edit/${me.Profile.ID}/${me.Profile.UID}`, { Pid: '123' })).status === 400, 'profile: personal number 11 digits');
const newPhone = `5${String(Number(stamp) + 1).padStart(8, '0').slice(-8)}`;
const ps = await call('POST', '/client/profile/sendPhoneOtp', { Phone: newPhone });
const pcode = await otpFromLog(newPhone);
const pc = await call('PUT', `/client/profile/changePhone/${me.Profile.ID}/${me.Profile.UID}`, { Phone: newPhone, Otp: { ID: ps.json.Data.ID, UID: ps.json.Data.UID, Code: pcode } });
ok(pc.status === 200 && (await prisma.user.findFirst({ where: { email } })).phone === newPhone, 'phone change with an SMS code');
const taken = await prisma.user.findFirst({ where: { phone: { not: null }, NOT: { email } } });
if (taken) ok((await call('POST', '/client/profile/sendPhoneOtp', { Phone: taken.phone })).status === 409, 'phone of another account → 409');

// ── another customer sees nothing of this one
forget('client');
await login('client', `other.${stamp}@example.com`);
ok((await call('GET', `/client/application/detail/${app.ID}/${app.UID}`)).status === 404, 'other customer: application not found');
ok((await call('PUT', `/client/applicationOrg/changeStatus/${o2.ID}/${o2.UID}`, { Status: 'declined' })).status === 404, 'other customer: cannot change it');
ok((await call('GET', `/client/profile/detail/${me.Profile.ID}/${me.Profile.UID}`)).status === 404, 'other customer: profile not found');
ok((await call('POST', '/client/application/find/1/10', {})).json.Data.TotalCount === 0, 'other customer: empty list');
forget('client');
ok((await call('POST', '/client/application/find/1/10', {})).status === 401, 'no session → 401');

await prisma.$disconnect();

// ── site PIN: set with a code to the account's e-mail, sign in with e-mail + PIN, locked after 5 wrong ones
const pinEmail = `pin.${stamp}@example.com`;
await login('client', pinEmail);
ok((await call('GET', '/client/pin/status')).json?.Data?.IsSet === false, 'PIN: not set yet');
ok((await call('POST', '/public/auth/loginMethod', { Login: pinEmail })).json?.Data?.Pin === false, 'login dialog: no PIN yet → a code');
const pinOtp = async () => {
  const r = await call('POST', '/client/pin/sendOtp');
  return { ID: r.json.Data.ID, UID: r.json.Data.UID, Code: await otpFromLog(pinEmail) };
};
const po = await pinOtp();
ok((await call('PUT', '/client/pin/set', { Pin: '1111', Otp: po })).status === 400, 'PIN: all the same digits → 400');
ok((await call('PUT', '/client/pin/set', { Pin: '1234', Otp: po })).status === 400, 'PIN: digits in a row → 400');
ok((await call('PUT', '/client/pin/set', { Pin: '48a6', Otp: po })).status === 400, 'PIN: not digits → 400');
// the first PIN right after signing in with a code — no second code
const firstPin = await call('PUT', '/client/pin/set', { Pin: '5937' });
ok(firstPin.status === 200 && firstPin.json.Data.IsSet, 'PIN: the first one right after the code sign-in — no second code', firstPin.json);
ok((await call('PUT', '/client/pin/set', { Pin: '6281' })).status === 200, 'PIN: right after the code sign-in it can be changed / reset without a second code');
const set = await call('PUT', '/client/pin/set', { Pin: '4826', Otp: po });
ok(set.status === 200 && set.json.Data.IsSet && set.json.Data.SetOn, 'PIN: changed (confirmed with the code)', set.json);
ok((await call('POST', '/public/auth/loginMethod', { Login: pinEmail })).json?.Data?.Pin === true, 'login dialog: a PIN is set → the PIN field');
// the length (admin setting): a new PIN must have exactly that many digits; an existing PIN keeps its own
await prisma.setting.updateMany({ where: { key: 'pin' }, data: { value: { length: 6 } } });
ok((await call('GET', '/client/pin/status')).json?.Data?.Length === 6, 'PIN length: the setting reaches the set form (6)');
ok((await call('PUT', '/client/pin/set', { Pin: '4826' })).status === 400, 'PIN length 6: a 4-digit PIN → 400');
ok((await call('POST', '/public/auth/loginMethod', { Login: pinEmail })).json?.Data?.Length === 4, 'PIN length: the existing 4-digit PIN keeps its length at sign-in');
await prisma.setting.updateMany({ where: { key: 'pin' }, data: { value: { length: 4 } } });
const stored = await prisma.user.findFirst({ where: { email: pinEmail } });
ok(stored.pinHash.startsWith('scrypt$') && !stored.pinHash.includes('4826'), 'PIN: only a scrypt hash is kept');
forget('client');
const pinLogin = (pin, l = pinEmail) => call('POST', '/public/auth/pinLogin', { Login: l, Pin: pin });
ok((await pinLogin('9999')).status === 401, 'PIN sign-in: a wrong PIN → 401');
ok((await pinLogin('4826', `nobody.${stamp}@example.com`)).status === 401, 'PIN sign-in: an unknown account → the same 401');
const good = await pinLogin('4826');
ok(good.status === 200 && /lg_client=/.test(good.headers.get('set-cookie') ?? ''), 'PIN sign-in: the right PIN → a session', good.json);
setCookie('client', good.headers.get('set-cookie').split(';')[0]);
ok((await call('GET', '/client/auth/me')).json?.Data?.User?.Email === pinEmail, 'PIN sign-in: the session is this account');
ok((await prisma.user.findFirst({ where: { email: pinEmail } })).pinFails === 0, 'PIN sign-in: a success clears the wrong attempts');
ok((await call('PUT', '/client/pin/set', { Pin: '6281' })).status === 400, 'PIN: a session opened with the PIN — changing it needs the code');
// changing it with the current PIN instead of a code
const cur = await call('GET', '/client/pin/status');
ok(cur.json?.Data?.CurrentLength === 4, 'PIN: the status tells the current PIN length (asked first when changing)');
const wrongCur = await call('PUT', '/client/pin/set', { Pin: '6281', CurrentPin: '9999' });
ok(wrongCur.status === 400 && wrongCur.json.Error.Details.some((d) => d.Field === 'CurrentPin'), 'PIN change: a wrong current PIN → 400');
ok((await prisma.user.findFirst({ where: { email: pinEmail } })).pinFails === 1, 'PIN change: a wrong current PIN counts towards the lock');
ok((await call('POST', '/client/pin/check', { CurrentPin: '9999' })).status === 400, 'PIN change, step one: a wrong current PIN → 400 (the form stays)');
ok((await call('POST', '/client/pin/check', { CurrentPin: '4826' })).json?.Data?.Ok === true, 'PIN change, step one: the right current PIN → on to the new one');
ok((await call('PUT', '/client/pin/set', { Pin: '6281', CurrentPin: '4826' })).status === 200, 'PIN change: the right current PIN → changed without a code');
ok((await call('PUT', '/client/pin/set', { Pin: '4826', CurrentPin: '6281' })).status === 200, 'PIN change: and back');
forget('client');
for (let i = 0; i < 5; i++) await pinLogin('9999');
ok((await pinLogin('4826')).status === 429, 'PIN: locked after 5 wrong ones (even the right PIN → 429)');
await prisma.user.update({ where: { email: pinEmail }, data: { pinLockedUntil: null } });
setCookie('client', good.headers.get('set-cookie').split(';')[0]);
ok((await call('PUT', '/client/pin/remove')).json?.Data?.IsSet === false, 'PIN: removed');
// a session older than 10 minutes: even the first PIN needs the code
await prisma.session.updateMany({ where: { user: { email: pinEmail } }, data: { createdOn: new Date(Date.now() - 11 * 60_000) } });
ok((await call('PUT', '/client/pin/set', { Pin: '5937' })).status === 400, 'PIN: an older session — the first PIN needs the code too');
forget('client');
ok((await pinLogin('4826')).status === 401, 'PIN sign-in: no PIN any more → 401');
ok((await call('GET', '/client/pin/status')).status === 401, 'PIN: the settings need a signed-in customer (401)');

done();
