/**
 * Controlled initial-admin bootstrap:  INITIAL_ADMIN_EMAIL=... npm run seed:admin
 * Creates the first admin ONLY if no admin exists. Admin binds their Google account on first login.
 */
require('dotenv').config();
const mongoose = require('mongoose');
const User = require('../models/User');
const AuditLog = require('../models/AuditLog');

(async () => {
  const { MONGODB_URI, INITIAL_ADMIN_EMAIL, INITIAL_ADMIN_NAME, ALLOWED_EMAIL_DOMAIN = 'navgurukul.org' } = process.env;
  if (!MONGODB_URI || !INITIAL_ADMIN_EMAIL) throw new Error('MONGODB_URI and INITIAL_ADMIN_EMAIL are required');
  const email = INITIAL_ADMIN_EMAIL.trim().toLowerCase();
  if (email.split('@')[1] !== ALLOWED_EMAIL_DOMAIN.toLowerCase()) throw new Error(`Email must be @${ALLOWED_EMAIL_DOMAIN}`);
  await mongoose.connect(MONGODB_URI);
  if (await User.exists({ role: 'admin' })) { console.log('An admin already exists - nothing to do.'); return; }
  if (await User.exists({ email })) throw new Error('A non-admin user with this email exists. Resolve manually.');
  const u = await User.create({ name: INITIAL_ADMIN_NAME || 'Platform Admin', email, role: 'admin', status: 'active' });
  await AuditLog.create({ performedBy: u._id, action: 'ADMIN_BOOTSTRAPPED', entityType: 'User', entityId: u._id, newValue: { email } });
  console.log(`Admin created: ${email}. Sign in with Google to activate the account.`);
})().catch((e) => { console.error(e.message); process.exitCode = 1; }).finally(() => mongoose.disconnect());
