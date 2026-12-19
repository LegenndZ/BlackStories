/**
 * Vercel Serverless Function: /api/verificar-wompi
 * Verifica directamente con la API oficial de Wompi si una transacción (?id=...)
 * fue APROBADA, pertenece a nuestro link de pago oficial y cumple el monto mínimo en COP.
 *
 * Variables de entorno en Vercel:
 *  - NIVEL3_CLAVE          : Clave de acceso de jugadores al Nivel 3 (obligatoria, distinta de ADMIN_CLAVE)
 *  - WOMPI_PAYMENT_LINK_ID : ID del link de pago oficial de BlackStories (por defecto '7oG6B8')
 *  - WOMPI_MIN_COP         : Monto mínimo en pesos colombianos (opcional, por defecto 20000)
 *  - WOMPI_ENV             : 'production' (por defecto) o 'sandbox'
 */

const rateMap = new Map();
const WINDOW_MS = 5 * 60 * 1000;
const MAX_REQ = 25;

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

module.exports = async function handler(req, res) {
  res.setHeader('Cache-Control', 'no-store, no-cache, must-revalidate, proxy-revalidate');
  res.setHeader('X-Content-Type-Options', 'nosniff');
  res.setHeader('X-Frame-Options', 'DENY');
  res.setHeader('Content-Type', 'application/json; charset=utf-8');

  if (req.method !== 'GET') {
    return res.status(405).json({ ok: false, error: 'Método no permitido. Usa GET.' });
  }

  if (isRateLimited(getClientIp(req))) {
    return res.status(429).json({ ok: false, approved: false, status: 'RATE_LIMITED', error: 'Demasiadas consultas. Intenta en unos minutos.' });
  }

  const rawId = typeof req.query?.id === 'string' ? req.query.id.trim() : '';
  if (!rawId || !/^[a-zA-Z0-9_-]{4,100}$/.test(rawId)) {
    return res.status(400).json({ ok: false, error: 'ID de transacción inválido.' });
  }

  const isSandbox = String(process.env.WOMPI_ENV || '').toLowerCase() === 'sandbox';
  const wompiBaseUrl = isSandbox
    ? 'https://sandbox.wompi.co/v1/transactions/'
    : 'https://production.wompi.co/v1/transactions/';

  const minCop = Math.max(1000, Number(process.env.WOMPI_MIN_COP) || 20000);
  const minAmountInCents = minCop * 100;
  const expectedLinkId = String(process.env.WOMPI_PAYMENT_LINK_ID || '7oG6B8').trim();

  try {
    const wompiResp = await fetch(`${wompiBaseUrl}${encodeURIComponent(rawId)}`, {
      method: 'GET',
      headers: { Accept: 'application/json' }
    });

    if (wompiResp.status === 404) {
      return res.status(404).json({
        ok: false,
        approved: false,
        status: 'NOT_FOUND',
        error: 'No encontramos esa transacción en Wompi.'
      });
    }

    if (!wompiResp.ok) {
      return res.status(502).json({
        ok: false,
        approved: false,
        status: 'UPSTREAM_ERROR',
        error: 'No se pudo consultar la pasarela de pago en este momento. Intenta de nuevo en unos segundos.'
      });
    }

    const payload = await wompiResp.json();
    const tx = payload?.data;

    if (!tx || typeof tx !== 'object') {
      return res.status(502).json({
        ok: false,
        approved: false,
        status: 'INVALID_RESPONSE',
        error: 'Respuesta inesperada de la pasarela de pago.'
      });
    }

    const status = String(tx.status || 'UNKNOWN').toUpperCase();
    const currency = String(tx.currency || 'COP').toUpperCase();
    const amountInCents = Number(tx.amount_in_cents) || 0;
    const amountCop = Math.round(amountInCents / 100);
    const reference = String(tx.reference || '');
    const txLinkId = String(tx.payment_link_id || '').trim();

    const isApproved = status === 'APPROVED';
    const matchesMerchantLink = !expectedLinkId || txLinkId === expectedLinkId;
    const meetsMinimum = currency === 'COP' && amountInCents >= minAmountInCents && matchesMerchantLink;

    if (isApproved && !matchesMerchantLink) {
      return res.status(403).json({
        ok: false,
        approved: false,
        meetsMinimum: false,
        status: 'INVALID_MERCHANT',
        error: 'Esta transacción no corresponde al enlace oficial de BlackStories.'
      });
    }

    if (isApproved && meetsMinimum) {
      const accessCode = process.env.NIVEL3_CLAVE ? String(process.env.NIVEL3_CLAVE).trim() : '';

      if (!accessCode) {
        return res.status(503).json({
          ok: false,
          approved: true,
          meetsMinimum: true,
          status,
          amountCop,
          currency,
          reference,
          error: 'Tu pago fue aprobado, pero la entrega automática está en mantenimiento. Escríbenos a ronaldf18@hotmail.com con tu comprobante.'
        });
      }

      return res.status(200).json({
        ok: true,
        approved: true,
        meetsMinimum: true,
        status,
        amountCop,
        minCop,
        currency,
        reference,
        accessCode
      });
    }

    return res.status(200).json({
      ok: true,
      approved: isApproved,
      meetsMinimum,
      status,
      amountCop,
      minCop,
      currency,
      reference,
      accessCode: null
    });
  } catch (_) {
    return res.status(500).json({
      ok: false,
      approved: false,
      status: 'SERVER_ERROR',
      error: 'Error interno al verificar la transacción. Intenta de nuevo en unos momentos.'
    });
  }
};
