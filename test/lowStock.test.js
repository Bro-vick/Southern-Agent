import assert from "node:assert/strict";
import { describe, it } from "node:test";
import { getCatalog } from "../src/catalog.js";
import { DEFAULT_LOW_STOCK_THRESHOLD, getStock, listLowStock } from "../src/stock.js";

const catalog = getCatalog();
const stock = getStock();

describe("listLowStock", () => {
  it("uses a default threshold of 5 and lists the lowest stock first", () => {
    const result = listLowStock({}, { catalog, stock });

    assert.equal(DEFAULT_LOW_STOCK_THRESHOLD, 5);
    assert.equal(result.sample_data, true);
    assert.match(result.stock_notice, /SAMPLE DATA/);
    assert.equal(result.threshold, 5);
    assert.equal(result.count, 1);
    assert.deepEqual(result.products, [
      {
        product_id: "southern-silk-4",
        name: "Southern Silk Sheen Emulsion",
        tin_litres: 4,
        tins_on_hand: 0,
      },
    ]);
  });

  it("includes a product whose stock equals the threshold", () => {
    const result = listLowStock({ threshold: 6 }, { catalog, stock });

    assert.equal(result.threshold, 6);
    assert.deepEqual(
      result.products.map((product) => product.product_id),
      ["southern-silk-4", "southern-silk-20"],
    );
    assert.equal(result.products[1].tins_on_hand, 6);
    assert.equal(result.count, 2);
  });

  it("with threshold 0 returns only products that have no tins", () => {
    const result = listLowStock({ threshold: 0 }, { catalog, stock });
    assert.equal(result.count, 1);
    assert.equal(result.products[0].product_id, "southern-silk-4");
    assert.equal(result.products[0].tins_on_hand, 0);
  });

  it("counts a catalog product with no stock row as 0", () => {
    const thinStock = {
      notice: stock.notice,
      items: stock.items.filter((item) => item.product_id !== "southern-exterior-20"),
    };
    const result = listLowStock({ threshold: 0 }, { catalog, stock: thinStock });

    assert.equal(result.count, 2);
    assert.equal(result.products.every((product) => product.tins_on_hand === 0), true);
    assert.equal(result.products.some((product) => product.product_id === "southern-silk-4"), true);
    assert.equal(result.products.some((product) => product.product_id === "southern-exterior-20"), true);
  });

  it("rejects a non-whole, negative, or too-large threshold", () => {
    assert.throws(() => listLowStock({ threshold: 1.5 }, { catalog, stock }), /threshold/);
    assert.throws(() => listLowStock({ threshold: -1 }, { catalog, stock }), /threshold/);
    assert.throws(() => listLowStock({ threshold: 101 }, { catalog, stock }), /threshold/);
    assert.throws(() => listLowStock({ threshold: "many" }, { catalog, stock }), /threshold/);
  });
});
