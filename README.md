# Southern Agent

Southern Agent is a customer and sales assistant for Southern Paints Nigerian Limited, a Port Harcourt company that makes emulsion and other water-based paints.

A customer can ask what the finishes are, how much paint a room needs, and what that costs on the sample price list. The app is a small Express server, a single-page chat UI, and a tool-calling loop written by hand. No agent framework. The model decides when to calculate. Node.js does the arithmetic.

Catalog prices are **sample data** for this project. They are not a live price list, a stock check, or a factory quotation. Confirm figures with the factory before you quote a customer.

## Features

- Chat page served by Express, plus `POST /api/chat`
- Hand-written agent loop: send the conversation and the tool schema, run any tool the model asks for, append the result, and repeat
- A step limit, so a model that keeps calling tools cannot loop forever
- Tool failures come back as data the model can explain, instead of crashing the request
- `calculate_paint`: wall area, litres, tins, and sample cost in naira for a rectangular room
- Sample emulsion catalog in `src/data/products.json` (matt, silk, and exterior acrylic)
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

One estimate usually takes two model calls. The first asks for `calculate_paint`. We run it and append the JSON. The second call sees that JSON and writes the reply. Product questions that need no arithmetic skip the tool and answer from the catalog in the system prompt.

The interesting files are `src/agent.js` (the loop), `src/tools.js` (the schema), and `src/paint.js` (the formula). The formula does not import the OpenAI client. That is why the tests can check a room with no network.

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

## Project layout

```
src/server.js            Express API and static files
src/agent.js             The tool-calling loop
src/tools.js             calculate_paint JSON schema
src/paint.js             Area, litres, tins, naira
src/data/products.json   Sample catalog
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

The chat request is `POST /api/chat` with `{ "message": "..." }` or a `messages` array of user and assistant turns. The browser resends the recent turns. The server does not store them.

Try: “How much Southern Standard Matt Emulsion for a room 5 metres long, 4 metres wide and 3 metres high, with 1 door and 2 windows?”

The page works without a key far enough to show the catalog. Sending a message then returns a clear error until `GROQ_API_KEY` is set.

## Tests

```bash
npm test
```

`test/paint.test.js` checks the room maths against the table above. `test/agent.test.js` feeds a fake model that requests `calculate_paint`, and checks that the loop runs the tool, appends the result, and stops. Nothing in the suite calls Groq.

GitHub Actions (`.github/workflows/test.yml`) runs `npm test` on Node 20 for every push.

## Roadmap

Small features, one at a time. Each one should get a dated note in `LEARNING.md`.

1. **Stock check tool.** A second tool, backed by a sample stock file, so the model has to choose between estimating and checking availability.
2. **Quote drafting.** Turn a calculation into a short quote the customer can copy, with the sample-price warning on it.
3. **Product search.** Look products up with a tool once the catalog is too big to paste into the prompt.
4. **Conversation memory.** Keep the thread on the server so a refresh does not wipe it. Today the browser resends recent turns and the server keeps nothing.
5. **Stricter input validation.** The calculator already rejects bad measurements. The chat route can grow clearer limits and error messages.
6. **Streaming responses.** Show the reply as it is written.
7. **Rate limit handling.** Pause and retry when Groq returns 429, instead of failing the turn.

## Stack

Node.js 20+, Express, the official `openai` package, Groq's OpenAI-compatible API (`https://api.groq.com/openai/v1`). The UI is plain HTML, CSS, and JavaScript.
