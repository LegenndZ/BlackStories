/**
 * Vercel Serverless Function: /api/guardar-casos
 * Guarda los casos del Panel Administrador en Firebase Realtime Database
 * únicamente después de validar la clave exclusiva ADMIN_CLAVE en el servidor.
 *
 * Variables de entorno en Vercel:
 *  - ADMIN_CLAVE        : Clave exclusiva de administrador (distinta de NIVEL3_CLAVE)
 *  - FIREBASE_DB_SECRET : Secreto/token de Firebase cuando .write esté cerrado en RTDB
 */

const crypto = require('crypto');

const rateMap = new Map();
const WINDOW_MS = 5 * 60 * 1000;
const MAX_WRITES = 25;
const FIREBASE_STORIES_URL = 'https://blackstoriesrealtime-default-rtdb.firebaseio.com/stories.json';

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
  return entry.count > MAX_WRITES;
}

function safeEqual(a, b) {
  const bufA = Buffer.from(String(a || ''), 'utf8');
  const bufB = Buffer.from(String(b || ''), 'utf8');
  if (bufA.length !== bufB.length) return false;
  return crypto.timingSafeEqual(bufA, bufB);
}

function sanitizeImageUrl(url) {
  const val = String(url || '').trim();
  if (!val) return '';
  if (/^https:\/\//i.test(val)) return val.slice(0, 1500);
  if (/^\.\//.test(val) && !val.includes('..')) return val.slice(0, 300);
  if (/^data:image\/(png|jpeg|jpg|webp);base64,[A-Za-z0-9+/=]+$/i.test(val) && val.length <= 450000) return val;
  return '';
}

function sanitizeCase(raw, idx) {
  const lvl = [1, 2, 3, 4].includes(Number(raw?.level)) ? Number(raw.level) : 1;
  const meta = lvl === 1
    ? { lvlText: 'NIVEL 1', lvlColor: 'neon-pink', premium: false }
    : lvl === 2
      ? { lvlText: 'NIVEL 2', lvlColor: 'neon-cyan', premium: false }
      : lvl === 4
        ? { lvlText: 'NIVEL EXTRA', lvlColor: 'neon-gold', premium: true }
        : { lvlText: 'NIVEL 3', lvlColor: 'neon-purple', premium: true };

  return {
    id: Number(raw?.id) || (idx + 1),
    level: lvl,
    lvlText: meta.lvlText,
    lvlColor: meta.lvlColor,
    premium: meta.premium,
    title: String(raw?.title || 'NUEVO CASO').trim().slice(0, 120),
    case: String(raw?.case || '').trim().slice(0, 2000),
    question: String(raw?.question || '¿Qué ocurrió realmente?').trim().slice(0, 300),
    solTitle: String(raw?.solTitle || 'LA VERDAD OCULTA').trim().slice(0, 120),
    solution: String(raw?.solution || '').trim().slice(0, 2500),
    imgCase: sanitizeImageUrl(raw?.imgCase),
    imgSol: sanitizeImageUrl(raw?.imgSol)
  };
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
    return res.status(429).json({ ok: false, error: 'Demasiadas operaciones. Intenta de nuevo en unos minutos.' });
  }

  const adminKey = String(process.env.ADMIN_CLAVE || '').trim();
  if (!adminKey) {
    return res.status(503).json({ ok: false, error: 'Guardado administrativo no disponible en este momento.' });
  }

  let body = req.body;
  if (typeof body === 'string') {
    try { body = JSON.parse(body); } catch (_) { body = {}; }
  }

  const provided = String(body?.code || '').trim();
  if (!provided || !safeEqual(provided, adminKey)) {
    return res.status(401).json({ ok: false, error: 'No autorizado.' });
  }

  if (!Array.isArray(body?.cases) || body.cases.length === 0 || body.cases.length > 100) {
    return res.status(400).json({ ok: false, error: 'Lista de casos inválida.' });
  }

  const cleanCases = body.cases.map((item, idx) => sanitizeCase(item, idx));
  const dbSecret = String(process.env.FIREBASE_DB_SECRET || '').trim();
  const targetUrl = dbSecret ? `${FIREBASE_STORIES_URL}?auth=${encodeURIComponent(dbSecret)}` : FIREBASE_STORIES_URL;

  try {
    const fbResp = await fetch(targetUrl, {
      method: 'PUT',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify(cleanCases)
    });

    if (!fbResp.ok) {
      return res.status(502).json({ ok: false, error: 'No se pudo completar el guardado remoto. Intenta de nuevo.' });
    }

    return res.status(200).json({ ok: true, count: cleanCases.length });
  } catch (_) {
    return res.status(500).json({ ok: false, error: 'Error interno al guardar los cambios.' });
  }
};
