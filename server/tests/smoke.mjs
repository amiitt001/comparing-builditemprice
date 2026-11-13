/**
 * End-to-end smoke test against a running API.
 *   node tests/smoke.mjs            (defaults to http://localhost:4000)
 *   BASE=http://host node tests/smoke.mjs
 */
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

async function call(pathname, { method = 'GET', body, token } = {}) {
  const res = await fetch(`${BASE}${pathname}`, {
    method,
    headers: {
      'content-type': 'application/json',
      ...(token ? { authorization: `Bearer ${token}` } : {}),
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
  return { status: res.status, body: json, text, headers: res.headers };
}

function expect(condition, message) {
  if (!condition) throw new Error(message);
}

console.log(`\nBuildPrice smoke test → ${BASE}\n`);

let token;
let contractorId;

await check('health endpoint reports a database', async () => {
  const r = await call('/api/health');
  expect(r.status === 200, `status ${r.status}`);
  expect(r.body.data.status === 'ok', 'not ok');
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
  token = r.body.data.token;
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
  const supToken = login.body.data.token;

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
  const adminToken = login.body.data.token;

  const overview = await call('/api/admin/overview', { token: adminToken });
  expect(overview.status === 200, `status ${overview.status}`);
  expect(overview.body.data.kpis.suppliers > 0, 'no supplier KPI');
  expect(overview.body.data.comparisonSeries.length === 14, 'expected 14 day series');

  const users = await call('/api/admin/users?role=supplier', { token: adminToken });
  expect(users.body.data.length > 0, 'no supplier users');

  const empty = await call('/api/admin/overview', { token });
  expect(empty.status === 403, `contractor got ${empty.status}`);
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
  expect(r.body.data.token, 'no token');
  expect(r.body.data.user.role === 'contractor', 'wrong role');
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
