import { round2 } from "./paint.js";

/**
 * Compare two catalog products side by side.
 * Price per litre and cost per square metre are calculated here,
 * so the model does not do the division.
 */

function readProductId(value, label) {
  if (typeof value !== "string" || value.trim() === "") {
    throw new Error(`${label} must be a catalog id.`);
  }
  return value.trim();
}

function resolveProduct(products, productId) {
  const product = products.find((item) => item.id === productId);
  if (!product) {
    const choices = products.map((item) => item.id).join(", ");
    throw new Error(`Unknown product "${productId}". Choose one of: ${choices}.`);
  }
  return product;
}

export function publicComparison(product) {
  const pricePerLitre = round2(product.price_ngn / product.tin_litres);
  const costPerM2 = round2(product.price_ngn / (product.tin_litres * product.coverage_m2_per_litre));
  return {
    id: product.id,
    name: product.name,
    finish: product.finish,
    use: product.use,
    tin_litres: product.tin_litres,
    price_ngn: product.price_ngn,
    coverage_m2_per_litre: product.coverage_m2_per_litre,
    price_per_litre_ngn: pricePerLitre,
    cost_per_m2_ngn: costPerM2,
  };
}

/**
 * @param {{ product_ids?: unknown }} input
 * @param {{ notice: string, products: object[] }} catalog
 */
export function compareProducts(input = {}, catalog) {
  if (!catalog || !Array.isArray(catalog.products)) {
    throw new Error("A product catalog is required.");
  }
  if (!Array.isArray(input.product_ids) || input.product_ids.length !== 2) {
    throw new Error("product_ids must be exactly two catalog ids.");
  }

  const firstId = readProductId(input.product_ids[0], "product_ids[0]");
  const secondId = readProductId(input.product_ids[1], "product_ids[1]");
  if (firstId === secondId) {
    throw new Error("product_ids must be two different products.");
  }

  const first = publicComparison(resolveProduct(catalog.products, firstId));
  const second = publicComparison(resolveProduct(catalog.products, secondId));

  let cheaper = "tie";
  if (first.cost_per_m2_ngn < second.cost_per_m2_ngn) cheaper = first.id;
  if (second.cost_per_m2_ngn < first.cost_per_m2_ngn) cheaper = second.id;

  return {
    sample_data: true,
    price_notice: catalog.notice,
    products: [first, second],
    cheaper_per_m2: cheaper,
    note: catalog.notice,
  };
}
