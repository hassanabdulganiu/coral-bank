import crypto from 'node:crypto';
import { Router } from 'express';
import { z } from 'zod';
import type { DbPool } from '../db/pool.js';
import { AuthenticatedRequest, optionalAuth, requireAuth, requireRole } from '../middleware/auth.js';

const productSchema = z.object({
  name: z.string().trim().min(2).max(140),
  category: z.string().trim().min(2).max(80),
  description: z.string().trim().max(2000).default(''),
  imageUrl: z.string().trim().max(500).default(''),
  priceCents: z.number().int().positive().nullable().default(null),
  status: z.enum(['AVAILABLE', 'SOLD_OUT']).default('AVAILABLE'),
  active: z.boolean().default(true),
});
const orderSchema = z.object({
  customerName: z.string().trim().min(2).max(120),
  email: z.string().trim().email().max(180),
  phone: z.string().trim().min(5).max(40),
  notes: z.string().trim().max(1000).default(''),
  items: z.array(z.object({ productId: z.string().uuid(), quantity: z.number().int().min(1).max(100) })).min(1).max(30),
});

export function createMarketplaceRouter(pool: DbPool): Router {
  const router = Router();
  router.get('/products', async (_req, res) => {
    const result = await pool.query(`SELECT id,name,category,description,image_url,price_cents,currency,status,created_at FROM marketplace_products WHERE active = TRUE ORDER BY created_at DESC`);
    res.json({ products: result.rows });
  });

  router.post('/orders', optionalAuth, async (req: AuthenticatedRequest, res) => {
    const parsed = orderSchema.safeParse(req.body);
    if (!parsed.success) return res.status(400).json({ error: 'Please check your contact details and cart.' });
    const { customerName, email, phone, notes, items } = parsed.data;
    const ids = items.map((item) => item.productId);
    const placeholders = ids.map((_, index) => `$${index + 1}`).join(',');
    const found = await pool.query(`SELECT id,name,status,price_cents FROM marketplace_products WHERE id IN (${placeholders}) AND active = TRUE`, ids);
    if (found.rows.length !== new Set(ids).size) return res.status(400).json({ error: 'One or more products are no longer available.' });
    if (found.rows.some((p) => p.status !== 'AVAILABLE')) return res.status(409).json({ error: 'One or more products are sold out.' });
    const orderId = crypto.randomUUID();
    const lines = items.map((item) => {
      const p = found.rows.find((row) => row.id === item.productId)!;
      return { productId: p.id, name: p.name, quantity: item.quantity, unitPriceCents: p.price_cents == null ? null : Number(p.price_cents) };
    });
    await pool.query(`INSERT INTO marketplace_orders (id,user_id,customer_name,email,phone,notes,items,status) VALUES ($1,$2,$3,$4,$5,$6,$7::jsonb,'NEW')`, [orderId, req.user?.id ?? null, customerName, email, phone, notes, JSON.stringify(lines)]);
    res.status(201).json({ message: 'Your order request has been received. Our team will contact you to confirm availability and pricing.', orderId });
  });

  router.get('/admin/products', requireAuth, requireRole('ADMIN'), async (_req, res) => {
    const result = await pool.query(`SELECT * FROM marketplace_products ORDER BY created_at DESC`);
    res.json({ products: result.rows });
  });
  router.post('/admin/products', requireAuth, requireRole('ADMIN'), async (req, res) => {
    const parsed = productSchema.safeParse(req.body);
    if (!parsed.success) return res.status(400).json({ error: 'Invalid product details.' });
    const p = parsed.data;
    const result = await pool.query(`INSERT INTO marketplace_products (id,name,category,description,image_url,price_cents,currency,status,active) VALUES ($1,$2,$3,$4,$5,$6,'USD',$7,$8) RETURNING *`, [crypto.randomUUID(),p.name,p.category,p.description,p.imageUrl,p.priceCents,p.status,p.active]);
    res.status(201).json({ product: result.rows[0] });
  });
  router.put('/admin/products/:id', requireAuth, requireRole('ADMIN'), async (req, res) => {
    const parsed = productSchema.safeParse(req.body);
    if (!parsed.success) return res.status(400).json({ error: 'Invalid product details.' });
    const p = parsed.data;
    const result = await pool.query(`UPDATE marketplace_products SET name=$2,category=$3,description=$4,image_url=$5,price_cents=$6,status=$7,active=$8,updated_at=NOW() WHERE id=$1 RETURNING *`, [req.params.id,p.name,p.category,p.description,p.imageUrl,p.priceCents,p.status,p.active]);
    if (!result.rows[0]) return res.status(404).json({ error: 'Product not found.' });
    res.json({ product: result.rows[0] });
  });
  router.delete('/admin/products/:id', requireAuth, requireRole('ADMIN'), async (req, res) => {
    const result = await pool.query(`DELETE FROM marketplace_products WHERE id=$1 RETURNING id`, [req.params.id]);
    if (!result.rows[0]) return res.status(404).json({ error: 'Product not found.' });
    res.json({ message: 'Product deleted.' });
  });
  router.get('/admin/orders', requireAuth, requireRole('ADMIN'), async (_req, res) => {
    const result = await pool.query(`SELECT * FROM marketplace_orders ORDER BY created_at DESC LIMIT 250`);
    res.json({ orders: result.rows });
  });
  router.patch('/admin/orders/:id', requireAuth, requireRole('ADMIN'), async (req, res) => {
    const status = z.enum(['NEW','CONTACTED','COMPLETED','CANCELLED']).safeParse(req.body.status);
    if (!status.success) return res.status(400).json({ error: 'Invalid order status.' });
    const result = await pool.query(`UPDATE marketplace_orders SET status=$2,updated_at=NOW() WHERE id=$1 RETURNING *`, [req.params.id,status.data]);
    if (!result.rows[0]) return res.status(404).json({ error: 'Order not found.' });
    res.json({ order: result.rows[0] });
  });
  return router;
}
