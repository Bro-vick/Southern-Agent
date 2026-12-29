import { calculatePaint } from "./paint.js";
import { recommendTinMix } from "./tinMix.js";

/**
 * Find paint lines whose cheapest tin mix fits a budget.
 * Room litres come from calculatePaint. The mix comes from recommendTinMix.
 */

function readBudget(value) {
  if (typeof value === "boolean" || value == null || value === "") {
    throw new Error("budget_ngn must be a number.");
  }
  const budget = typeof value === "number" ? value : typeof value === "string" ? Number(value.trim()) : NaN;
  if (!Number.isFinite(budget) || budget <= 0) {
    throw new Error("budget_ngn must be a positive number.");
  }
  return budget;
}

function shortMix(mix) {
  return mix.map((row) => ({
    product_id: row.product_id,
    tin_litres: row.tin_litres,
    tins: row.tins,
  }));
}

/**
 * @param {object} input Room measurements plus budget_ngn.
 * @param {{ notice: string, products: object[] }} catalog
 */
export function findPaintsWithinBudget(input = {}, catalog) {
  if (!catalog || !Array.isArray(catalog.products)) {
    throw new Error("A product catalog is required.");
  }

  const budget = readBudget(input.budget_ngn);
  const lines = [];
  const seen = new Set();

  for (const product of catalog.products) {
    if (seen.has(product.line)) continue;
    seen.add(product.line);

    const estimate = calculatePaint({ ...input, product_id: product.id }, catalog);
    const priced = estimate.litres_needed > 0
      ? recommendTinMix({ product_id: product.id, litres: estimate.litres_needed }, catalog)
      : null;

    lines.push({
      line: product.line,
      name: product.name,
      finish: product.finish,
      litres_needed: estimate.litres_needed,
      mix: priced ? shortMix(priced.mix) : [],
      total_cost_ngn: priced ? priced.total_cost_ngn : 0,
    });
  }

  lines.sort((a, b) => a.total_cost_ngn - b.total_cost_ngn || a.name.localeCompare(b.name));

  const matches = lines
    .filter((line) => line.total_cost_ngn <= budget)
    .map((line) => ({
      ...line,
      leftover_ngn: budget - line.total_cost_ngn,
    }));

  const cheapest = lines[0] ?? null;

  return {
    sample_data: true,
    price_notice: catalog.notice,
    budget_ngn: budget,
    matches,
    cheapest_if_none_fit: matches.length === 0 && cheapest
      ? {
          line: cheapest.line,
          name: cheapest.name,
          total_cost_ngn: cheapest.total_cost_ngn,
          shortfall_ngn: cheapest.total_cost_ngn - budget,
        }
      : null,
    note: catalog.notice,
  };
}
