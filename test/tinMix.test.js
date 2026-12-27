import assert from "node:assert/strict";
import { describe, it } from "node:test";
import { getCatalog } from "../src/catalog.js";
import { recommendTinMix } from "../src/tinMix.js";

const catalog = getCatalog();

describe("recommendTinMix", () => {
  it("recommends three 4 L matt tins for 9.8 litres", () => {
    const result = recommendTinMix(
      { product_id: "southern-standard-matt-20", litres: 9.8 },
      catalog,
    );

    assert.equal(result.finish, "matt");
    assert.equal(result.litres_requested, 9.8);
    assert.deepEqual(
      result.mix.map((row) => [row.product_id, row.tins, row.subtotal_ngn]),
      [["southern-standard-matt-4", 3, 25200]],
    );
    assert.equal(result.total_litres_bought, 12);
    assert.equal(result.leftover_litres, 2.2);
    assert.equal(result.total_cost_ngn, 25200);
    assert.equal(result.single_size_cost_ngn, 36500);
    assert.equal(result.savings_ngn, 11300);
    assert.match(result.note, /SAMPLE DATA/);
  });

  it("recommends one 20 L tin and one 4 L tin for 24 litres of matt", () => {
    const result = recommendTinMix(
      { product_id: "southern-standard-matt-20", litres: 24 },
      catalog,
    );

    assert.deepEqual(
      result.mix.map((row) => [row.product_id, row.tins]),
      [
        ["southern-standard-matt-20", 1],
        ["southern-standard-matt-4", 1],
      ],
    );
    assert.equal(result.total_litres_bought, 24);
    assert.equal(result.leftover_litres, 0);
    assert.equal(result.total_cost_ngn, 44900);
    assert.equal(result.single_size_cost_ngn, 73000);
    assert.equal(result.savings_ngn, 28100);
  });

  it("keeps the only exterior tin size and reports no savings", () => {
    const result = recommendTinMix(
      { product_id: "southern-exterior-20", litres: 9.8 },
      catalog,
    );

    assert.equal(result.mix.length, 1);
    assert.equal(result.mix[0].product_id, "southern-exterior-20");
    assert.equal(result.mix[0].tins, 1);
    assert.equal(result.total_cost_ngn, 54800);
    assert.equal(result.single_size_cost_ngn, 54800);
    assert.equal(result.savings_ngn, 0);
  });

  it("rejects an unknown product and litres it cannot price", () => {
    assert.throws(
      () => recommendTinMix({ product_id: "nope", litres: 9.8 }, catalog),
      /Unknown product "nope"/,
    );
    assert.throws(
      () => recommendTinMix({ product_id: "southern-standard-matt-20", litres: 0 }, catalog),
      /litres/,
    );
    assert.throws(
      () => recommendTinMix({ product_id: "southern-standard-matt-20", litres: -4 }, catalog),
      /litres/,
    );
    assert.throws(
      () => recommendTinMix({ product_id: "southern-standard-matt-20", litres: "many" }, catalog),
      /litres/,
    );
  });
});
