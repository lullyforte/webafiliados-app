const express = require('express');
const cors = require('cors');
const helmet = require('helmet');
const path = require('path');
const env = require('./config/env');
// Rotas dos módulos
const productRoutes    = require('./modules/products/productRoutes');
const aiRoutes         = require('./modules/ai/aiRoutes');
const videoRoutes      = require('./modules/video/videoRoutes');
const packagingRoutes  = require('./modules/packaging/packagingRoutes');
const pushRoutes       = require('./modules/push/pushRoutes');
const schedulerRoutes  = require('./modules/scheduler/schedulerRoutes');
const scheduleRoutes   = require('./modules/scheduler/scheduleRoutes');
const affiliateRoutes  = require('./modules/affiliates/affiliateRoutes');
const settingsRoutes   = require('./modules/settings/settingsRoutes');
const subAccountRoutes  = require('./modules/subaccounts/subAccountRoutes');
const inviteRoutes      = require('./modules/affiliates/inviteRoutes');
// Middleware
const { errorHandler } = require('./middleware/errorHandler');
const { requestLogger } = require('./middleware/logger');
const { rateLimiter }  = require('./middleware/rateLimit');
const { authenticate } = require('./middleware/auth');
const app = express();
// ── Segurança e parsing ──────────────────────────────────────────────────────
app.use(helmet());
app.use(cors({
 origin: [
  'https://app.webafiliados.shop',
  'https://webafiliados.shop',
  'https://lullyforte.github.io',
  'https://ephemeral-brigadeiros-d4aa4f.netlify.app',
  env.NODE_ENV === 'development' ? 'http://localhost:5173' : null,
].filter(Boolean),
  credentials: true,
}));
app.use(express.json({ limit: '50mb' }));
app.use(express.urlencoded({ extended: true }));
// ── Middlewares globais ──────────────────────────────────────────────────────
app.use(requestLogger);
app.use(rateLimiter);
// ── Health check (sem autenticação) ─────────────────────────────────────────
app.get('/health', (req, res) => {
  res.json({
    status: 'ok',
    service: 'Shopee Affiliate API',
    domain: 'https://webafiliados.shop',
    timestamp: new Date().toISOString(),
    version: '1.0.0',
  });
});
// ── Arquivos estáticos (uploads) ─────────────────────────────────────────────
app.use('/uploads', express.static(path.join(__dirname, '..', 'uploads')));
// ── Rotas públicas ───────────────────────────────────────────────────────────
app.use('/api/affiliates', affiliateRoutes);
app.use('/api/invites',    inviteRoutes);
// ── Rotas protegidas ─────────────────────────────────────────────────────────
app.use('/api/products',   authenticate, productRoutes);
app.use('/api/ai',         authenticate, aiRoutes);
app.use('/api/video',      authenticate, videoRoutes);
app.use('/api/packaging',  authenticate, packagingRoutes);
app.use('/api/settings',   authenticate, settingsRoutes);
app.use('/api/subaccounts', authenticate, subAccountRoutes);
app.use('/api/schedule',   authenticate, scheduleRoutes);
app.get('/api/push/vapid-key', (req, res) => res.json({ publicKey: process.env.VAPID_PUBLIC_KEY }));
app.use('/api/push',       authenticate, pushRoutes);
// ── 404 ──────────────────────────────────────────────────────────────────────
app.use((req, res) => {
  res.status(404).json({ error: 'Rota não encontrada' });
});
// ── Error handler global ─────────────────────────────────────────────────────
app.use(errorHandler);
module.exports = app;
