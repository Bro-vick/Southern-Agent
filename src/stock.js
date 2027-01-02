import { readFileSync } from "node:fs";
import { fileURLToPath } from "node:url";
import { getCatalog, listProducts } from "./catalog.js";

/**
 * Sample warehouse lookup. Pure function: no network and no model.
 * Six tins or fewer, but more than zero, counts as low stock.
 */
export const LOW_STOCK_TINS = 6;

/** An order check accepts at most this many lines, before duplicate ids are merged. */
export const MAX_ORDER_LINES = 10;

/** Default tin count used by list_low_stock when the caller omits a threshold. */
export const DEFAULT_LOW_STOCK_THRESHOLD = 5;

export const MAX_LOW_STOCK_THRESHOLD = 100;

/** Default restock target used by suggest_restock when the caller omits target_tins. */
export const DEFAULT_RESTOCK_TARGET = 20;

export const MAX_RESTOCK_TARGET = 200;

export const RESTOCK_NOTE = "This is a suggestion, not a purchase order.";

export function loadStock(data, catalog) {
  if (!data || typeof data.notice !== "string" || !data.notice.toLowerCase().includes("sample")) {
    throw new Error("Stock notice must say this is sample data.");
  }
  if (!Array.isArray(data.items) || data.items.length === 0) {
    throw new Error("Stock needs at least one item.");
  }

  const ids = new Set();
  for (const item of data.items) {
    if (!item || typeof item.product_id !== "string" || item.product_id === "") {
      throw new Error("Each stock row needs a product_id.");
    }
    if (ids.has(item.product_id)) {
      throw new Error(`Duplicate stock row for ${item.product_id}.`);
    }
    ids.add(item.product_id);
    if (!Number.isInteger(item.tins_on_hand) || item.tins_on_hand < 0) {
      throw new Error(`${item.product_id} needs a whole number of tins, zero or more.`);
    }
  }

  if (catalog?.products) {
    const catalogIds = new Set(catalog.products.map((product) => product.id));
    for (const id of catalogIds) {
      if (!ids.has(id)) throw new Error(`Stock is missing ${id}.`);
    }
    for (const id of ids) {
      if (!catalogIds.has(id)) throw new Error(`Stock lists unknown product ${id}.`);
    }
  }

  return data;
}

let cachedStock;

export function getStock() {
  if (!cachedStock) {
    const stockPath = fileURLToPath(new URL("./data/stock.json", import.meta.url));
    cachedStock = loadStock(JSON.parse(readFileSync(stockPath, "utf8")), getCatalog());
  }
  return cachedStock;
}

function readRequestedTins(value) {
  if (value == null || value === "") return 1;
  if (typeof value === "boolean") {
    throw new Error("tins must be a whole number from 1 to 500.");
  }
  const number = typeof value === "number" ? value : typeof value === "string" ? Number(value.trim()) : NaN;
  if (!Number.isInteger(number) || number < 1 || number > 500) {
    throw new Error("tins must be a whole number from 1 to 500.");
  }
  return number;
}

function resolveProduct(catalog, productId) {
  if (productId == null || productId === "") {
    const choices = catalog.products.map((product) => product.id).join(", ");
    throw new Error(`product_id is required. Choose one of: ${choices}.`);
  }
  if (typeof productId !== "string") {
    throw new Error("product_id must be a string.");
  }
  const product = catalog.products.find((item) => item.id === productId);
  if (!product) {
    const choices = catalog.products.map((item) => item.id).join(", ");
    throw new Error(`Unknown product "${productId}". Choose one of: ${choices}.`);
  }
  return product;
}

function statusFor(onHand, requested) {
  if (onHand === 0) return "out_of_stock";
  if (onHand < requested) return "not_enough";
  if (onHand <= LOW_STOCK_TINS) return "low";
  return "in_stock";
}

function tinWord(count) {
  return count === 1 ? "tin" : "tins";
}

function buildSummary({ product, onHand, requested, status, shortfall }) {
  const name = `${product.name} (${product.tin_litres} L)`;
  const sentences = [`Sample warehouse has ${onHand} ${tinWord(onHand)} of ${name}.`];

  if (status === "out_of_stock") {
    sentences.push("Nothing is available to sell.");
  } else if (status === "not_enough") {
    sentences.push(`That is ${shortfall} ${tinWord(shortfall)} short of the ${requested} ${tinWord(requested)} asked for.`);
  } else if (status === "low") {
    sentences.push(`That covers the ${requested} ${tinWord(requested)} asked for, and the level is low (${LOW_STOCK_TINS} or fewer).`);
  } else {
    sentences.push(`That covers the ${requested} ${tinWord(requested)} asked for.`);
  }

  sentences.push("This is sample stock, not a live warehouse count.");
  return sentences.join(" ");
}

/**
 * @param {object} input
 * @param {{ catalog: { products: object[] }, stock: { notice: string, items: object[] } }} sources
 */
export function checkStock(input = {}, { catalog, stock } = {}) {
  if (!catalog?.products || !stock?.items) {
    throw new Error("A catalog and a stock list are required.");
  }

  const product = resolveProduct(catalog, input.product_id);
  const requested = readRequestedTins(input.tins);
  const row = stock.items.find((item) => item.product_id === product.id);
  if (!row) {
    throw new Error(`No sample stock row for ${product.id}.`);
  }

  const onHand = row.tins_on_hand;
  const status = statusFor(onHand, requested);
  const shortfall = Math.max(0, requested - onHand);

  return {
    sample_data: true,
    stock_notice: stock.notice,
    product: {
      id: product.id,
      name: product.name,
      finish: product.finish,
      colour: product.colour,
      tin_litres: product.tin_litres,
    },
    tins_on_hand: onHand,
    tins_requested: requested,
    can_fill: onHand >= requested,
    shortfall_tins: shortfall,
    low_stock_tins: LOW_STOCK_TINS,
    status,
    summary: buildSummary({ product, onHand, requested, status, shortfall }),
  };
}

function readOrderTins(value) {
  if (typeof value === "boolean" || value == null || value === "") {
    throw new Error("tins must be a whole number from 1 to 500.");
  }
  const number = typeof value === "number" ? value : typeof value === "string" ? Number(value.trim()) : NaN;
  if (!Number.isInteger(number) || number < 1 || number > 500) {
    throw new Error("tins must be a whole number from 1 to 500.");
  }
  return number;
}

/**
 * Check several order lines against the sample warehouse.
 * Duplicate product ids are merged by adding their tin counts first.
 * Each merged line is then checked with checkStock.
 *
 * @param {{ lines?: object[] }} input
 * @param {{ catalog: { products: object[] }, stock: { notice: string, items: object[] } }} sources
 */
export function checkOrderStock(input = {}, sources = {}) {
  if (!sources.catalog?.products || !sources.stock?.items) {
    throw new Error("A catalog and a stock list are required.");
  }
  if (!Array.isArray(input.lines) || input.lines.length === 0) {
    throw new Error("lines must be a non-empty array.");
  }
  if (input.lines.length > MAX_ORDER_LINES) {
    throw new Error(`lines must contain at most ${MAX_ORDER_LINES} lines.`);
  }

  const merged = [];
  const indexById = new Map();

  for (const line of input.lines) {
    if (!line || typeof line !== "object" || Array.isArray(line)) {
      throw new Error("Each order line must be an object.");
    }
    const tins = readOrderTins(line.tins);
    const id = line.product_id;
    const existing = typeof id === "string" ? indexById.get(id) : undefined;
    if (existing != null) {
      merged[existing].tins += tins;
    } else {
      if (typeof id === "string") indexById.set(id, merged.length);
      merged.push({ product_id: id, tins });
    }
  }

  const lines = merged.map((line) => {
    const checked = checkStock({ product_id: line.product_id, tins: line.tins }, sources);
    return {
      product_id: checked.product.id,
      name: checked.product.name,
      tin_litres: checked.product.tin_litres,
      tins_requested: checked.tins_requested,
      tins_on_hand: checked.tins_on_hand,
      can_fill: checked.can_fill,
      shortfall_tins: checked.shortfall_tins,
    };
  });

  const shortLines = lines
    .filter((line) => !line.can_fill)
    .map((line) => ({
      product_id: line.product_id,
      name: line.name,
      tin_litres: line.tin_litres,
      shortfall_tins: line.shortfall_tins,
    }));

  return {
    sample_data: true,
    stock_notice: sources.stock.notice,
    can_fill_order: shortLines.length === 0,
    lines: lines.map(({ shortfall_tins, ...line }) => line),
    short_lines: shortLines,
  };
}

function readThreshold(value) {
  if (value == null || value === "") return DEFAULT_LOW_STOCK_THRESHOLD;
  if (typeof value === "boolean") {
    throw new Error(`threshold must be a whole number from 0 to ${MAX_LOW_STOCK_THRESHOLD}.`);
  }
  const number = typeof value === "number" ? value : typeof value === "string" ? Number(value.trim()) : NaN;
  if (!Number.isInteger(number) || number < 0 || number > MAX_LOW_STOCK_THRESHOLD) {
    throw new Error(`threshold must be a whole number from 0 to ${MAX_LOW_STOCK_THRESHOLD}.`);
  }
  return number;
}

function tinsOnHand(stock, productId) {
  const row = stock.items.find((item) => item.product_id === productId);
  return row ? row.tins_on_hand : 0;
}

/**
 * List sample catalog products at or below a tin threshold.
 * A missing stock row counts as 0. Lowest stock comes first.
 *
 * @param {{ threshold?: number }} input
 * @param {{ catalog: { products: object[] }, stock: { notice: string, items: object[] } }} sources
 */
export function listLowStock(input = {}, { catalog, stock } = {}) {
  if (!catalog?.products || !stock?.items) {
    throw new Error("A catalog and a stock list are required.");
  }

  const threshold = readThreshold(input.threshold);
  const products = catalog.products
    .map((product) => ({
      product_id: product.id,
      name: product.name,
      tin_litres: product.tin_litres,
      tins_on_hand: tinsOnHand(stock, product.id),
    }))
    .filter((product) => product.tins_on_hand <= threshold)
    .sort((a, b) => a.tins_on_hand - b.tins_on_hand || a.name.localeCompare(b.name) || a.tin_litres - b.tin_litres);

  return {
    sample_data: true,
    stock_notice: stock.notice,
    threshold,
    count: products.length,
    products,
  };
}

function readTargetTins(value) {
  if (value == null || value === "") return DEFAULT_RESTOCK_TARGET;
  if (typeof value === "boolean") {
    throw new Error(`target_tins must be a whole number from 1 to ${MAX_RESTOCK_TARGET}.`);
  }
  const number = typeof value === "number" ? value : typeof value === "string" ? Number(value.trim()) : NaN;
  if (!Number.isInteger(number) || number < 1 || number > MAX_RESTOCK_TARGET) {
    throw new Error(`target_tins must be a whole number from 1 to ${MAX_RESTOCK_TARGET}.`);
  }
  return number;
}

/**
 * Suggest a restock for products at or below the low-stock threshold.
 * Reuses listLowStock, then maps each low product to tins to order.
 *
 * @param {{ threshold?: number, target_tins?: number }} input
 * @param {{ catalog: { notice: string, products: object[] }, stock: { notice: string, items: object[] } }} sources
 */
export function suggestRestock(input = {}, sources = {}) {
  const low = listLowStock({ threshold: input.threshold }, sources);
  const target = readTargetTins(input.target_tins);
  if (target <= low.threshold) {
    throw new Error("target_tins must be greater than the threshold.");
  }

  const lines = low.products.map((product) => {
    const catalogProduct = sources.catalog.products.find((item) => item.id === product.product_id);
    const tinsToOrder = target - product.tins_on_hand;
    return {
      product_id: product.product_id,
      name: product.name,
      tin_litres: product.tin_litres,
      tins_on_hand: product.tins_on_hand,
      tins_to_order: tinsToOrder,
      sample_cost_ngn: tinsToOrder * catalogProduct.price_ngn,
    };
  });

  let totalTins = 0;
  let sampleTotal = 0;
  for (const line of lines) {
    totalTins += line.tins_to_order;
    sampleTotal += line.sample_cost_ngn;
  }

  return {
    sample_data: true,
    stock_notice: sources.stock.notice,
    price_notice: sources.catalog.notice,
    note: RESTOCK_NOTE,
    threshold: low.threshold,
    target_tins: target,
    lines,
    total_tins_to_order: totalTins,
    sample_total_ngn: sampleTotal,
  };
}

function toolFilterQuery(input) {
  const query = {};
  if (Object.prototype.hasOwnProperty.call(input, "finish")) query.finish = input.finish;
  if (Object.prototype.hasOwnProperty.call(input, "use")) query.use = input.use;
  return query;
}

/**
 * Sample warehouse summary for the filtered catalog.
 * Totals are built with reduce. A missing stock row counts as 0.
 *
 * @param {{ finish?: string, use?: string }} input
 * @param {{ catalog: object, stock: object }} sources
 */
export function inventorySummary(input = {}, { catalog, stock } = {}) {
  if (!catalog?.products || !stock?.items) {
    throw new Error("A catalog and a stock list are required.");
  }

  let listed;
  try {
    listed = listProducts(catalog, toolFilterQuery(input), stock);
  } catch (err) {
    if (err?.status === 400) throw new Error(err.message);
    throw err;
  }

  const rows = listed.products.map((product) => {
    const tins = product.tins_on_hand == null ? 0 : product.tins_on_hand;
    return {
      finish: product.finish,
      tins_on_hand: tins,
      litres_on_hand: tins * product.tin_litres,
      sample_value_ngn: tins * product.price_ngn,
    };
  });

  const totals = rows.reduce(
    (sum, row) => ({
      product_count: sum.product_count + 1,
      total_tins_on_hand: sum.total_tins_on_hand + row.tins_on_hand,
      total_litres_on_hand: sum.total_litres_on_hand + row.litres_on_hand,
      sample_stock_value_ngn: sum.sample_stock_value_ngn + row.sample_value_ngn,
      out_of_stock_count: sum.out_of_stock_count + (row.tins_on_hand === 0 ? 1 : 0),
    }),
    {
      product_count: 0,
      total_tins_on_hand: 0,
      total_litres_on_hand: 0,
      sample_stock_value_ngn: 0,
      out_of_stock_count: 0,
    },
  );

  const byFinish = rows.reduce((groups, row) => {
    const current = groups[row.finish] ?? { finish: row.finish, tins_on_hand: 0, sample_value_ngn: 0 };
    current.tins_on_hand += row.tins_on_hand;
    current.sample_value_ngn += row.sample_value_ngn;
    groups[row.finish] = current;
    return groups;
  }, {});

  return {
    sample_data: true,
    stock_notice: stock.notice,
    price_notice: catalog.notice,
    ...totals,
    by_finish: Object.values(byFinish),
  };
}
