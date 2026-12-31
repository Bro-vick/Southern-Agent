import { calculateMultiRoom, calculatePaint, formatNaira } from "./paint.js";
import { priceOrder } from "./priceOrder.js";
import { checkStock } from "./stock.js";

/**
 * A copyable sample quote. The numbers come from calculatePaint.
 * The warning is fixed text. The model cannot pass a different one.
 */
export const SAMPLE_QUOTE_WARNING =
  "Sample prices only. This is not a factory quotation. Confirm with Southern Paints in Port Harcourt before you charge a customer.";

function readCustomerName(value) {
  if (value == null || value === "") return "Customer";
  if (typeof value !== "string") {
    throw new Error("customer_name must be text.");
  }
  const name = value.trim().replace(/\s+/g, " ");
  if (!name) return "Customer";
  if (name.length > 80) {
    throw new Error("customer_name must be 80 characters or fewer.");
  }
  if (!/^[\p{L}\p{M}\p{N} .'-]+$/u.test(name)) {
    throw new Error("customer_name can use letters, numbers, spaces, apostrophes, and hyphens.");
  }
  return name;
}

function displayNumber(value) {
  const number = typeof value === "number" ? value : Number(String(value).trim());
  return String(number);
}

function tinWord(count) {
  return count === 1 ? "tin" : "tins";
}

function stockPhrase(stockResult) {
  const status = {
    in_stock: "in stock",
    low: "low stock",
    not_enough: "not enough on hand",
    out_of_stock: "out of stock",
  }[stockResult.status];
  return `Sample warehouse: ${stockResult.tins_on_hand} ${tinWord(stockResult.tins_on_hand)} on hand for this product. This quote needs ${stockResult.tins_requested} ${tinWord(stockResult.tins_requested)} (${status}).`;
}

function renderQuote({ customerName, length, width, height, estimate, stockResult }) {
  const product = estimate.product;
  const lines = [
    "Southern Paints Nigerian Limited",
    "Port Harcourt",
    "Sample quote",
    "",
    `For: ${customerName}`,
    `Room: ${displayNumber(length)} m × ${displayNumber(width)} m × ${displayNumber(height)} m, ${estimate.coats} ${estimate.coats === 1 ? "coat" : "coats"}, ${estimate.assumptions.doors} ${estimate.assumptions.doors === 1 ? "door" : "doors"}, ${estimate.assumptions.windows} ${estimate.assumptions.windows === 1 ? "window" : "windows"}`,
    "Ceiling: not included",
    "",
    `${product.name}, ${product.colour}, ${product.tin_litres} L tin`,
    `Paintable wall area: ${estimate.wall_area_m2} m²`,
    `Paint needed: ${estimate.litres_needed} litres`,
    `Buy: ${estimate.tins_needed} ${tinWord(estimate.tins_needed)} of ${estimate.tin_litres} L`,
    `Sample total: ${formatNaira(estimate.total_cost_ngn)}`,
  ];

  if (estimate.alternatives.length > 0) {
    const other = estimate.alternatives[0];
    lines.push(
      `Other tin: ${other.tin_litres} L, ${other.tins_needed} ${tinWord(other.tins_needed)}, ${formatNaira(other.total_cost_ngn)} (sample price).`,
    );
  }

  if (estimate.note) lines.push(estimate.note);

  if (stockResult) {
    lines.push("", stockPhrase(stockResult));
  }

  lines.push("", SAMPLE_QUOTE_WARNING);
  return lines.join("\n");
}

/**
 * @param {object} input Room measurements plus an optional customer_name.
 * @param {{ catalog: object, stock?: object }} sources
 */
export function draftQuote(input = {}, { catalog, stock } = {}) {
  const estimate = calculatePaint(input, catalog);
  const customerName = readCustomerName(input.customer_name);

  let stockResult = null;
  if (stock && estimate.tins_needed > 0) {
    stockResult = checkStock(
      { product_id: estimate.product.id, tins: estimate.tins_needed },
      { catalog, stock },
    );
  }

  const text = renderQuote({
    customerName,
    length: input.length_m,
    width: input.width_m,
    height: input.height_m,
    estimate,
    stockResult,
  });

  if (!text.includes(SAMPLE_QUOTE_WARNING)) {
    throw new Error("Quote text is missing the sample-price warning.");
  }

  return {
    sample_data: true,
    warning: SAMPLE_QUOTE_WARNING,
    customer_name: customerName,
    calculation: {
      product_id: estimate.product.id,
      product_name: estimate.product.name,
      wall_area_m2: estimate.wall_area_m2,
      litres_needed: estimate.litres_needed,
      tins_needed: estimate.tins_needed,
      tin_litres: estimate.tin_litres,
      total_cost_ngn: estimate.total_cost_ngn,
    },
    stock: stockResult
      ? {
          tins_on_hand: stockResult.tins_on_hand,
          tins_requested: stockResult.tins_requested,
          can_fill: stockResult.can_fill,
          status: stockResult.status,
        }
      : null,
    text,
  };
}

function renderMultiRoomQuote({ customerName, estimate, stockResult }) {
  const product = estimate.product;
  const lines = [
    "Southern Paints Nigerian Limited",
    "Port Harcourt",
    "Sample quote",
    "",
    `For: ${customerName}`,
  ];

  for (const room of estimate.rooms) {
    lines.push(`${room.name}: ${room.paintable_area_m2} m², ${room.litres} L`);
  }

  lines.push(
    "Ceiling: not included",
    "",
    `${product.name}, ${product.colour}, ${product.tin_litres} L tin`,
    `Total paintable wall area: ${estimate.total_paintable_area_m2} m²`,
    `Paint needed: ${estimate.total_litres} litres`,
    `Buy: ${estimate.tins_needed} ${tinWord(estimate.tins_needed)} of ${product.tin_litres} L`,
    `Sample total: ${formatNaira(estimate.sample_cost_ngn)}`,
  );

  if (stockResult) {
    lines.push("", stockPhrase(stockResult));
  }

  lines.push("", SAMPLE_QUOTE_WARNING);
  return lines.join("\n");
}

/**
 * @param {{ customer_name?: string, product_id?: string, rooms?: object[] }} input
 * @param {{ catalog: object, stock?: object }} sources
 */
export function draftMultiRoomQuote(input = {}, { catalog, stock } = {}) {
  const estimate = calculateMultiRoom(input, catalog);
  const customerName = readCustomerName(input.customer_name);

  let stockResult = null;
  if (stock && estimate.tins_needed > 0) {
    stockResult = checkStock(
      { product_id: estimate.product.id, tins: estimate.tins_needed },
      { catalog, stock },
    );
  }

  const text = renderMultiRoomQuote({ customerName, estimate, stockResult });
  if (!text.includes(SAMPLE_QUOTE_WARNING)) {
    throw new Error("Quote text is missing the sample-price warning.");
  }

  return {
    sample_data: true,
    warning: SAMPLE_QUOTE_WARNING,
    customer_name: customerName,
    calculation: {
      product_id: estimate.product.id,
      product_name: estimate.product.name,
      rooms: estimate.rooms,
      total_paintable_area_m2: estimate.total_paintable_area_m2,
      total_litres: estimate.total_litres,
      tins_needed: estimate.tins_needed,
      tin_litres: estimate.product.tin_litres,
      sample_cost_ngn: estimate.sample_cost_ngn,
    },
    stock: stockResult
      ? {
          tins_on_hand: stockResult.tins_on_hand,
          tins_requested: stockResult.tins_requested,
          can_fill: stockResult.can_fill,
          status: stockResult.status,
        }
      : null,
    quote_text: text,
    text,
  };
}

function orderStockPhrase(priced) {
  if (priced.can_fill_order) {
    return "Sample warehouse: this order can be filled.";
  }
  const short = priced.short_lines
    .map((line) => `${line.name} ${line.tin_litres} L is short ${line.shortfall_tins} ${tinWord(line.shortfall_tins)}`)
    .join("; ");
  return `Sample warehouse: cannot fill. ${short}.`;
}

function renderOrderQuote({ customerName, priced }) {
  const lines = [
    "Southern Paints Nigerian Limited",
    "Port Harcourt",
    "Sample quote",
    "",
    `For: ${customerName}`,
    "",
  ];

  for (const line of priced.lines) {
    lines.push(
      `${line.name}, ${line.tin_litres} L: ${line.tins} ${tinWord(line.tins)} × ${formatNaira(line.unit_price_ngn)} = ${formatNaira(line.line_total_ngn)}`,
    );
  }

  lines.push(
    "",
    `Total tins: ${priced.total_tins}`,
    `Total litres: ${priced.total_litres}`,
    `Sample total: ${formatNaira(priced.sample_grand_total_ngn)}`,
    "",
    orderStockPhrase(priced),
    "",
    SAMPLE_QUOTE_WARNING,
  );
  return lines.join("\n");
}

/**
 * Copyable sample quote for a multi-line order.
 * Pricing and stock come from priceOrder. This function only formats the text.
 *
 * @param {{ lines?: object[], customer_name?: string }} input
 * @param {{ catalog: object, stock: object }} sources
 */
export function draftOrderQuote(input = {}, sources = {}) {
  const priced = priceOrder(input, sources);
  const customerName = readCustomerName(input.customer_name);
  const text = renderOrderQuote({ customerName, priced });

  if (!text.includes(SAMPLE_QUOTE_WARNING)) {
    throw new Error("Quote text is missing the sample-price warning.");
  }

  return {
    sample_data: true,
    warning: SAMPLE_QUOTE_WARNING,
    customer_name: customerName,
    total_tins: priced.total_tins,
    total_litres: priced.total_litres,
    sample_grand_total_ngn: priced.sample_grand_total_ngn,
    can_fill_order: priced.can_fill_order,
    text,
  };
}
