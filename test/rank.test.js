import assert from "node:assert/strict";
import { describe, it } from "node:test";
import { getCatalog } from "../src/catalog.js";
import { rankPaintsByValue } from "../src/rank.js";

const catalog = getCatalog();

describe("rankPaintsByValue", () => {
  it("ranks every sample product cheapest per square metre first", () => {
    const before = catalog.products.map((product) => product.id);
    const result = rankPaintsByValue({}, catalog);

    assert.equal(result.sample_data, true);
    assert.match(result.price_notice, /SAMPLE DATA/);
    assert.equal(result.count, 5);
    assert.deepEqual(
      result.lines.map((line) => line.product_id),
      [
        "southern-standard-matt-20",
        "southern-standard-matt-4",
        "southern-silk-20",
        "southern-silk-4",
        "southern-exterior-20",
      ],
    );
    assert.equal(result.lines[0].cost_per_m2_ngn, 182.5);
    assert.equal(result.lines[0].price_per_litre_ngn, 1825);
    assert.deepEqual(catalog.products.map((product) => product.id), before);
  });

  it("filters by finish and keeps cheapest first", () => {
    const result = rankPaintsByValue({ finish: "MATT" }, catalog);
    assert.equal(result.count, 2);
    assert.deepEqual(
      result.lines.map((line) => line.product_id),
      ["southern-standard-matt-20", "southern-standard-matt-4"],
    );
  });

  it("keeps catalog order when two products cost the same per square metre", () => {
    const tied = {
      notice: catalog.notice,
      products: [
        {
          id: "first-matt",
          name: "First Matt",
          finish: "matt",
          use: "interior walls",
          tin_litres: 20,
          price_ngn: 20000,
          coverage_m2_per_litre: 10,
        },
        {
          id: "second-matt",
          name: "Second Matt",
          finish: "matt",
          use: "interior walls",
          tin_litres: 10,
          price_ngn: 10000,
          coverage_m2_per_litre: 10,
        },
      ],
    };
    const result = rankPaintsByValue({}, tied);
    assert.equal(result.lines[0].cost_per_m2_ngn, result.lines[1].cost_per_m2_ngn);
    assert.deepEqual(
      result.lines.map((line) => line.product_id),
      ["first-matt", "second-matt"],
    );
  });

  it("returns an empty list when no product matches", () => {
    const result = rankPaintsByValue({ finish: "gloss" }, catalog);
    assert.equal(result.count, 0);
    assert.deepEqual(result.lines, []);
  });

  it("rejects an empty filter", () => {
    assert.throws(() => rankPaintsByValue({ finish: "  " }, catalog), /finish must be a non-empty/);
    assert.throws(() => rankPaintsByValue({ use: "" }, catalog), /use must be a non-empty/);
  });
});
