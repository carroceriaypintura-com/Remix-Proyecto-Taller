// Webhook de WhatsApp (Meta Cloud API) — Taller de Carrocería y Pintura Nogales.
// Versión Cloudflare Pages Functions de /api/webhook (misma ruta y
// comportamiento que la función de Vercel en api/webhook.js).
//
// GET  -> verificación de Meta: responde el hub.challenge solo si el
//         hub.verify_token coincide con META_WEBHOOK_VERIFY_TOKEN.
// POST -> recibe los eventos de WhatsApp. Verifica la firma de Meta
//         (X-Hub-Signature-256 con META_APP_SECRET) cuando el secreto
//         está configurado, y guarda cada mensaje entrante en la
//         colección `whatsapp_messages` de Firestore para verlo en el
//         panel Taller Digital (/administracion). No contesta mensajes.
//
// Los secretos NUNCA van en el código: se configuran como variables de
// entorno/secretos en Cloudflare Pages (META_WEBHOOK_VERIFY_TOKEN y
// META_APP_SECRET). En Workers no se usa el SDK de Firebase: se
// escribe con la API REST de Firestore usando la configuración
// pública web (la misma que lleva el sitio en el navegador).

const FIREBASE_API_KEY = 'AIzaSyBP55pega3FDIoh3SXk2fVMX-cEQnwb72c';
const FIRESTORE_BASE =
  'https://firestore.googleapis.com/v1/projects/taller-de-carroceria-y-pintura' +
  '/databases/ai-studio-remixremixremixp-2f705343-c737-41b5-bf0c-61e86a186964/documents';

function text(status, body, extraHeaders) {
  return new Response(body, {
    status,
    headers: { 'Content-Type': 'text/plain; charset=utf-8', ...(extraHeaders || {}) },
  });
}

// Meta firma cada POST con HMAC-SHA256 del cuerpo usando el secreto de la app.
// Sin el secreto configurado (vista previa) se acepta el evento y se avisa
// en el log; en producción el secreto siempre debe estar configurado.
async function verifySignature(rawBody, signature, secret) {
  if (!secret) {
    console.warn('[whatsapp-webhook] META_APP_SECRET no configurado: evento aceptado sin verificar firma');
    return true;
  }
  if (!signature) return false;
  const key = await crypto.subtle.importKey(
    'raw',
    new TextEncoder().encode(secret),
    { name: 'HMAC', hash: 'SHA-256' },
    false,
    ['sign'],
  );
  const digest = await crypto.subtle.sign('HMAC', key, rawBody);
  const hex = [...new Uint8Array(digest)].map((b) => b.toString(16).padStart(2, '0')).join('');
  const expected = 'sha256=' + hex;
  if (expected.length !== signature.length) return false;
  let diff = 0;
  for (let i = 0; i < expected.length; i++) diff |= expected.charCodeAt(i) ^ signature.charCodeAt(i);
  return diff === 0;
}

const NON_TEXT_LABELS = {
  image: '[imagen]',
  audio: '[audio]',
  video: '[video]',
  document: '[documento]',
  sticker: '[sticker]',
  location: '[ubicación]',
  contacts: '[contacto]',
  reaction: '[reacción]',
};

function messageText(msg) {
  const type = msg?.type || 'unknown';
  if (type === 'text') return msg.text?.body || '';
  if (msg?.[type]?.caption) return msg[type].caption;
  return NON_TEXT_LABELS[type] || `[mensaje de ${type}]`;
}

const str = (v) => ({ stringValue: v });

async function messageExists(wamid) {
  const url =
    `${FIRESTORE_BASE}/whatsapp_messages/${encodeURIComponent(wamid)}` +
    `?key=${FIREBASE_API_KEY}`;
  const res = await fetch(url);
  if (res.status === 404) return false;
  if (!res.ok) throw new Error(`Firestore GET ${res.status}`);
  return true;
}

async function saveMessage(msg, wamid, from) {
  const fields = {
    id: str(wamid),
    wamid: str(wamid),
    from: str(from),
    type: str(typeof msg.type === 'string' ? msg.type : 'unknown'),
    text: str(String(messageText(msg)).slice(0, 2000)),
    timestamp: { integerValue: String(Number(msg.timestamp) || Math.floor(Date.now() / 1000)) },
    status: str('nuevo'),
    receivedAt: { timestampValue: new Date().toISOString() },
  };
  const url =
    `${FIRESTORE_BASE}/whatsapp_messages?documentId=${encodeURIComponent(wamid)}` +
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
  const { request, env } = context;

  if (request.method === 'GET') {
    const url = new URL(request.url);
    const mode = url.searchParams.get('hub.mode');
    const token = url.searchParams.get('hub.verify_token');
    const challenge = url.searchParams.get('hub.challenge');
    const expected = env.META_WEBHOOK_VERIFY_TOKEN;

    if (mode === 'subscribe' && token && expected && token === expected) {
      return text(200, challenge || '');
    }
    return text(403, 'Forbidden');
  }

  if (request.method === 'POST') {
    let rawBody;
    try {
      rawBody = await request.arrayBuffer();
    } catch {
      return text(400, 'Bad Request');
    }
    const signature = request.headers.get('x-hub-signature-256');
    if (!(await verifySignature(rawBody, signature, env.META_APP_SECRET))) {
      return text(401, 'Unauthorized');
    }
    let payload;
    try {
      payload = JSON.parse(new TextDecoder().decode(rawBody));
    } catch {
      return text(400, 'Bad Request');
    }

    let saved = 0;
    try {
      const entries = Array.isArray(payload?.entry) ? payload.entry : [];
      for (const entry of entries) {
        const changes = Array.isArray(entry?.changes) ? entry.changes : [];
        for (const change of changes) {
          const messages = Array.isArray(change?.value?.messages) ? change.value.messages : [];
          for (const msg of messages) {
            const wamid = typeof msg?.id === 'string' ? msg.id : null;
            const from = typeof msg?.from === 'string' ? msg.from : null;
            if (!wamid || !from) continue;
            // Meta puede reintentar un evento: si ya existe, no duplicarlo
            // (y no pisar el estado que Diego ya le haya puesto).
            if (await messageExists(wamid)) continue;
            await saveMessage(msg, wamid, from);
            saved++;
          }
        }
      }
    } catch (err) {
      console.error('[whatsapp-webhook] Error guardando mensajes:', err);
    }
    console.log(`[whatsapp-webhook] ${saved} mensaje(s) guardado(s)`);
    return text(200, 'EVENT_RECEIVED');
  }

  return text(405, 'Method Not Allowed', { Allow: 'GET, POST' });
}
