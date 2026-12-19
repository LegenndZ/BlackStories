/**
 * Vercel Serverless Function: /api/casos-premium
 * Entrega los casos de Nivel 3 y Nivel Extra únicamente tras validar
 * NIVEL3_CLAVE (o ADMIN_CLAVE) en el servidor.
 */

const crypto = require('crypto');

const rateMap = new Map();
const WINDOW_MS = 5 * 60 * 1000;
const MAX_REQ = 25;

const PREMIUM_CASES = [
  {
    id: 9,
    level: 3,
    lvlText: 'NIVEL 3',
    lvlColor: 'neon-purple',
    title: 'CENA DE SOBREVIVIENTES',
    premium: true,
    case: 'Un hombre pidió albatros auténtico en un restaurante. Probó un bocado, hizo preguntas al chef, y fue directo a la policía a pedir que reabrieran la investigación sobre la desaparición de su primera esposa hace años. La comida estaba en buen estado.',
    question: '¿Qué relación había entre aquella cena y la desaparición?',
    solTitle: 'EL SABOR DE LA VERDAD',
    solution: 'Años atrás, naufragó con su esposa quedando ciego. Sus compañeros le dieron carne que identificaron como "albatros". Al probar el albatros real en el restaurante, comprendió que en la isla se había comido a su esposa.',
    imgCase: 'https://images.unsplash.com/photo-1555396273-367ea4eb4db5?q=80&w=1280&auto=format&fit=crop',
    imgSol: 'https://images.unsplash.com/photo-1509316975850-ff9c5deb0cd9?q=80&w=1280&auto=format&fit=crop'
  },
  {
    id: 10,
    level: 3,
    lvlText: 'NIVEL 3',
    lvlColor: 'neon-purple',
    title: 'EL RESCATE PENDIENTE',
    premium: true,
    case: 'Un preso logró salir del recinto sin ser descubierto. Permaneció inmóvil en completa oscuridad esperando su rescate. Horas después encendió un fósforo, vio un rostro junto al suyo y comprendió que nadie vendría a rescatarlo.',
    question: '¿Dónde estaba y de quién era el rostro?',
    solTitle: 'ENTERRADO VIVO',
    solution: 'Había sobornado al sepulturero de la prisión para ocultarse en el ataúd junto a un cadáver. Al encender el fósforo descubrió que el rostro a su lado era el del mismísimo sepulturero muerto.',
    imgCase: 'https://images.unsplash.com/photo-1589829545856-d10d557cf95f?q=80&w=1280&auto=format&fit=crop',
    imgSol: 'https://images.unsplash.com/photo-1509198397868-475647b2a1e5?q=80&w=1280&auto=format&fit=crop'
  },
  {
    id: 11,
    level: 3,
    lvlText: 'NIVEL 3',
    lvlColor: 'neon-purple',
    title: 'SILENCIO ANTES DEL APLAUSO',
    premium: true,
    case: 'El artista principal comenzó su número acompañado por la orquesta. A mitad de la actuación ocurrió un apagón. El lugar quedó a oscuras y la música se detuvo. El artista dio un paso y murió. El silencio provocó el desenlace.',
    question: '¿Por qué?',
    solTitle: 'EL EQUILIBRISTA',
    solution: 'Era un equilibrista que cruzaba la cuerda floja con los ojos vendados. La orquesta debía dejar de tocar cuando él alcanzara la plataforma. Creyó que el silencio indicaba que había llegado y dio el paso al vacío.',
    imgCase: 'https://images.unsplash.com/photo-1514525253161-7a46d19cd819?q=80&w=1280&auto=format&fit=crop',
    imgSol: 'https://images.unsplash.com/photo-1509198397868-475647b2a1e5?q=80&w=1280&auto=format&fit=crop'
  },
  {
    id: 12,
    level: 4,
    lvlText: 'NIVEL EXTRA',
    lvlColor: 'neon-gold',
    title: 'CARRERA DE BICICLETAS',
    premium: true,
    case: 'Dos ciclistas competían, pero ambos avanzaban desesperantemente lento para NO cruzar primero. La organizadora se acercó, les susurró algo, y ambos montaron sus bicis pedaleando a toda velocidad para llegar primero. El premio era el mismo.',
    question: '¿Qué les dijo?',
    solTitle: 'INTERCAMBIO DE VEHÍCULO',
    solution: 'El premio era para el dueño de la bicicleta que llegara en ÚLTIMO lugar. La organizadora les dijo: «Intercambien sus bicicletas». Al llevar la bici del rival a la meta rápido, la propia quedaba de última.',
    imgCase: 'https://images.unsplash.com/photo-1485965120184-e220f721d03e?q=80&w=1280&auto=format&fit=crop',
    imgSol: 'https://images.unsplash.com/photo-1511994298241-608e28f14fde?q=80&w=1280&auto=format&fit=crop'
  }
];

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
  return entry.count > MAX_REQ;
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
    return res.status(429).json({ ok: false, error: 'Demasiados intentos. Espera unos minutos e intenta de nuevo.' });
  }

  const level3Key = String(process.env.NIVEL3_CLAVE || '').trim();
  const adminKey = String(process.env.ADMIN_CLAVE || '').trim();
  if (!level3Key && !adminKey) {
    return res.status(503).json({ ok: false, error: 'Servicio temporalmente no disponible. Escríbenos a soporte.' });
  }

  let body = req.body;
  if (typeof body === 'string') {
    try { body = JSON.parse(body); } catch (_) { body = {}; }
  }
  const provided = String(body?.code || '').trim();
  if (!provided || provided.length > 128) {
    return res.status(400).json({ ok: false, error: 'Clave inválida.' });
  }

  const matchesLevel3 = level3Key && safeEqual(provided.toLowerCase(), level3Key.toLowerCase());
  const matchesAdmin = adminKey && safeEqual(provided, adminKey);
  if (!matchesLevel3 && !matchesAdmin) {
    return res.status(401).json({ ok: false, error: 'Clave incorrecta.' });
  }

  return res.status(200).json({ ok: true, cases: PREMIUM_CASES });
};
