import type { DbPool } from './pool.js';
import crypto from 'node:crypto';

// Each price_cents value includes a $50.00 (5000 cents) markup over base unit pricing.
const products = [
  [
    'High-Density Purple Coax & Patch Cable Harness',
    'Electrical & Cabling',
    'Pre-terminated purple multi-channel coaxial and control cable harness routed for high-density equipment racks.',
    '/products/industrial-item-01.jpeg',
    47000, // $420 base + $50 = $470.00
  ],
  [
    'Broadcast Rack Coaxial Patch Loom (Purple)',
    'Electrical & Cabling',
    'Color-coded high-density coaxial patch loom with labeled terminations for rack-mounted signal routing.',
    '/products/industrial-item-02.jpeg',
    59000, // $540 base + $50 = $590.00
  ],
  [
    'Spiral-Blade Downhole Drill String Stabilizers',
    'Drilling & Oilfield',
    'Heavy-duty machined steel spiral-blade stabilizers with tungsten-carbide wear pads and API threaded connections.',
    '/products/industrial-item-03.jpeg',
    325000, // $3,200 base + $50 = $3,250.00
  ],
  [
    'Custom Liquid-Cooled Open-Frame Workstation',
    'Industrial Computing',
    'Open-frame Thermaltake workstation with custom hardline liquid cooling, EKWB water blocks, and 1200W modular PSU.',
    '/products/industrial-item-04.jpeg',
    245000, // $2,400 base + $50 = $2,450.00
  ],
  [
    'Teal Multi-Bundle Coaxial Rack Harness',
    'Electrical & Cabling',
    'Bundled low-smoke halogen-free coaxial trunking harness neatly dressed for high-density rack installations.',
    '/products/industrial-item-05.jpeg',
    53000, // $480 base + $50 = $530.00
  ],
  [
    'Flanged Stainless Steel OS&Y Gate Valve',
    'Valves & Flow Control',
    'Heavy-duty bolted-bonnet flanged industrial gate valve for high-pressure process pipelines.',
    '/products/industrial-item-06.jpeg',
    150000, // $1,450 base + $50 = $1,500.00
  ],
  [
    'MAN V12 Industrial & Marine Diesel Engine',
    'Engines & Power',
    'New 12-cylinder V-configuration turbocharged industrial/marine diesel engine mounted on a heavy timber shipping skid.',
    '/products/industrial-item-07.jpeg',
    2855000, // $28,500 base + $50 = $28,550.00
  ],
  [
    '8" Class 600 WCB Flanged Gate Valve w/ Bypass',
    'Valves & Flow Control',
    'Crated 8-inch ANSI Class 600 cast carbon steel (WCB) gate valve complete with handwheel and external bypass assembly.',
    '/products/industrial-item-08.jpeg',
    290000, // $2,850 base + $50 = $2,900.00
  ],
  [
    'Bimetallic Twin-Screw Extruder Barrels',
    'Extrusion & Machining',
    'Precision-bored flanged twin-screw extruder barrel sections for polymer compounding and industrial extrusion lines.',
    '/products/industrial-item-09.jpeg',
    415000, // $4,100 base + $50 = $4,150.00
  ],
  [
    'Heavy-Duty Helical Gear Pinion Shafts',
    'Power Transmission',
    'Precision-ground alloy steel helical gear shafts with keyed drive ends for high-torque industrial gearboxes.',
    '/products/industrial-item-10.jpeg',
    200000, // $1,950 base + $50 = $2,000.00
  ],
  [
    '20" Class 300 WCB Large-Bore Gate Valve',
    'Valves & Flow Control',
    'Large-bore 20-inch ANSI Class 300 WCB flanged industrial gate valve for main pipeline isolation.',
    '/products/industrial-item-11.jpeg',
    585000, // $5,800 base + $50 = $5,850.00
  ],
] as const;

export async function seedMarketplace(pool: DbPool): Promise<void> {
  for (const [name, category, description, imageUrl, priceCents] of products) {
    const existing = await pool.query<{ id: string; price_cents: string | null }>(
      `SELECT id, price_cents FROM marketplace_products WHERE image_url = $1`,
      [imageUrl]
    );
    if (existing.rows.length === 0) {
      await pool.query(
        `INSERT INTO marketplace_products (id, name, category, description, image_url, price_cents, currency, status, active)
         VALUES ($1, $2, $3, $4, $5, $6, 'USD', 'AVAILABLE', TRUE)`,
        [crypto.randomUUID(), name, category, description, imageUrl, priceCents]
      );
    } else if (existing.rows[0].price_cents === null) {
      await pool.query(
        `UPDATE marketplace_products
         SET name = $2, category = $3, description = $4, price_cents = $5, updated_at = NOW()
         WHERE id = $1`,
        [existing.rows[0].id, name, category, description, priceCents]
      );
    }
  }
}
