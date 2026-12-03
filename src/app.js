const express = require('express');
const helmet = require('helmet');
const cors = require('cors');
const cookieParser = require('cookie-parser');
const morgan = require('morgan');
const env = require('./config/env');
const ApiError = require('./utils/ApiError');
const sanitize = require('./middleware/sanitize');
const { globalLimiter } = require('./middleware/rateLimit');
const { originGuard } = require('./middleware/auth');
const invalidateCache = require('./middleware/invalidateCache');
const { notFound, errorHandler } = require('./middleware/error');

const app = express();
app.set('trust proxy', 1);            // Render sits behind a proxy (correct client IPs, secure cookies)
app.disable('x-powered-by');

app.use(helmet());
app.use(cors({
  origin: (origin, cb) => (!origin || env.ALLOWED_ORIGINS.includes(origin.replace(/\/$/, '')) ? cb(null, true) : cb(new ApiError(403, 'CORS: origin not allowed'))),
  credentials: true,
  methods: ['GET', 'POST', 'PUT', 'PATCH', 'DELETE', 'OPTIONS'],
  allowedHeaders: ['Content-Type', 'Authorization'],
  maxAge: 600,
}));
app.use(morgan(env.isProd ? 'combined' : 'dev'));
app.use(express.json({ limit: '100kb' }));
app.use(express.urlencoded({ extended: false, limit: '100kb' }));
app.use(cookieParser());
app.use(sanitize);
app.use(globalLimiter);

app.get('/health', (req, res) => res.json({ status: 'ok', uptime: process.uptime() }));
app.use('/api', invalidateCache);
app.use('/api', originGuard, require('./routes'));

app.use(notFound);
app.use(errorHandler);
module.exports = app;
