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

let cachedCatalog;

export function getCatalog() {
  if (!cachedCatalog) {
    const catalogPath = fileURLToPath(new URL("./data/products.json", import.meta.url));
    cachedCatalog = loadCatalog(JSON.parse(readFileSync(catalogPath, "utf8")));
  }
  return cachedCatalog;
}
