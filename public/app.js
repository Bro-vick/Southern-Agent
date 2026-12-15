const transcript = document.querySelector("#transcript");
const empty = document.querySelector("#empty");
const form = document.querySelector("#composer");
const input = document.querySelector("#message");
const sendButton = form.querySelector(".send");
const suggestions = document.querySelector("#suggestions");
const productList = document.querySelector("#products");
const notice = document.querySelector("#notice");
const setup = document.querySelector("#setup");
const modelLine = document.querySelector("#model-line");

const history = [];
let busy = false;

const prompts = [
  {
    label: "Estimate a room",
    text: "How much Southern Standard Matt Emulsion for a room 5 metres long, 4 metres wide and 3 metres high, with 1 door and 2 windows?",
  },
  {
    label: "Matt or silk?",
    text: "What is the difference between your matt emulsion and your silk sheen?",
  },
  {
    label: "Find exterior paint",
    text: "What exterior paint do you have, and what does a 20 litre tin cost on the sample list?",
  },
  {
    label: "Price it in silk",
    text: "How many tins of Southern Silk Sheen Emulsion for a 5m by 4m room, 3m high, two coats, one door and two windows, and what is the sample cost?",
  },
  {
    label: "Check silk stock",
    text: "Do you have Southern Silk Sheen Emulsion in the 4 litre tin, and do you have 8 tins of the 20 litre silk?",
  },
  {
    label: "Draft a quote",
    text: "Draft a sample quote for Ada Obi. The room is 5 metres long, 4 metres wide and 3 metres high, with 1 door and 2 windows, two coats of Southern Standard Matt Emulsion in the 20 litre tin.",
  },
];

function formatNaira(amount) {
  const whole = Math.round(Number(amount) || 0);
  const digits = Math.abs(whole).toString().replace(/\B(?=(\d{3})+(?!\d))/g, ",");
  return `${whole < 0 ? "-" : ""}₦${digits}`;
}

function scrollToEnd() {
  transcript.scrollTop = transcript.scrollHeight;
}

function clearEmpty() {
  empty?.remove();
}

function appendUser(text) {
  const item = document.createElement("li");
  item.className = "bubble user";
  item.textContent = text;
  transcript.append(item);
  scrollToEnd();
  return item;
}

function appendPending() {
  const item = document.createElement("li");
  item.className = "bubble pending";
  item.textContent = "Checking with the tools…";
  transcript.append(item);
  scrollToEnd();
  return item;
}

function appendError(text) {
  const item = document.createElement("li");
  item.className = "bubble error";
  item.textContent = text;
  transcript.append(item);
  scrollToEnd();
}

function stockLabel(tins) {
  if (tins == null) return "Stock unknown";
  if (tins === 0) return "Out of stock in the sample warehouse";
  if (tins === 1) return "1 tin in the sample warehouse";
  return `${tins} tins in the sample warehouse`;
}

function quoteCard(tool) {
  const card = document.createElement("div");
  card.className = "tool-card quote-card";
  const kicker = document.createElement("p");
  kicker.className = "tool-kicker";
  kicker.textContent = tool.ok ? "Sample quote" : "Sample quote";
  card.append(kicker);

  if (!tool.ok) {
    const line = document.createElement("p");
    line.textContent = tool.error || "The quote could not be drafted.";
    card.append(line);
    return card;
  }

  const pre = document.createElement("pre");
  pre.className = "quote-text";
  pre.textContent = tool.result?.text || "";
  const button = document.createElement("button");
  button.type = "button";
  button.className = "copy-quote";
  button.textContent = "Copy quote";
  button.addEventListener("click", async () => {
    try {
      await navigator.clipboard.writeText(pre.textContent);
      button.textContent = "Copied";
    } catch {
      button.textContent = "Select the quote and copy it";
    }
  });
  card.append(pre, button);
  return card;
}

function searchCard(tool) {
  const card = document.createElement("div");
  card.className = "tool-card";
  const kicker = document.createElement("p");
  kicker.className = "tool-kicker";
  kicker.textContent = "Product search · sample catalog";
  const line = document.createElement("p");
  if (!tool.ok) {
    line.textContent = tool.error || "The product search could not finish.";
  } else if (tool.result) {
    const result = tool.result;
    const names = (result.products || []).map((product) => `${product.name} ${product.tin_litres} L`);
    line.textContent = result.count
      ? `${result.count} matches for "${result.query}": ${names.join(", ")}`
      : `No matches for "${result.query}"`;
  } else {
    line.textContent = "Searched the catalog.";
  }
  card.append(kicker, line);
  return card;
}

function toolCard(tool) {
  if (tool.name === "draft_quote") return quoteCard(tool);
  if (tool.name === "search_products") return searchCard(tool);

  const card = document.createElement("div");
  card.className = "tool-card";
  const kicker = document.createElement("p");
  kicker.className = "tool-kicker";
  const line = document.createElement("p");
  const stockCheck = tool.name === "check_stock";

  kicker.textContent = stockCheck
    ? tool.ok
      ? "Stock check · sample warehouse"
      : "Stock check"
    : tool.ok
      ? "Paint calculator · sample price"
      : "Paint calculator";

  if (!tool.ok) {
    line.textContent = tool.error || (stockCheck ? "The stock check could not finish." : "The calculator could not finish.");
  } else if (stockCheck && tool.result) {
    const result = tool.result;
    line.textContent = `${result.tins_on_hand} on hand · asked for ${result.tins_requested} · ${result.status.split("_").join(" ")}`;
  } else if (tool.result) {
    const result = tool.result;
    line.textContent = `${result.wall_area_m2} m² of wall · ${result.litres_needed} L · ${result.tins_needed} × ${result.tin_litres} L · ${formatNaira(result.total_cost_ngn)}`;
  } else {
    line.textContent = stockCheck ? "Checked stock." : "Used the calculator.";
  }

  card.append(kicker, line);
  return card;
}

function appendAssistant(data) {
  const item = document.createElement("li");
  item.className = "bubble assistant";
  for (const tool of data.tools || []) {
    if (tool.name === "calculate_paint" || tool.name === "check_stock" || tool.name === "draft_quote" || tool.name === "search_products") {
      item.append(toolCard(tool));
    }
  }
  const reply = document.createElement("p");
  reply.textContent = data.reply || "";
  item.append(reply);
  transcript.append(item);
  scrollToEnd();
}

async function send(text) {
  if (busy) return;
  busy = true;
  sendButton.disabled = true;
  input.value = "";
  clearEmpty();
  const userItem = appendUser(text);
  const pending = appendPending();

  try {
    const response = await fetch("/api/chat", {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({
        messages: [...history, { role: "user", content: text }],
      }),
    });
    const data = await response.json().catch(() => ({}));
    pending.remove();
    if (!response.ok) {
      throw new Error(data.error || "The assistant could not answer.");
    }
    history.push({ role: "user", content: text });
    history.push({ role: "assistant", content: data.reply });
    appendAssistant(data);
  } catch (error) {
    pending.remove();
    userItem.remove();
    input.value = text;
    appendError(error.message || "The assistant could not answer.");
  } finally {
    busy = false;
    sendButton.disabled = false;
    input.focus();
  }
}

for (const prompt of prompts) {
  const button = document.createElement("button");
  button.type = "button";
  button.textContent = prompt.label;
  button.addEventListener("click", () => {
    send(prompt.text);
  });
  suggestions.append(button);
}

form.addEventListener("submit", (event) => {
  event.preventDefault();
  const text = input.value.trim();
  if (!text) return;
  send(text);
});

input.addEventListener("keydown", (event) => {
  if (event.key === "Enter" && !event.shiftKey) {
    event.preventDefault();
    form.requestSubmit();
  }
});

async function loadProducts() {
  try {
    const response = await fetch("/api/products");
    const data = await response.json();
    notice.textContent = data.notice || "";
    productList.replaceChildren();
    for (const product of data.products || []) {
      const item = document.createElement("li");
      const name = document.createElement("strong");
      name.textContent = `${product.name} · ${product.tin_litres} L`;
      const meta = document.createElement("span");
      meta.textContent = `${formatNaira(product.price_ngn)} · ${product.coverage_m2_per_litre} m² per litre · ${stockLabel(product.tins_on_hand)}`;
      item.append(name, meta);
      productList.append(item);
    }
  } catch {
    notice.textContent = "The sample catalog could not be loaded.";
  }
}

async function loadHealth() {
  try {
    const response = await fetch("/api/health");
    const data = await response.json();
    modelLine.textContent = data.model ? `Model · ${data.model}` : "";
    if (!data.configured) {
      setup.hidden = false;
      setup.textContent =
        "The model is not connected yet. Copy .env.example to .env, add GROQ_API_KEY, and restart. The sample catalog on this page still loads.";
    }
  } catch {
    modelLine.textContent = "";
  }
}

loadProducts();
loadHealth();
input.focus();
