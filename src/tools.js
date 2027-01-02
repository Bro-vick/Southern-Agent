import { findPaintsWithinBudget } from "./budget.js";
import { compareProducts } from "./compare.js";
import { calculateMultiRoom, calculatePaint, DEFAULT_PRODUCT_ID, MAX_ROOMS } from "./paint.js";
import { draftMultiRoomQuote, draftOrderQuote, draftQuote } from "./quote.js";
import { DEFAULT_SEARCH_LIMIT, searchProducts } from "./search.js";
import { priceOrder } from "./priceOrder.js";
import { rankPaintsByValue } from "./rank.js";
import { checkOrderStock, checkStock, DEFAULT_LOW_STOCK_THRESHOLD, DEFAULT_RESTOCK_TARGET, inventorySummary, listLowStock, LOW_STOCK_TINS, MAX_LOW_STOCK_THRESHOLD, MAX_ORDER_LINES, MAX_RESTOCK_TARGET, suggestRestock } from "./stock.js";
import { MAX_LITRES, recommendTinMix } from "./tinMix.js";

/**
 * Tools the model is allowed to ask for.
 * The schema is the contract. The execute function is the implementation.
 */
function roomProperties() {
  return {
    length_m: {
      type: "number",
      description: "Room length in metres.",
    },
    width_m: {
      type: "number",
      description: "Room width in metres.",
    },
    height_m: {
      type: "number",
      description: "Room height from floor to ceiling in metres.",
    },
    coats: {
      type: "integer",
      description: "Number of coats, from 1 to 5. Defaults to 2.",
    },
    doors: {
      type: "integer",
      description: "Number of doors to subtract. Defaults to 0.",
    },
    windows: {
      type: "integer",
      description: "Number of windows to subtract. Defaults to 0.",
    },
    product_id: {
      type: "string",
      description: `Catalog product id returned by search_products. Do not guess an id. Omit on calculate_paint or draft_quote to use ${DEFAULT_PRODUCT_ID}.`,
    },
  };
}

export function createTools(catalog, stock) {
  const room = roomProperties();

  return {
    definitions: [
      {
        type: "function",
        function: {
          name: "search_products",
          description:
            "Find sample catalog products by words in the name, finish, colour, use, or description. Call this before you name a price, a finish, or a product id. The catalog is not in the prompt. Prices and ids are only trustworthy when this tool returns them.",
          parameters: {
            type: "object",
            properties: {
              query: {
                type: "string",
                description: "What the customer asked for, such as matt, silk, exterior, or 20 litre.",
              },
              limit: {
                type: "integer",
                description: `Maximum matches to return, from 1 to 8. Defaults to ${DEFAULT_SEARCH_LIMIT}.`,
              },
            },
            required: ["query"],
            additionalProperties: false,
          },
        },
      },
      {
        type: "function",
        function: {
          name: "calculate_paint",
          description: `Estimate paintable wall area, litres, tins, and sample cost for one rectangular room. Measurements are metres. Defaults to product ${DEFAULT_PRODUCT_ID} and 2 coats when those are omitted. Each door is 2 square metres and each window is 1.5 square metres. Ceilings are not included. This does not check the warehouse. Use check_stock for availability. For two or more rooms together, use calculate_multi_room. For a copyable quote document, use draft_quote instead.`,
          parameters: {
            type: "object",
            properties: room,
            required: ["length_m", "width_m", "height_m"],
            additionalProperties: false,
          },
        },
      },
      {
        type: "function",
        function: {
          name: "calculate_multi_room",
          description: `Estimate several rectangular rooms as one paint purchase. Sum the litres first, then round up to tins once on the combined total. Use this when the customer asks for two or more rooms together. Use calculate_paint for a single room. Measurements are metres. At most ${MAX_ROOMS} rooms. Ceilings are not included.`,
          parameters: {
            type: "object",
            properties: {
              product_id: {
                type: "string",
                description: `Catalog product id returned by search_products. Do not guess an id. Omit to use ${DEFAULT_PRODUCT_ID}.`,
              },
              rooms: {
                type: "array",
                description: "One entry per room. At least 1 and at most 20.",
                items: {
                  type: "object",
                  properties: {
                    name: {
                      type: "string",
                      description: "Optional room name. Defaults to Room 1, Room 2, and so on.",
                    },
                    length_m: room.length_m,
                    width_m: room.width_m,
                    height_m: room.height_m,
                    coats: room.coats,
                    doors: room.doors,
                    windows: room.windows,
                  },
                  required: ["length_m", "width_m", "height_m"],
                  additionalProperties: false,
                },
              },
            },
            required: ["rooms"],
            additionalProperties: false,
          },
        },
      },
      {
        type: "function",
        function: {
          name: "recommend_tin_mix",
          description: `Find the cheapest mix of tin sizes for one paint line. Use this when the customer asks for the cheapest tin combination, or how to mix 20 L and 4 L tins. Pass a product_id from search_products and the litres needed. The mix covers at least those litres. This does not estimate a room. Use calculate_paint or calculate_multi_room for litres from measurements. Litres must be greater than 0 and at most ${MAX_LITRES}.`,
          parameters: {
            type: "object",
            properties: {
              product_id: {
                type: "string",
                description: "Catalog product id returned by search_products. Any tin size of that paint is enough. Do not guess an id.",
              },
              litres: {
                type: "number",
                description: "Litres the customer needs to buy for. Must be greater than 0.",
              },
            },
            required: ["product_id", "litres"],
            additionalProperties: false,
          },
        },
      },
      {
        type: "function",
        function: {
          name: "find_paints_within_budget",
          description:
            "Find paint lines whose cheapest tin mix fits a budget for one rectangular room. Use this when the customer gives room measurements and a budget in naira. Measurements are metres. Ceilings are not included. Returns matching lines cheapest first, or the cheapest line and how much more is needed.",
          parameters: {
            type: "object",
            properties: {
              length_m: room.length_m,
              width_m: room.width_m,
              height_m: room.height_m,
              coats: room.coats,
              doors: room.doors,
              windows: room.windows,
              budget_ngn: {
                type: "number",
                description: "Budget in naira. Must be greater than 0.",
              },
            },
            required: ["length_m", "width_m", "height_m", "budget_ngn"],
            additionalProperties: false,
          },
        },
      },
      {
        type: "function",
        function: {
          name: "compare_products",
          description:
            "Compare exactly two different catalog products side by side. Returns name, finish, use, tin size, sample price, coverage, price per litre, and sample cost per square metre for one coat. Use this when the customer asks which of two paints is cheaper to cover a wall. Pass two product ids from search_products. Do not guess an id.",
          parameters: {
            type: "object",
            properties: {
              product_ids: {
                type: "array",
                description: "Exactly two different catalog product ids.",
                items: { type: "string" },
                minItems: 2,
                maxItems: 2,
              },
            },
            required: ["product_ids"],
            additionalProperties: false,
          },
        },
      },
      {
        type: "function",
        function: {
          name: "check_stock",
          description: `Look up how many tins of one catalog product are in the sample warehouse. Use this when the customer asks if a paint is in stock, how many tins are on hand, or whether a number of tins can be filled. ${LOW_STOCK_TINS} or fewer tins is low stock. Zero is out of stock. For several products or tin sizes together, use check_order_stock. Do not use this to estimate how much paint a room needs.`,
          parameters: {
            type: "object",
            properties: {
              product_id: {
                type: "string",
                description: "Catalog product id returned by search_products. Do not guess an id.",
              },
              tins: {
                type: "integer",
                description: "How many tins the customer wants. Defaults to 1. Use this when they ask if a specific number can be filled.",
              },
            },
            required: ["product_id"],
            additionalProperties: false,
          },
        },
      },
      {
        type: "function",
        function: {
          name: "check_order_stock",
          description: `Check whether the sample warehouse can fill an order of several catalog products. Each line is a product id and a whole number of tins, such as a tin mix of 20 L and 4 L tins. Duplicate ids are added together. Use this when the customer asks if a multi-line order can be filled. At most ${MAX_ORDER_LINES} lines. Use check_stock for one product.`,
          parameters: {
            type: "object",
            properties: {
              lines: {
                type: "array",
                description: `One entry per product. At least 1 and at most ${MAX_ORDER_LINES}.`,
                items: {
                  type: "object",
                  properties: {
                    product_id: {
                      type: "string",
                      description: "Catalog product id returned by search_products. Do not guess an id.",
                    },
                    tins: {
                      type: "integer",
                      description: "Whole number of tins for this product. Must be greater than 0.",
                    },
                  },
                  required: ["product_id", "tins"],
                  additionalProperties: false,
                },
              },
            },
            required: ["lines"],
            additionalProperties: false,
          },
        },
      },
      {
        type: "function",
        function: {
          name: "price_order",
          description: `Price an order of several catalog products from the sample list. Each line is a product id and a whole number of tins. Duplicate ids are added together. Returns line totals, total tins, total litres, the sample grand total, and whether the warehouse can fill the order. Use this when the customer asks what a multi-line order costs. At most ${MAX_ORDER_LINES} lines. Do not add the prices yourself.`,
          parameters: {
            type: "object",
            properties: {
              lines: {
                type: "array",
                description: `One entry per product. At least 1 and at most ${MAX_ORDER_LINES}.`,
                items: {
                  type: "object",
                  properties: {
                    product_id: {
                      type: "string",
                      description: "Catalog product id returned by search_products. Do not guess an id.",
                    },
                    tins: {
                      type: "integer",
                      description: "Whole number of tins for this product. Must be greater than 0.",
                    },
                  },
                  required: ["product_id", "tins"],
                  additionalProperties: false,
                },
              },
            },
            required: ["lines"],
            additionalProperties: false,
          },
        },
      },
      {
        type: "function",
        function: {
          name: "list_low_stock",
          description: `List sample catalog products whose tins on hand are at or below a threshold. Use this when the customer asks what is running low or out of stock and they do not name one product. threshold is optional, defaults to ${DEFAULT_LOW_STOCK_THRESHOLD}, and must be a whole number from 0 to ${MAX_LOW_STOCK_THRESHOLD}. Lowest stock comes first. A missing stock row counts as 0.`,
          parameters: {
            type: "object",
            properties: {
              threshold: {
                type: "integer",
                description: `Keep products with this many tins or fewer. Defaults to ${DEFAULT_LOW_STOCK_THRESHOLD}. Whole number from 0 to ${MAX_LOW_STOCK_THRESHOLD}.`,
              },
            },
            additionalProperties: false,
          },
        },
      },
      {
        type: "function",
        function: {
          name: "rank_paints_by_value",
          description:
            "Rank sample catalog products by sample cost per square metre for one coat, cheapest first. Optional finish and use filters are case-insensitive exact matches. Use this when the customer asks which paint is the best value or cheapest to cover a wall. Returns at most 10 lines. Do not do the division yourself.",
          parameters: {
            type: "object",
            properties: {
              finish: {
                type: "string",
                description: "Optional finish filter, such as matt or silk. Case-insensitive exact match.",
              },
              use: {
                type: "string",
                description: "Optional use filter, such as interior walls. Case-insensitive exact match.",
              },
            },
            additionalProperties: false,
          },
        },
      },
      {
        type: "function",
        function: {
          name: "inventory_summary",
          description:
            "Summarise the sample warehouse: product count, total tins, total litres, sample stock value, out-of-stock count, and a per-finish breakdown. Optional finish and use filters are case-insensitive exact matches. Use this when the customer asks how much stock is on hand overall or by finish. A missing stock row counts as 0.",
          parameters: {
            type: "object",
            properties: {
              finish: {
                type: "string",
                description: "Optional finish filter, such as matt or silk. Case-insensitive exact match.",
              },
              use: {
                type: "string",
                description: "Optional use filter, such as interior walls. Case-insensitive exact match.",
              },
            },
            additionalProperties: false,
          },
        },
      },
      {
        type: "function",
        function: {
          name: "suggest_restock",
          description: `Suggest how many tins to order for sample products at or below a stock threshold. Use this when the customer asks what to restock or how many tins to buy to refill the warehouse. threshold defaults to ${DEFAULT_LOW_STOCK_THRESHOLD}. target_tins defaults to ${DEFAULT_RESTOCK_TARGET} and must be greater than the threshold. This is a suggestion, not a purchase order.`,
          parameters: {
            type: "object",
            properties: {
              threshold: {
                type: "integer",
                description: `Treat products with this many tins or fewer as low. Defaults to ${DEFAULT_LOW_STOCK_THRESHOLD}. Whole number from 0 to ${MAX_LOW_STOCK_THRESHOLD}.`,
              },
              target_tins: {
                type: "integer",
                description: `Bring each low product up to this many tins. Defaults to ${DEFAULT_RESTOCK_TARGET}. Whole number from 1 to ${MAX_RESTOCK_TARGET}, and greater than the threshold.`,
              },
            },
            additionalProperties: false,
          },
        },
      },
      {
        type: "function",
        function: {
          name: "draft_quote",
          description:
            "Write a copyable sample quote for one room. It runs the same paint calculation as calculate_paint, adds the sample warehouse line for the tins on the quote, and always ends with the sample-price warning. Use this when the customer asks for a quote, a written estimate, or text they can copy or send. Do not also call calculate_paint for the same room. For a quick number with no document, use calculate_paint.",
          parameters: {
            type: "object",
            properties: {
              ...room,
              customer_name: {
                type: "string",
                description: "Name to print on the quote. Omit to use Customer.",
              },
            },
            required: ["length_m", "width_m", "height_m"],
            additionalProperties: false,
          },
        },
      },
      {
        type: "function",
        function: {
          name: "draft_multi_room_quote",
          description:
            "Write a copyable sample quote for two or more rooms. It runs calculate_multi_room, adds the sample warehouse line for the combined tin count, and always ends with the sample-price warning. Use this when the customer asks for a copyable quote covering two or more rooms. Use draft_quote for a single room. Do not write the quote yourself.",
          parameters: {
            type: "object",
            properties: {
              customer_name: {
                type: "string",
                description: "Name to print on the quote. Omit to use Customer.",
              },
              product_id: {
                type: "string",
                description: `Catalog product id returned by search_products. Do not guess an id. Omit to use ${DEFAULT_PRODUCT_ID}.`,
              },
              rooms: {
                type: "array",
                description: "One entry per room. At least 1 and at most 20.",
                items: {
                  type: "object",
                  properties: {
                    name: {
                      type: "string",
                      description: "Optional room name. Defaults to Room 1, Room 2, and so on.",
                    },
                    length_m: room.length_m,
                    width_m: room.width_m,
                    height_m: room.height_m,
                    coats: room.coats,
                    doors: room.doors,
                    windows: room.windows,
                  },
                  required: ["length_m", "width_m", "height_m"],
                  additionalProperties: false,
                },
              },
            },
            required: ["rooms"],
            additionalProperties: false,
          },
        },
      },
      {
        type: "function",
        function: {
          name: "draft_order_quote",
          description: `Write a copyable sample quote for an order of several catalog products. It runs price_order, then formats one line per product, the totals, the warehouse line, and the sample-price warning. Use this when the customer asks for a copyable quote for a multi-line order. Use price_order for a quick total. At most ${MAX_ORDER_LINES} lines. Do not write the quote yourself.`,
          parameters: {
            type: "object",
            properties: {
              customer_name: {
                type: "string",
                description: "Name to print on the quote. Omit to use Customer.",
              },
              lines: {
                type: "array",
                description: `One entry per product. At least 1 and at most ${MAX_ORDER_LINES}.`,
                items: {
                  type: "object",
                  properties: {
                    product_id: {
                      type: "string",
                      description: "Catalog product id returned by search_products. Do not guess an id.",
                    },
                    tins: {
                      type: "integer",
                      description: "Whole number of tins for this product. Must be greater than 0.",
                    },
                  },
                  required: ["product_id", "tins"],
                  additionalProperties: false,
                },
              },
            },
            required: ["lines"],
            additionalProperties: false,
          },
        },
      },
    ],

    async execute(name, args) {
      if (name === "search_products") {
        return searchProducts(args ?? {}, catalog);
      }
      if (name === "calculate_paint") {
        return calculatePaint(args ?? {}, catalog);
      }
      if (name === "calculate_multi_room") {
        return calculateMultiRoom(args ?? {}, catalog);
      }
      if (name === "recommend_tin_mix") {
        return recommendTinMix(args ?? {}, catalog);
      }
      if (name === "compare_products") {
        return compareProducts(args ?? {}, catalog);
      }
      if (name === "find_paints_within_budget") {
        return findPaintsWithinBudget(args ?? {}, catalog);
      }
      if (name === "check_stock") {
        return checkStock(args ?? {}, { catalog, stock });
      }
      if (name === "check_order_stock") {
        return checkOrderStock(args ?? {}, { catalog, stock });
      }
      if (name === "price_order") {
        return priceOrder(args ?? {}, { catalog, stock });
      }
      if (name === "list_low_stock") {
        return listLowStock(args ?? {}, { catalog, stock });
      }
      if (name === "suggest_restock") {
        return suggestRestock(args ?? {}, { catalog, stock });
      }
      if (name === "rank_paints_by_value") {
        return rankPaintsByValue(args ?? {}, catalog);
      }
      if (name === "inventory_summary") {
        return inventorySummary(args ?? {}, { catalog, stock });
      }
      if (name === "draft_quote") {
        return draftQuote(args ?? {}, { catalog, stock });
      }
      if (name === "draft_multi_room_quote") {
        return draftMultiRoomQuote(args ?? {}, { catalog, stock });
      }
      if (name === "draft_order_quote") {
        return draftOrderQuote(args ?? {}, { catalog, stock });
      }
      throw new Error(`Unknown tool: ${name}.`);
    },
  };
}
