import { getCatalog } from "./catalog.js";
import { round2, tinsNeeded } from "./paint.js";

/**
 * Cheapest mix of tin sizes for one paint line.
 * The search is small: for each count of the larger tins, fill the rest
 * with the smaller tin, then keep the cheapest mix that covers the litres.
 */

export const MAX_LITRES = 10_000;

function readLitres(value) {
  if (typeof value === "boolean" || value == null || value === "") {
    throw new Error("litres must be a number.");
  }
  const litres = typeof value === "number" ? value : typeof value === "string" ? Number(value.trim()) : NaN;
  if (!Number.isFinite(litres) || litres <= 0 || litres > MAX_LITRES) {
    throw new Error(`litres must be greater than 0 and at most ${MAX_LITRES}.`);
  }
  return litres;
}

function resolveProduct(products, productId) {
  if (typeof productId !== "string" || productId.trim() === "") {
    throw new Error("product_id must be a catalog id.");
  }
  const product = products.find((item) => item.id === productId);
  if (!product) {
    const choices = products.map((item) => item.id).join(", ");
    throw new Error(`Unknown product "${productId}". Choose one of: ${choices}.`);
  }
  return product;
}

function betterMix(candidate, current) {
  if (!current) return true;
  if (candidate.total_cost_ngn !== current.total_cost_ngn) {
    return candidate.total_cost_ngn < current.total_cost_ngn;
  }
  if (candidate.tinCount !== current.tinCount) {
    return candidate.tinCount < current.tinCount;
  }
  return candidate.leftover_litres < current.leftover_litres;
}

function mixFor(sizes, litres) {
  const ordered = [...sizes].sort((a, b) => b.tin_litres - a.tin_litres);
  let best = null;

  function consider(counts) {
    const bought = ordered.reduce((sum, size, index) => sum + counts[index] * size.tin_litres, 0);
    if (bought + 1e-9 < litres) return;
    const tinCount = counts.reduce((sum, count) => sum + count, 0);
    const totalCost = ordered.reduce((sum, size, index) => sum + counts[index] * size.price_ngn, 0);
    const candidate = {
      counts,
      tinCount,
      total_litres_bought: round2(bought),
      leftover_litres: round2(bought - litres),
      total_cost_ngn: totalCost,
    };
    if (betterMix(candidate, best)) best = candidate;
  }

  if (ordered.length === 1) {
    consider([tinsNeeded(litres, ordered[0].tin_litres)]);
    return { ordered, best };
  }

  const large = ordered[0];
  const small = ordered[1];
  const maxLarge = tinsNeeded(litres, large.tin_litres);
  for (let largeTins = 0; largeTins <= maxLarge; largeTins += 1) {
    const covered = largeTins * large.tin_litres;
    const smallTins = covered >= litres ? 0 : tinsNeeded(litres - covered, small.tin_litres);
    consider([largeTins, smallTins]);
  }

  return { ordered, best };
}

/**
 * @param {{ product_id?: string, litres?: number }} input
 * @param {{ notice: string, products: object[] }} [catalog]
 */
export function recommendTinMix(input = {}, catalog = getCatalog()) {
  if (!catalog || !Array.isArray(catalog.products)) {
    throw new Error("A product catalog is required.");
  }

  const product = resolveProduct(catalog.products, input.product_id);
  const litres = readLitres(input.litres);
  const family = catalog.products.filter((item) => item.line === product.line);
  const { ordered, best } = mixFor(family, litres);
  const singleTins = tinsNeeded(litres, product.tin_litres);
  const singleCost = singleTins * product.price_ngn;

  return {
    sample_data: true,
    currency: "NGN",
    price_notice: catalog.notice,
    product_id: product.id,
    line: product.line,
    name: product.name,
    finish: product.finish,
    litres_requested: litres,
    mix: ordered
      .map((size, index) => ({
        product_id: size.id,
        name: size.name,
        tin_litres: size.tin_litres,
        tins: best.counts[index],
        subtotal_ngn: best.counts[index] * size.price_ngn,
      }))
      .filter((row) => row.tins > 0),
    total_litres_bought: best.total_litres_bought,
    leftover_litres: best.leftover_litres,
    total_cost_ngn: best.total_cost_ngn,
    single_size_cost_ngn: singleCost,
    savings_ngn: Math.max(0, singleCost - best.total_cost_ngn),
    note: catalog.notice,
  };
}
