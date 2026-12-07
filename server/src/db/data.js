/**
 * Seed dataset for BuildPrice.
 *
 * Prices are realistic Indian dealer-level rates for 2026 (GST-inclusive,
 * ex-yard) and vary by city, supplier scale and material volatility. Every
 * seeded number is deterministic so demos and screenshots stay stable.
 */

export const CITIES = [
  { city: 'Bengaluru', state: 'Karnataka', code: '29', lat: 12.9716, lng: 77.5946, mult: 1.0, localities: ['Whitefield', 'Peenya', 'Hebbal', 'Jayanagar', 'Yelahanka'] },
  { city: 'Mumbai', state: 'Maharashtra', code: '27', lat: 19.076, lng: 72.8777, mult: 1.14, localities: ['Andheri East', 'Bhandup', 'Chembur', 'Malad West', 'Thane'] },
  { city: 'Delhi', state: 'Delhi', code: '07', lat: 28.6139, lng: 77.209, mult: 1.06, localities: ['Okhla', 'Karol Bagh', 'Dwarka', 'Rohini', 'Shahdara'] },
  { city: 'Noida', state: 'Uttar Pradesh', code: '09', lat: 28.5355, lng: 77.391, mult: 1.04, localities: ['Sector 63', 'Sector 18', 'Greater Noida West', 'Sector 82'] },
  { city: 'Gurugram', state: 'Haryana', code: '06', lat: 28.4595, lng: 77.0266, mult: 1.08, localities: ['Manesar', 'Sohna Road', 'Sector 44', 'Pataudi Road'] },
  { city: 'Pune', state: 'Maharashtra', code: '27', lat: 18.5204, lng: 73.8567, mult: 0.99, localities: ['Hinjewadi', 'Wagholi', 'Hadapsar', 'Chakan', 'Kothrud'] },
  { city: 'Hyderabad', state: 'Telangana', code: '36', lat: 17.385, lng: 78.4867, mult: 0.97, localities: ['Gachibowli', 'Patancheru', 'Medchal', 'LB Nagar', 'Miyapur'] },
  { city: 'Chennai', state: 'Tamil Nadu', code: '33', lat: 13.0827, lng: 80.2707, mult: 1.02, localities: ['Ambattur', 'Porur', 'Perambur', 'OMR', 'Pallikaranai'] },
  { city: 'Ahmedabad', state: 'Gujarat', code: '24', lat: 23.0225, lng: 72.5714, mult: 0.94, localities: ['Narol', 'Kathwada', 'Sanand', 'Vatva', 'Bopal'] },
  { city: 'Jaipur', state: 'Rajasthan', code: '08', lat: 26.9124, lng: 75.7873, mult: 0.92, localities: ['Sitapura', 'Vishwakarma Industrial Area', 'Mansarovar', 'Jagatpura'] },
  { city: 'Kolkata', state: 'West Bengal', code: '19', lat: 22.5726, lng: 88.3639, mult: 0.98, localities: ['Howrah', 'Salt Lake', 'Behala', 'Dum Dum', 'Rajarhat'] },
  { city: 'Lucknow', state: 'Uttar Pradesh', code: '09', lat: 26.8467, lng: 80.9462, mult: 0.93, localities: ['Amausi', 'Gomti Nagar', 'Chinhat', 'Alambagh'] },
];

/**
 * basePrice = typical Bengaluru trade price. `round` is the granularity dealers
 * quote at (cement per rupee, steel per ₹50/tonne, bricks per 25 paise).
 */
export const MATERIALS = [
  { name: 'UltraTech OPC 53 Grade Cement', brand: 'UltraTech', category: 'Cement', unit: 'bag', unitNote: '50 kg bag', basePrice: 445, vol: 0.022, round: 1, accent: 'cement', spec: 'IS 12269 · OPC 53 Grade', desc: 'High early-strength ordinary Portland cement for RCC slabs, columns and structural work.' },
  { name: 'ACC PPC Cement', brand: 'ACC', category: 'Cement', unit: 'bag', unitNote: '50 kg bag', basePrice: 418, vol: 0.02, round: 1, accent: 'cement', spec: 'IS 1489 · PPC', desc: 'Portland pozzolana cement with better workability and sulphate resistance for masonry and plaster.' },
  { name: 'Ambuja OPC 43 Grade Cement', brand: 'Ambuja', category: 'Cement', unit: 'bag', unitNote: '50 kg bag', basePrice: 402, vol: 0.02, round: 1, accent: 'cement', spec: 'IS 8112 · OPC 43 Grade', desc: 'General-purpose cement suited to plastering, brickwork and non-structural concreting.' },
  { name: 'Dalmia PPC Cement', brand: 'Dalmia', category: 'Cement', unit: 'bag', unitNote: '50 kg bag', basePrice: 392, vol: 0.021, round: 1, accent: 'cement', spec: 'IS 1489 · PPC', desc: 'Value-priced PPC with consistent setting time, popular for residential projects.' },
  { name: 'Birla White White Cement', brand: 'Birla White', category: 'Cement', unit: 'bag', unitNote: '40 kg bag', basePrice: 1185, vol: 0.015, round: 5, accent: 'cement', spec: 'IS 8042', desc: 'White Portland cement for decorative finishes, tile joints and architectural surfaces.' },

  { name: 'Tata Tiscon TMT Fe500D 8 mm', brand: 'Tata Tiscon', category: 'Steel & TMT', unit: 'ton', unitNote: 'per tonne', basePrice: 64500, vol: 0.035, round: 50, accent: 'steel', spec: 'IS 1786 · Fe500D', desc: 'Earthquake-resistant TMT rebar with high ductility for slabs, beams and footings.' },
  { name: 'JSW NeoSteel TMT Fe550D 12 mm', brand: 'JSW', category: 'Steel & TMT', unit: 'ton', unitNote: 'per tonne', basePrice: 61800, vol: 0.034, round: 50, accent: 'steel', spec: 'IS 1786 · Fe550D', desc: 'High-strength rebars that reduce steel consumption in heavily loaded members.' },
  { name: 'Kamdhenu TMT Fe500 16 mm', brand: 'Kamdhenu', category: 'Steel & TMT', unit: 'ton', unitNote: 'per tonne', basePrice: 58200, vol: 0.033, round: 50, accent: 'steel', spec: 'IS 1786 · Fe500', desc: 'Corrosion-resistant TMT bars for columns, beams and general RCC construction.' },
  { name: 'SAIL TMT Fe500D 25 mm', brand: 'SAIL', category: 'Steel & TMT', unit: 'ton', unitNote: 'per tonne', basePrice: 60400, vol: 0.032, round: 50, accent: 'steel', spec: 'IS 1786 · Fe500D', desc: 'Primary-producer TMT bars with certified chemistry, used in high-rise foundations.' },
  { name: 'MS Binding Wire 18 Gauge', brand: null, category: 'Steel & TMT', unit: 'kg', unitNote: 'per kg coil', basePrice: 78, vol: 0.03, round: 0.5, accent: 'steel', spec: '18 Gauge · annealed', desc: 'Soft annealed wire for tying reinforcement cages and mesh.' },
  { name: 'MS Square Pipe 1 inch', brand: null, category: 'Steel & TMT', unit: 'kg', unitNote: 'per kg', basePrice: 71, vol: 0.028, round: 0.5, accent: 'steel', spec: '25 mm · 2 mm wall', desc: 'Square hollow section for railings, trusses and temporary supports.' },

  { name: 'Red Clay Bricks (First Class)', brand: null, category: 'Bricks & Blocks', unit: 'piece', unitNote: 'per brick', basePrice: 9.5, vol: 0.025, round: 0.25, accent: 'brick', spec: 'Class 1 · 9x4x3 in', desc: 'Kiln-burnt first-class bricks with high compressive strength for load-bearing walls.' },
  { name: 'Fly Ash Bricks', brand: null, category: 'Bricks & Blocks', unit: 'piece', unitNote: 'per brick', basePrice: 7.1, vol: 0.02, round: 0.25, accent: 'brick', spec: '230x110x75 mm', desc: 'Eco-friendly fly ash bricks with uniform shape, lower water absorption and cheaper plastering.' },
  { name: 'AAC Block 600x200x100 mm', brand: null, category: 'Bricks & Blocks', unit: 'piece', unitNote: 'per block', basePrice: 61, vol: 0.018, round: 1, accent: 'brick', spec: 'AAC · 4 inch', desc: 'Autoclaved aerated concrete blocks for lightweight partition walls and faster build cycles.' },
  { name: 'AAC Block 600x200x200 mm', brand: null, category: 'Bricks & Blocks', unit: 'piece', unitNote: 'per block', basePrice: 96, vol: 0.018, round: 1, accent: 'brick', spec: 'AAC · 8 inch', desc: 'Thicker AAC blocks for external walls with thermal insulation benefits.' },
  { name: 'Hollow Concrete Block 8 inch', brand: null, category: 'Bricks & Blocks', unit: 'piece', unitNote: 'per block', basePrice: 45, vol: 0.02, round: 1, accent: 'brick', spec: '400x200x200 mm', desc: 'Cement concrete hollow blocks for boundary walls and utility structures.' },

  { name: 'M-Sand (Manufactured Sand)', brand: null, category: 'Sand & Aggregates', unit: 'brass', unitNote: 'per brass (100 cft)', basePrice: 5200, vol: 0.03, round: 25, accent: 'sand', spec: 'IS 383 Zone II', desc: 'Washed manufactured sand with controlled silt content, the default fine aggregate on RMC sites.' },
  { name: 'River Sand (Fine Grade)', brand: null, category: 'Sand & Aggregates', unit: 'brass', unitNote: 'per brass (100 cft)', basePrice: 7900, vol: 0.045, round: 50, accent: 'sand', spec: 'Zone II · screened', desc: 'Screened natural river sand for plastering and premium concrete finishes.' },
  { name: '20 mm Coarse Aggregate', brand: null, category: 'Sand & Aggregates', unit: 'ton', unitNote: 'per tonne', basePrice: 1140, vol: 0.03, round: 5, accent: 'sand', spec: 'IS 383 · 20 mm', desc: 'Crushed granite aggregate for RCC, columns and slab concrete.' },
  { name: '40 mm Coarse Aggregate', brand: null, category: 'Sand & Aggregates', unit: 'ton', unitNote: 'per tonne', basePrice: 960, vol: 0.028, round: 5, accent: 'sand', spec: 'IS 383 · 40 mm', desc: 'Coarse aggregate for mass concreting, foundations and soling work.' },
  { name: 'Quarry Dust', brand: null, category: 'Sand & Aggregates', unit: 'ton', unitNote: 'per tonne', basePrice: 700, vol: 0.03, round: 5, accent: 'sand', spec: 'Crusher dust', desc: 'Crusher dust used as a filler, for paver bedding and block manufacturing.' },

  { name: 'Ready Mix Concrete M20', brand: null, category: 'Ready-Mix Concrete', unit: 'cum', unitNote: 'per cubic metre', basePrice: 5050, vol: 0.02, round: 10, accent: 'concrete', spec: 'IS 456 · M20', desc: 'Plant-batched M20 RMC delivered by transit mixer, ideal for slabs and footings.' },
  { name: 'Ready Mix Concrete M25', brand: null, category: 'Ready-Mix Concrete', unit: 'cum', unitNote: 'per cubic metre', basePrice: 5620, vol: 0.02, round: 10, accent: 'concrete', spec: 'IS 456 · M25', desc: 'The workhorse grade for RCC frames, delivered with a slump test report.' },
  { name: 'Ready Mix Concrete M30', brand: null, category: 'Ready-Mix Concrete', unit: 'cum', unitNote: 'per cubic metre', basePrice: 6080, vol: 0.022, round: 10, accent: 'concrete', spec: 'IS 456 · M30', desc: 'Higher-grade RMC for high-rise columns, shear walls and prestressed elements.' },

  { name: 'PVC Pipe 4 inch (6 m)', brand: null, category: 'Plumbing', unit: 'piece', unitNote: 'per 6 m length', basePrice: 425, vol: 0.02, round: 5, accent: 'pipe', spec: 'IS 13592 · SWR', desc: 'Rigid PVC soil and waste pipe for drainage lines and rainwater downpipes.' },
  { name: 'CPVC Pipe 1 inch (3 m)', brand: null, category: 'Plumbing', unit: 'piece', unitNote: 'per 3 m length', basePrice: 310, vol: 0.02, round: 5, accent: 'pipe', spec: 'SDR 11 · hot water', desc: 'CPVC plumbing pipe rated for hot and cold potable water lines.' },

  { name: 'Vitrified Tiles 600x600 mm', brand: null, category: 'Tiles & Finishes', unit: 'sqft', unitNote: 'per sq ft', basePrice: 57, vol: 0.025, round: 1, accent: 'tile', spec: 'GVT · gloss', desc: 'Glazed vitrified floor tiles with low water absorption and a polished finish.' },
  { name: 'Interior Emulsion Paint 20 L', brand: null, category: 'Tiles & Finishes', unit: 'bucket', unitNote: '20 L bucket', basePrice: 5150, vol: 0.02, round: 10, accent: 'paint', spec: 'Acrylic emulsion', desc: 'Low-VOC interior emulsion covering roughly 1,800 sq ft in two coats.' },
  { name: 'Wall Putty 40 kg', brand: null, category: 'Tiles & Finishes', unit: 'bag', unitNote: '40 kg bag', basePrice: 980, vol: 0.018, round: 5, accent: 'paint', spec: 'White cement based', desc: 'White cement putty for smooth wall preparation before priming and painting.' },

  { name: 'Waterproofing Liquid 20 L', brand: null, category: 'Chemicals', unit: 'bucket', unitNote: '20 L bucket', basePrice: 2890, vol: 0.02, round: 10, accent: 'paint', spec: 'Integral · IS 2645', desc: 'Integral waterproofing compound for terrace slabs, bathrooms and water tanks.' },
  { name: 'Construction Adhesive 20 kg', brand: null, category: 'Chemicals', unit: 'bag', unitNote: '20 kg bag', basePrice: 640, vol: 0.02, round: 5, accent: 'paint', spec: 'Tile adhesive · C2TE', desc: 'Cement-based tile adhesive for large-format tiles on floors and walls.' },

  { name: 'Plywood 19 mm (8x4 ft)', brand: null, category: 'Wood & Plywood', unit: 'sheet', unitNote: 'per 8x4 ft sheet', basePrice: 2140, vol: 0.022, round: 10, accent: 'wood', spec: 'BWP · IS 710', desc: 'Boiling-waterproof plywood for kitchen cabinets, wardrobes and wet areas.' },
  { name: 'Shuttering Ply 12 mm (8x4 ft)', brand: null, category: 'Wood & Plywood', unit: 'sheet', unitNote: 'per 8x4 ft sheet', basePrice: 1180, vol: 0.02, round: 10, accent: 'wood', spec: 'Film-faced', desc: 'Reusable film-faced shuttering ply for repeated concrete formwork.' },
];

export const CATEGORY_MIX = {
  'Cement & Steel': ['Cement', 'Steel & TMT'],
  'Bricks & Aggregates': ['Bricks & Blocks', 'Sand & Aggregates'],
  'Sand, RMC & Aggregates': ['Sand & Aggregates', 'Ready-Mix Concrete'],
  'Full-line Building Materials': [
    'Cement',
    'Steel & TMT',
    'Bricks & Blocks',
    'Sand & Aggregates',
    'Ready-Mix Concrete',
  ],
  'Finishes & Plumbing': ['Plumbing', 'Tiles & Finishes', 'Chemicals', 'Wood & Plywood'],
};

export const SUPPLIER_NAMES = [
  'Sri Balaji Building Materials',
  'Ganesh Cement & Steel Depot',
  'Shivam Traders',
  'Sai Sand & Aggregates',
  'Metro Hardware & Sanitary',
  'Bharat Construction Supplies',
  'Krishna Brick Works',
  'Vishwa Infra Traders',
  'Prakash Cement Agency',
  'Anand Steel Corporation',
  'Royal Building Materials',
  'Sunrise Aggregates & RMC',
  'Umiya Trading Co.',
  'Jai Bhawani Hardware',
  'Mahalaxmi Traders',
  'Nirmaan Depot',
  'Prime Construction Mart',
  'Shakti Building Solutions',
  'Skyline Materials',
  'Ashoka Cement & Steel',
  'Vardhman Traders',
  'GreenEarth Blocks & Bricks',
  'Sangam Hardware',
  'Kaveri Sand Suppliers',
];

export const CONTRACTOR_NAMES = [
  'Ravi Kumar',
  'Meera Iyer',
  'Arjun Deshmukh',
  'Fatima Sheikh',
  'Vikram Chauhan',
  'Sneha Reddy',
  'Manish Gupta',
  'Priya Nair',
  'Imran Qureshi',
  'Deepak Patil',
];

// Development/test demo logins. Passwords are not stored here: `seed.js` uses
// the explicit, non-default SEED_PASSWORD value supplied by the operator. No
// administrator account is seeded — use scripts/bootstrap-admin.mjs instead.
export const SEED_ACCOUNTS = {
  contractor: { email: 'contractor@buildprice.in', name: 'Ravi Kumar' },
  supplier: { email: 'supplier@buildprice.in', name: 'Suresh Gowda' },
};
