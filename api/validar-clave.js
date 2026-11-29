/**
 * Vercel Serverless Function: /api/validar-clave
 * Valida en el servidor la clave de acceso (Nivel 3 / Panel Administrador)
 * contra process.env.NIVEL3_CLAVE sin exponerla jamás en el HTML del navegador.
 */

const crypto = require('crypto');

const rateMap = new Map();
const WINDOW_MS = 5 * 60 * 1000;
const MAX_ATTEMPTS = 12;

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

  const ip = String(req.headers['x-forwarded-for'] || req.socket?.remoteAddress || 'unknown').split(',')[0].trim();
  if (isRateLimited(ip)) {
    return res.status(429).json({ ok: false, valid: false, error: 'Demasiados intentos. Espera unos minutos e intenta de nuevo.' });
  }

  const expected = String(process.env.NIVEL3_CLAVE || '').trim();
  if (!expected) {
    return res.status(500).json({ ok: false, valid: false, error: 'Falta configurar NIVEL3_CLAVE en Vercel.' });
  }

  let body = req.body;
  if (typeof body === 'string') {
    try { body = JSON.parse(body); } catch (_) { body = {}; }
  }
  const provided = String(body?.code || '').trim();
  if (!provided || provided.length > 64) {
    return res.status(400).json({ ok: false, valid: false, error: 'Clave inválida.' });
  }

  const isValid = safeEqual(provided.toLowerCase(), expected.toLowerCase());
  return res.status(isValid ? 200 : 401).json({ ok: true, valid: isValid });
};
