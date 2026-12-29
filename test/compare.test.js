import assert from "node:assert/strict";
import { describe, it } from "node:test";
import { getCatalog } from "../src/catalog.js";
import { compareProducts } from "../src/compare.js";

const catalog = getCatalog();

describe("compareProducts", () => {
  it("puts matt and silk side by side and names the cheaper cost per square metre", () => {
    const result = compareProducts(
      { product_ids: ["southern-standard-matt-20", "southern-silk-20"] },
      catalog,
    );

    assert.equal(result.sample_data, true);
    assert.match(result.price_notice, /SAMPLE DATA/);
    assert.equal(result.products.length, 2);
    assert.equal(result.products[0].name, "Southern Standard Matt Emulsion");
    assert.equal(result.products[0].finish, "matt");
    assert.equal(result.products[0].use, "interior walls");
    assert.equal(result.products[0].tin_litres, 20);
    assert.equal(result.products[0].price_ngn, 36500);
    assert.equal(result.products[0].coverage_m2_per_litre, 10);
    // 36500 / 20 = 1825 per litre. 36500 / (20 * 10) = 182.5 per m².
    assert.equal(result.products[0].price_per_litre_ngn, 1825);
    assert.equal(result.products[0].cost_per_m2_ngn, 182.5);
    // 62000 / (20 * 12) = 258.333..., shown as 258.33.
    assert.equal(result.products[1].cost_per_m2_ngn, 258.33);
    assert.equal(result.cheaper_per_m2, "southern-standard-matt-20");
  });

  it("reports a tie when both products cost the same per square metre", () => {
    const tied = {
      notice: "SAMPLE DATA",
      products: [
        {
          id: "a",
          name: "Paint A",
          finish: "matt",
          use: "interior walls",
          tin_litres: 10,
          price_ngn: 1000,
          coverage_m2_per_litre: 10,
        },
        {
          id: "b",
          name: "Paint B",
          finish: "silk",
          use: "interior walls",
          tin_litres: 5,
          price_ngn: 500,
          coverage_m2_per_litre: 10,
        },
      ],
    };

    const result = compareProducts({ product_ids: ["a", "b"] }, tied);
    assert.equal(result.products[0].cost_per_m2_ngn, 10);
    assert.equal(result.products[1].cost_per_m2_ngn, 10);
    assert.equal(result.cheaper_per_m2, "tie");
  });

  it("rejects the same id twice, an unknown id, and malformed input", () => {
    assert.throws(
      () => compareProducts({ product_ids: ["southern-silk-20", "southern-silk-20"] }, catalog),
      /two different products/,
    );
    assert.throws(
      () => compareProducts({ product_ids: ["southern-silk-20", "nope"] }, catalog),
      /Unknown product "nope"/,
    );
    assert.throws(
      () => compareProducts({ product_ids: ["southern-silk-20"] }, catalog),
      /exactly two/,
    );
    assert.throws(
      () => compareProducts({ product_ids: "southern-silk-20" }, catalog),
      /exactly two/,
    );
  });
});
