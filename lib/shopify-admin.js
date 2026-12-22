'use strict';

// Consultas a la Admin API de Shopify (GraphQL)
// Requiere: SHOPIFY_STORE_DOMAIN y SHOPIFY_ADMIN_TOKEN (scope read_customers)
// Timeout corto: Shopify espera ~5 s la respuesta del webhook y aún falta el POST a sGTM.

async function adminGraphql(query, variables) {
  const store   = process.env.SHOPIFY_STORE_DOMAIN || '';
  const token   = process.env.SHOPIFY_ADMIN_TOKEN  || '';
  const version = process.env.SHOPIFY_API_VERSION  || '2026-10';
  if (!store || !token) return null; // sin token: no consulta, no rompe

  const res = await fetch(`https://${store}/admin/api/${version}/graphql.json`, {
    method: 'POST',
    headers: {
      'Content-Type': 'application/json',
      'X-Shopify-Access-Token': token,
    },
    body: JSON.stringify({ query, variables }),
    signal: AbortSignal.timeout(2000),
  });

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
