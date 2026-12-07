/**
 * Seeds BuildPrice with a deterministic, realistic dataset.
 *
 *   npm run seed            # seed only if the database is empty
 *   npm run seed -- --force # wipe and reseed
 */
import { db } from './index.js';
import { config } from '../config.js';
import { hashPassword } from '../lib/password.js';
import {
  CITIES,
  MATERIALS,
  CATEGORY_MIX,
  SUPPLIER_NAMES,
  CONTRACTOR_NAMES,
  SEED_ACCOUNTS,
} from './data.js';

const PINS = {
  Bengaluru: 560001,
  Mumbai: 400001,
  Delhi: 110001,
  Noida: 201301,
  Gurugram: 122001,
  Pune: 411001,
  Hyderabad: 500001,
  Chennai: 600001,
  Ahmedabad: 380001,
  Jaipur: 302001,
  Kolkata: 700001,
  Lucknow: 226001,
};

// Deterministic PRNG so every seed run produces the same prices.
function mulberry32(seed) {
  let a = seed >>> 0;
  return () => {
    a = (a + 0x6d2b79f5) >>> 0;
    let t = a;
    t = Math.imul(t ^ (t >>> 15), t | 1);
    t ^= t + Math.imul(t ^ (t >>> 7), t | 61);
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  };
}

const rand = mulberry32(20260211);
const pick = (arr) => arr[Math.floor(rand() * arr.length)];
const between = (min, max) => min + rand() * (max - min);
const intBetween = (min, max) => Math.floor(between(min, max + 1));
const roundTo = (value, step) => Math.round(value / step) * step;
const slugify = (s) =>
  s
    .toLowerCase()
    .replace(/[^a-z0-9]+/g, '-')
    .replace(/^-|-$/g, '');

const daysAgo = (n) => new Date(Date.now() - n * 24 * 60 * 60 * 1000);
const hoursAgo = (n) => new Date(Date.now() - n * 60 * 60 * 1000);

/** Portable multi-row insert (works identically on node-postgres and PGlite). */
async function insertMany(table, columns, rows, chunkSize = 250) {
  const colList = columns.join(', ');
  const inserted = [];
  for (let start = 0; start < rows.length; start += chunkSize) {
    const chunk = rows.slice(start, start + chunkSize);
    const params = [];
    const tuples = chunk.map((row, rowIdx) => {
      const placeholders = columns.map((_, colIdx) => `$${rowIdx * columns.length + colIdx + 1}`);
      params.push(...row);
      return `(${placeholders.join(', ')})`;
    });
    const res = await db.query(`INSERT INTO ${table} (${colList}) VALUES ${tuples.join(', ')} RETURNING *`, params);
    inserted.push(...res.rows);
  }
  return inserted;
}

function phone() {
  const start = pick(['6', '7', '8', '9']);
  let rest = '';
  for (let i = 0; i < 9; i += 1) rest += intBetween(0, 9);
  return `+91 ${start}${rest.slice(0, 4)} ${rest.slice(4)}`;
}

function gstin(stateCode) {
  const letters = 'ABCDEFGHIJKLMNOPQRSTUVWXYZ';
  let pan = '';
  for (let i = 0; i < 5; i += 1) pan += letters[intBetween(0, 25)];
  for (let i = 0; i < 4; i += 1) pan += intBetween(0, 9);
  pan += letters[intBetween(0, 25)];
  return `${stateCode}${pan}1Z${intBetween(1, 9)}`;
}

const DESCRIPTIONS = [
  'Authorised dealer for leading cement and steel brands with same-day delivery across the city.',
  'Family-run building material store since 2004. Bulk rates for contractors and builders.',
  'Stockist of TMT bars, cement, blocks and aggregates. Loading support available at yard.',
  'Trusted supplier for residential projects with verified weighbridge slips on every load.',
  'Direct-from-quarry aggregates and manufactured sand. Tipper fleet of 6 to 20 tonnes.',
  'Complete construction material store with plumbing, tiles and waterproofing under one roof.',
  'Bulk cement and RMC supplier for high-rise and infrastructure projects.',
  'Retail and wholesale counter with transparent per-unit pricing and GST invoicing.',
];

const OTHER_SUPPLIER_NAMES = ['Ramesh Shetty', 'Naveen Verma', 'Sanjay Patel', 'Rakesh Naidu', 'Kiran Joshi', 'Mohan Pillai'];

export async function seed({ force = false } = {}) {
  if (config.isProd) {
    throw new Error(
      'Demo seeding is disabled in production. Use scripts/bootstrap-admin.mjs and create real accounts through registration.',
    );
  }
  if (!config.seedPassword) {
    throw new Error(
      'SEED_PASSWORD is required for development demo seeding. Set it in server/.env (never commit it).',
    );
  }
  if (
    config.seedPassword.length < 8 ||
    !/[A-Za-z]/.test(config.seedPassword) ||
    !/[0-9]/.test(config.seedPassword)
  ) {
    throw new Error('SEED_PASSWORD must be at least 8 characters and include a letter and a number.');
  }

  await db.migrate();
  const existing = await db.scalar('SELECT count(*)::int AS c FROM users');

  if (existing > 0 && !force) {
    console.log(`[seed] database already has ${existing} users — skipping (use --force to reseed)`);
    return { skipped: true };
  }

  if (force) {
    console.log('[seed] wiping existing data…');
    await db.exec(`
      TRUNCATE TABLE comparisons, inquiries, bookmarks, price_history, listings,
        materials, suppliers, users RESTART IDENTITY CASCADE;
    `);
  }

  console.log('[seed] hashing development demo password…');
  const demoHash = await hashPassword(config.seedPassword);

  // ---------------------------------------------------------------- users
  // Deliberately no administrator. Production administrators are created with
  // the explicit bootstrap script, which generates a one-time password.
  const userRows = [
    [SEED_ACCOUNTS.contractor.name, SEED_ACCOUNTS.contractor.email, demoHash, 'contractor', '+91 98861 44520', 'Bengaluru', 'RK Constructions'],
  ];

  CONTRACTOR_NAMES.slice(1).forEach((name, i) => {
    const city = CITIES[(i + 3) % CITIES.length];
    userRows.push([
      name,
      `${name.split(' ')[0].toLowerCase()}.${i + 1}@example.in`,
      demoHash,
      'contractor',
      phone(),
      city.city,
      `${name.split(' ')[0]} Builders`,
    ]);
  });

  const insertedUsers = await insertMany(
    'users',
    ['name', 'email', 'password_hash', 'role', 'phone', 'city', 'company_name'],
    userRows,
  );

  const contractorIds = insertedUsers.filter((u) => u.role === 'contractor').map((u) => u.id);
  const demoContractor = insertedUsers.find((u) => u.email === SEED_ACCOUNTS.contractor.email);

  // ------------------------------------------------------------- materials
  const materialRows = MATERIALS.map((m) => [
    m.name,
    slugify(m.name),
    m.category,
    m.brand,
    m.unit,
    m.unitNote,
    m.spec,
    m.desc,
    m.accent,
  ]);

  const insertedMaterials = await insertMany(
    'materials',
    ['name', 'slug', 'category', 'brand', 'unit', 'unit_note', 'specification', 'description', 'accent'],
    materialRows,
  );

  // ------------------------------------------------------------- suppliers
  console.log('[seed] creating suppliers and price catalogues…');
  const mixKeys = Object.keys(CATEGORY_MIX);
  const supplierDrafts = [];

  CITIES.forEach((city, cityIdx) => {
    for (let i = 0; i < 6; i += 1) {
      const nameIdx = (cityIdx * 6 + i) % SUPPLIER_NAMES.length;
      const companyName = SUPPLIER_NAMES[nameIdx];
      const mixKey = mixKeys[(cityIdx + i) % mixKeys.length];
      const categories =
        rand() < 0.35 ? CATEGORY_MIX['Full-line Building Materials'] : CATEGORY_MIX[mixKey];
      const rating = Number(between(3.7, 4.9).toFixed(1));
      const verified = rand() < 0.72;

      supplierDrafts.push({
        city,
        companyName,
        categories,
        mixKey,
        rating,
        reviewCount: intBetween(18, 420),
        verified,
        years: intBetween(3, 28),
        radius: pick([10, 15, 20, 25, 30, 40, 50]),
        description: pick(DESCRIPTIONS),
        locality: pick(city.localities),
        phone: phone(),
        email: `${slugify(companyName).slice(0, 22)}${cityIdx}@example.in`,
        website: rand() < 0.4 ? `https://${slugify(companyName).slice(0, 20)}.example.in` : null,
        gstin: gstin(city.code),
        pincode: String(PINS[city.city] + intBetween(1, 80)),
        factor: between(0.93, 1.08),
        updatedDaysAgo: rand() < 0.55 ? intBetween(0, 2) : intBetween(2, 11),
      });
    }
  });

  const supplierRows = supplierDrafts.map((s) => [
    s.companyName,
    s.description,
    `${intBetween(1, 240)}, ${s.locality}, ${s.city.city}`,
    s.city.city,
    s.city.state,
    s.pincode,
    s.phone,
    s.email,
    s.website,
    s.mixKey,
    s.gstin,
    Number((s.city.lat + between(-0.06, 0.06)).toFixed(4)),
    Number((s.city.lng + between(-0.06, 0.06)).toFixed(4)),
    // Seeded coordinates are the supplier's location of record, so they are
    // marked confirmed. A supplier can later update or clear them from the
    // studio; only confirmed coordinates appear in nearby search.
    true,
    s.rating,
    s.reviewCount,
    s.verified,
    s.verified ? daysAgo(intBetween(5, 400)) : null,
    s.years,
    s.radius,
  ]);

  const insertedSuppliers = await insertMany(
    'suppliers',
    [
      'company_name', 'description', 'address', 'city', 'state', 'pincode', 'phone', 'email',
      'website', 'category', 'gstin', 'lat', 'lng', 'coords_verified', 'rating', 'review_count',
      'verified', 'verified_at', 'years_in_business', 'delivery_radius_km',
    ],
    supplierRows,
  );

  // Link the demo supplier login to the first Bengaluru supplier.
  const demoSupplierRow = insertedSuppliers.find((s) => s.city === 'Bengaluru');

  const demoSupplierUser = (
    await db.query(
      `INSERT INTO users (name, email, password_hash, role, phone, city, company_name)
       VALUES ($1, $2, $3, 'supplier', $4, 'Bengaluru', $5) RETURNING id`,
      [
        SEED_ACCOUNTS.supplier.name,
        SEED_ACCOUNTS.supplier.email,
        demoHash,
        supplierDrafts[0].phone,
        demoSupplierRow.company_name,
      ],
    )
  ).rows[0];

  await db.query('UPDATE suppliers SET user_id = $1 WHERE id = $2', [
    demoSupplierUser.id,
    demoSupplierRow.id,
  ]);
  demoSupplierRow.user_id = demoSupplierUser.id;

  // A handful of extra supplier logins so the admin panel has real accounts.
  for (let i = 1; i < 7; i += 1) {
    const supplier = insertedSuppliers[i * 9];
    if (!supplier) break;
    const user = (
      await db.query(
        `INSERT INTO users (name, email, password_hash, role, phone, city, company_name)
         VALUES ($1, $2, $3, 'supplier', $4, $5, $6) RETURNING id`,
        [OTHER_SUPPLIER_NAMES[i - 1], `partner${i}@buildprice.in`, demoHash, phone(), supplier.city, supplier.company_name],
      )
    ).rows[0];
    await db.query('UPDATE suppliers SET user_id = $1 WHERE id = $2', [user.id, supplier.id]);
    supplier.user_id = user.id;
  }

  // -------------------------------------------------------------- listings
  const materialDefByName = new Map(MATERIALS.map((m) => [m.name, m]));
  const listingDrafts = [];

  insertedSuppliers.forEach((supplier, idx) => {
    const draft = supplierDrafts[idx];
    const pool = insertedMaterials.filter((m) => draft.categories.includes(m.category));
    const catalogue = pool.filter(() => rand() < 0.82);
    const chosen = catalogue.length >= 4 ? catalogue : pool.slice(0, 6);

    chosen.forEach((material) => {
      const def = materialDefByName.get(material.name);
      const noise = between(-0.035, 0.04);
      const raw = def.basePrice * draft.city.mult * draft.factor * (1 + noise);
      const price = Math.max(def.round, roundTo(raw, def.round));
      const stockRoll = rand();
      const stock = stockRoll < 0.06 ? 'out_of_stock' : stockRoll < 0.17 ? 'low_stock' : 'in_stock';
      const minOrder =
        def.unit === 'piece' ? pick([100, 500, 1000])
          : def.unit === 'ton' ? pick([1, 2, 5])
          : def.unit === 'bag' ? pick([10, 20, 50])
          : 1;

      listingDrafts.push({
        supplierId: supplier.id,
        materialId: material.id,
        price,
        stock,
        minOrder,
        delivery: rand() < 0.85,
        notes: rand() < 0.3
          ? pick(['Loading charges extra', 'GST invoice provided', 'Free delivery above ₹50,000', 'Rate valid for 2 days'])
          : null,
        updatedAt: hoursAgo(draft.updatedDaysAgo * 24 + between(0, 20)).toISOString(),
        def,
      });
    });
  });

  const listingRows = listingDrafts.map((l) => [
    l.supplierId,
    l.materialId,
    l.price,
    l.stock,
    l.minOrder,
    l.delivery,
    l.notes,
    l.updatedAt,
  ]);

  const insertedListings = [];
  for (let i = 0; i < listingRows.length; i += 250) {
    const chunk = listingRows.slice(i, i + 250);
    const params = [];
    const tuples = chunk.map((row, r) => {
      const ph = row.map((_, c) => `$${r * row.length + c + 1}`);
      params.push(...row);
      return `(${ph.join(', ')})`;
    });
    const res = await db.query(
      `INSERT INTO listings (supplier_id, material_id, price, stock_status, min_order_qty, delivery_available, notes, updated_at)
       VALUES ${tuples.join(', ')} RETURNING id, supplier_id, material_id, price, updated_at`,
      params,
    );
    insertedListings.push(...res.rows);
  }

  const draftKey = new Map(listingDrafts.map((l) => [`${l.supplierId}:${l.materialId}`, l]));

  // --------------------------------------------------------- price history
  console.log('[seed] writing 70-day price history…');
  const historyRows = [];
  insertedListings.forEach((listing) => {
    const draft = draftKey.get(`${listing.supplier_id}:${listing.material_id}`);
    const vol = draft.def.vol;
    const current = Number(listing.price);
    const series = new Array(10);
    series[9] = current;

    for (let i = 8; i >= 0; i -= 1) {
      const step = between(-vol * 0.9, vol * 1.05);
      const season = Math.sin((i + 2) / 3.1) * vol * 0.35;
      series[i] = series[i + 1] / (1 + step + season * 0.4);
    }

    series.forEach((value, i) => {
      historyRows.push([
        listing.id,
        Math.max(draft.def.round, roundTo(value, draft.def.round)),
        new Date(new Date(listing.updated_at).getTime() - (9 - i) * 7 * 24 * 60 * 60 * 1000).toISOString(),
      ]);
    });
  });

  await insertMany('price_history', ['listing_id', 'price', 'recorded_at'], historyRows, 400);

  // ------------------------------------------------------------ inquiries
  const inquiryMessages = [
    'Need 400 bags of OPC 53 for a slab pour next week. What is your best rate for full-truck delivery?',
    'Do you have stock of 12 mm TMT bars? Please share the rate per tonne including GST.',
    'Looking for 3 brass of M-Sand delivered to Whitefield on Saturday. Is that possible?',
    'Please quote for 2,500 AAC blocks with delivery to our site in Peenya.',
    'We need M25 RMC for 140 cubic metres over three days. Can you confirm batching capacity?',
    'What is the minimum order for river sand, and do you provide weighbridge slips?',
    'Interested in bulk pricing for first-class bricks — around 20,000 pieces.',
    'Do you supply 20 mm aggregate in 10-tonne tippers? Need a quote for 18 loads.',
    'Requesting a rate card for your full catalogue for an ongoing project.',
    'Need waterproofing compound for a 1,800 sq ft terrace. What quantity do you recommend?',
  ];

  const inquiryRows = [];
  for (let i = 0; i < 18; i += 1) {
    const supplier = pick(insertedSuppliers);
    const contractor = contractorIds[i % contractorIds.length];
    const material = pick(insertedMaterials);
    const status = i % 4 === 0 ? 'responded' : i % 9 === 0 ? 'closed' : 'open';
    const createdAt = daysAgo(intBetween(0, 26));
    inquiryRows.push([
      material.id,
      supplier.id,
      contractor,
      intBetween(1, 60) * 10,
      inquiryMessages[i % inquiryMessages.length],
      phone(),
      status,
      status === 'open' ? null : 'Thanks for reaching out. We have stock available and can deliver within 48 hours. Sharing our best rate on call.',
      status === 'open' ? null : new Date(createdAt.getTime() + intBetween(2, 40) * 3600 * 1000).toISOString(),
      createdAt.toISOString(),
    ]);
  }

  inquiryRows.push([
    insertedMaterials[0].id,
    demoSupplierRow.id,
    demoContractor.id,
    200,
    'Need 200 bags of UltraTech OPC 53 for a G+3 project in Jayanagar. Please share your best delivered price.',
    '+91 98861 44520',
    'responded',
    'We can do ₹438 per bag delivered with GST invoice. Delivery within 24 hours of confirmation.',
    hoursAgo(30).toISOString(),
    hoursAgo(52).toISOString(),
  ]);

  await insertMany(
    'inquiries',
    ['material_id', 'supplier_id', 'user_id', 'quantity', 'message', 'contact_phone', 'status', 'response', 'responded_at', 'created_at'],
    inquiryRows,
  );

  // ------------------------------------------------------------ bookmarks
  const bengaluruSuppliers = insertedSuppliers.filter((s) => s.city === 'Bengaluru').slice(0, 4);
  for (const supplier of bengaluruSuppliers) {
    await db.query('INSERT INTO bookmarks (user_id, supplier_id) VALUES ($1, $2) ON CONFLICT DO NOTHING', [
      demoContractor.id,
      supplier.id,
    ]);
  }

  // ---------------------------------------------------------- comparisons
  const comparisonRows = [];
  for (let i = 0; i < 620; i += 1) {
    const material = pick(insertedMaterials);
    const city = pick(CITIES).city;
    const user = rand() < 0.7 ? pick(contractorIds) : null;
    const when = new Date(Date.now() - Math.pow(rand(), 1.7) * 45 * 24 * 3600 * 1000);
    comparisonRows.push([user, material.id, city, when.toISOString()]);
  }
  await insertMany('comparisons', ['user_id', 'material_id', 'city', 'created_at'], comparisonRows, 400);

  const counts = await db.one(`
    SELECT
      (SELECT count(*)::int FROM users) AS users,
      (SELECT count(*)::int FROM suppliers) AS suppliers,
      (SELECT count(*)::int FROM materials) AS materials,
      (SELECT count(*)::int FROM listings) AS listings,
      (SELECT count(*)::int FROM price_history) AS history
  `);

  console.log('[seed] done:', counts);
  return { skipped: false, counts };
}

const isMain = process.argv[1] && process.argv[1].replace(/\\/g, '/').endsWith('seed.js');
if (isMain) {
  const force = process.argv.includes('--force');
  seed({ force })
    .then(() => db.close())
    .then(() => process.exit(0))
    .catch((err) => {
      console.error('[seed] failed:', err);
      process.exit(1);
    });
}
