/**
 * End-to-end smoke test against a running API.
 *   node tests/smoke.mjs            (defaults to http://localhost:4000)
 *   BASE=http://host node tests/smoke.mjs
 */
import jwt from 'jsonwebtoken';
import {
  isValidIndianMobile,
  isValidE164,
  normalizeE164,
  normalizeIndianMobile,
  toNationalNumber,
} from '../src/lib/phone.js';

const DEFAULT_BASE = process.env.BASE || 'http://localhost:4000';

export async function runSmoke(BASE = DEFAULT_BASE) {
let pass = 0;
let fail = 0;
const failures = [];

async function check(name, fn) {
  try {
    await fn();
    pass += 1;
    console.log(`  ok   ${name}`);
  } catch (err) {
    fail += 1;
    failures.push(`${name}: ${err.message}`);
    console.log(`  FAIL ${name} — ${err.message}`);
  }
}

async function call(pathname, { method = 'GET', body, token, cookies, csrf, redirect, headers } = {}) {
  const res = await fetch(`${BASE}${pathname}`, {
    method,
    redirect,
    headers: {
      'content-type': 'application/json',
      ...(headers || {}),
      ...(token ? { authorization: `Bearer ${token}` } : {}),
      ...(cookies ? { cookie: cookies } : {}),
      ...(csrf ? { 'x-csrf-token': csrf } : {}),
    },
    body: body ? JSON.stringify(body) : undefined,
  });
  const text = await res.text();
  let json = null;
  try {
    json = JSON.parse(text);
  } catch {
    /* csv or html */
  }
  // Node 20 exposes getSetCookie(); fall back to the raw header elsewhere.
  const setCookie =
    typeof res.headers.getSetCookie === 'function'
      ? res.headers.getSetCookie()
      : (res.headers.get('set-cookie') || '').split(/,(?=[^;]+?=)/).filter(Boolean);
  return { status: res.status, body: json, text, headers: res.headers, setCookie };
}

/** Merge Set-Cookie headers into a name -> { value, attrs, raw } jar. */
function absorbJar(jar, setCookies = []) {
  for (const raw of setCookies) {
    const [pair, ...attrs] = raw.split(';');
    const eq = pair.indexOf('=');
    if (eq === -1) continue;
    const name = pair.slice(0, eq).trim();
    const value = pair.slice(eq + 1).trim();
    if (!name) continue;
    if (value === '') delete jar[name];
    else jar[name] = { value, attrs: attrs.map((a) => a.trim().toLowerCase()), raw };
  }
}

function cookieHeader(jar) {
  return Object.entries(jar)
    .map(([name, entry]) => `${name}=${entry.value}`)
    .join('; ');
}

function expect(condition, message) {
  if (!condition) throw new Error(message);
}

/**
 * Login responses intentionally no longer expose JWTs. The in-process suite
 * mints a bearer token directly from the test database so the bearer-compat and
 * CSRF-exemption paths can still be exercised.
 */
async function mintToken(email) {
  if (process.env.BP_INPROCESS_TESTS !== '1') {
    throw new Error('mintToken is only available in the in-process test runner');
  }
  const { db } = await import('../src/db/index.js');
  const row = await db.one(
    'SELECT id, role, session_version FROM users WHERE lower(email) = lower($1)',
    [email],
  );
  if (!row) throw new Error(`Cannot mint a token: no user ${email}`);
  return jwt.sign(
    { sub: String(row.id), role: row.role, ver: Number(row.session_version ?? 0) },
    process.env.JWT_SECRET,
    {
      expiresIn: '7d',
      issuer: process.env.JWT_ISSUER || 'buildprice',
      algorithm: 'HS256',
    },
  );
}

console.log(`\nBuildPrice smoke test → ${BASE}\n`);

let token;
let contractorId;
let cookieJar = {};
let csrfToken = null;

await check('health endpoint reports a database', async () => {
  const r = await call('/api/health');
  expect(r.status === 200, `status ${r.status}`);
  expect(r.body.data.status === 'ok', 'not ok');
  expect(r.headers.get('cache-control') === 'private, no-store', 'unexpected API cache policy');
});

await check('meta returns categories, cities and stats', async () => {
  const r = await call('/api/meta');
  expect(r.status === 200, `status ${r.status}`);
  expect(r.body.data.categories.length >= 5, 'expected categories');
  expect(r.body.data.cities.length >= 10, 'expected cities');
  expect(r.body.data.stats.suppliers > 0, 'expected suppliers');
});

await check('material search with filters paginates', async () => {
  const r = await call('/api/materials?search=cement&city=Bengaluru&sort=price_low&limit=5');
  expect(r.status === 200, `status ${r.status}`);
  expect(r.body.data.length > 0, 'no results');
  expect(r.body.meta.total > 0, 'no total');
  const prices = r.body.data.map((m) => m.lowestPrice);
  expect(prices.every((p) => typeof p === 'number'), 'prices not numeric');
});

await check('material detail compares suppliers and highlights the lowest', async () => {
  const r = await call('/api/materials/ultratech-opc-53-grade-cement?city=Bengaluru');
  expect(r.status === 200, `status ${r.status}`);
  const d = r.body.data;
  expect(d.offers.length > 1, 'need multiple offers');
  expect(d.offers.filter((o) => o.isLowest).length === 1, 'expected exactly one lowest');
  expect(d.stats.lowestPrice === Math.min(...d.offers.filter((o) => o.stockStatus !== 'out_of_stock').map((o) => o.price)), 'lowest mismatch');
  expect(d.trend.length > 0, 'missing trend');
  expect(d.offers[0].distanceKm != null, 'missing distance');
});

await check('unknown material returns 404', async () => {
  const r = await call('/api/materials/not-a-real-material');
  expect(r.status === 404, `status ${r.status}`);
});

await check('supplier directory and profile', async () => {
  const list = await call('/api/suppliers?city=Bengaluru&verified=true');
  expect(list.status === 200, `status ${list.status}`);
  expect(list.body.data.length > 0, 'no suppliers');
  const id = list.body.data[0].id;
  const detail = await call(`/api/suppliers/${id}`);
  expect(detail.status === 200, `detail status ${detail.status}`);
  expect(detail.body.data.listings.length > 0, 'supplier has no listings');
});

await check('contractor can sign in', async () => {
  const r = await call('/api/auth/login', {
    method: 'POST',
    body: { email: 'contractor@buildprice.in', password: 'Demo@12345' },
  });
  expect(r.status === 200, `status ${r.status}: ${r.text.slice(0, 120)}`);
  expect(!r.body.data.token, 'login response must not expose a JWT');
  token = await mintToken('contractor@buildprice.in');
  contractorId = r.body.data.user.id;
  expect(Boolean(token), 'no token');
});

await check('bad password is rejected', async () => {
  const r = await call('/api/auth/login', {
    method: 'POST',
    body: { email: 'contractor@buildprice.in', password: 'wrong-password' },
  });
  expect(r.status === 401, `status ${r.status}`);
});

await check('me returns the signed-in contractor', async () => {
  const r = await call('/api/auth/me', { token });
  expect(r.status === 200, `status ${r.status}`);
  expect(r.body.data.user.email === 'contractor@buildprice.in', 'wrong user');
});

await check('bookmark toggle works', async () => {
  const list = await call('/api/suppliers?city=Bengaluru');
  const supplierId = list.body.data[0].id;
  const add = await call(`/api/bookmarks/${supplierId}`, { method: 'POST', token });
  expect([200, 201].includes(add.status), `add status ${add.status}`);
  const after = await call('/api/bookmarks', { token });
  expect(after.body.data.some((b) => b.id === supplierId), 'bookmark missing');
  const remove = await call(`/api/bookmarks/${supplierId}`, { method: 'DELETE', token });
  expect(remove.status === 200, `remove status ${remove.status}`);
});

// Inquiry submission is gated on a phone-verified account, enforced by the API
// (not by a client flag). The seeded demo contractor has no verified number, so
// mark it verified in the isolated test DB to keep the inquiry checks below on
// the allowed path. The blocked path is covered in the phone suite with a
// deliberately unverified account.
if (process.env.BP_INPROCESS_TESTS === '1') {
  await check('demo contractor is phone-verified for the inquiry checks', async () => {
    const { db } = await import('../src/db/index.js');
    await db.query("UPDATE users SET phone_verified_at = now() WHERE email = 'contractor@buildprice.in'");
    const me = await call('/api/auth/me', { token });
    expect(me.status === 200, `me status ${me.status}`);
    expect(me.body.data.user.phoneVerified === true, 'contractor still reported unverified');
  });
} else {
  console.log('  skip phone-verifying the demo contractor (external server)');
}

await check('contractor can send an inquiry', async () => {
  const supplier = await call('/api/suppliers?city=Bengaluru');
  const supplierId = supplier.body.data[0].id;
  const r = await call('/api/inquiries', {
    method: 'POST',
    token,
    body: {
      supplierId,
      quantity: 100,
      message: 'Smoke test: please quote your best delivered rate for 100 bags.',
      contactPhone: '+91 98861 44520',
    },
  });
  expect(r.status === 201, `status ${r.status}: ${r.text.slice(0, 160)}`);
});

await check('indian mobile helpers accept common formats and reject junk', async () => {
  const valid = [
    '9876543210',
    '+919876543210',
    '+91 98765 43210',
    '+91-98765-43210',
    '098765 43210',
    '919876543210',
    '(98765) 43210',
    '98765.43210',
  ];
  for (const value of valid) {
    expect(isValidIndianMobile(value), `should accept ${value}`);
    expect(toNationalNumber(value) === '9876543210', `national(${value}) = ${toNationalNumber(value)}`);
    expect(
      normalizeIndianMobile(value) === '+919876543210',
      `normalise(${value}) = ${normalizeIndianMobile(value)}`,
    );
  }

  const invalid = ['abcdefghij', '12345', '5876543210', '+91 58765 43210', '', '98765 4321', '+91 98765432100', null, undefined];
  for (const value of invalid) {
    expect(!isValidIndianMobile(value), `should reject ${JSON.stringify(value)}`);
    expect(normalizeIndianMobile(value) === null, `normalise(${JSON.stringify(value)}) should be null`);
  }
});

await check('E.164 helpers normalise supported countries and reject junk', async () => {
  const cases = [
    ['9876543210', undefined, '+919876543210'],
    ['+91 98765 43210', undefined, '+919876543210'],
    ['+91-98765-43210', undefined, '+919876543210'],
    ['098765 43210', undefined, '+919876543210'],
    ['919876543210', undefined, '+919876543210'],
    ['9876543210', '+91', '+919876543210'],
    ['+14155552671', undefined, '+14155552671'],
    ['+971 50 123 4567', undefined, '+971501234567'],
    ['0501234567', '+971', '+971501234567'],
    ['+44 7911 123456', undefined, '+447911123456'],
    ['4155552671', '+1', '+14155552671'],
  ];
  for (const [input, dial, expected] of cases) {
    expect(isValidE164(input, dial), `should accept ${input} (${dial || 'default'})`);
    expect(
      normalizeE164(input, dial) === expected,
      `normalise(${input}, ${dial}) = ${normalizeE164(input, dial)} (want ${expected})`,
    );
  }

  const invalid = ['12345', 'abcdefghij', '+91 58765 43210', '+1 999', '', null, '+999 1234567'];
  for (const value of invalid) {
    expect(!isValidE164(value), `should reject ${JSON.stringify(value)}`);
    expect(normalizeE164(value) === null, `normalise(${JSON.stringify(value)}) should be null`);
  }
});

await check('inquiry phone numbers are validated and normalised', async () => {
  const supplier = await call('/api/suppliers?city=Bengaluru');
  const supplierId = supplier.body.data[0].id;
  const base = {
    supplierId,
    materialId: null,
    quantity: 100,
    message: 'Smoke test: please quote your best delivered rate for 100 bags.',
  };

  // A bare 10-digit Indian mobile and a formatted +91 number are both accepted.
  const local = await call('/api/inquiries', { method: 'POST', token, body: { ...base, contactPhone: '9886144520' } });
  expect(local.status === 201, `local status ${local.status}: ${local.text.slice(0, 160)}`);
  const intl = await call('/api/inquiries', { method: 'POST', token, body: { ...base, contactPhone: '+91-98861-44520' } });
  expect(intl.status === 201, `intl status ${intl.status}: ${intl.text.slice(0, 160)}`);

  // Both persist in the same canonical E.164 form.
  const listed = await call('/api/inquiries', { token });
  const ids = [local.body.data.inquiry.id, intl.body.data.inquiry.id];
  const saved = listed.body.data.filter((i) => ids.includes(i.id));
  expect(saved.length === 2, 'normalised inquiries missing');
  expect(
    saved.every((i) => i.contactPhone === '+919886144520'),
    `stored phones: ${saved.map((i) => i.contactPhone).join(', ')}`,
  );
});

await check('inquiry validation rejects bad input with field details', async () => {
  const supplier = await call('/api/suppliers?city=Bengaluru');
  const supplierId = supplier.body.data[0].id;
  const base = {
    supplierId,
    materialId: null,
    quantity: 100,
    message: 'Smoke test: please quote your best delivered rate for 100 bags.',
    contactPhone: '9886144520',
  };

  const cases = [
    ['letters in phone', { ...base, contactPhone: 'abcdefghij' }, 'contactPhone'],
    ['short phone', { ...base, contactPhone: '12345' }, 'contactPhone'],
    ['zero quantity', { ...base, quantity: 0 }, 'quantity'],
    ['negative quantity', { ...base, quantity: -5 }, 'quantity'],
    ['fractional quantity', { ...base, quantity: 2.5 }, 'quantity'],
    ['empty message', { ...base, message: '   ' }, 'message'],
    ['short message', { ...base, message: 'too short' }, 'message'],
    ['missing supplier', { ...base, supplierId: undefined }, 'supplierId'],
  ];

  for (const [label, body, field] of cases) {
    const r = await call('/api/inquiries', { method: 'POST', token, body });
    expect(r.status === 400, `${label}: expected 400, got ${r.status}`);
    expect(r.body?.error?.details?.[field], `${label}: missing ${field} detail (${r.text.slice(0, 160)})`);
  }

  // Quantity is optional: an empty value must not be rejected.
  const optional = await call('/api/inquiries', { method: 'POST', token, body: { ...base, quantity: '' } });
  expect(optional.status === 201, `empty quantity status ${optional.status}: ${optional.text.slice(0, 160)}`);
});

await check('inquiries are scoped to the contractor', async () => {
  const r = await call('/api/inquiries', { token });
  expect(r.status === 200, `status ${r.status}`);
  expect(Array.isArray(r.body.data), 'not an array');
  expect(r.body.data.every((i) => i.contractor), 'missing contractor data');
});

await check('supplier dashboard exposes catalogue management', async () => {
  const login = await call('/api/auth/login', {
    method: 'POST',
    body: { email: 'supplier@buildprice.in', password: 'Demo@12345' },
  });
  expect(login.status === 200, `login status ${login.status}`);
  const supToken = await mintToken('supplier@buildprice.in');

  const dash = await call('/api/supplier/dashboard', { token: supToken });
  expect(dash.status === 200, `dashboard status ${dash.status}: ${dash.text.slice(0, 160)}`);
  expect(dash.body.data.listings.length > 0, 'no listings');

  const listing = dash.body.data.listings[0];
  const newPrice = Math.round(listing.price * 1.01);
  const update = await call(`/api/supplier/listings/${listing.listingId}`, {
    method: 'PATCH',
    token: supToken,
    body: { price: newPrice, stockStatus: 'in_stock' },
  });
  expect(update.status === 200, `update status ${update.status}`);
  expect(update.body.data.listing.price === newPrice, 'price not updated');
});

await check('contractor cannot access supplier portal', async () => {
  const r = await call('/api/supplier/dashboard', { token });
  expect(r.status === 403, `status ${r.status}`);
});

await check('admin overview aggregates KPIs', async () => {
  const login = await call('/api/auth/login', {
    method: 'POST',
    body: { email: 'admin@buildprice.in', password: 'Admin@12345' },
  });
  expect(login.status === 200, `login status ${login.status}`);
  const adminToken = await mintToken('admin@buildprice.in');

  const overview = await call('/api/admin/overview', { token: adminToken });
  expect(overview.status === 200, `status ${overview.status}`);
  expect(overview.body.data.kpis.suppliers > 0, 'no supplier KPI');
  expect(overview.body.data.comparisonSeries.length === 14, 'expected 14 day series');

  const users = await call('/api/admin/users?role=supplier', { token: adminToken });
  expect(users.body.data.length > 0, 'no supplier users');

  const empty = await call('/api/admin/overview', { token });
  expect(empty.status === 403, `contractor got ${empty.status}`);
});

await check('a bootstrapped admin must change the one-time password before admin APIs', async () => {
  if (process.env.BP_INPROCESS_TESTS !== '1') {
    console.log('  skip bootstrap-password check (external server)');
    return;
  }
  const { db } = await import('../src/db/index.js');
  const { hashPassword } = await import('../src/lib/password.js');
  const email = `bootstrap${Date.now()}@example.in`;
  const currentPassword = 'Bootpass123';
  const newPassword = 'Bootpass456';
  const created = await db.one(
    `INSERT INTO users (name, email, password_hash, role, must_change_password, status)
     VALUES ('Bootstrap Admin', $1, $2, 'admin', true, 'active')
     RETURNING id`,
    [email, await hashPassword(currentPassword)],
  );

  const blockedToken = await mintToken(email);
  const blocked = await call('/api/admin/overview', { token: blockedToken });
  expect(blocked.status === 403, `admin API before password change gave ${blocked.status}`);

  const me = await call('/api/auth/me', { token: blockedToken });
  expect(me.status === 200, `me before change gave ${me.status}`);
  expect(me.body.data.user.mustChangePassword === true, 'forced-change flag not exposed');

  const changed = await call('/api/auth/password', {
    method: 'PATCH',
    token: blockedToken,
    body: { currentPassword, newPassword },
  });
  expect(changed.status === 200, `password change gave ${changed.status}: ${changed.text.slice(0, 160)}`);

  const allowed = await call('/api/admin/overview', { token: await mintToken(email) });
  expect(allowed.status === 200, `admin API after password change gave ${allowed.status}`);

  await db.query('DELETE FROM users WHERE id = $1', [created.id]);
});

await check('admin price updates rejects invalid limits without a 500', async () => {
  const login = await call('/api/auth/login', {
    method: 'POST',
    body: { email: 'admin@buildprice.in', password: 'Admin@12345' },
  });
  expect(login.status === 200, `login ${login.status}`);
  const adminToken = await mintToken('admin@buildprice.in');
  for (const limit of [-1, 0, 'abc', '']) {
    const r = await call(`/api/admin/price-updates?limit=${encodeURIComponent(limit)}`, {
      token: adminToken,
    });
    expect(r.status === 200, `limit=${limit}: status ${r.status}`);
  }
});

await check('registration validates weak passwords', async () => {
  const r = await call('/api/auth/register', {
    method: 'POST',
    body: {
      name: 'Test User',
      email: `smoke${Date.now()}@example.in`,
      password: 'short',
      role: 'contractor',
      city: 'Bengaluru',
    },
  });
  expect(r.status === 400, `status ${r.status}`);
  expect(r.body.error.details.password, 'no field-level message');
});

await check('registration creates a contractor session', async () => {
  const email = `smoke${Date.now()}@example.in`;
  const r = await call('/api/auth/register', {
    method: 'POST',
    body: {
      name: 'Smoke Tester',
      email,
      password: 'Testpass123',
      role: 'contractor',
      city: 'Pune',
      phone: '+91 90000 00001',
    },
  });
  expect(r.status === 201, `status ${r.status}: ${r.text.slice(0, 160)}`);
  expect(!r.body.data.token, 'registration response must not expose a JWT');
  expect(
    r.setCookie.some((cookie) => cookie.startsWith('bp_session=')),
    'registration did not set a session cookie',
  );
  expect(r.body.data.user.role === 'contractor', 'wrong role');
});

await check('registration rejects an invalid phone with a field-level message', async () => {
  const r = await call('/api/auth/register', {
    method: 'POST',
    body: {
      name: 'Bad Phone',
      email: `badphone${Date.now()}@example.in`,
      password: 'Testpass123',
      role: 'contractor',
      city: 'Pune',
      phone: 'abcdefghij',
    },
  });
  expect(r.status === 400, `status ${r.status}: ${r.text.slice(0, 160)}`);
  expect(r.body.error.details.phone, 'no phone field message');
});

await check('registration reports missing/invalid required fields', async () => {
  const r = await call('/api/auth/register', {
    method: 'POST',
    body: { name: 'A', email: 'not-an-email', password: 'short', role: 'contractor' },
  });
  expect(r.status === 400, `status ${r.status}`);
  for (const field of ['name', 'email', 'password', 'city']) {
    expect(r.body.error.details[field], `no message for ${field}`);
  }
});

await check('registration rejects a city outside the available city list', async () => {
  const r = await call('/api/auth/register', {
    method: 'POST',
    body: {
      name: 'Wrong City',
      email: `wrongcity${Date.now()}@example.in`,
      password: 'Testpass123',
      role: 'contractor',
      city: 'Not A Real City',
    },
  });
  expect(r.status === 400, `status ${r.status}`);
  expect(r.body.error.details.city, 'no city field message');
});

await check('supplier registration persists city, phone and login works', async () => {
  const email = `supplier${Date.now()}@example.in`;
  const registered = await call('/api/auth/register', {
    method: 'POST',
    body: {
      name: 'New Supplier',
      email,
      password: 'Testpass123',
      role: 'supplier',
      city: 'Jaipur',
      phone: '98765 43210',
      companyName: 'Test Supply Co',
      gstin: '29ABCDE1234F1Z5',
    },
  });
  expect(registered.status === 201, `register ${registered.status}: ${registered.text.slice(0, 160)}`);
  expect(registered.body.data.user.supplierId, 'no supplier profile created');
  expect(registered.body.data.user.city === 'Jaipur', 'selected city not persisted');
  expect(registered.body.data.user.phone === '+919876543210', 'phone not normalised');

  const login = await call('/api/auth/login', {
    method: 'POST',
    body: { email, password: 'Testpass123' },
  });
  expect(login.status === 200, `login ${login.status}: ${login.text.slice(0, 160)}`);
  const me = await call('/api/auth/me', { token: await mintToken(email) });
  expect(me.status === 200, `me ${me.status}`);
  expect(me.body.data.user.city === 'Jaipur', 'persisted city not returned by me');

  const duplicate = await call('/api/auth/register', {
    method: 'POST',
    body: {
      name: 'Duplicate Supplier',
      email: email.toUpperCase(),
      password: 'Testpass123',
      role: 'contractor',
      city: 'Jaipur',
    },
  });
  expect(duplicate.status === 409, `duplicate ${duplicate.status}: ${duplicate.text.slice(0, 160)}`);
  expect(/already exists/i.test(duplicate.body.error.message), 'duplicate message not helpful');
});

await check('cities endpoint serves real city data for dropdowns', async () => {
  const r = await call('/api/meta/cities');
  expect(r.status === 200, `status ${r.status}`);
  expect(r.body.data.cities.length >= 10, 'expected the real city catalogue');
  expect(
    r.body.data.cities.every((c) => c.city && c.state),
    'city rows are missing labels',
  );
});

// ---------------------------------------------------------------- nearby

const BLR = { lat: 12.9716, lng: 77.5946 };

await check('nearby rejects invalid coordinates', async () => {
  const missing = await call('/api/suppliers/nearby?lng=77.59');
  expect(missing.status === 400, `missing lat gave ${missing.status}`);
  const badLat = await call('/api/suppliers/nearby?lat=123&lng=77.59');
  expect(badLat.status === 400, `lat 123 gave ${badLat.status}`);
  const badLng = await call('/api/suppliers/nearby?lat=12.9&lng=999');
  expect(badLng.status === 400, `lng 999 gave ${badLng.status}`);
});

await check('nearby rejects an invalid radius', async () => {
  const zero = await call(`/api/suppliers/nearby?lat=${BLR.lat}&lng=${BLR.lng}&radiusKm=0`);
  expect(zero.status === 400, `radius 0 gave ${zero.status}`);
  const huge = await call(`/api/suppliers/nearby?lat=${BLR.lat}&lng=${BLR.lng}&radiusKm=9999`);
  expect(huge.status === 400, `radius 9999 gave ${huge.status}`);
});

await check('nearby returns verified suppliers sorted by distance', async () => {
  const r = await call(`/api/suppliers/nearby?lat=${BLR.lat}&lng=${BLR.lng}&radiusKm=50`);
  expect(r.status === 200, `status ${r.status}: ${r.text.slice(0, 160)}`);
  const rows = r.body.data;
  expect(rows.length > 0, 'no nearby suppliers');
  const distances = rows.map((s) => s.distanceKm);
  expect(distances.every((d) => typeof d === 'number' && d <= 50), 'a supplier is outside the radius');
  expect(distances.every((d, i) => i === 0 || distances[i - 1] <= d), 'not sorted nearest first');
  expect(rows.every((s) => s.coordsVerified === true), 'unverified supplier leaked in');
  const first = rows[0];
  expect(first.materials.length > 0, 'no material listings returned');
  expect(first.materials.every((m) => typeof m.price === 'number' && m.stockStatus !== 'out_of_stock'), 'bad material price/stock');
  expect(first.listingCount === first.materials.length || first.listingCount >= first.materials.length, 'listing count mismatch');
});

await check('nearby distances match the directory (Haversine accuracy)', async () => {
  const dir = await call('/api/suppliers?city=Bengaluru&sort=distance&limit=48');
  expect(dir.status === 200, `directory status ${dir.status}`);
  const byId = new Map(dir.body.data.map((s) => [s.id, s.distanceKm]));
  const near = await call(`/api/suppliers/nearby?lat=${BLR.lat}&lng=${BLR.lng}&radiusKm=50&limit=48`);
  const common = near.body.data.filter((s) => byId.has(s.id));
  expect(common.length > 0, 'no overlapping suppliers to compare');
  for (const s of common) {
    expect(Math.abs(byId.get(s.id) - s.distanceKm) <= 0.2, `distance drift for supplier ${s.id}`);
  }
});

await check('nearby radius narrows results', async () => {
  const wide = await call(`/api/suppliers/nearby?lat=${BLR.lat}&lng=${BLR.lng}&radiusKm=50&limit=48`);
  const narrow = await call(`/api/suppliers/nearby?lat=${BLR.lat}&lng=${BLR.lng}&radiusKm=5&limit=48`);
  expect(narrow.status === 200, `status ${narrow.status}`);
  expect(narrow.body.meta.total <= wide.body.meta.total, 'smaller radius returned more suppliers');
  expect(narrow.body.data.every((s) => s.distanceKm <= 5), 'supplier beyond 5 km');
});

await check('nearby filters by category and material', async () => {
  const byCategory = await call(
    `/api/suppliers/nearby?lat=${BLR.lat}&lng=${BLR.lng}&radiusKm=50&category=Cement`,
  );
  expect(byCategory.status === 200, `status ${byCategory.status}`);
  expect(byCategory.body.data.length > 0, 'no cement suppliers nearby');
  expect(
    byCategory.body.data.every((s) => s.materials.length > 0 && s.materials.every((m) => m.category === 'Cement')),
    'category filter leaked another category',
  );

  const byMaterial = await call(
    `/api/suppliers/nearby?lat=${BLR.lat}&lng=${BLR.lng}&radiusKm=50&material=cement`,
  );
  expect(byMaterial.status === 200, `status ${byMaterial.status}`);
  expect(byMaterial.body.data.length > 0, 'no material matches');
  expect(
    byMaterial.body.data.every((s) => s.materials.some((m) => /cement/i.test(m.name))),
    'material filter did not constrain listings',
  );
});

await check('nearby paginates', async () => {
  const r = await call(`/api/suppliers/nearby?lat=${BLR.lat}&lng=${BLR.lng}&radiusKm=50&limit=2`);
  expect(r.status === 200, `status ${r.status}`);
  expect(r.body.data.length <= 2, 'page larger than limit');
  expect(r.body.meta.pages === Math.max(1, Math.ceil(r.body.meta.total / 2)), 'wrong page count');
  expect(r.body.meta.origin.lat === BLR.lat, 'origin echoed incorrectly');
});

await check('nearby returns an empty set far from any supplier', async () => {
  const r = await call('/api/suppliers/nearby?lat=0&lng=0&radiusKm=5');
  expect(r.status === 200, `status ${r.status}`);
  expect(Array.isArray(r.body.data), 'not an array');
  expect(r.body.data.length === 0, 'expected no suppliers mid-ocean');
  expect(r.body.meta.total === 0, 'expected zero total');
});

await check('supplier can confirm, clear and restore coordinates', async () => {
  const login = await call('/api/auth/login', {
    method: 'POST',
    body: { email: 'supplier@buildprice.in', password: 'Demo@12345' },
  });
  expect(login.status === 200, `login status ${login.status}`);
  const supToken = await mintToken('supplier@buildprice.in');

  const dash = await call('/api/supplier/dashboard', { token: supToken });
  const supplierId = dash.body.data.supplier.id;
  expect(dash.body.data.supplier.coordsVerified === true, 'seeded supplier not confirmed');

  const here = await call(`/api/suppliers/nearby?lat=${BLR.lat}&lng=${BLR.lng}&radiusKm=50&limit=48`);
  expect(here.body.data.some((s) => s.id === supplierId), 'supplier missing before clearing');

  const invalid = await call('/api/supplier/location', {
    method: 'PATCH',
    token: supToken,
    body: { lat: 200, lng: 77.59 },
  });
  expect(invalid.status === 400, `invalid lat gave ${invalid.status}`);

  const cleared = await call('/api/supplier/location', {
    method: 'PATCH',
    token: supToken,
    body: { clear: true },
  });
  expect(cleared.status === 200, `clear status ${cleared.status}`);
  expect(cleared.body.data.location.coordsVerified === false, 'clear did not unverify');
  expect(cleared.body.data.location.lat === null, 'clear left a latitude');

  const gone = await call(`/api/suppliers/nearby?lat=${BLR.lat}&lng=${BLR.lng}&radiusKm=50&limit=48`);
  expect(!gone.body.data.some((s) => s.id === supplierId), 'unverified supplier still nearby');

  const restored = await call('/api/supplier/location', {
    method: 'PATCH',
    token: supToken,
    body: { city: 'Bengaluru' },
  });
  expect(restored.status === 200, `restore status ${restored.status}`);
  expect(restored.body.data.location.coordsVerified === true, 'restore did not verify');
  expect(typeof restored.body.data.location.lat === 'number', 'restore left no latitude');

  const back = await call(`/api/suppliers/nearby?lat=${BLR.lat}&lng=${BLR.lng}&radiusKm=50&limit=48`);
  expect(back.body.data.some((s) => s.id === supplierId), 'supplier did not return after restore');
});

await check('regression: changing a supplier city un-verifies the replaced coordinates', async () => {
  const login = await call('/api/auth/login', {
    method: 'POST',
    body: { email: 'supplier@buildprice.in', password: 'Demo@12345' },
  });
  expect(login.status === 200, `login status ${login.status}`);
  const supToken = await mintToken('supplier@buildprice.in');
  const dash = await call('/api/supplier/dashboard', { token: supToken });
  const companyName = dash.body.data.supplier.companyName;

  const invalid = await call('/api/supplier/profile', {
    method: 'PATCH',
    token: supToken,
    body: { companyName, city: 'Nowhere' },
  });
  expect(invalid.status === 400, `unknown city gave ${invalid.status}`);

  const moved = await call('/api/supplier/profile', {
    method: 'PATCH',
    token: supToken,
    body: { companyName, city: 'Mumbai' },
  });
  expect(moved.status === 200, `city change gave ${moved.status}`);
  const location = await call('/api/supplier/location', { token: supToken });
  expect(location.body.data.location.city === 'Mumbai', 'city was not changed');
  expect(location.body.data.location.coordsVerified === false, 'centroid stayed verified after a city change');

  // Restore the seeded city and re-confirm so later checks see the original data.
  await call('/api/supplier/profile', {
    method: 'PATCH',
    token: supToken,
    body: { companyName, city: 'Bengaluru' },
  });
  const restored = await call('/api/supplier/location', {
    method: 'PATCH',
    token: supToken,
    body: { city: 'Bengaluru' },
  });
  expect(restored.status === 200, `restore status ${restored.status}`);
  expect(restored.body.data.location.coordsVerified === true, 'restore did not re-verify');
});

// ------------------------------------- cookie session, CSRF & token security

await check('login sets a hardened session cookie and a readable CSRF cookie', async () => {
  const r = await call('/api/auth/login', {
    method: 'POST',
    body: { email: 'contractor@buildprice.in', password: 'Demo@12345' },
  });
  expect(r.status === 200, `status ${r.status}: ${r.text.slice(0, 120)}`);
  absorbJar(cookieJar, r.setCookie);

  const session = cookieJar.bp_session;
  expect(Boolean(session), 'login did not set bp_session');
  expect(session.attrs.includes('httponly'), `session cookie is not HttpOnly: ${session.raw}`);
  expect(
    session.attrs.some((a) => a.startsWith('samesite=')),
    `session cookie has no SameSite: ${session.raw}`,
  );
  expect(session.attrs.some((a) => a.startsWith('path=/')), `session cookie has no Path=/: ${session.raw}`);
  if (process.env.NODE_ENV === 'production') {
    expect(session.attrs.includes('secure'), 'production session cookie must be Secure');
  }

  const csrf = cookieJar.bp_csrf;
  expect(Boolean(csrf), 'login did not set bp_csrf');
  expect(!csrf.attrs.includes('httponly'), 'CSRF cookie must be readable by JavaScript');
  csrfToken = csrf.value;

  const hint = cookieJar.bp_auth;
  expect(Boolean(hint), 'login did not set the bp_auth session hint');
  expect(hint.value === '1', `unexpected hint value ${hint.value}`);
  expect(!hint.attrs.includes('httponly'), 'the auth hint must be readable by JavaScript');
});

await check('a cookie session authenticates without an Authorization header', async () => {
  const r = await call('/api/auth/me', { cookies: cookieHeader(cookieJar) });
  expect(r.status === 200, `status ${r.status}: ${r.text.slice(0, 120)}`);
  expect(r.body.data.user.email === 'contractor@buildprice.in', 'wrong user');
});

await check('a cookie write without the CSRF header is rejected', async () => {
  const r = await call('/api/auth/me', {
    method: 'PATCH',
    cookies: cookieHeader(cookieJar),
    body: { name: 'CSRF Blocked' },
  });
  expect(r.status === 403, `status ${r.status}`);
});

await check('a cookie write with a mismatched CSRF token is rejected', async () => {
  const r = await call('/api/auth/me', {
    method: 'PATCH',
    cookies: cookieHeader(cookieJar),
    csrf: 'not-the-matching-token',
    body: { name: 'CSRF Blocked' },
  });
  expect(r.status === 403, `status ${r.status}`);
});

await check('a cookie write with the matching CSRF token succeeds', async () => {
  const r = await call('/api/auth/me', {
    method: 'PATCH',
    cookies: cookieHeader(cookieJar),
    csrf: csrfToken,
    body: { name: 'Smoke Contractor' },
  });
  expect(r.status === 200, `status ${r.status}: ${r.text.slice(0, 160)}`);
});

await check('bearer-token writes are exempt from CSRF', async () => {
  const r = await call('/api/auth/me', {
    method: 'PATCH',
    token,
    body: { name: 'Bearer Contractor' },
  });
  expect(r.status === 200, `status ${r.status}: ${r.text.slice(0, 160)}`);
});

await check('invalid and tampered JWTs are rejected', async () => {
  const garbage = await call('/api/auth/me', { token: 'not.a.jwt' });
  expect(garbage.status === 401, `garbage token gave ${garbage.status}`);
  const replacement = token.slice(-1) === 'a' ? 'b' : 'a';
  const tampered = `${token.slice(0, -1)}${replacement}`;
  const r = await call('/api/auth/me', { token: tampered });
  expect(r.status === 401, `tampered token gave ${r.status}`);
});

await check('expired JWTs are rejected', async () => {
  const secret = process.env.JWT_SECRET || 'test-only-secret';
  const expired = jwt.sign(
    { sub: String(contractorId), role: 'contractor', ver: 0 },
    secret,
    { expiresIn: -10, issuer: 'buildprice' },
  );
  const r = await call('/api/auth/me', { token: expired });
  expect(r.status === 401, `status ${r.status}`);
});

await check('the supplier portal rejects admins with a clean 403', async () => {
  const login = await call('/api/auth/login', {
    method: 'POST',
    body: { email: 'admin@buildprice.in', password: 'Admin@12345' },
  });
  expect(login.status === 200, `admin login ${login.status}`);
  const r = await call('/api/supplier/dashboard', {
    token: await mintToken('admin@buildprice.in'),
  });
  expect(r.status === 403, `status ${r.status}`);
});

await check('the admin user list exposes pagination metadata', async () => {
  const login = await call('/api/auth/login', {
    method: 'POST',
    body: { email: 'admin@buildprice.in', password: 'Admin@12345' },
  });
  const adminToken = await mintToken('admin@buildprice.in');

  const page = await call('/api/admin/users?page=1&limit=2', { token: adminToken });
  expect(page.status === 200, `status ${page.status}`);
  expect(Array.isArray(page.body.data), 'data must stay an array');
  expect(page.body.data.length <= 2, 'page returned more than the limit');
  expect(page.body.meta, 'missing pagination meta');
  expect(page.body.meta.page === 1 && page.body.meta.limit === 2, 'wrong page/limit');
  expect(
    page.body.meta.pages === Math.max(1, Math.ceil(page.body.meta.total / 2)),
    'wrong page count',
  );

  const second = await call('/api/admin/users?page=2&limit=2', { token: adminToken });
  expect(second.body.meta.page === 2, 'second page not reported');

  const admins = await call('/api/admin/users?role=admin&limit=50', { token: adminToken });
  expect(admins.body.data.every((u) => u.role === 'admin'), 'role filter leaked another role');
});

await check('admin material CRUD validates input and manages the catalogue', async () => {
  const login = await call('/api/auth/login', {
    method: 'POST',
    body: { email: 'admin@buildprice.in', password: 'Admin@12345' },
  });
  const adminToken = await mintToken('admin@buildprice.in');
  const name = `Smoke Material ${Date.now()}`;

  const invalid = await call('/api/admin/materials', {
    method: 'POST',
    token: adminToken,
    body: { name: 'X' },
  });
  expect(invalid.status === 400, `invalid create gave ${invalid.status}`);
  expect(invalid.body.error.details && invalid.body.error.details.name, 'no field-level error');

  const created = await call('/api/admin/materials', {
    method: 'POST',
    token: adminToken,
    body: { name, category: 'Cement', unit: 'bag', brand: 'SmokeBrand', unitNote: '50 kg bag' },
  });
  expect(created.status === 201, `create ${created.status}: ${created.text.slice(0, 200)}`);
  const material = created.body.data.material;
  expect(material.id && material.slug, 'missing id or slug');
  expect(/^smoke-material-\d+$/.test(material.slug), `bad slug ${material.slug}`);

  const found = await call(`/api/admin/materials?search=${encodeURIComponent(name)}`, {
    token: adminToken,
  });
  expect(found.status === 200, `list ${found.status}`);
  expect(found.body.meta && typeof found.body.meta.total === 'number', 'missing list meta');
  expect(found.body.data.some((m) => m.id === material.id), 'created material missing from list');

  const updated = await call(`/api/admin/materials/${material.id}`, {
    method: 'PATCH',
    token: adminToken,
    body: { brand: 'UpdatedBrand' },
  });
  expect(updated.status === 200, `update ${updated.status}`);
  expect(updated.body.data.material.brand === 'UpdatedBrand', 'brand not updated');

  const detail = await call(`/api/admin/materials/${material.id}`, { token: adminToken });
  expect(detail.status === 200 && detail.body.data.material.id === material.id, 'detail mismatch');

  const removed = await call(`/api/admin/materials/${material.id}`, {
    method: 'DELETE',
    token: adminToken,
  });
  expect(removed.status === 200 && removed.body.data.deleted === true, `delete ${removed.status}`);

  const missing = await call(`/api/admin/materials/${material.id}`, { token: adminToken });
  expect(missing.status === 404, `deleted material still readable: ${missing.status}`);
});

await check('deleting a material that is in use requires an explicit force', async () => {
  const login = await call('/api/auth/login', {
    method: 'POST',
    body: { email: 'admin@buildprice.in', password: 'Admin@12345' },
  });
  const adminToken = await mintToken('admin@buildprice.in');
  const list = await call('/api/admin/materials?limit=100', { token: adminToken });
  const used = list.body.data.find((m) => m.listings > 0);
  expect(Boolean(used), 'no in-use material found in the seed');
  const r = await call(`/api/admin/materials/${used.id}`, { method: 'DELETE', token: adminToken });
  expect(r.status === 409, `expected 409, got ${r.status}`);
});

await check('admin material endpoints reject contractors', async () => {
  const r = await call('/api/admin/materials', { token });
  expect(r.status === 403, `status ${r.status}`);
});

if (process.env.BP_INPROCESS_TESTS === '1') {
// ------------------------------------------------- Google OAuth (mocked)
// These checks exercise the full OAuth flow — state, PKCE, ID-token handling,
// account linking and session issuance — with the Google client replaced by an
// in-process fake. No network call to Google is made and no real Google browser
// login is involved; the real Google round-trip is only exercised manually.

const { __setGoogleClientForTests } = await import('../src/lib/google.js');
const { db } = await import('../src/db/index.js');

const newGoogleEmail = `google.new.${Date.now()}@example.in`;
const googleProfiles = {
  'idtoken:new-user': {
    sub: 'google-sub-new-user',
    email: newGoogleEmail,
    email_verified: true,
    name: 'Google Newcomer',
    given_name: 'Google',
  },
  'idtoken:link-contractor': {
    sub: 'google-sub-link-contractor',
    email: 'contractor@buildprice.in',
    email_verified: true,
    name: 'Linked Contractor',
  },
  'idtoken:link-supplier': {
    sub: 'google-sub-link-supplier',
    email: 'supplier@buildprice.in',
    email_verified: true,
    name: 'Linked Supplier',
  },
  'idtoken:link-admin': {
    sub: 'google-sub-link-admin',
    email: 'admin@buildprice.in',
    email_verified: true,
    name: 'Linked Admin',
  },
  'idtoken:conflict-sub': {
    sub: 'google-sub-conflict-attacker',
    email: 'contractor@buildprice.in',
    email_verified: true,
    name: 'Conflicting Sub',
  },
  'idtoken:suspended-user': {
    sub: 'google-sub-suspended',
    email: 'suspended.google@example.in',
    email_verified: true,
    name: 'Suspended User',
  },
  'idtoken:unverified': {
    sub: 'google-sub-unverified',
    email: 'google.unverified@example.in',
    email_verified: false,
    name: 'Unverified User',
  },
};

const fakeGoogle = {
  generateAuthUrl(opts) {
    const params = new URLSearchParams({
      client_id: 'test-google-client-id.apps.googleusercontent.com',
      redirect_uri: opts.redirect_uri || '',
      response_type: 'code',
      scope: Array.isArray(opts.scope) ? opts.scope.join(' ') : String(opts.scope || ''),
      state: opts.state || '',
      code_challenge: opts.code_challenge || '',
      code_challenge_method: opts.code_challenge_method || '',
    });
    return `https://accounts.google.com/o/oauth2/v2/auth?${params.toString()}`;
  },
  async getToken({ code }) {
    if (code === 'exchange-error') throw new Error('invalid_grant');
    return { tokens: { id_token: `idtoken:${code}` } };
  },
  async verifyIdToken({ idToken }) {
    const profile = googleProfiles[idToken];
    if (!profile) throw new Error('Invalid ID token signature');
    return { getPayload: () => profile };
  },
};
__setGoogleClientForTests(fakeGoogle);

/** Start the flow: returns the 302, its state cookie jar and the state value. */
async function beginGoogle(headers) {
  const r = await call('/api/auth/google', { redirect: 'manual', headers });
  const jar = {};
  absorbJar(jar, r.setCookie);
  const location = r.headers.get('location') || '';
  let state = null;
  try {
    state = new URL(location).searchParams.get('state');
  } catch {
    /* non-URL location */
  }
  return { status: r.status, location, jar, state };
}

function googleCallback(jar, state, code) {
  const qs = new URLSearchParams({ state: state || '', code }).toString();
  return call(`/api/auth/google/callback?${qs}`, {
    cookies: cookieHeader(jar),
    redirect: 'manual',
  });
}

await check('auth providers report Google as configured', async () => {
  const r = await call('/api/auth/providers');
  expect(r.status === 200, `status ${r.status}`);
  expect(r.body.data.google === true, 'google not reported enabled');
});

await check('Google sign-in starts with state, PKCE and an HttpOnly state cookie', async () => {
  const start = await beginGoogle();
  expect(start.status === 302, `status ${start.status}`);
  expect(start.location.startsWith('https://accounts.google.com/'), `bad location ${start.location}`);
  const url = new URL(start.location);
  expect(Boolean(url.searchParams.get('state')), 'no state in redirect');
  expect(Boolean(url.searchParams.get('code_challenge')), 'no PKCE challenge');
  expect(url.searchParams.get('code_challenge_method') === 'S256', 'PKCE method is not S256');
  expect((url.searchParams.get('scope') || '').includes('openid'), 'openid scope missing');
  expect((url.searchParams.get('scope') || '').includes('email'), 'email scope missing');
  const oauth = start.jar.bp_oauth;
  expect(Boolean(oauth), 'no OAuth state cookie set');
  expect(oauth.attrs.includes('httponly'), 'OAuth state cookie must be HttpOnly');
});

await check('a new Google user is registered as a contractor and signed in', async () => {
  const start = await beginGoogle();
  const cb = await googleCallback(start.jar, start.state, 'new-user');
  expect(cb.status === 302, `status ${cb.status}`);
  expect((cb.headers.get('location') || '').endsWith('/auth/callback'), `bad redirect ${cb.headers.get('location')}`);
  absorbJar(start.jar, cb.setCookie);
  expect(Boolean(start.jar.bp_session), 'no session cookie issued');
  expect(Boolean(start.jar.bp_csrf), 'no CSRF cookie issued');
  expect(Boolean(start.jar.bp_auth), 'no auth hint issued');
  expect(!start.jar.bp_oauth, 'OAuth state cookie was not cleared');

  const me = await call('/api/auth/me', { cookies: cookieHeader(start.jar) });
  expect(me.status === 200, `me status ${me.status}`);
  expect(me.body.data.user.email === newGoogleEmail, 'wrong email');
  expect(me.body.data.user.role === 'contractor', `expected contractor, got ${me.body.data.user.role}`);

  // The account is stored once, keyed by Google subject, with an unusable
  // password so email/password login cannot be used against it.
  const rows = await db.many('SELECT id, google_sub FROM users WHERE lower(email) = $1', [newGoogleEmail]);
  expect(rows.length === 1, `expected 1 user, found ${rows.length}`);
  expect(rows[0].google_sub === 'google-sub-new-user', 'google_sub not stored');
  const pw = await call('/api/auth/login', {
    method: 'POST',
    body: { email: newGoogleEmail, password: 'Guessing123' },
  });
  expect(pw.status === 401, `Google-only account accepted a password: ${pw.status}`);
});

await check('an existing verified email is linked without changing the role', async () => {
  const start = await beginGoogle();
  const cb = await googleCallback(start.jar, start.state, 'link-contractor');
  expect(cb.status === 302, `status ${cb.status}`);
  expect((cb.headers.get('location') || '').endsWith('/auth/callback'), `bad redirect ${cb.headers.get('location')}`);
  absorbJar(start.jar, cb.setCookie);

  const me = await call('/api/auth/me', { cookies: cookieHeader(start.jar) });
  expect(me.status === 200, `me status ${me.status}`);
  expect(me.body.data.user.id === contractorId, 'linked to a different account');
  expect(me.body.data.user.role === 'contractor', 'role changed during linking');

  const row = await db.one('SELECT google_sub FROM users WHERE id = $1', [contractorId]);
  expect(row.google_sub === 'google-sub-link-contractor', 'google_sub not linked to existing account');
});

await check('Google linking preserves SUPPLIER and ADMIN roles', async () => {
  const sup = await beginGoogle();
  const supCb = await googleCallback(sup.jar, sup.state, 'link-supplier');
  absorbJar(sup.jar, supCb.setCookie);
  const supMe = await call('/api/auth/me', { cookies: cookieHeader(sup.jar) });
  expect(supMe.status === 200, `supplier me ${supMe.status}`);
  expect(supMe.body.data.user.role === 'supplier', `supplier role lost: ${supMe.body.data.user.role}`);

  const admin = await beginGoogle();
  const adminCb = await googleCallback(admin.jar, admin.state, 'link-admin');
  absorbJar(admin.jar, adminCb.setCookie);
  const adminMe = await call('/api/auth/me', { cookies: cookieHeader(admin.jar) });
  expect(adminMe.status === 200, `admin me ${adminMe.status}`);
  expect(adminMe.body.data.user.role === 'admin', `admin role lost: ${adminMe.body.data.user.role}`);
});

await check('an invalid OAuth state is rejected', async () => {
  const start = await beginGoogle();
  const cb = await googleCallback(start.jar, 'not-the-real-state', 'new-user');
  expect(cb.status === 302, `status ${cb.status}`);
  expect((cb.headers.get('location') || '').includes('error=google_state'), `bad location ${cb.headers.get('location')}`);
  expect(!(cb.setCookie || []).some((c) => c.startsWith('bp_session=')), 'session issued despite bad state');
});

await check('a missing OAuth state cookie is rejected', async () => {
  const cb = await call('/api/auth/google/callback?state=x&code=new-user', { redirect: 'manual' });
  expect(cb.status === 302, `status ${cb.status}`);
  expect((cb.headers.get('location') || '').includes('error=google_state'), `bad location ${cb.headers.get('location')}`);
  expect(!(cb.setCookie || []).some((c) => c.startsWith('bp_session=')), 'session issued without a state cookie');
});

await check('an invalid Google ID token is rejected', async () => {
  const start = await beginGoogle();
  const cb = await googleCallback(start.jar, start.state, 'bad-token');
  expect(cb.status === 302, `status ${cb.status}`);
  expect((cb.headers.get('location') || '').includes('error=google_failed'), `bad location ${cb.headers.get('location')}`);
  expect(!(cb.setCookie || []).some((c) => c.startsWith('bp_session=')), 'session issued for an invalid ID token');
});

await check('an unverified Google email is rejected', async () => {
  const start = await beginGoogle();
  const cb = await googleCallback(start.jar, start.state, 'unverified');
  expect(cb.status === 302, `status ${cb.status}`);
  expect((cb.headers.get('location') || '').includes('error=google_email_unverified'), `bad location ${cb.headers.get('location')}`);
  expect(!(cb.setCookie || []).some((c) => c.startsWith('bp_session=')), 'session issued for an unverified email');
});

await check('a Google session persists, enforces CSRF and is revoked on logout', async () => {
  const start = await beginGoogle();
  const cb = await googleCallback(start.jar, start.state, 'new-user');
  absorbJar(start.jar, cb.setCookie);
  const jarHeader = cookieHeader(start.jar);

  const first = await call('/api/auth/me', { cookies: jarHeader });
  const second = await call('/api/auth/me', { cookies: jarHeader });
  expect(first.status === 200 && second.status === 200, 'session did not persist across requests');
  expect(first.body.data.user.email === second.body.data.user.email, 'session user changed');

  const blocked = await call('/api/auth/me', {
    method: 'PATCH',
    cookies: jarHeader,
    body: { name: 'No CSRF' },
  });
  expect(blocked.status === 403, `CSRF not enforced for a Google session: ${blocked.status}`);
  const allowed = await call('/api/auth/me', {
    method: 'PATCH',
    cookies: jarHeader,
    csrf: start.jar.bp_csrf.value,
    body: { name: 'Google User' },
  });
  expect(allowed.status === 200, `CSRF write failed for a Google session: ${allowed.status}`);

  const out = await call('/api/auth/logout', {
    method: 'POST',
    cookies: jarHeader,
    csrf: start.jar.bp_csrf.value,
    body: {},
  });
  expect(out.status === 200, `logout status ${out.status}`);
  const replay = await call('/api/auth/me', { cookies: jarHeader });
  expect(replay.status === 401, `revoked Google session still valid: ${replay.status}`);
});

await check('repeated Google sign-in does not duplicate the user', async () => {
  const start = await beginGoogle();
  const cb = await googleCallback(start.jar, start.state, 'new-user');
  absorbJar(start.jar, cb.setCookie);
  const me = await call('/api/auth/me', { cookies: cookieHeader(start.jar) });
  expect(me.status === 200, `me status ${me.status}`);
  expect(me.body.data.user.email === newGoogleEmail, 'wrong user on repeat sign-in');
  const count = await db.scalar('SELECT count(*)::int AS c FROM users WHERE lower(email) = $1', [newGoogleEmail]);
  expect(count === 1, `expected 1 user, found ${count}`);
});

await check('Google OAuth preserves allowed local origins and ignores untrusted referers', async () => {
  const local4000 = await beginGoogle({ referer: 'http://localhost:4000/login' });
  const cbLocal = await googleCallback(local4000.jar, local4000.state, 'new-user');
  expect(cbLocal.status === 302, `status ${cbLocal.status}`);
  expect(
    cbLocal.headers.get('location') === 'http://localhost:4000/auth/callback',
    `expected :4000 redirect, got ${cbLocal.headers.get('location')}`,
  );

  const untrusted = await beginGoogle({ referer: 'https://evil.example.com/login' });
  const cbUntrusted = await googleCallback(untrusted.jar, untrusted.state, 'new-user');
  expect(cbUntrusted.status === 302, `status ${cbUntrusted.status}`);
  expect(
    cbUntrusted.headers.get('location') === 'http://localhost:5173/auth/callback',
    `untrusted referer leaked into redirect: ${cbUntrusted.headers.get('location')}`,
  );
});

await check('Google OAuth rejects conflicting google_sub and does not mutate suspended accounts', async () => {
  const conflictStart = await beginGoogle();
  const conflictCb = await googleCallback(conflictStart.jar, conflictStart.state, 'conflict-sub');
  expect(conflictCb.status === 302, `conflict status ${conflictCb.status}`);
  expect(
    (conflictCb.headers.get('location') || '').includes('error=google_failed'),
    `expected google_failed, got ${conflictCb.headers.get('location')}`,
  );
  const row = await db.one('SELECT google_sub FROM users WHERE id = $1', [contractorId]);
  expect(row.google_sub === 'google-sub-link-contractor', 'existing google_sub was overwritten');

  const { hashPassword } = await import('../src/lib/password.js');
  const suspended = await db.one(
    `INSERT INTO users (name, email, password_hash, role, status)
     VALUES ('Suspended Google', 'suspended.google@example.in', $1, 'contractor', 'suspended')
     RETURNING id`,
    [await hashPassword('Suspended@123')],
  );
  try {
    const suspStart = await beginGoogle();
    const suspCb = await googleCallback(suspStart.jar, suspStart.state, 'suspended-user');
    expect(suspCb.status === 302, `suspended status ${suspCb.status}`);
    expect(
      (suspCb.headers.get('location') || '').includes('error=google_suspended'),
      `expected google_suspended, got ${suspCb.headers.get('location')}`,
    );
    const after = await db.one('SELECT google_sub FROM users WHERE id = $1', [suspended.id]);
    expect(after.google_sub === null, 'suspended user had google_sub linked');
  } finally {
    await db.query('DELETE FROM users WHERE id = $1', [suspended.id]);
  }
});

await check('Google OAuth rejects array query parameters cleanly', async () => {
  const start = await beginGoogle();
  const cb = await call('/api/auth/google/callback?state=a&state=b&code=x&code=y', {
    cookies: cookieHeader(start.jar),
    redirect: 'manual',
  });
  expect(cb.status === 302, `status ${cb.status}`);
  expect(
    (cb.headers.get('location') || '').includes('error=google_state'),
    `bad location ${cb.headers.get('location')}`,
  );
});

} else {
  console.log('  skip Google OAuth mock checks (server is external; run via npm test)');
}

if (process.env.BP_INPROCESS_TESTS === '1') {
// ------------------------------------- Phone verification (Twilio mocked)
// These checks exercise the whole phone-OTP flow — validation, normalisation,
// cooldown, per-account throttling, error mapping and the database write — with
// the Twilio client replaced by an in-process fake. No SMS is sent and no
// request reaches Twilio; a real Twilio round-trip (and real trial-mode limits)
// is only exercised manually against a live account.

const { __setTwilioClientForTests } = await import('../src/lib/twilio.js');
const { __resetPhoneGuardForTests } = await import('../src/routes/phone.js');
const { db } = await import('../src/db/index.js');

const TRIAL_UNVERIFIED = '+919000000000';
const EXPIRED_NUMBER = '+919000000001';
const MISSING_VERIFY_RESOURCE = '+919000000002';
const RATE_LIMITED_NUMBER = '+919000000003';
const INVALID_MOBILE_NUMBER = '+919000000004';
const TEST_CODE = '123456';

const issuedCodes = new Map();
const sendCalls = [];
let sidCounter = 0;
const fakeTwilio = {
  verify: {
    v2: {
      services: () => ({
        verifications: {
          async create(args) {
            const { to, channel } = args;
            sendCalls.push({ ...args });
            if (to === TRIAL_UNVERIFIED) {
              const err = new Error('Trial accounts may only send to verified numbers.');
              err.code = 21608;
              err.status = 400;
              throw err;
            }
            if (to === MISSING_VERIFY_RESOURCE) {
              const err = new Error('The requested resource was not found.');
              err.code = 20404;
              err.status = 404;
              throw err;
            }
            if (to === RATE_LIMITED_NUMBER) {
              const err = new Error('Verification delivery attempt rate limit exceeded');
              err.code = 60410;
              err.status = 429;
              throw err;
            }
            if (to === INVALID_MOBILE_NUMBER) {
              const err = new Error('To is not a valid mobile number');
              err.code = 21614;
              err.status = 400;
              throw err;
            }
            issuedCodes.set(to, TEST_CODE);
            sidCounter += 1;
            return { sid: `VE${sidCounter}`, to, channel, status: 'pending' };
          },
        },
        verificationChecks: {
          async create({ to, code }) {
            if (to === EXPIRED_NUMBER) {
              const err = new Error('Verification not found.');
              err.code = 20404;
              err.status = 404;
              throw err;
            }
            sidCounter += 1;
            if (issuedCodes.get(to) === code) {
              issuedCodes.delete(to);
              return { sid: `VE${sidCounter}`, to, status: 'approved' };
            }
            return { sid: `VE${sidCounter}`, to, status: 'pending' };
          },
        },
      }),
    },
  },
};
__setTwilioClientForTests(fakeTwilio);

const phoneEmail = `phone${Date.now()}@example.in`;
const phoneReg = await call('/api/auth/register', {
  method: 'POST',
  body: {
    name: 'Phone Tester',
    email: phoneEmail,
    password: 'Testpass123',
    role: 'contractor',
    city: 'Pune',
  },
});
expect(phoneReg.status === 201, `register ${phoneReg.status}: ${phoneReg.text.slice(0, 160)}`);
const phoneToken = await mintToken(phoneEmail);
const phoneUserId = phoneReg.body.data.user.id;

await check('phone: status reports unverified for a fresh account', async () => {
  const r = await call('/api/auth/phone/status', { token: phoneToken });
  expect(r.status === 200, `status ${r.status}`);
  expect(r.body.data.configured === true, 'Twilio not reported as configured');
  expect(r.body.data.phoneVerified === false, 'fresh account reported as verified');
});

await check('phone: sending a code normalises the number and leaks no OTP', async () => {
  await __resetPhoneGuardForTests();
  const r = await call('/api/auth/phone/send-otp', {
    method: 'POST',
    token: phoneToken,
    body: { phone: '98765 00001' },
  });
  expect(r.status === 200, `status ${r.status}: ${r.text.slice(0, 160)}`);
  expect(r.body.data.phone === '+919876500001', `normalised to ${r.body.data.phone}`);
  expect(r.body.data.channel === 'sms', 'channel is not sms');
  expect(r.body.data.expiresInSeconds === 300, `expiry was ${r.body.data.expiresInSeconds}s, expected 300s`);
  expect(r.body.data.resendAfterSeconds === 30, `cooldown was ${r.body.data.resendAfterSeconds}s, expected 30s`);
  expect(r.body.data.maxVerifyAttempts === 5, `attempt cap was ${r.body.data.maxVerifyAttempts}`);
  // Regression (Twilio 60204 "Custom friendly name not allowed"): never send
  // customFriendlyName; use the Verify service's configured name/template.
  expect(!('customFriendlyName' in (sendCalls.at(-1) || {})), 'customFriendlyName must not be sent to Twilio Verify');
  expect(sendCalls.at(-1)?.to === '+919876500001', 'verification was not sent to the normalised number');
  expect(sendCalls.at(-1)?.channel === 'sms', 'verification was not sent by SMS');
  expect(!r.text.includes(TEST_CODE), 'response body leaked the OTP');
  const keys = Object.keys(r.body.data).join(',');
  expect(!/otp|code/i.test(keys), `response exposes a code field: ${keys}`);
});

await check('phone: an unverified account cannot submit an inquiry', async () => {
  const supplier = await call('/api/suppliers?city=Bengaluru');
  const supplierId = supplier.body.data[0].id;
  const before = await call('/api/inquiries', { token: phoneToken });
  expect(before.body.data.length === 0, `unexpected starting inquiries: ${before.body.data.length}`);

  const r = await call('/api/inquiries', {
    method: 'POST',
    token: phoneToken,
    body: {
      supplierId,
      quantity: 10,
      message: 'Smoke test: this inquiry must be blocked while the account is unverified.',
      contactPhone: '+919876500001',
    },
  });
  expect(r.status === 403, `status ${r.status}: ${r.text.slice(0, 160)}`);
  expect(r.body?.error?.details?.phone, 'missing phone detail on the verification gate');

  const after = await call('/api/inquiries', { token: phoneToken });
  expect(after.body.data.length === before.body.data.length, 'an inquiry was created despite the gate');
});

await check('phone: the correct code verifies and updates the account', async () => {
  await __resetPhoneGuardForTests();
  const send = await call('/api/auth/phone/send-otp', {
    method: 'POST',
    token: phoneToken,
    body: { phone: '+919876500001' },
  });
  expect(send.status === 200, `send ${send.status}: ${send.text.slice(0, 160)}`);

  const r = await call('/api/auth/phone/verify-otp', {
    method: 'POST',
    token: phoneToken,
    body: { phone: '+919876500001', code: TEST_CODE },
  });
  expect(r.status === 200, `verify ${r.status}: ${r.text.slice(0, 160)}`);
  expect(r.body.data.phoneVerified === true, 'not verified');
  expect(r.body.data.phone === '+919876500001', 'phone not stored');
  expect(Boolean(r.body.data.phoneVerifiedAt), 'no verified-at timestamp');

  const status = await call('/api/auth/phone/status', { token: phoneToken });
  expect(status.body.data.phoneVerified === true, 'status endpoint disagrees');

  const me = await call('/api/auth/me', { token: phoneToken });
  expect(me.body.data.user.phoneVerified === true, '/me does not expose verification');
  expect(me.body.data.user.phone === '+919876500001', '/me phone mismatch');

  const row = await db.one('SELECT phone, phone_verified_at FROM users WHERE id = $1', [phoneUserId]);
  expect(row.phone === '+919876500001', 'database phone not updated');
  expect(Boolean(row.phone_verified_at), 'database phone_verified_at not set');
});

await check('phone: a partial profile edit preserves the verified number', async () => {
  const r = await call('/api/auth/me', {
    method: 'PATCH',
    token: phoneToken,
    body: { name: 'Phone Tester' },
  });
  expect(r.status === 200, `patch ${r.status}: ${r.text.slice(0, 160)}`);
  expect(r.body.data.user.phone === '+919876500001', `phone lost: ${r.body.data.user.phone}`);
  expect(r.body.data.user.phoneVerified === true, 'verification lost on a name-only edit');
});

await check('phone: an incorrect code is rejected without touching the account', async () => {
  await __resetPhoneGuardForTests();
  await call('/api/auth/phone/send-otp', {
    method: 'POST',
    token: phoneToken,
    body: { phone: '+919876500002' },
  });
  const before = await db.one('SELECT phone, phone_verified_at FROM users WHERE id = $1', [phoneUserId]);

  const r = await call('/api/auth/phone/verify-otp', {
    method: 'POST',
    token: phoneToken,
    body: { phone: '+919876500002', code: '999999' },
  });
  expect(r.status === 400, `status ${r.status}`);
  expect(r.body.error.details && r.body.error.details.code, 'no field-level code error');

  const after = await db.one('SELECT phone, phone_verified_at FROM users WHERE id = $1', [phoneUserId]);
  expect(after.phone === before.phone, 'phone changed on an incorrect code');
  expect(String(after.phone_verified_at) === String(before.phone_verified_at), 'verification changed on an incorrect code');
});

await check('phone: an expired code is reported clearly', async () => {
  await __resetPhoneGuardForTests();
  await call('/api/auth/phone/send-otp', {
    method: 'POST',
    token: phoneToken,
    body: { phone: EXPIRED_NUMBER },
  });
  const r = await call('/api/auth/phone/verify-otp', {
    method: 'POST',
    token: phoneToken,
    body: { phone: EXPIRED_NUMBER, code: TEST_CODE },
  });
  expect(r.status === 400, `status ${r.status}`);
  expect(/expired/i.test(r.body.error.message), `message: ${r.body.error.message}`);
});

await check('phone: a code older than five minutes is rejected locally', async () => {
  await __resetPhoneGuardForTests();
  const number = '+919876500010';
  const send = await call('/api/auth/phone/send-otp', {
    method: 'POST',
    token: phoneToken,
    body: { phone: number },
  });
  expect(send.status === 200, `send ${send.status}`);
  // Age the request beyond BuildPrice's 5-minute policy without waiting.
  await db.query(
    "UPDATE phone_otp_requests SET sent_at = now() - interval '6 minutes' WHERE phone = $1",
    [number],
  );
  const r = await call('/api/auth/phone/verify-otp', {
    method: 'POST',
    token: phoneToken,
    body: { phone: number, code: TEST_CODE },
  });
  expect(r.status === 400, `status ${r.status}`);
  expect(/expired/i.test(r.body.error.message), `message: ${r.body.error.message}`);
});

await check('phone: a consumed code cannot be used a second time', async () => {
  await __resetPhoneGuardForTests();
  const number = '+919876500011';
  const send = await call('/api/auth/phone/send-otp', {
    method: 'POST',
    token: phoneToken,
    body: { phone: number },
  });
  expect(send.status === 200, `send ${send.status}`);
  const first = await call('/api/auth/phone/verify-otp', {
    method: 'POST',
    token: phoneToken,
    body: { phone: number, code: TEST_CODE },
  });
  expect(first.status === 200, `first verify ${first.status}`);
  const second = await call('/api/auth/phone/verify-otp', {
    method: 'POST',
    token: phoneToken,
    body: { phone: number, code: TEST_CODE },
  });
  expect(second.status === 400, `reuse gave ${second.status}`);
  expect(/already been used/i.test(second.body.error.message), `message: ${second.body.error.message}`);
  const status = await call('/api/auth/phone/status', { token: phoneToken });
  expect(status.body.data.phone === number, 'phone state changed after a rejected reuse');
});

await check('phone: resending too soon is blocked by the cooldown', async () => {
  await __resetPhoneGuardForTests();
  const first = await call('/api/auth/phone/send-otp', {
    method: 'POST',
    token: phoneToken,
    body: { phone: '+919876500003' },
  });
  expect(first.status === 200, `first send ${first.status}`);
  const second = await call('/api/auth/phone/send-otp', {
    method: 'POST',
    token: phoneToken,
    body: { phone: '+919876500003' },
  });
  expect(second.status === 429, `second send gave ${second.status}`);
  expect(second.body.error.details && second.body.error.details.retryAfterSeconds > 0, 'no retryAfterSeconds');
});

await check('phone: switching numbers does not bypass the cooldown', async () => {
  await __resetPhoneGuardForTests();
  const first = await call('/api/auth/phone/send-otp', {
    method: 'POST',
    token: phoneToken,
    body: { phone: '+919876500012' },
  });
  expect(first.status === 200, `first send ${first.status}`);
  const second = await call('/api/auth/phone/send-otp', {
    method: 'POST',
    token: phoneToken,
    body: { phone: '+919876500013' },
  });
  expect(second.status === 429, `different number gave ${second.status}`);
});

await check('phone: the hourly cap counts every resend', async () => {
  await __resetPhoneGuardForTests();
  const number = '+919876500014';
  for (let i = 0; i < 8; i += 1) {
    const r = await call('/api/auth/phone/send-otp', {
      method: 'POST',
      token: phoneToken,
      body: { phone: number },
    });
    expect(r.status === 200, `send ${i + 1} gave ${r.status}`);
    // Age the send log just past the cooldown without leaving the hourly window.
    await db.query(
      "UPDATE phone_otp_send_log SET sent_at = now() - interval '31 seconds' WHERE phone = $1",
      [number],
    );
  }
  const ninth = await call('/api/auth/phone/send-otp', {
    method: 'POST',
    token: phoneToken,
    body: { phone: number },
  });
  expect(ninth.status === 429, `ninth send gave ${ninth.status}`);
});

await check('phone: an invalid number is rejected with a field error', async () => {
  await __resetPhoneGuardForTests();
  const cases = ['12345', 'abcdefghij', '+91 58765 43210', '+1 999'];
  for (const phone of cases) {
    const r = await call('/api/auth/phone/send-otp', {
      method: 'POST',
      token: phoneToken,
      body: { phone },
    });
    expect(r.status === 400, `${phone}: status ${r.status}`);
    expect(r.body.error.details && r.body.error.details.phone, `${phone}: no phone detail`);
  }
});

await check('phone: a trial restriction surfaces Verify-specific guidance', async () => {
  await __resetPhoneGuardForTests();
  const r = await call('/api/auth/phone/send-otp', {
    method: 'POST',
    token: phoneToken,
    body: { phone: TRIAL_UNVERIFIED },
  });
  const message = r.body?.error?.message || '';
  expect(r.status === 400, `status ${r.status}`);
  expect(/Twilio Verify trial/i.test(message), `message: ${message}`);
  expect(/verified recipient/i.test(message), `message: ${message}`);
  expect(/Try out Verify/i.test(message), `message: ${message}`);
  expect(!r.text.includes(TEST_CODE), 'response leaked a code');
  expect(!r.text.includes('21608'), 'response leaked the provider error code');
});

await check('phone: a rejected trial send has no database side effects', async () => {
  await __resetPhoneGuardForTests();
  const beforeUser = await db.one('SELECT phone, phone_verified_at FROM users WHERE id = $1', [phoneUserId]);
  const beforeRequests = Number(await db.scalar('SELECT count(*)::int AS c FROM phone_otp_requests'));
  const beforeSends = Number(await db.scalar('SELECT count(*)::int AS c FROM phone_otp_send_log'));

  const r = await call('/api/auth/phone/send-otp', {
    method: 'POST',
    token: phoneToken,
    body: { phone: TRIAL_UNVERIFIED },
  });
  expect(r.status === 400, `status ${r.status}`);

  const afterUser = await db.one('SELECT phone, phone_verified_at FROM users WHERE id = $1', [phoneUserId]);
  const afterRequests = Number(await db.scalar('SELECT count(*)::int AS c FROM phone_otp_requests'));
  const afterSends = Number(await db.scalar('SELECT count(*)::int AS c FROM phone_otp_send_log'));
  expect(afterUser.phone === beforeUser.phone, 'phone changed after a rejected trial send');
  expect(String(afterUser.phone_verified_at) === String(beforeUser.phone_verified_at), 'verification changed after a rejected trial send');
  expect(afterRequests === beforeRequests, 'a rejected trial send created an OTP request');
  expect(afterSends === beforeSends, 'a rejected trial send was recorded in the send log');
});

await check('phone: a provider rate limit surfaces a safe retry-later message', async () => {
  await __resetPhoneGuardForTests();
  const r = await call('/api/auth/phone/send-otp', {
    method: 'POST',
    token: phoneToken,
    body: { phone: RATE_LIMITED_NUMBER },
  });
  expect(r.status === 429, `status ${r.status}: ${r.text.slice(0, 160)}`);
  expect(/too many verification attempts|try again later/i.test(r.body.error.message), `message: ${r.body.error.message}`);
  expect(!r.text.includes('60410'), 'response leaked the provider error code');
  expect(!r.text.includes(TEST_CODE), 'response leaked a code');
});

await check('phone: an invalid mobile number from provider is surfaced safely', async () => {
  await __resetPhoneGuardForTests();
  const r = await call('/api/auth/phone/send-otp', {
    method: 'POST',
    token: phoneToken,
    body: { phone: INVALID_MOBILE_NUMBER },
  });
  expect(r.status === 400, `status ${r.status}: ${r.text.slice(0, 160)}`);
  expect(/can't receive SMS|check the number/i.test(r.body.error.message), `message: ${r.body.error.message}`);
  expect(!r.text.includes('21614'), 'response leaked the provider error code');
});

await check('phone: a missing provider resource on send is not reported as an expired code', async () => {
  await __resetPhoneGuardForTests();
  const r = await call('/api/auth/phone/send-otp', {
    method: 'POST',
    token: phoneToken,
    body: { phone: MISSING_VERIFY_RESOURCE },
  });
  expect(r.status === 502, `status ${r.status}: ${r.text.slice(0, 160)}`);
  expect(!/expired/i.test(r.body.error.message), `misleading message: ${r.body.error.message}`);
  expect(!r.text.includes('20404'), 'response leaked the provider error code');
});

await check('phone: repeated verification attempts are rate limited', async () => {
  await __resetPhoneGuardForTests();
  await call('/api/auth/phone/send-otp', {
    method: 'POST',
    token: phoneToken,
    body: { phone: '+919876500004' },
  });
  const statuses = [];
  for (let i = 0; i < 12; i += 1) {
    const r = await call('/api/auth/phone/verify-otp', {
      method: 'POST',
      token: phoneToken,
      body: { phone: '+919876500004', code: '000000' },
    });
    statuses.push(r.status);
    if (r.status === 429) break;
  }
  // Five wrong codes are checked; the sixth request is refused before it reaches
  // the provider. That is the "max 5 incorrect attempts" limit.
  expect(statuses.length === 6, `expected lockout on request 6, got ${statuses.length}`);
  expect(statuses.slice(0, 5).every((s) => s === 400), `wrong codes were not rejected: ${statuses}`);
  expect(statuses.at(-1) === 429, `expected a 429 on request 6, got ${statuses.at(-1)}`);

  // A fresh request clears the attempt counter (reset bypasses the 30s cooldown
  // so the test does not have to sleep).
  await __resetPhoneGuardForTests();
  await call('/api/auth/phone/send-otp', {
    method: 'POST',
    token: phoneToken,
    body: { phone: '+919876500004' },
  });
  const retry = await call('/api/auth/phone/verify-otp', {
    method: 'POST',
    token: phoneToken,
    body: { phone: '+919876500004', code: TEST_CODE },
  });
  expect(retry.status === 200, `fresh code did not reset attempts: ${retry.status}`);
});

await check('phone: the endpoints require an authenticated session', async () => {
  const send = await call('/api/auth/phone/send-otp', { method: 'POST', body: { phone: '+919876500005' } });
  expect(send.status === 401, `send status ${send.status}`);
  const verify = await call('/api/auth/phone/verify-otp', {
    method: 'POST',
    body: { phone: '+919876500005', code: TEST_CODE },
  });
  expect(verify.status === 401, `verify status ${verify.status}`);
  const status = await call('/api/auth/phone/status');
  expect(status.status === 401, `status status ${status.status}`);
});

await check('phone: a cookie write without the CSRF header is rejected', async () => {
  const login = await call('/api/auth/login', {
    method: 'POST',
    body: { email: phoneEmail, password: 'Testpass123' },
  });
  expect(login.status === 200, `login ${login.status}`);
  const jar = {};
  absorbJar(jar, login.setCookie);
  const r = await call('/api/auth/phone/send-otp', {
    method: 'POST',
    cookies: cookieHeader(jar),
    body: { phone: '+919876500006' },
  });
  expect(r.status === 403, `status ${r.status}`);
});

await check('phone: a verified account can still submit an inquiry', async () => {
  const supplier = await call('/api/suppliers?city=Bengaluru');
  const supplierId = supplier.body.data[0].id;
  const r = await call('/api/inquiries', {
    method: 'POST',
    token: phoneToken,
    body: {
      supplierId,
      quantity: 50,
      message: 'Smoke test: inquiry from a phone-verified contractor account.',
      contactPhone: '+919876500001',
    },
  });
  expect(r.status === 201, `status ${r.status}: ${r.text.slice(0, 160)}`);
});

await check('phone: email/password sign-in still works and keeps the verified flag', async () => {
  const login = await call('/api/auth/login', {
    method: 'POST',
    body: { email: phoneEmail, password: 'Testpass123' },
  });
  expect(login.status === 200, `login ${login.status}`);
  expect(login.body.data.user.phoneVerified === true, 'verified flag lost on login');
  const me = await call('/api/auth/me', { token: await mintToken(phoneEmail) });
  expect(me.status === 200, `me ${me.status}`);
  expect(me.body.data.user.phoneVerified === true, 'verified flag lost on /me');
});

await check('phone: editing the number clears verification', async () => {
  const changed = await call('/api/auth/me', {
    method: 'PATCH',
    token: phoneToken,
    body: { name: 'Phone Tester', phone: '+919876500099' },
  });
  expect(changed.status === 200, `patch ${changed.status}`);
  expect(changed.body.data.user.phoneVerified === false, 'verification survived a number change');
  expect(changed.body.data.user.phone === '+919876500099', 'phone not changed');

  // Restore the verified-looking number; it stays unverified until re-verified.
  const restored = await call('/api/auth/me', {
    method: 'PATCH',
    token: phoneToken,
    body: { name: 'Phone Tester', phone: '+919876500001' },
  });
  expect(restored.status === 200, `restore ${restored.status}`);
  expect(restored.body.data.user.phoneVerified === false, 'restoring the old number resurrected verification');

  // Losing verification must re-gate submissions immediately, even though the
  // number on file again matches the one that was verified earlier.
  const supplier = await call('/api/suppliers?city=Bengaluru');
  const blocked = await call('/api/inquiries', {
    method: 'POST',
    token: phoneToken,
    body: {
      supplierId: supplier.body.data[0].id,
      quantity: 10,
      message: 'Smoke test: losing verification must re-gate inquiry submission.',
      contactPhone: '+919876500001',
    },
  });
  expect(blocked.status === 403, `re-gated inquiry status ${blocked.status}`);
});

await check('regression: a closed inquiry cannot be reopened by a supplier response', async () => {
  await __resetPhoneGuardForTests();
  const send = await call('/api/auth/phone/send-otp', {
    method: 'POST',
    token: phoneToken,
    body: { phone: '+919876500001' },
  });
  expect(send.status === 200, `send ${send.status}`);
  const verify = await call('/api/auth/phone/verify-otp', {
    method: 'POST',
    token: phoneToken,
    body: { phone: '+919876500001', code: TEST_CODE },
  });
  expect(verify.status === 200, `verify ${verify.status}`);
  const suppliers = await call('/api/suppliers?city=Bengaluru');
  const created = await call('/api/inquiries', {
    method: 'POST',
    token: phoneToken,
    body: {
      supplierId: suppliers.body.data[0].id,
      message: 'Regression check: closed inquiries must stay closed.',
      contactPhone: '+919876500001',
    },
  });
  expect(created.status === 201, `create ${created.status}: ${created.text.slice(0, 160)}`);
  const id = created.body.data.inquiry.id;
  const closed = await call(`/api/inquiries/${id}/close`, {
    method: 'PATCH',
    token: phoneToken,
    body: {},
  });
  expect(closed.status === 200, `close ${closed.status}`);
  const admin = await call('/api/auth/login', {
    method: 'POST',
    body: { email: 'admin@buildprice.in', password: 'Admin@12345' },
  });
  expect(admin.status === 200, `admin login ${admin.status}`);
  const reopened = await call(`/api/inquiries/${id}/respond`, {
    method: 'PATCH',
    token: await mintToken('admin@buildprice.in'),
    body: { response: 'This reply must be rejected.' },
  });
  expect(reopened.status === 400, `reopen gave ${reopened.status}`);
  expect(/closed/i.test(reopened.body.error.message), `message: ${reopened.body.error.message}`);
});

} else {
  console.log('  skip phone verification mock checks (server is external; run via npm test)');
}

await check('logout requires the CSRF token for a cookie session', async () => {
  const login = await call('/api/auth/login', {
    method: 'POST',
    body: { email: 'contractor@buildprice.in', password: 'Demo@12345' },
  });
  expect(login.status === 200, `login ${login.status}`);
  const jar = {};
  absorbJar(jar, login.setCookie);
  const blocked = await call('/api/auth/logout', {
    method: 'POST',
    cookies: cookieHeader(jar),
    body: {},
  });
  expect(blocked.status === 403, `logout without CSRF: ${blocked.status}`);
});

await check('logout clears the cookies and revokes the session server-side', async () => {
  const before = cookieHeader(cookieJar);
  const out = await call('/api/auth/logout', {
    method: 'POST',
    cookies: before,
    csrf: cookieJar.bp_csrf.value,
    body: {},
  });
  expect(out.status === 200, `logout status ${out.status}`);
  absorbJar(cookieJar, out.setCookie);
  expect(!cookieJar.bp_session, 'logout did not clear the session cookie');
  expect(!cookieJar.bp_auth, 'logout did not clear the auth hint');

  // A copy of the old cookie (e.g. stolen before logout) must no longer work.
  const replayed = await call('/api/auth/me', { cookies: before });
  expect(replayed.status === 401, `revoked session still valid: ${replayed.status}`);
});

await check('regression: malformed numeric route params return 400 instead of 500', async () => {
  const contractor = await call('/api/auth/login', {
    method: 'POST',
    body: { email: 'contractor@buildprice.in', password: 'Demo@12345' },
  });
  expect(contractor.status === 200, `contractor login ${contractor.status}`);
  const contractorToken = await mintToken('contractor@buildprice.in');
  const bookmark = await call('/api/bookmarks/not-a-number', {
    method: 'POST',
    token: contractorToken,
    body: {},
  });
  expect(bookmark.status === 400, `bookmark id gave ${bookmark.status}`);
  const inquiry = await call('/api/inquiries/not-a-number/close', {
    method: 'PATCH',
    token: contractorToken,
    body: {},
  });
  expect(inquiry.status === 400, `inquiry id gave ${inquiry.status}`);

  const supplier = await call('/api/auth/login', {
    method: 'POST',
    body: { email: 'supplier@buildprice.in', password: 'Demo@12345' },
  });
  expect(supplier.status === 200, `supplier login ${supplier.status}`);
  const listing = await call('/api/supplier/listings/not-a-number', {
    method: 'PATCH',
    token: await mintToken('supplier@buildprice.in'),
    body: { price: 100 },
  });
  expect(listing.status === 400, `listing id gave ${listing.status}`);

  const admin = await call('/api/auth/login', {
    method: 'POST',
    body: { email: 'admin@buildprice.in', password: 'Admin@12345' },
  });
  expect(admin.status === 200, `admin login ${admin.status}`);
  const user = await call('/api/admin/users/not-a-number/status', {
    method: 'PATCH',
    token: await mintToken('admin@buildprice.in'),
    body: { status: 'active' },
  });
  expect(user.status === 400, `user id gave ${user.status}`);
});

await check('regression: an invalid Authorization header does not hide a valid cookie', async () => {
  const login = await call('/api/auth/login', {
    method: 'POST',
    body: { email: 'contractor@buildprice.in', password: 'Demo@12345' },
  });
  expect(login.status === 200, `login ${login.status}`);
  const jar = {};
  absorbJar(jar, login.setCookie);
  const r = await call('/api/auth/me', {
    cookies: cookieHeader(jar),
    token: 'not.a.jwt',
  });
  expect(r.status === 200, `status ${r.status}`);
  expect(r.body.data.user.email === 'contractor@buildprice.in', 'cookie fallback did not authenticate');
});

await check('regression: profile edits reject malformed phone and unknown city', async () => {
  const login = await call('/api/auth/login', {
    method: 'POST',
    body: { email: 'contractor@buildprice.in', password: 'Demo@12345' },
  });
  expect(login.status === 200, `login ${login.status}`);
  const token = await mintToken('contractor@buildprice.in');
  const badPhone = await call('/api/auth/me', {
    method: 'PATCH',
    token,
    body: { name: 'Valid Name', phone: '12345' },
  });
  expect(badPhone.status === 400, `bad phone gave ${badPhone.status}`);
  expect(badPhone.body.error.details.phone, 'bad phone had no field error');
  const badCity = await call('/api/auth/me', {
    method: 'PATCH',
    token,
    body: { name: 'Valid Name', city: 'Nowhere' },
  });
  expect(badCity.status === 400, `bad city gave ${badCity.status}`);
  expect(badCity.body.error.details.city, 'bad city had no field error');
});

await check('regression: suspending a user bumps session_version and revokes prior tokens', async () => {
  if (process.env.BP_INPROCESS_TESTS !== '1') {
    console.log('  skip suspension session revocation check (external server)');
    return;
  }
  const email = `suspend${Date.now()}@example.in`;
  const reg = await call('/api/auth/register', {
    method: 'POST',
    body: {
      name: 'Suspend Target',
      email,
      password: 'Testpass123',
      role: 'contractor',
      city: 'Bengaluru',
    },
  });
  expect(reg.status === 201, `register ${reg.status}`);
  const targetId = reg.body.data.user.id;
  const oldToken = await mintToken(email);

  const adminToken = await mintToken('admin@buildprice.in');
  const susp = await call(`/api/admin/users/${targetId}/status`, {
    method: 'PATCH',
    token: adminToken,
    body: { status: 'suspended' },
  });
  expect(susp.status === 200, `suspend ${susp.status}`);

  const reactivate = await call(`/api/admin/users/${targetId}/status`, {
    method: 'PATCH',
    token: adminToken,
    body: { status: 'active' },
  });
  expect(reactivate.status === 200, `reactivate ${reactivate.status}`);

  // Pre-suspension token must remain invalid even after reactivation.
  const replay = await call('/api/auth/me', { token: oldToken });
  expect(replay.status === 401, `pre-suspension token survived reactivation: ${replay.status}`);

  const { db } = await import('../src/db/index.js');
  await db.query('DELETE FROM users WHERE id = $1', [targetId]);
});

await check('admin CSV report neutralizes spreadsheet formula prefixes', async () => {
  if (process.env.BP_INPROCESS_TESTS !== '1') {
    console.log('  skip CSV formula neutralization check (external server)');
    return;
  }
  const { db } = await import('../src/db/index.js');
  const adminToken = await mintToken('admin@buildprice.in');
  const mat = await db.one(
    `INSERT INTO materials (name, slug, category, unit)
     VALUES ('=HYPERLINK("http://evil.test","Click")', 'csv-formula-test', 'Cement', 'bag')
     RETURNING id`,
  );
  const sup = await db.one('SELECT id FROM suppliers LIMIT 1');
  await db.query(
    `INSERT INTO listings (supplier_id, material_id, price) VALUES ($1, $2, 100)`,
    [sup.id, mat.id],
  );
  try {
    const csv = await call('/api/admin/report.csv', { token: adminToken });
    expect(csv.status === 200, `csv status ${csv.status}`);
    expect(
      csv.text.includes('"\'=HYPERLINK(""http://evil.test"",""Click"")"'),
      'CSV formula prefix was not neutralized',
    );
  } finally {
    await db.query('DELETE FROM materials WHERE id = $1', [mat.id]);
  }
});

await check('geo haversineKm handles zero coordinates accurately', async () => {
  const { haversineKm } = await import('../src/lib/geo.js');
  const d = haversineKm({ lat: 0, lng: 0 }, { lat: 0, lng: 1 });
  expect(typeof d === 'number' && d > 110 && d < 112, `unexpected distance ${d}`);
});

console.log(`\n${pass} passed, ${fail} failed`);
if (fail) {
  console.log(failures.map((f) => ` - ${f}`).join('\n'));
}
return { pass, fail, failures };
}

const isMain =
  Boolean(process.argv[1]) && process.argv[1].replace(/\\/g, '/').endsWith('smoke.mjs');
if (isMain) {
  runSmoke()
    .then(({ fail }) => {
      if (fail) process.exit(1);
    })
    .catch((err) => {
      console.error(err);
      process.exit(1);
    });
}
