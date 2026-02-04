const dropdowns = document.querySelectorAll(".dropdown select");
const btn = document.querySelector("form button");
const fromCurr = document.querySelector(".from select");
const toCurr = document.querySelector(".to select");
const msg = document.querySelector(".msg");
const swapIcon = document.querySelector(".dropdown i");

// History UI
const historyList = document.querySelector("#historyList");
const historyEmpty = document.querySelector("#historyEmpty");
const historyCount = document.querySelector("#historyCount");
const clearHistoryBtn = document.querySelector("#clearHistoryBtn");

// Exchange-rate API with broad currency support (no key required)
const EXCHANGE_API_BASE = "https://open.er-api.com/v6/latest";

const debounce = (fn, delayMs = 350) => {
  let timerId;
  return (...args) => {
    clearTimeout(timerId);
    timerId = setTimeout(() => fn(...args), delayMs);
  };
};

const scheduleExchangeUpdate = debounce(() => {
  updateExchangeRate({ recordHistory: false });
}, 350);

const HISTORY_STORAGE_KEY = "cc_history_v1";
const MAX_HISTORY_ITEMS = 25;

const createId = () => {
  try {
    return crypto.randomUUID();
  } catch {
    return String(Date.now()) + "_" + Math.random().toString(16).slice(2);
  }
};

const loadHistory = () => {
  try {
    const raw = localStorage.getItem(HISTORY_STORAGE_KEY);
    const parsed = raw ? JSON.parse(raw) : [];
    const items = Array.isArray(parsed) ? parsed : [];

    // Normalize legacy items that might not have IDs.
    let changed = false;
    for (const item of items) {
      if (!item || typeof item !== "object") continue;
      if (!item.id) {
        item.id = createId();
        changed = true;
      }
    }
    if (changed) saveHistory(items);
    return items;
  } catch {
    return [];
  }
};

const saveHistory = (items) => {
  try {
    localStorage.setItem(HISTORY_STORAGE_KEY, JSON.stringify(items));
  } catch (err) {
    console.error("Could not save history", err);
  }
};

const formatTime = (ts) => {
  try {
    return new Date(ts).toLocaleString();
  } catch {
    return "";
  }
};

const renderHistory = () => {
  if (!historyList || !historyEmpty || !historyCount) return;

  const history = loadHistory();
  historyCount.innerText = String(history.length);

  historyList.innerHTML = "";
  const isEmpty = history.length === 0;
  historyEmpty.style.display = isEmpty ? "block" : "none";

  if (isEmpty) return;

  for (const item of history) {
    const li = document.createElement("li");
    li.className = "history-item";
    li.title = "Click to reuse this conversion";

    const main = document.createElement("div");
    main.className = "history-main";

    const line = document.createElement("div");
    line.className = "history-line";
    line.innerText = `${item.amount} ${item.from} → ${item.result} ${item.to}`;

    const meta = document.createElement("div");
    meta.className = "history-meta";
    const rateText = typeof item.rate === "number" ? `Rate: ${item.rate}` : "";
    const timeText = item.ts ? formatTime(item.ts) : "";
    meta.innerText = [timeText, rateText].filter(Boolean).join(" • ");

    main.append(line, meta);

    const delBtn = document.createElement("button");
    delBtn.type = "button";
    delBtn.className = "history-delete";
    delBtn.title = "Remove from history";
    delBtn.innerHTML = '<i class="fa-solid fa-xmark"></i>';
    delBtn.addEventListener("click", (e) => {
      e.preventDefault();
      e.stopPropagation();
      const updated = loadHistory().filter((h) => h?.id !== item.id);
      saveHistory(updated);
      renderHistory();
    });

    li.append(main, delBtn);

    li.addEventListener("click", () => {
      // Re-apply values and refresh
      const amountInput = document.querySelector(".amount input");
      if (amountInput) amountInput.value = String(item.amount ?? 1);

      if (item.from) fromCurr.value = item.from;
      if (item.to) toCurr.value = item.to;
      updateFlag(fromCurr);
      updateFlag(toCurr);
      updateExchangeRate({ recordHistory: false });
    });

    historyList.append(li);
  }
};

const addToHistory = (entry) => {
  const history = loadHistory();
  history.unshift({ id: createId(), ...entry });
  saveHistory(history.slice(0, MAX_HISTORY_ITEMS));
  renderHistory();
};

const setOptions = (selectEl, currencyCodes) => {
  selectEl.innerHTML = "";
  for (const currCode of currencyCodes) {
    const option = document.createElement("option");
    option.value = currCode;
    option.innerText = currCode;
    selectEl.append(option);
  }
};

const initDropdowns = async () => {
  // Only show currencies that the API can actually convert.
  // We also intersect with `countryList` so flags work.
  let currencyCodes = Object.keys(countryList).sort();

  try {
    const res = await fetch(`${EXCHANGE_API_BASE}/USD`);
    if (!res.ok) throw new Error(`HTTP ${res.status}`);
    const data = await res.json();
    if (data?.result !== "success" || !data?.rates) throw new Error("Bad API response");

    currencyCodes = Object.keys(data.rates)
      .filter((code) => countryList[code])
      .sort();
  } catch (err) {
    console.error("Could not load supported currencies, using full list.", err);
  }

  for (const select of dropdowns) {
    setOptions(select, currencyCodes);

    if (select.name === "from" && currencyCodes.includes("USD")) select.value = "USD";
    if (select.name === "to" && currencyCodes.includes("INR")) select.value = "INR";

    updateFlag(select);
    select.addEventListener("change", (e) => {
      updateFlag(e.target);
      scheduleExchangeUpdate();
    });
  }
};

const updateFlag = (element) => {
  const currCode = element.value;
  const countryCode = countryList[currCode];
  const img = element.parentElement?.querySelector("img");
  if (!img || !countryCode) return;
  img.src = `https://flagsapi.com/${countryCode}/flat/64.png`;
};

const updateExchangeRate = async ({ recordHistory } = { recordHistory: false }) => {
  const amountInput = document.querySelector(".amount input");
  let amount = parseFloat(amountInput.value);

  if (isNaN(amount) || amount < 1) {
    amount = 1;
    amountInput.value = "1";
  }

  const from = fromCurr.value;
  const to = toCurr.value;

  // Example: .../latest/USD -> { result: "success", rates: { INR: 83.12, ... } }
  const URL = `${EXCHANGE_API_BASE}/${from}`;

  try {
    const response = await fetch(URL);
    if (!response.ok) {
      throw new Error(`HTTP ${response.status}`);
    }
    const data = await response.json();
    if (data?.result !== "success") throw new Error("Rate not available");
    const rate = data?.rates?.[to];
    if (typeof rate !== "number") throw new Error("Rate not available");

    const finalAmount = (amount * rate).toFixed(2);
    msg.innerText = `${amount} ${fromCurr.value} = ${finalAmount} ${toCurr.value}`;

    if (recordHistory) {
      addToHistory({
        ts: Date.now(),
        amount,
        from,
        to,
        result: Number(finalAmount),
        rate: Number(rate.toFixed(6)),
      });
    }

  } catch (error) {
    msg.innerText = "Rate not available for this currency pair.";
    console.error(error);
  }
};

btn.addEventListener("click", (e) => {
  e.preventDefault();
  updateExchangeRate({ recordHistory: true });
});

// Real-time UX: swap + update while typing
swapIcon?.addEventListener("click", () => {
  const oldFrom = fromCurr.value;
  fromCurr.value = toCurr.value;
  toCurr.value = oldFrom;
  updateFlag(fromCurr);
  updateFlag(toCurr);
  scheduleExchangeUpdate();
});

window.addEventListener("load", async () => {
  await initDropdowns();
  const amountInput = document.querySelector(".amount input");
  amountInput?.addEventListener("input", () => scheduleExchangeUpdate());
  renderHistory();
  updateExchangeRate({ recordHistory: false });
});

clearHistoryBtn?.addEventListener("click", () => {
  try {
    localStorage.removeItem(HISTORY_STORAGE_KEY);
  } catch (err) {
    console.error("Could not clear history", err);
  }
  renderHistory();
});
