import assert from "node:assert/strict";
import { describe, it } from "node:test";
import { findPaintsWithinBudget } from "../src/budget.js";
import { getCatalog } from "../src/catalog.js";

const catalog = getCatalog();

const room = {
  length_m: 5,
  width_m: 4,
  height_m: 3,
  coats: 2,
  doors: 1,
  windows: 2,
};

describe("findPaintsWithinBudget", () => {
  it("includes a line when the cheapest mix equals the budget", () => {
    // Sample room needs 9.8 L of matt. The cheapest mix is 3 x 4 L = 25200.
    const result = findPaintsWithinBudget({ ...room, budget_ngn: 25200 }, catalog);

    assert.equal(result.sample_data, true);
    assert.match(result.price_notice, /SAMPLE DATA/);
    assert.equal(result.matches.length, 1);
    assert.equal(result.matches[0].line, "southern-standard-matt");
    assert.equal(result.matches[0].total_cost_ngn, 25200);
    assert.equal(result.matches[0].leftover_ngn, 0);
    assert.deepEqual(result.matches[0].mix, [
      { product_id: "southern-standard-matt-4", tin_litres: 4, tins: 3 },
    ]);
    assert.equal(result.cheapest_if_none_fit, null);
  });

  it("returns the cheapest line and the shortfall when nothing fits", () => {
    const result = findPaintsWithinBudget({ ...room, budget_ngn: 25199 }, catalog);

    assert.deepEqual(result.matches, []);
    assert.equal(result.cheapest_if_none_fit.line, "southern-standard-matt");
    assert.equal(result.cheapest_if_none_fit.total_cost_ngn, 25200);
    assert.equal(result.cheapest_if_none_fit.shortfall_ngn, 1);
  });

  it("lists fitting lines cheapest first", () => {
    const result = findPaintsWithinBudget({ ...room, budget_ngn: 50000 }, catalog);
    assert.deepEqual(
      result.matches.map((line) => line.line),
      ["southern-standard-matt", "southern-silk"],
    );
    assert.equal(result.matches[0].total_cost_ngn < result.matches[1].total_cost_ngn, true);
    assert.equal(result.matches[1].leftover_ngn, 50000 - result.matches[1].total_cost_ngn);
  });

  it("rejects a budget that is not a positive number and a bad room", () => {
    assert.throws(() => findPaintsWithinBudget({ ...room, budget_ngn: 0 }, catalog), /budget_ngn/);
    assert.throws(() => findPaintsWithinBudget({ ...room, budget_ngn: -1 }, catalog), /budget_ngn/);
    assert.throws(() => findPaintsWithinBudget({ ...room, budget_ngn: "many" }, catalog), /budget_ngn/);
    assert.throws(() => findPaintsWithinBudget({ ...room, budget_ngn: Infinity }, catalog), /budget_ngn/);
    assert.throws(() => findPaintsWithinBudget({ ...room, budget_ngn: NaN }, catalog), /budget_ngn/);
    assert.throws(() => findPaintsWithinBudget({ ...room, length_m: 0, budget_ngn: 30000 }, catalog), /length_m/);
  });
});
