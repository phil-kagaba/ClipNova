/**
 * Seeds default plans (editable later in Admin → Plans) and an admin account.
 * Prices here are only initial values; they live in the database, not the code.
 */
import bcrypt from 'bcryptjs';
import { pool, one } from './pool.js';
import { migrate } from './migrate.js';

const plans = [
  {
    code: 'free', name: 'Free', price_cents: 0, sort_order: 0, monthly_minutes: 30, monthly_clips: 15, monthly_ai_credits: 30,
    max_export_resolution: 720, storage_mb: 2048, watermark: true, publishing_enabled: false, priority: 20,
    description: 'Try the full workflow.',
    features: ['30 source minutes / month', '720p exports', 'Watermarked clips', 'Animated captions'],
  },
  {
    code: 'starter', name: 'Starter', price_cents: 1500, sort_order: 1, monthly_minutes: 150, monthly_clips: 100, monthly_ai_credits: 200,
    max_export_resolution: 1080, storage_mb: 20480, watermark: false, publishing_enabled: false, priority: 10,
    description: 'For solo creators.',
    features: ['150 source minutes / month', '1080p exports', 'No watermark', 'Brand kit'],
  },
  {
    code: 'pro', name: 'Pro', price_cents: 2900, sort_order: 2, monthly_minutes: 600, monthly_clips: 400, monthly_ai_credits: 1000,
    max_export_resolution: 1080, storage_mb: 102400, watermark: false, publishing_enabled: true, priority: 5,
    description: 'For growing channels.',
    features: ['600 source minutes / month', 'Direct YouTube publishing & scheduling', 'Priority processing', 'Everything in Starter'],
  },
  {
    code: 'business', name: 'Business', price_cents: 9900, sort_order: 3, monthly_minutes: 3000, monthly_clips: 2000, monthly_ai_credits: 5000,
    max_export_resolution: 1080, storage_mb: 512000, watermark: false, publishing_enabled: true, priority: 1,
    description: 'For teams and agencies.',
    features: ['3,000 source minutes / month', 'Highest processing priority', '500 GB storage', 'Everything in Pro'],
  },
];

async function seed() {
  await migrate();
  for (const p of plans) {
    await pool.query(
      `INSERT INTO plans (code,name,description,price_cents,monthly_minutes,monthly_clips,monthly_ai_credits,
         max_export_resolution,storage_mb,watermark,publishing_enabled,priority,features,sort_order)
       VALUES ($1,$2,$3,$4,$5,$6,$7,$8,$9,$10,$11,$12,$13,$14)
       ON CONFLICT (code) DO NOTHING`,
      [p.code, p.name, p.description, p.price_cents, p.monthly_minutes, p.monthly_clips, p.monthly_ai_credits,
        p.max_export_resolution, p.storage_mb, p.watermark, p.publishing_enabled, p.priority, JSON.stringify(p.features), p.sort_order],
    );
  }
  console.log('plans seeded');

  const email = process.env.SEED_ADMIN_EMAIL;
  const password = process.env.SEED_ADMIN_PASSWORD;
  if (email && password) {
    const existing = await one('SELECT id FROM users WHERE email=$1', [email]);
    if (!existing) {
      const hash = await bcrypt.hash(password, 12);
      const u = await one(
        `INSERT INTO users (email,password_hash,name,role,email_verified) VALUES ($1,$2,'Admin','admin',true) RETURNING id`,
        [email, hash],
      );
      const business = await one(`SELECT id FROM plans WHERE code='business'`);
      await pool.query(`INSERT INTO subscriptions (user_id,plan_id,status,provider) VALUES ($1,$2,'active','manual')`, [u.id, business.id]);
      console.log(`admin created: ${email}`);
    } else {
      console.log('admin already exists');
    }
  }
  await pool.end();
}

seed().catch((e) => {
  console.error(e);
  process.exit(1);
});
