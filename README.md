# Southern Agent

Southern Agent is a customer and sales assistant for Southern Paints Nigerian Limited, a Port Harcourt company that makes emulsion and other water-based paints.

A customer can ask what the finishes are, how much paint a room needs, what that costs on the sample price list, whether the sample warehouse has the tins, and for a quote they can copy. The app is a small Express server, a single-page chat UI, and a tool-calling loop written by hand. No agent framework. The model chooses which tool to call. Node.js does the arithmetic, the stock lookup, the quote text, and the catalog search.

Catalog prices and warehouse counts are **sample data** for this project. They are not a live price list, a live stock check, or a factory quotation. Confirm figures with the factory before you quote a customer.

## Features

- Chat page served by Express, plus `POST /api/chat`
- `GET /api/products` returns the sample catalog without calling the model. Optional `finish` and `use` filters are case-insensitive exact matches. An unknown query key or an empty value returns 400
- Hand-written agent loop: send the conversation and the tool schema, run any tool the model asks for, append the result, and repeat
- A step limit, so a model that keeps calling tools cannot loop forever
- Tool failures come back as data the model can explain, instead of crashing the request
- Chat input is checked before the model runs: the message must be plain text, at most 500 characters, and a thread can hold at most 30 turns
- The reply is streamed: the page shows the answer as it is written, using server-sent events
- A Groq 429 is retried after a short wait, up to two times, before the turn fails
- New chat calls `DELETE /api/sessions/:id`, clears that chat on the server, and starts a clean session in the browser
- `GET /api/health` reports status and uptime. Each request is logged as method, path, status, duration, and request id, with no message body and no secrets
- Every response carries an `X-Request-Id` header. A safe incoming id is reused. An unsafe one is replaced with a new UUID
- `SIGINT` and `SIGTERM` close the server so current requests can finish. A second signal does not close it again. A close that takes too long exits with an error
- `POST /api/chat` is limited per IP: 10 requests a minute. Extra chats get HTTP 429 and a `Retry-After` header, and the model is not called
- Chat sessions expire after 30 minutes of inactivity, and the server keeps at most 200 sessions, dropping the least recently used one when it is full
- A Groq call that hangs is aborted after 15 seconds, and the chat returns a timeout instead of waiting forever
- `search_products`: find sample catalog rows by the customer's words. Prices and product ids are not pasted into the prompt
- `calculate_paint`: wall area, litres, tins, and sample cost in naira for a rectangular room
- `calculate_multi_room`: several rooms priced as one purchase, so litres are summed before tins are rounded up
- `recommend_tin_mix`: cheapest mix of 20 L and 4 L tins for one paint line
- `compare_products`: two catalog products side by side, with price per litre and sample cost per square metre
- `find_paints_within_budget`: paint lines whose cheapest tin mix fits a room budget, cheapest first
- `check_stock`: sample warehouse count for one product, including whether a requested number of tins can be filled
- `check_order_stock`: whether the sample warehouse can fill several order lines, after duplicate product ids are added together
- `price_order`: sample line totals and grand total for a multi-line order, with the stock result
- `list_low_stock`: sample catalog products at or below a tin threshold, lowest stock first
- `suggest_restock`: suggested tin orders to bring low-stock products up to a target, with a sample cost
- `rank_paints_by_value`: sample catalog products ranked by cost per square metre, cheapest first
- `inventory_summary`: sample warehouse totals and a per-finish breakdown of tins and value
- `draft_quote`: a copyable sample quote for one room, with the paint maths, the warehouse line, and a fixed sample-price warning
- `draft_multi_room_quote`: one copyable sample quote for several rooms, priced as a single purchase
- `draft_order_quote`: one copyable sample quote for a multi-line order, with the warehouse line and the fixed sample-price warning
- Sample emulsion catalog in `src/data/products.json` (matt, silk, and exterior acrylic)
- Sample warehouse counts in `src/data/stock.json`
- Tests that mock the model, so `npm test` needs no API key
- GitHub Actions runs those tests on every push

## How the agent loop works

The model cannot run our code. It can only *ask*. A tool is a normal function plus a JSON schema that describes the arguments. The loop is the postman between the two.

```mermaid
flowchart TD
    user[Customer message] --> loop[Send messages and tool schemas]
    loop --> decision{Model asks for a tool?}
    decision -->|Yes| run[Run that tool in Node.js]
    run --> append[Append the result, or a clear error]
    append --> guard{Still under the step limit?}
    guard -->|Yes| loop
    guard -->|No| stop[Stop and say so]
    decision -->|No| answer[Final answer to the customer]
```

One estimate usually takes two model calls. The first asks for `calculate_paint`. We run it and append the JSON. The second call sees that JSON and writes the reply. A stock question works the same way with `check_stock`. If the customer wants both a quantity and a yes-or-no on the shelf, the model can ask for both tools in one turn, and the loop runs each of them before the reply. Product questions call `search_products`. The catalog is not in the system prompt.

The model chooses from the tool descriptions. `search_products` is the catalog lookup. `calculate_paint` is the quick estimate. `check_stock` is the shelf. `draft_quote` is the document: it runs the same calculation, adds the warehouse line, and always ends with the sample-price warning. The model is told not to write that document itself, and not to invent a product id.

The interesting files are `src/agent.js` (the loop), `src/tools.js` (the schemas), `src/search.js` (the catalog lookup), `src/paint.js` (the formula), `src/stock.js` (the shelf), and `src/quote.js` (the quote text). None of those imports the OpenAI client. That is why the tests can check a room, a tin count, a quote, and a search with no network.

### A room you can check by hand

5 m long, 4 m wide, 3 m high, 1 door, 2 windows, 2 coats of Southern Standard Matt (20 L).

| Step | Figure |
| --- | --- |
| Gross wall area | 2 × (5 + 4) × 3 = **54 m²** |
| Openings | 1 door × 2 m² + 2 windows × 1.5 m² = **5 m²** |
| Paintable walls | 54 − 5 = **49 m²** |
| Two coats | 49 × 2 = **98 m²** |
| Litres | 98 ÷ 10 m² per litre = **9.8 L** |
| Tins | 1 × 20 L |
| Sample cost | **₦36,500** |

The same paint in 4 L tins is 3 tins, **₦25,200**. The ceiling is left out on purpose. Door and window sizes are rounded so the estimate stays easy to audit: 2 m² and 1.5 m².

### Sample warehouse

`check_stock` reads `src/data/stock.json`. Six tins or fewer, and more than zero, is low stock. Zero is out of stock.

| Product | Tins on hand |
| --- | --- |
| Southern Standard Matt, 20 L | 18 |
| Southern Standard Matt, 4 L | 40 |
| Southern Silk Sheen, 20 L | 6 (low) |
| Southern Silk Sheen, 4 L | 0 (out of stock) |
| Southern Exterior Acrylic, 20 L | 11 |

Asking for 20 tins of the 20 L matt comes back `not_enough`, short by 2.

### A quote you can copy

`draft_quote` fills a fixed layout from that same room. For Ada Obi it includes `For: Ada Obi`, 49 m², 9.8 litres, ₦36,500, 18 tins on hand, and this line at the end, every time:

> Sample prices only. This is not a factory quotation. Confirm with Southern Paints in Port Harcourt before you charge a customer.

There is no argument that removes the warning. The chat page shows the quote in a box with a Copy button.

### Product search

`search_products` is how the assistant learns the catalog. A query of `silk` returns the two silk tins and not the matt ones. `washable` matches because that word is only in the silk descriptions. `standard matt 20` ranks the 20 L matt tin first, then the 4 L matt tin. A 20 L tin of another paint can also match the number, further down the list. `gloss` returns no rows. The system prompt in `src/prompt.js` no longer lists product ids or prices. The model has to call the tool, then copy an id into `calculate_paint`, `check_stock`, or `draft_quote`.

## Project layout

```
src/server.js            Express API and static files
src/agent.js             The tool-calling loop
src/tools.js             search, paint, stock, and quote schemas
src/memory.js            In-memory chat sessions
src/validateChat.js      Chat request checks, before the model
src/retry.js             Pause and retry a Groq 429
src/log.js               One request log line, with no body
src/rateLimit.js         Per-IP chat limit, fixed window
src/timeout.js           Abort a Groq call that takes too long
src/shutdown.js          Close the server on SIGINT and SIGTERM
src/paint.js             Area, litres, tins, naira
src/tinMix.js            Cheapest mix of tin sizes
src/compare.js           Side-by-side product comparison
src/budget.js            Paint lines that fit a room budget
src/rank.js              Rank paints by sample cost per square metre
src/priceOrder.js        Sample price for a multi-line order
src/stock.js             Sample warehouse lookup
src/quote.js             Copyable sample quote
src/search.js            Catalog lookup by customer words
src/data/products.json   Sample catalog
src/data/stock.json      Sample tin counts
src/prompt.js            System instructions
public/                  Chat page
test/                    node:test, model mocked
```

## Setup

You need Node.js 20 or newer and a Groq API key. Groq speaks the OpenAI chat API, so the app uses the official `openai` package and points it at Groq.

```bash
git clone https://github.com/Bro-vick/Southern-Agent.git
cd Southern-Agent
npm install
cp .env.example .env
```

On Windows cmd, copy the example with `copy .env.example .env`.

Open `.env` and set `GROQ_API_KEY`. Create a key at [console.groq.com/keys](https://console.groq.com/keys). Leave the model as `openai/gpt-oss-20b` unless you have a reason to change `GROQ_MODEL`.

```bash
npm start
```

Open [http://localhost:3000](http://localhost:3000). `npm run dev` restarts the server when you change code. Restart it yourself after you edit `.env`.

The chat page sends `POST /api/chat` with the new message and a `session_id`. The server keeps that chat in memory and sends the recent turns to the model, capped at about 1,200 tokens so a request stays inside Groq's roughly 8,000 tokens per minute. Refresh the page and the same session comes back from `GET /api/sessions/:id`. A session that sits unused for 30 minutes is forgotten, and the store keeps at most 200 sessions. Restart the server and the memory is gone. New chat calls `DELETE /api/sessions/:id`, which forgets that chat on the server even if it was already empty. The page then drops the saved session id and the messages, so the next room does not inherit the last room's measurements.

Try: “How much Southern Standard Matt Emulsion for a room 5 metres long, 4 metres wide and 3 metres high, with 1 door and 2 windows?”

The page works without a key far enough to show the catalog. Sending a message then returns a clear error until `GROQ_API_KEY` is set.

## Tests

```bash
npm test
```

`test/paint.test.js` checks the room maths against the table above, including two rooms that share one 20 L tin. `test/stock.test.js` checks the warehouse counts. `test/orderStock.test.js` checks a multi-line order, including an exact stock match, a zero-stock product, and duplicate ids. `test/quote.test.js` checks the quote text and the warning, including a two-room quote. `test/search.test.js` checks which products a query returns. `test/agent.test.js` feeds a fake model that requests a tool, and checks that the loop runs that tool. `test/retry.test.js` makes the fake model return 429 once, then succeed, and checks that a 401 is not retried. `test/memory.test.js` checks that `DELETE /api/sessions/:id` forgets the old turns, that a bad session id is rejected, and that a session expires after its idle time or is dropped when the store is full. `test/log.test.js` checks health uptime, request ids, and that a request log line leaves the chat message out. `test/rateLimit.test.js` checks the per-IP chat limit with a fake clock. `test/timeout.test.js` checks that a hanging model is aborted and that the chat route returns 504. `test/tinMix.test.js` checks the cheapest 20 L and 4 L mix. `test/shutdown.test.js` checks a clean close, a duplicate signal, a timeout, and a close error. `test/compare.test.js` checks a side-by-side product comparison. `test/budget.test.js` checks which paint lines fit a room budget, including an exact budget. `test/products.test.js` checks `GET /api/products` with no filter, one filter, both filters, a filter with no matches, and a rejected unknown key. `test/priceOrder.test.js` checks a priced order, including duplicate ids, a short-stock order, and rejected input. `test/orderQuote.test.js` checks a copyable order quote, including duplicate ids, naira formatting, a short-stock order, and rejected input. `test/lowStock.test.js` checks the low-stock list, including the default threshold, the exact-threshold boundary, threshold 0, a missing stock row, and rejected input. `test/restock.test.js` checks a restock suggestion, including defaults, a custom target, a rejected target, a zero-stock product, and an empty result. `test/rank.test.js` checks value ranking, including no filter, one filter, sort order, a stable tie, no matches, and a rejected filter. `test/inventory.test.js` checks the warehouse summary, including no filter, a filter, no matches, a missing stock row, the per-finish breakdown, and a rejected filter. Nothing in the suite calls Groq.

GitHub Actions (`.github/workflows/test.yml`) runs `npm test` on Node 20 for every push.

## Roadmap

Small features, one at a time. Each one should get a dated note in `LEARNING.md`.

- [x] **Stock check tool.** Done in the 14 December 2026 PM build. `check_stock` reads `src/data/stock.json`. The model chooses it, instead of the calculator, when the customer asks about availability.
- [x] **Quote drafting.** Done in the 15 December 2026 AM build. `draft_quote` writes a copyable sample quote from the paint calculation, with the warehouse line and a fixed sample-price warning.
- [x] **Product search.** Done in the 15 December 2026 PM build. `search_products` looks up the sample catalog. Product rows are no longer pasted into the prompt.
- [x] **Conversation memory.** Done in the 16 December 2026 build. The server keeps the thread in memory under a session id, and a refresh loads it again. History is capped so a request stays inside Groq's token limit.
- [x] **Stricter input validation.** Done in the 16 December 2026 PM build. `validateChatBody` checks the chat request before the model runs and names the field that failed. Room measurements are still checked inside `calculate_paint`.
- [x] **Streaming responses.** Done in the 23 December 2026 AM build. The final answer is sent as server-sent events, so the page can show it as it is written. Tool calls are still collected before they run.
- [x] **Rate limit handling.** Done in the 23 December 2026 PM build. A Groq 429 waits and retries up to two times. Other errors are not retried.

## Phase 2

The first roadmap is done. These are the next small features.

- [x] **New conversation reset.** Done in the 24 December 2026 AM build. New chat calls `DELETE /api/sessions/:id`, which clears that chat on the server. A missing session still returns 204. A bad session id returns 400. The page then drops the saved session id and the messages.
- [x] **Health and request logs.** Done in the 24 December 2026 PM build. `GET /api/health` returns status and uptime. Each request prints method, path, status, and duration. The log does not include the chat message or the API key.
- [x] **Per-IP chat rate limit.** Done in the 25 December 2026 AM build. `POST /api/chat` allows 10 requests per IP per minute. The next chat returns 429 and `Retry-After`. Health, catalog, and session routes stay open.
- [x] **Session expiry and memory cap.** Done in the 25 December 2026 PM build. A chat unused for 30 minutes is forgotten. The store keeps at most 200 sessions and drops the least recently used one when it is full.
- [x] **Multi-room paint estimate.** Done in the 26 December 2026 AM build. `calculate_multi_room` sums litres across rooms, then buys tins once on that total.
- [x] **Model request timeout.** Done in the 26 December 2026 PM build. A Groq call that hangs is aborted after 15 seconds. The chat returns 504, and a timeout is not retried.
- [x] **Cheapest tin-size mix.** Done in the 27 December 2026 AM build. `recommend_tin_mix` searches the tin sizes of one paint line and returns the cheapest mix that covers the litres.
- [x] **Multi-room copyable quote.** Done in the 27 December 2026 PM build. `draft_multi_room_quote` writes one copyable sample quote for several rooms, with the warehouse line and the fixed sample-price warning.
- [x] **Request ID.** Done in the 28 December 2026 AM build. Every response gets an `X-Request-Id` header, and the same id is written on the request log line. An unsafe incoming id is replaced.
- [x] **Graceful shutdown.** Done in the 28 December 2026 PM build. `SIGINT` and `SIGTERM` close the server so current requests can finish. A second signal is ignored. A close that fails or times out exits with code 1.
- [x] **Product comparison.** Done in the 29 December 2026 AM build. `compare_products` puts two catalog products side by side and says which is cheaper per square metre.
- [x] **Budget search.** Done in the 29 December 2026 PM build. `find_paints_within_budget` returns the paint lines whose cheapest tin mix fits a room budget, or the cheapest line and the shortfall.
- [x] **Order stock check.** Done in the 30 December 2026 AM build. `check_order_stock` checks several order lines against the sample warehouse, merges duplicate product ids, and lists any shortfall.
- [x] **Product list filters.** Done in the 30 December 2026 PM build. `GET /api/products` already returned the sample catalog. This build adds `finish` and `use` filters, rejects unknown or empty query values, and keeps the route off the chat rate limit.
- [x] **Order pricing.** Done in the 31 December 2026 AM build. `price_order` prices a multi-line order in Node, after duplicate ids are merged, and includes whether the sample warehouse can fill it.
- [x] **Order copyable quote.** Done in the 31 December 2026 PM build. `draft_order_quote` writes one copyable sample quote for a multi-line order, reusing `price_order` and the fixed sample-price warning.
- [x] **Low-stock list.** Done in the 1 January 2027 AM build. `list_low_stock` returns sample catalog products at or below a tin threshold, lowest stock first.
- [x] **Restock suggestion.** Done in the 1 January 2027 PM build. `suggest_restock` reuses `list_low_stock` and suggests how many tins to order, with a sample cost. It is not a purchase order.
- [x] **Value ranking.** Done in the 2 January 2027 AM build. `rank_paints_by_value` ranks sample products by cost per square metre, cheapest first, with optional finish and use filters.
- [x] **Inventory summary.** Done in the 2 January 2027 PM build. `inventory_summary` totals sample warehouse tins, litres, and value, with a per-finish breakdown.

## Stack

Node.js 20+, Express, the official `openai` package, Groq's OpenAI-compatible API (`https://api.groq.com/openai/v1`). The UI is plain HTML, CSS, and JavaScript.
