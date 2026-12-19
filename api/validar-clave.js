/**
 * Vercel Serverless Function: /api/validar-clave
 * Valida claves en el servidor separando:
 *  - scope: 'nivel3' -> contra process.env.NIVEL3_CLAVE (o ADMIN_CLAVE)
 *  - scope: 'admin'  -> exclusivamente contra process.env.ADMIN_CLAVE
 */

const crypto = require('crypto');

const rateMap = new Map();
const WINDOW_MS = 5 * 60 * 1000;
const MAX_ATTEMPTS = 10;

function getClientIp(req) {
  return String(
    req.headers['x-vercel-forwarded-for'] ||
    req.headers['x-real-ip'] ||
    req.socket?.remoteAddress ||
    'unknown'
  ).split(',')[0].trim();
}

function isRateLimited(ip) {
  const now = Date.now();
  const entry = rateMap.get(ip) || { count: 0, resetAt: now + WINDOW_MS };
  if (now > entry.resetAt) {
    entry.count = 0;
    entry.resetAt = now + WINDOW_MS;
  }
  entry.count += 1;
  rateMap.set(ip, entry);
  return entry.count > MAX_ATTEMPTS;
}

function safeEqual(a, b) {
  const bufA = Buffer.from(String(a || ''), 'utf8');
  const bufB = Buffer.from(String(b || ''), 'utf8');
  if (bufA.length !== bufB.length) return false;
  return crypto.timingSafeEqual(bufA, bufB);
}

module.exports = async function handler(req, res) {
  res.setHeader('Cache-Control', 'no-store, no-cache, must-revalidate');
  res.setHeader('X-Content-Type-Options', 'nosniff');
  res.setHeader('X-Frame-Options', 'DENY');
  res.setHeader('Content-Type', 'application/json; charset=utf-8');

  if (req.method !== 'POST') {
    return res.status(405).json({ ok: false, error: 'Método no permitido.' });
  }

  if (isRateLimited(getClientIp(req))) {
    return res.status(429).json({ ok: false, valid: false, error: 'Demasiados intentos. Espera unos minutos e intenta de nuevo.' });
  }

  let body = req.body;
  if (typeof body === 'string') {
    try { body = JSON.parse(body); } catch (_) { body = {}; }
  }

  const scope = body?.scope === 'admin' ? 'admin' : 'nivel3';
  const provided = String(body?.code || '').trim();
  if (!provided || provided.length > 128) {
    return res.status(400).json({ ok: false, valid: false, error: 'Clave inválida.' });
  }

  const level3Key = String(process.env.NIVEL3_CLAVE || '').trim();
  const adminKey = String(process.env.ADMIN_CLAVE || '').trim();

  if (scope === 'admin') {
    if (!adminKey) {
      return res.status(503).json({ ok: false, valid: false, error: 'Acceso de administración no disponible en este momento.' });
    }
    const isValid = safeEqual(provided, adminKey);
    return res.status(isValid ? 200 : 401).json({ ok: true, valid: isValid, scope: 'admin' });
  }

  if (!level3Key && !adminKey) {
    return res.status(503).json({ ok: false, valid: false, error: 'Servicio temporalmente no disponible. Intenta más tarde.' });
  }

  const isValid =
    (level3Key && safeEqual(provided.toLowerCase(), level3Key.toLowerCase())) ||
    (adminKey && safeEqual(provided, adminKey));
  return res.status(isValid ? 200 : 401).json({ ok: true, valid: isValid, scope: 'nivel3' });
};
