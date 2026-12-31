import { checkOrderStock } from "./stock.js";

/**
 * Price a multi-line order from the sample catalog.
 * Validation and stock come from checkOrderStock.
 * Totals are integer naira, added line by line in Node.
 */

export const SAMPLE_ORDER_WARNING =
  "Sample prices only. This is not a factory quotation.";

/**
 * @param {{ lines?: object[] }} input
 * @param {{ catalog: { notice: string, products: object[] }, stock: { notice: string, items: object[] } }} sources
 */
export function priceOrder(input = {}, sources = {}) {
  const stockResult = checkOrderStock(input, sources);
  const lines = [];
  let totalTins = 0;
  let totalLitres = 0;
  let grandTotal = 0;

  for (const line of stockResult.lines) {
    const product = sources.catalog.products.find((item) => item.id === line.product_id);
    const unitPrice = product.price_ngn;
    const lineTotal = unitPrice * line.tins_requested;

    totalTins += line.tins_requested;
    totalLitres += line.tins_requested * line.tin_litres;
    grandTotal += lineTotal;

    lines.push({
      name: line.name,
      tin_litres: line.tin_litres,
      tins: line.tins_requested,
      unit_price_ngn: unitPrice,
      line_total_ngn: lineTotal,
    });
  }

  return {
    sample_data: true,
    price_notice: sources.catalog.notice,
    warning: SAMPLE_ORDER_WARNING,
    lines,
    total_tins: totalTins,
    total_litres: totalLitres,
    sample_grand_total_ngn: grandTotal,
    can_fill_order: stockResult.can_fill_order,
    short_lines: stockResult.short_lines,
  };
}
