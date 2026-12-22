'use strict';

// Consultas a la Admin API de Shopify (GraphQL)
// Requiere: SHOPIFY_STORE_DOMAIN, SHOPIFY_CLIENT_ID y SHOPIFY_CLIENT_SECRET
// (app del Dev Dashboard instalada en la tienda, con scope read_customers).
// El token dura 24 h: se pide con las credenciales y se guarda en memoria hasta poco antes de caducar.
// Límite de tiempo total (token + consulta): Shopify espera ~5 s la respuesta del webhook
// y aún falta el POST a sGTM.
const TIMEOUT_MS      = 2500;
const EXPIRY_MARGIN_S = 300; // renueva 5 min antes de caducar

let cachedToken    = '';
let tokenExpiresAt = 0;

async function getAccessToken({ store, clientId, clientSecret, signal }) {
  if (cachedToken && Date.now() < tokenExpiresAt) return cachedToken;

  const res = await fetch(`https://${store}/admin/oauth/access_token`, {
    method: 'POST',
    headers: { 'Content-Type': 'application/x-www-form-urlencoded' },
    body: new URLSearchParams({
      grant_type:    'client_credentials',
      client_id:     clientId,
      client_secret: clientSecret,
    }).toString(),
    signal,
  });

  if (!res.ok) throw new Error(`Token HTTP ${res.status}`);
  const json = await res.json();
  if (!json.access_token) throw new Error('Token: respuesta sin access_token');

  cachedToken    = json.access_token;
  tokenExpiresAt = Date.now() + ((Number(json.expires_in) || 0) - EXPIRY_MARGIN_S) * 1000;
  return cachedToken;
}

async function adminGraphql(query, variables) {
  const store        = process.env.SHOPIFY_STORE_DOMAIN  || '';
  const clientId     = process.env.SHOPIFY_CLIENT_ID     || '';
  const clientSecret = process.env.SHOPIFY_CLIENT_SECRET || '';
  const version      = process.env.SHOPIFY_API_VERSION   || '2026-10';
  if (!store || !clientId || !clientSecret) return null; // sin credenciales: no consulta, no rompe

  const signal = AbortSignal.timeout(TIMEOUT_MS);
  const send = async () => {
    const token = await getAccessToken({ store, clientId, clientSecret, signal });
    return fetch(`https://${store}/admin/api/${version}/graphql.json`, {
      method: 'POST',
      headers: {
        'Content-Type': 'application/json',
        'X-Shopify-Access-Token': token,
      },
      body: JSON.stringify({ query, variables }),
      signal,
    });
  };

  let res = await send();
  if (res.status === 401) { // token revocado antes de caducar: pide otro y reintenta una vez
    cachedToken = '';
    res = await send();
  }

  if (!res.ok) throw new Error(`Admin API HTTP ${res.status}`);
  const json = await res.json();
  if (json.errors) throw new Error(`Admin API: ${JSON.stringify(json.errors).slice(0, 300)}`);
  return json.data;
}

// Devuelve el nº de pedidos del cliente (número) o null si no se puede saber
async function fetchCustomerOrderCount(customerId) {
  if (!customerId) return null;

  const data = await adminGraphql(
    `query CustomerOrders($id: ID!) { customer(id: $id) { numberOfOrders } }`,
    { id: `gid://shopify/Customer/${customerId}` }
  );

  const raw = data?.customer?.numberOfOrders; // UnsignedInt64: llega como string
  if (raw === undefined || raw === null) return null;
  const n = Number(raw);
  return Number.isFinite(n) ? n : null;
}

module.exports = { fetchCustomerOrderCount };
