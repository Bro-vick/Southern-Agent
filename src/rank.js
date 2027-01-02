import { listProducts } from "./catalog.js";
import { publicComparison } from "./compare.js";

/**
 * Rank sample catalog products by cost per square metre.
 * Filtering comes from listProducts. The per-litre and per-m² figures
 * come from the same helper compare_products uses.
 */

export const MAX_RANKED_PAINTS = 10;

function toolQuery(input) {
  const query = {};
  if (Object.prototype.hasOwnProperty.call(input, "finish")) query.finish = input.finish;
  if (Object.prototype.hasOwnProperty.call(input, "use")) query.use = input.use;
  return query;
}

function asToolError(err) {
  if (err?.status === 400) {
    throw new Error(err.message);
  }
  throw err;
}

/**
 * @param {{ finish?: string, use?: string }} input
 * @param {{ notice: string, products: object[] }} catalog
 */
export function rankPaintsByValue(input = {}, catalog) {
  let listed;
  try {
    listed = listProducts(catalog, toolQuery(input));
  } catch (err) {
    asToolError(err);
  }

  const lines = listed.products
    .map((product) => {
      const value = publicComparison(product);
      return {
        product_id: value.id,
        name: value.name,
        finish: value.finish,
        tin_litres: value.tin_litres,
        price_ngn: value.price_ngn,
        price_per_litre_ngn: value.price_per_litre_ngn,
        cost_per_m2_ngn: value.cost_per_m2_ngn,
      };
    })
    .sort((a, b) => a.cost_per_m2_ngn - b.cost_per_m2_ngn)
    .slice(0, MAX_RANKED_PAINTS);

  return {
    sample_data: true,
    price_notice: catalog.notice,
    count: lines.length,
    lines,
  };
}
