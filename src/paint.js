/**
 * Room paint estimate. Pure function: no network and no model.
 * Walls only. Each door counts as 2 m² and each window as 1.5 m².
 */

/** A typical doorway, rounded so the estimate stays easy to check by hand. */
export const DOOR_AREA_M2 = 2;

/** A typical window, rounded. */
export const WINDOW_AREA_M2 = 1.5;

export const DEFAULT_PRODUCT_ID = "southern-standard-matt-20";

export const DEFAULT_COATS = 2;

export function round2(value) {
  return Math.round((value + Number.EPSILON) * 100) / 100;
}

export function formatNaira(amount) {
  const whole = Math.round(amount);
  const sign = whole < 0 ? "-" : "";
  const digits = Math.abs(whole).toString().replace(/\B(?=(\d{3})+(?!\d))/g, ",");
  return `${sign}₦${digits}`;
}

/**
 * How many tins cover this many litres.
 * An exact fit stays on that tin. 4.0 litres in a 4 L tin is 1 tin, not 2.
 */
export function tinsNeeded(litres, tinLitres) {
  if (!Number.isFinite(litres) || litres <= 0) return 0;
  if (!Number.isFinite(tinLitres) || tinLitres <= 0) {
    throw new Error("Tin size must be greater than 0.");
  }
  return Math.ceil(litres / tinLitres - 1e-9);
}

function readNumber(value, label) {
  if (typeof value === "boolean" || value == null) {
    throw new Error(`${label} must be a number.`);
  }
  const number = typeof value === "number" ? value : typeof value === "string" ? Number(value.trim()) : NaN;
  if (!Number.isFinite(number)) {
    throw new Error(`${label} must be a number.`);
  }
  return number;
}

function readDimension(value, label) {
  const number = readNumber(value, label);
  if (number <= 0 || number > 100) {
    throw new Error(`${label} must be greater than 0 and at most 100 metres.`);
  }
  return number;
}

function readWhole(value, label, { min, max, fallback }) {
  if (value == null || value === "") return fallback;
  const number = readNumber(value, label);
  if (!Number.isInteger(number) || number < min || number > max) {
    throw new Error(`${label} must be a whole number from ${min} to ${max}.`);
  }
  return number;
}

function resolveProduct(products, productId) {
  const id = productId == null || productId === "" ? DEFAULT_PRODUCT_ID : productId;
  if (typeof id !== "string") {
    throw new Error("product_id must be a string.");
  }
  const product = products.find((item) => item.id === id);
  if (!product) {
    const choices = products.map((item) => item.id).join(", ");
    throw new Error(`Unknown product "${id}". Choose one of: ${choices}.`);
  }
  return product;
}

function measureRoom(input, product) {
  if (!input || typeof input !== "object" || Array.isArray(input)) {
    throw new Error("Each room must be an object.");
  }
  const length = readDimension(input.length_m, "length_m");
  const width = readDimension(input.width_m, "width_m");
  const height = readDimension(input.height_m, "height_m");
  const coats = readWhole(input.coats, "coats", { min: 1, max: 5, fallback: DEFAULT_COATS });
  const doors = readWhole(input.doors, "doors", { min: 0, max: 20, fallback: 0 });
  const windows = readWhole(input.windows, "windows", { min: 0, max: 20, fallback: 0 });

  const gross = 2 * (length + width) * height;
  const openings = doors * DOOR_AREA_M2 + windows * WINDOW_AREA_M2;
  const net = Math.max(0, gross - openings);
  const paintable = net * coats;
  const litres = paintable === 0 ? 0 : round2(paintable / product.coverage_m2_per_litre);

  return { coats, doors, windows, gross, openings, net, paintable, litres };
}

function quoteFor(product, paintableArea) {
  const litres = paintableArea === 0 ? 0 : round2(paintableArea / product.coverage_m2_per_litre);
  const tins = tinsNeeded(litres, product.tin_litres);
  return {
    product_id: product.id,
    name: product.name,
    tin_litres: product.tin_litres,
    litres_needed: litres,
    tins_needed: tins,
    litres_to_buy: round2(tins * product.tin_litres),
    price_per_tin_ngn: product.price_ngn,
    total_cost_ngn: tins * product.price_ngn,
  };
}

function tinWord(count) {
  return count === 1 ? "tin" : "tins";
}

function buildSummary({ product, wallArea, coats, quote, alternatives, note }) {
  const sentences = [
    `Paintable wall area is ${wallArea} m².`,
    `${coats} ${coats === 1 ? "coat" : "coats"} of ${product.name} need ${quote.litres_needed} litres.`,
    `Buy ${quote.tins_needed} ${tinWord(quote.tins_needed)} of ${product.tin_litres} L for ${formatNaira(quote.total_cost_ngn)} (sample price).`,
    "Ceiling is not included.",
  ];

  if (alternatives.length > 0) {
    const other = alternatives[0];
    sentences.splice(
      3,
      0,
      `The ${other.tin_litres} L tin of the same paint would take ${other.tins_needed} ${tinWord(other.tins_needed)}, ${formatNaira(other.total_cost_ngn)}.`,
    );
  }

  if (note) sentences.push(note);
  return sentences.join(" ");
}

/**
 * @param {object} input Room measurements from the model.
 * @param {{ notice: string, products: object[] }} catalog Sample product list.
 */
export function calculatePaint(input = {}, catalog) {
  if (!catalog || !Array.isArray(catalog.products)) {
    throw new Error("A product catalog is required.");
  }

  const product = resolveProduct(catalog.products, input.product_id);
  const { coats, doors, windows, gross, openings, net, paintable } = measureRoom(input, product);
  const quote = quoteFor(product, paintable);
  const alternatives = catalog.products
    .filter((item) => item.line === product.line && item.id !== product.id)
    .map((item) => quoteFor(item, paintable))
    .sort((a, b) => a.total_cost_ngn - b.total_cost_ngn || a.tin_litres - b.tin_litres);

  const note = net === 0
    ? "Openings are larger than the walls, so the paintable area is 0. Check the door and window counts."
    : null;

  const wallArea = round2(net);

  return {
    sample_data: true,
    currency: "NGN",
    price_notice: catalog.notice,
    product: {
      id: product.id,
      name: product.name,
      finish: product.finish,
      use: product.use,
      colour: product.colour,
      tin_litres: product.tin_litres,
      price_ngn: product.price_ngn,
      coverage_m2_per_litre: product.coverage_m2_per_litre,
    },
    gross_wall_area_m2: round2(gross),
    openings_area_m2: round2(openings),
    wall_area_m2: wallArea,
    coats,
    litres_needed: quote.litres_needed,
    tins_needed: quote.tins_needed,
    tin_litres: quote.tin_litres,
    litres_to_buy: quote.litres_to_buy,
    price_per_tin_ngn: quote.price_per_tin_ngn,
    total_cost_ngn: quote.total_cost_ngn,
    assumptions: {
      door_area_m2: DOOR_AREA_M2,
      window_area_m2: WINDOW_AREA_M2,
      doors,
      windows,
      ceiling_included: false,
    },
    alternatives,
    note,
    summary: buildSummary({ product, wallArea, coats, quote, alternatives, note }),
  };
}

export const MAX_ROOMS = 20;

function readRoomName(value, index) {
  if (value == null || value === "") return `Room ${index + 1}`;
  if (typeof value !== "string") {
    throw new Error("name must be a string.");
  }
  const name = value.trim();
  return name || `Room ${index + 1}`;
}

/**
 * Price several rooms as one purchase.
 * Litres are summed first. Tins are rounded up once, on that total,
 * so two rooms that fit in one tin are not charged as two tins.
 *
 * @param {{ product_id?: string, rooms?: object[] }} input
 * @param {{ notice: string, products: object[] }} catalog
 */
export function calculateMultiRoom(input = {}, catalog) {
  if (!catalog || !Array.isArray(catalog.products)) {
    throw new Error("A product catalog is required.");
  }
  if (!Array.isArray(input.rooms) || input.rooms.length === 0) {
    throw new Error("rooms must be a non-empty array.");
  }
  if (input.rooms.length > MAX_ROOMS) {
    throw new Error(`rooms must contain at most ${MAX_ROOMS} rooms.`);
  }

  const product = resolveProduct(catalog.products, input.product_id);
  const rooms = input.rooms.map((room, index) => {
    const measured = measureRoom(room, product);
    return {
      name: readRoomName(room?.name, index),
      paintable_area_m2: round2(measured.net),
      litres: measured.litres,
    };
  });

  const totalPaintable = round2(rooms.reduce((sum, room) => sum + room.paintable_area_m2, 0));
  const totalLitres = round2(rooms.reduce((sum, room) => sum + room.litres, 0));
  const tins = tinsNeeded(totalLitres, product.tin_litres);

  return {
    sample_data: true,
    currency: "NGN",
    price_notice: catalog.notice,
    product: {
      id: product.id,
      name: product.name,
      finish: product.finish,
      use: product.use,
      colour: product.colour,
      tin_litres: product.tin_litres,
      price_ngn: product.price_ngn,
      coverage_m2_per_litre: product.coverage_m2_per_litre,
    },
    rooms,
    total_paintable_area_m2: totalPaintable,
    total_litres: totalLitres,
    tins_needed: tins,
    sample_cost_ngn: tins * product.price_ngn,
    note: catalog.notice,
  };
}
