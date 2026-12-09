// Endpoint público para guardar cotizaciones del cotizador web.
// Versión Cloudflare Pages Functions de /api/quote (misma ruta y
// comportamiento que la función de Vercel en api/quote.js).
//
// POST -> valida la solicitud, guarda la cotización en la colección
//         `quotes` de Firestore y responde con el folio. Las fotos se
//         guardan junto con la cotización (como datos en el documento).
//
// En Workers no se usa el SDK de Firebase: se escribe con la API REST
// de Firestore. La configuración de abajo es la configuración pública
// web, la misma que ya lleva el sitio en el navegador de cada
// visitante; no es un secreto. Las reglas publicadas de Firestore
// permiten crear cotizaciones sin iniciar sesión cuando el documento
// cumple la forma validada (estado 'recibida').

const FIREBASE_API_KEY = 'AIzaSyBP55pega3FDIoh3SXk2fVMX-cEQnwb72c';
const FIRESTORE_BASE =
  'https://firestore.googleapis.com/v1/projects/taller-de-carroceria-y-pintura' +
  '/databases/ai-studio-remixremixremixp-2f705343-c737-41b5-bf0c-61e86a186964/documents';

// Servicios del cotizador (mismos ids que QuoteEstimator.tsx).
const ALLOWED_SERVICES = {
  facia: 'Fascia / Defensa',
  salpicadera: 'Salpicadera / Puerta',
  cofre: 'Cofre / Cajuela',
  pulido: 'Pulido Espejo Genesis',
  ceramico: 'Recubrimiento Cerámico 9H',
  faros: 'Restauración de Faros (Par)',
  general: 'Pintura General al Horno',
  chasis: 'Hojalatería de Colisión',
};

const MAX_BODY_BYTES = 3 * 1024 * 1024;
const MAX_PHOTOS = 3;
const MAX_PHOTO_BYTES = 250 * 1024; // por foto, ya decodificada
const MAX_INLINE_PHOTOS_BYTES = 700 * 1024; // total de fotos en el documento
const RATE_LIMIT_WINDOW_MS = 60 * 60 * 1000;
const RATE_LIMIT_MAX = 5; // solicitudes por IP por hora (mejor esfuerzo)
const rateLimit = new Map();

function json(status, body, extraHeaders) {
  return new Response(JSON.stringify(body), {
    status,
    headers: { 'Content-Type': 'application/json', ...(extraHeaders || {}) },
  });
}

function isRateLimited(ip) {
  const now = Date.now();
  const hits = (rateLimit.get(ip) || []).filter((t) => now - t < RATE_LIMIT_WINDOW_MS);
  if (hits.length >= RATE_LIMIT_MAX) return true;
  hits.push(now);
  rateLimit.set(ip, hits);
  return false;
}

function asText(value, max) {
  if (typeof value !== 'string') return '';
  return value.trim().slice(0, max);
}

function base64Bytes(b64) {
  const padding = b64.endsWith('==') ? 2 : b64.endsWith('=') ? 1 : 0;
  return Math.floor((b64.length * 3) / 4) - padding;
}

function validateQuote(body) {
  if (!body || typeof body !== 'object') return { error: 'Solicitud inválida.' };

  const clientName = asText(body.clientName, 100) || 'Cliente web';
  const clientPhone = asText(body.clientPhone, 30);
  const digits = clientPhone.replace(/\D/g, '');
  if (digits.length < 10) return { error: 'Escribe un teléfono válido de al menos 10 dígitos.' };

  const vehicle = asText(body.vehicle, 50);
  if (!vehicle) return { error: 'Escribe tu vehículo (marca, modelo y año).' };

  const serviceId = typeof body.serviceId === 'string' ? body.serviceId : '';
  const serviceName = ALLOWED_SERVICES[serviceId];
  if (!serviceName) return { error: 'Servicio no válido.' };

  const estimatedRange = asText(body.estimatedRange, 100);
  const description = asText(body.description, 1000);

  const photos = Array.isArray(body.photos) ? body.photos.slice(0, MAX_PHOTOS) : [];
  const photoData = [];
  let totalPhotoBytes = 0;
  for (const photo of photos) {
    if (!photo || typeof photo.data !== 'string') continue;
    const match = photo.data.match(/^data:image\/(jpeg|png|webp);base64,([A-Za-z0-9+/=]+)$/);
    if (!match) return { error: 'Una foto no tiene un formato válido (solo JPG, PNG o WebP).' };
    const bytes = base64Bytes(match[2]);
    if (bytes > MAX_PHOTO_BYTES) return { error: 'Una foto es demasiado grande.' };
    totalPhotoBytes += bytes;
    if (totalPhotoBytes > MAX_INLINE_PHOTOS_BYTES) {
      return { error: 'Las fotos juntas son demasiado grandes.' };
    }
    photoData.push(photo.data);
  }

  return {
    value: {
      clientName,
      clientPhone,
      vehicle,
      serviceId,
      serviceName,
      estimatedRange,
      description,
      photoData,
    },
  };
}

const str = (v) => ({ stringValue: v });
const strArray = (arr) => ({ arrayValue: { values: arr.map(str) } });

async function saveQuote(quoteId, q) {
  const now = new Date().toISOString();
  const fields = {
    id: str(quoteId),
    clientName: str(q.clientName),
    clientPhone: str(q.clientPhone),
    clientEmail: str(''),
    vehicleMake: str(''),
    vehicleModel: str(q.vehicle),
    vehicleYear: str(''),
    serviceType: str(q.serviceName),
    description: str(q.description),
    estimatedRange: str(q.estimatedRange),
    status: str('recibida'),
    userId: str('web'),
    photoUrls: strArray([]),
    photoData: strArray(q.photoData),
    photoCount: { integerValue: String(q.photoData.length) },
    photoStorage: str(q.photoData.length > 0 ? 'inline' : 'none'),
    source: str('web'),
    createdAt: { timestampValue: now },
    updatedAt: { timestampValue: now },
  };
  const url =
    `${FIRESTORE_BASE}/quotes?documentId=${encodeURIComponent(quoteId)}` +
    `&key=${FIREBASE_API_KEY}`;
  const res = await fetch(url, {
    method: 'POST',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify({ fields }),
  });
  if (!res.ok) {
    const detail = await res.text().catch(() => '');
    throw new Error(`Firestore ${res.status}: ${detail.slice(0, 300)}`);
  }
}

export async function onRequest(context) {
  const { request } = context;
  if (request.method !== 'POST') {
    return json(405, { ok: false, error: 'Método no permitido.' }, { Allow: 'POST' });
  }

  const ip = request.headers.get('cf-connecting-ip') || 'unknown';
  if (isRateLimited(ip)) {
    return json(429, { ok: false, error: 'Demasiadas solicitudes. Inténtalo más tarde.' });
  }

  let raw;
  try {
    raw = await request.text();
  } catch {
    return json(400, { ok: false, error: 'Solicitud inválida.' });
  }
  if (new TextEncoder().encode(raw).length > MAX_BODY_BYTES) {
    return json(413, { ok: false, error: 'La solicitud es demasiado grande.' });
  }

  let body;
  try {
    body = JSON.parse(raw);
  } catch {
    return json(400, { ok: false, error: 'Solicitud inválida.' });
  }

  const checked = validateQuote(body);
  if (checked.error) return json(400, { ok: false, error: checked.error });
  const q = checked.value;

  const quoteId = 'cot-' + Date.now().toString(36) + '-' + Math.random().toString(36).substring(2, 6);
  try {
    await saveQuote(quoteId, q);
  } catch (err) {
    console.error('[api/quote] Error guardando cotización:', err);
    return json(500, { ok: false, error: 'No se pudo guardar tu solicitud. Inténtalo de nuevo.' });
  }

  console.log(`[api/quote] Cotización ${quoteId} guardada (${q.photoData.length} foto(s))`);
  return json(200, {
    ok: true,
    quoteId,
    photoCount: q.photoData.length,
    photoStorage: q.photoData.length > 0 ? 'inline' : 'none',
  });
}
