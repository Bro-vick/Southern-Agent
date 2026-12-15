import { formatNaira } from "./paint.js";

/**
 * Find catalog rows by the words a customer used.
 * The system prompt no longer lists every product, so this tool is the lookup.
 */

export const DEFAULT_SEARCH_LIMIT = 5;
export const MAX_SEARCH_LIMIT = 8;

function tokens(text) {
  return String(text)
    .toLowerCase()
    .replace(/[^a-z0-9]+/g, " ")
    .trim()
    .split(/\s+/)
    .filter(Boolean);
}

function queryWords(query) {
  const words = tokens(query);
  const expanded = [...words];
  for (const word of words) {
    const litres = word.match(/^(\d+)l$/);
    if (litres) expanded.push(litres[1]);
  }
  return expanded;
}

function readQuery(value) {
  if (typeof value !== "string") {
    throw new Error("query must be text, such as matt, silk, or exterior.");
  }
  const query = value.trim().replace(/\s+/g, " ");
  if (!query || queryWords(query).length === 0) {
    throw new Error("query must be text, such as matt, silk, or exterior.");
  }
  if (query.length > 80) {
    throw new Error("query must be 80 characters or fewer.");
  }
  return query;
}

function readLimit(value) {
  if (value == null || value === "") return DEFAULT_SEARCH_LIMIT;
  if (typeof value === "boolean") {
    throw new Error(`limit must be a whole number from 1 to ${MAX_SEARCH_LIMIT}.`);
  }
  const number = typeof value === "number" ? value : typeof value === "string" ? Number(value.trim()) : NaN;
  if (!Number.isInteger(number) || number < 1 || number > MAX_SEARCH_LIMIT) {
    throw new Error(`limit must be a whole number from 1 to ${MAX_SEARCH_LIMIT}.`);
  }
  return number;
}

function scoreProduct(product, words) {
  const bag = new Set(tokens([
    product.id,
    product.name,
    product.finish,
    product.use,
    product.colour,
    product.description,
    product.tin_litres,
  ].join(" ")));
  const nameBag = new Set(tokens(`${product.id} ${product.name}`));
  let score = 0;
  for (const word of words) {
    if (!bag.has(word)) continue;
    score += 1;
    if (nameBag.has(word)) score += 2;
  }
  return score;
}

function publicProduct(product) {
  return {
    id: product.id,
    name: product.name,
    finish: product.finish,
    use: product.use,
    colour: product.colour,
    description: product.description,
    tin_litres: product.tin_litres,
    price_ngn: product.price_ngn,
    coverage_m2_per_litre: product.coverage_m2_per_litre,
  };
}

function summarize(query, products) {
  if (products.length === 0) {
    return `No sample products match "${query}". This catalog is water-based emulsion only.`;
  }
  const listed = products.map((product) => {
    return `${product.name} ${product.tin_litres} L (${product.id}) at ${formatNaira(product.price_ngn)}`;
  });
  return `Sample matches for "${query}": ${listed.join("; ")}.`;
}

/**
 * @param {object} input
 * @param {{ notice?: string, products: object[] }} catalog
 */
export function searchProducts(input = {}, catalog) {
  if (!catalog || !Array.isArray(catalog.products)) {
    throw new Error("A product catalog is required.");
  }

  const query = readQuery(input.query);
  const limit = readLimit(input.limit);
  const words = queryWords(query);
  const products = catalog.products
    .map((product) => ({ product, score: scoreProduct(product, words) }))
    .filter((item) => item.score > 0)
    .sort((a, b) => b.score - a.score || a.product.name.localeCompare(b.product.name) || a.product.tin_litres - b.product.tin_litres)
    .slice(0, limit)
    .map((item) => publicProduct(item.product));

  return {
    sample_data: true,
    price_notice: catalog.notice ?? null,
    query,
    count: products.length,
    products,
    summary: summarize(query, products),
  };
}
