import assert from "node:assert/strict";
import { describe, it } from "node:test";
import { getCatalog, loadCatalog } from "../src/catalog.js";
import { calculateMultiRoom, calculatePaint, tinsNeeded } from "../src/paint.js";
import { buildSystemPrompt } from "../src/prompt.js";

const catalog = getCatalog();

describe("calculatePaint", () => {
  it("estimates a 5m by 4m by 3m room with a door, two windows, and two coats", () => {
    // Gross walls: 2 * (5 + 4) * 3 = 54
    // Openings: one door (2) + two windows (1.5 + 1.5) = 5
    // Net walls: 49. Two coats cover 98 m².
    // Standard matt covers 10 m² per litre, so 9.8 litres, one 20 L tin.
    const result = calculatePaint(
      {
        length_m: 5,
        width_m: 4,
        height_m: 3,
        coats: 2,
        doors: 1,
        windows: 2,
        product_id: "southern-standard-matt-20",
      },
      catalog,
    );

    assert.equal(result.sample_data, true);
    assert.equal(result.currency, "NGN");
    assert.match(result.price_notice, /SAMPLE DATA/);
    assert.equal(result.gross_wall_area_m2, 54);
    assert.equal(result.openings_area_m2, 5);
    assert.equal(result.wall_area_m2, 49);
    assert.equal(result.coats, 2);
    assert.equal(result.litres_needed, 9.8);
    assert.equal(result.tins_needed, 1);
    assert.equal(result.tin_litres, 20);
    assert.equal(result.litres_to_buy, 20);
    assert.equal(result.total_cost_ngn, 36500);
    assert.equal(result.assumptions.ceiling_included, false);
    assert.match(result.summary, /49 m²/);
    assert.match(result.summary, /9\.8 litres/);
    assert.match(result.summary, /₦36,500/);
    assert.match(result.summary, /Ceiling is not included/);

    const fourLitre = result.alternatives.find((item) => item.product_id === "southern-standard-matt-4");
    assert.ok(fourLitre);
    assert.equal(fourLitre.litres_needed, 9.8);
    assert.equal(fourLitre.tins_needed, 3);
    assert.equal(fourLitre.total_cost_ngn, 25200);
    assert.match(result.summary, /₦25,200/);
  });

  it("defaults to two coats of 20 L standard matt and ignores the ceiling", () => {
    const result = calculatePaint({ length_m: 5, width_m: 4, height_m: 3 }, catalog);

    assert.equal(result.product.id, "southern-standard-matt-20");
    assert.equal(result.coats, 2);
    assert.equal(result.assumptions.doors, 0);
    assert.equal(result.assumptions.windows, 0);
    assert.equal(result.wall_area_m2, 54);
    assert.equal(result.litres_needed, 10.8);
    assert.equal(result.tins_needed, 1);
    assert.equal(result.total_cost_ngn, 36500);
  });

  it("uses the silk coverage rate", () => {
    const result = calculatePaint(
      {
        length_m: 5,
        width_m: 4,
        height_m: 3,
        coats: 2,
        doors: 1,
        windows: 2,
        product_id: "southern-silk-20",
      },
      catalog,
    );

    // 98 m² / 12 m² per litre = 8.166..., shown as 8.17 litres, still one 20 L tin.
    assert.equal(result.litres_needed, 8.17);
    assert.equal(result.tins_needed, 1);
    assert.equal(result.total_cost_ngn, 62000);
    assert.equal(result.product.coverage_m2_per_litre, 12);
  });

  it("keeps an exact 4 litres on a single 4 L tin", () => {
    // 2 * (5 + 5) * 2 = 40 m². One coat at 10 m² per litre is exactly 4 litres.
    const result = calculatePaint(
      {
        length_m: 5,
        width_m: 5,
        height_m: 2,
        coats: 1,
        product_id: "southern-standard-matt-4",
      },
      catalog,
    );

    assert.equal(result.litres_needed, 4);
    assert.equal(result.tins_needed, 1);
    assert.equal(result.total_cost_ngn, 8400);
  });

  it("accepts numeric strings from a tool call", () => {
    const result = calculatePaint(
      { length_m: "5", width_m: "4", height_m: "3", coats: "2", doors: "1", windows: "2" },
      catalog,
    );
    assert.equal(result.wall_area_m2, 49);
    assert.equal(result.litres_needed, 9.8);
  });

  it("returns a zero area when openings are larger than the walls", () => {
    const result = calculatePaint(
      { length_m: 1, width_m: 1, height_m: 2, doors: 5, product_id: "southern-exterior-20" },
      catalog,
    );

    assert.equal(result.gross_wall_area_m2, 8);
    assert.equal(result.wall_area_m2, 0);
    assert.equal(result.litres_needed, 0);
    assert.equal(result.tins_needed, 0);
    assert.equal(result.total_cost_ngn, 0);
    assert.equal(result.alternatives.length, 0);
    assert.match(result.note, /paintable area is 0/);
  });

  it("rejects measurements and product ids it cannot price", () => {
    const room = { length_m: 4, width_m: 3, height_m: 2.7 };
    assert.throws(() => calculatePaint({ width_m: 3, height_m: 2.7 }, catalog), /length_m/);
    assert.throws(() => calculatePaint({ ...room, height_m: 0 }, catalog), /height_m/);
    assert.throws(() => calculatePaint({ ...room, length_m: true }, catalog), /length_m/);
    assert.throws(() => calculatePaint({ ...room, coats: 2.5 }, catalog), /coats/);
    assert.throws(() => calculatePaint({ ...room, doors: -1 }, catalog), /doors/);
    assert.throws(() => calculatePaint({ ...room, product_id: "nope" }, catalog), /Unknown product "nope"/);
  });
});

const sampleRoom = {
  length_m: 5,
  width_m: 4,
  height_m: 3,
  coats: 2,
  doors: 1,
  windows: 2,
};

describe("calculateMultiRoom", () => {
  it("buys one 20 L tin for two rooms that each need 9.8 litres", () => {
    const result = calculateMultiRoom(
      {
        product_id: "southern-standard-matt-20",
        rooms: [
          { name: "Parlour", ...sampleRoom },
          { ...sampleRoom },
        ],
      },
      catalog,
    );

    assert.equal(result.rooms.length, 2);
    assert.equal(result.rooms[0].name, "Parlour");
    assert.equal(result.rooms[1].name, "Room 2");
    assert.equal(result.rooms[0].paintable_area_m2, 49);
    assert.equal(result.rooms[0].litres, 9.8);
    assert.equal(result.rooms[1].litres, 9.8);
    assert.equal(result.total_paintable_area_m2, 98);
    assert.equal(result.total_litres, 19.6);
    assert.equal(result.tins_needed, 1);
    assert.equal(result.sample_cost_ngn, 36500);
    assert.match(result.note, /SAMPLE DATA/);
    assert.equal(result.product.id, "southern-standard-matt-20");
  });

  it("rejects an empty list, too many rooms, a bad room, and an unknown product", () => {
    assert.throws(
      () => calculateMultiRoom({ product_id: "southern-standard-matt-20", rooms: [] }, catalog),
      /rooms must be a non-empty array/,
    );
    assert.throws(
      () => calculateMultiRoom({
        product_id: "southern-standard-matt-20",
        rooms: Array.from({ length: 21 }, () => ({ ...sampleRoom })),
      }, catalog),
      /at most 20/,
    );
    assert.throws(
      () => calculateMultiRoom({
        product_id: "southern-standard-matt-20",
        rooms: [{ ...sampleRoom, length_m: 0 }],
      }, catalog),
      /length_m/,
    );
    assert.throws(
      () => calculateMultiRoom({ product_id: "nope", rooms: [sampleRoom] }, catalog),
      /Unknown product "nope"/,
    );
  });
});

describe("tinsNeeded", () => {
  it("rounds up only past an exact tin", () => {
    assert.equal(tinsNeeded(0, 4), 0);
    assert.equal(tinsNeeded(4, 4), 1);
    assert.equal(tinsNeeded(4.01, 4), 2);
    assert.equal(tinsNeeded(20, 20), 1);
    assert.equal(tinsNeeded(20.01, 20), 2);
  });
});

describe("sample catalog", () => {
  it("loads the committed sample products", () => {
    assert.match(catalog.notice, /SAMPLE DATA/);
    assert.equal(catalog.currency, "NGN");
    assert.equal(catalog.products.length, 5);
    for (const product of catalog.products) {
      assert.equal(typeof product.id, "string");
      assert.ok(product.price_ngn > 0);
      assert.ok(product.coverage_m2_per_litre > 0);
    }
  });

  it("refuses a catalog that is not marked as a sample", () => {
    assert.throws(() => loadCatalog({ notice: "Live prices", products: [{ id: "x" }] }), /sample data/i);
    assert.throws(() => loadCatalog({ notice: "SAMPLE DATA", products: [] }), /at least one product/);
  });

  it("tells the model to search instead of pasting the catalog into the prompt", () => {
    const prompt = buildSystemPrompt(catalog);
    assert.match(prompt, /search_products/);
    assert.match(prompt, /calculate_paint/);
    assert.match(prompt, /calculate_multi_room/);
    assert.match(prompt, /SAMPLE DATA/);
    assert.match(prompt, /Port Harcourt/);
    assert.doesNotMatch(prompt, /southern-standard-matt-20/);
    assert.doesNotMatch(prompt, /₦36,500/);
  });
});
