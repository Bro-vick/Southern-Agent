import { readFileSync } from "node:fs";
import { fileURLToPath } from "node:url";

const REQUIRED_FIELDS = [
  "id",
  "line",
  "name",
  "finish",
  "use",
  "colour",
  "description",
  "tin_litres",
  "price_ngn",
  "coverage_m2_per_litre",
];

/**
 * Check the sample catalog before the agent is allowed to quote from it.
 * A missing price should fail here, in a test, not in front of a customer.
 */
export function loadCatalog(data) {
  if (!data || typeof data.notice !== "string" || !data.notice.toLowerCase().includes("sample")) {
    throw new Error('Catalog notice must say this is sample data.');
  }

  if (!Array.isArray(data.products) || data.products.length === 0) {
    throw new Error("Catalog needs at least one product.");
  }

  const ids = new Set();

  for (const product of data.products) {
    for (const field of REQUIRED_FIELDS) {
      if (product?.[field] === undefined || product[field] === "") {
        throw new Error(`Product ${product?.id || "(missing id)"} is missing ${field}.`);
      }
    }

    if (ids.has(product.id)) {
      throw new Error(`Duplicate product id ${product.id}.`);
    }
    ids.add(product.id);

    if (!Number.isFinite(product.tin_litres) || product.tin_litres <= 0) {
      throw new Error(`${product.id} has a bad tin size.`);
    }
    if (!Number.isInteger(product.price_ngn) || product.price_ngn <= 0) {
      throw new Error(`${product.id} has a bad price.`);
    }
    if (!Number.isFinite(product.coverage_m2_per_litre) || product.coverage_m2_per_litre <= 0) {
      throw new Error(`${product.id} has a bad coverage rate.`);
    }
  }

  return data;
}

const PUBLIC_PRODUCT_FIELDS = [
  "id",
  "name",
  "finish",
  "use",
  "colour",
  "tin_litres",
  "price_ngn",
  "coverage_m2_per_litre",
];

const ALLOWED_PRODUCT_QUERY = ["finish", "use"];

function readFilter(query, key) {
  if (!Object.prototype.hasOwnProperty.call(query, key)) return null;
  const value = query[key];
  if (Array.isArray(value) || typeof value !== "string" || value.trim() === "") {
    throw Object.assign(new Error(`${key} must be a non-empty value.`), { status: 400 });
  }
  return value.trim();
}

/**
 * Public catalog list for GET /api/products.
 * finish and use are optional, case-insensitive exact matches.
 *
 * @param {{ notice: string, currency: string, products: object[] }} catalog
 * @param {Record<string, unknown>} [query]
 * @param {{ notice: string, items: object[] }} [stock]
 */
export function listProducts(catalog, query = {}, stock) {
  if (!catalog || !Array.isArray(catalog.products)) {
    throw new Error("A product catalog is required.");
  }
  if (!query || typeof query !== "object" || Array.isArray(query)) {
    throw Object.assign(new Error("Query must be an object."), { status: 400 });
  }

  for (const key of Object.keys(query)) {
    if (!ALLOWED_PRODUCT_QUERY.includes(key)) {
      throw Object.assign(new Error(`Unknown query key "${key}". Use finish or use.`), { status: 400 });
    }
  }

  const finish = readFilter(query, "finish");
  const use = readFilter(query, "use");
  const onHand = stock?.items
    ? new Map(stock.items.map((item) => [item.product_id, item.tins_on_hand]))
    : null;

  const products = [];
  for (const product of catalog.products) {
    if (finish && product.finish.toLowerCase() !== finish.toLowerCase()) continue;
    if (use && product.use.toLowerCase() !== use.toLowerCase()) continue;

    const row = {};
    for (const field of PUBLIC_PRODUCT_FIELDS) {
      row[field] = product[field];
    }
    if (onHand) {
      row.tins_on_hand = onHand.has(product.id) ? onHand.get(product.id) : null;
    }
    products.push(row);
  }

  const result = {
    notice: catalog.notice,
    currency: catalog.currency,
    products,
  };
  if (stock?.notice) result.stock_notice = stock.notice;
  return result;
}

let cachedCatalog;

export function getCatalog() {
  if (!cachedCatalog) {
    const catalogPath = fileURLToPath(new URL("./data/products.json", import.meta.url));
    cachedCatalog = loadCatalog(JSON.parse(readFileSync(catalogPath, "utf8")));
  }
  return cachedCatalog;
}
