const state = {
  activity: null,
  address: "",
};

const elements = {
  form: document.querySelector("#wallet-form"),
  address: document.querySelector("#wallet-address"),
  button: document.querySelector("#check-button"),
  primaryButton: document.querySelector("#primary-check-button"),
  fdv: document.querySelector("#fdv"),
  supply: document.querySelector("#supply"),
  pool: document.querySelector("#pool"),
  recipients: document.querySelector("#recipients"),
  statusCard: document.querySelector("#status-card"),
  statusText: document.querySelector("#status-text"),
  tier: document.querySelector("#tier-output"),
  tokens: document.querySelector("#token-output"),
  range: document.querySelector("#range-output"),
  usd: document.querySelector("#usd-output"),
  score: document.querySelector("#score-output"),
  confidence: document.querySelector("#confidence-output"),
  txCount: document.querySelector("#tx-count"),
  activeDays: document.querySelector("#active-days"),
  contractsCount: document.querySelector("#contracts-count"),
  tokenTransfers: document.querySelector("#token-transfers"),
  walletAge: document.querySelector("#wallet-age"),
  balance: document.querySelector("#balance"),
  links: document.querySelector("#outbound-links"),
  sourceList: document.querySelector("#source-list"),
  coverageNote: document.querySelector("#coverage-note"),
};

const number = new Intl.NumberFormat("en-US", { maximumFractionDigits: 0 });
const money = new Intl.NumberFormat("en-US", { maximumFractionDigits: 2 });
const BASE_BRIDGE_ADDRESSES = new Set([
  "0x4200000000000000000000000000000000000007",
  "0x4200000000000000000000000000000000000010",
]);

function isValidAddress(value) {
  return /^0x[a-fA-F0-9]{40}$/.test(value);
}

function settings() {
  return {
    fdv: Number(elements.fdv.value),
    supply: Number(elements.supply.value),
    pool: Number(elements.pool.value),
    recipients: Number(elements.recipients.value),
  };
}

function setStatus(message, variant = "") {
  elements.statusText.textContent = message;
  elements.statusCard.classList.remove("success", "error");
  if (variant) elements.statusCard.classList.add(variant);
}

function scoreActivity(activity) {
  const transactionPoints = Math.min(30, Math.log10(activity.transactionCount + 1) * 8.5);
  const activeDayPoints = Math.min(20, Math.log2(activity.activeDays + 1) * 3);
  const contractPoints = Math.min(20, Math.log2(activity.uniqueContracts + 1) * 3.2);
  const tokenPoints = Math.min(10, Math.log10(activity.tokenTransferCount + 1) * 3.2);
  const bridgePoints = Math.min(10, activity.bridgeSignals * 3.5);
  const historyPoints = Math.min(8, (activity.historyDays / 365) * 2.6);
  const balancePoints = activity.balanceEth > 0 ? Math.min(2, Math.log10(activity.balanceEth * 100 + 1)) : 0;

  const categories = [
    { label: "Transactions", points: transactionPoints, max: 30 },
    { label: "Active days", points: activeDayPoints, max: 20 },
    { label: "Contracts", points: contractPoints, max: 20 },
    { label: "Token activity", points: tokenPoints, max: 10 },
    { label: "Bridge signals", points: bridgePoints, max: 10 },
    { label: "Wallet history", points: historyPoints, max: 8 },
    { label: "Balance", points: balancePoints, max: 2 },
  ].map((item) => ({ ...item, points: Math.round(item.points * 10) / 10 }));

  return {
    total: Math.min(100, Math.round(categories.reduce((sum, item) => sum + item.points, 0))),
    categories,
  };
}

function tierFor(score) {
  if (score === 0) return { label: "No activity", className: "neutral" };
  if (score < 25) return { label: "Starter", className: "starter" };
  if (score < 50) return { label: "Explorer", className: "active" };
  if (score < 75) return { label: "Active", className: "active" };
  return { label: "Power user", className: "power" };
}

function weightFor(score) {
  if (score === 0) return 0;
  return 0.18 + Math.pow(score / 100, 1.35) * 1.82;
}

function confidenceFor(activity) {
  const available = activity.sources.filter((source) => source.ok).length;
  if (available >= 3 && activity.historyComplete !== false) return { label: "High", spread: 0.18 };
  if (available === 2) return { label: "Good", spread: 0.25 };
  if (available >= 2 || activity.historyComplete === false) return { label: "Good", spread: 0.25 };
  return { label: "Limited", spread: 0.34 };
}

function renderEstimate() {
  const model = settings();
  if (!state.activity) return;

  elements.tier.textContent = state.activity.isTokenContract
    ? "Token contract"
    : state.activity.isContract
      ? "Smart / contract account"
      : "Wallet";
  elements.tier.className = "status-pill neutral";
  elements.score.textContent = number.format(state.activity.transactionCount);
  elements.confidence.textContent = state.activity.historyComplete ? "Complete" : "Incomplete";

  if (state.activity.isTokenContract || !state.activity.historyComplete) {
    elements.tokens.textContent = "N/A";
    elements.range.textContent = state.activity.isTokenContract
      ? "Token contracts are excluded"
      : "Complete history required for a reliable estimate";
    elements.usd.textContent = "Not applicable";
    return;
  }

  const scored = scoreActivity(state.activity);
  const tier = tierFor(scored.total);
  const confidence = confidenceFor(state.activity);
  const average = (model.supply * model.pool) / model.recipients;
  const estimate = Math.round(Math.min(average * weightFor(scored.total), average * 2.25));
  const low = Math.max(0, Math.round(estimate * (1 - confidence.spread)));
  const high = Math.round(estimate * (1 + confidence.spread));
  const tokenPrice = model.fdv / model.supply;

  elements.tokens.textContent = number.format(estimate);
  elements.range.textContent = `Modeled range: ${number.format(low)}–${number.format(high)} BASE`;
  elements.usd.textContent = `$${money.format(estimate * tokenPrice)} at $${number.format(model.fdv / 1e9)}B FDV`;
}

function renderActivity(activity) {
  elements.txCount.textContent = number.format(activity.transactionCount);
  elements.activeDays.textContent = activity.historyComplete ? number.format(activity.activeDays) : "Not available";
  elements.contractsCount.textContent = activity.historyComplete
    ? number.format(activity.uniqueContracts)
    : "Not available";
  elements.tokenTransfers.textContent = number.format(activity.tokenTransferCount);
  elements.walletAge.textContent = activity.historyDays > 0 ? `${number.format(activity.historyDays)} days` : "New / unknown";
  elements.balance.textContent = `${activity.balanceEth.toFixed(4)} ETH`;
  elements.coverageNote.textContent = activity.historyComplete
    ? `Verified from the complete ${number.format(activity.transactionCount)}-transaction history returned by Blockscout.`
    : "This address has more than 10,000 transactions. Exact lifetime active days and interacted-address counts are unavailable from the public endpoint, so they are hidden and no allocation estimate is generated.";

  const encoded = encodeURIComponent(state.address);
  elements.links.innerHTML = `
    <a href="https://base.blockscout.com/address/${encoded}" target="_blank" rel="noopener noreferrer">Blockscout ↗</a>
    <a href="https://basescan.org/address/${encoded}" target="_blank" rel="noopener noreferrer">BaseScan ↗</a>
  `;

  elements.sourceList.innerHTML = activity.sources
    .map(
      (source) => `
        <div class="source-row">
          <span class="source-dot ${source.ok ? "live" : "failed"}"></span>
          <div><strong>${source.name}</strong><small>${source.detail}</small></div>
          <span>${source.ok ? "Live" : "Unavailable"}</span>
        </div>
      `,
    )
    .join("");
}

function normalizeLocalActivity(counters, addressData, transactions, tokenTransfers, rpcData) {
  const dates = new Set();
  const contracts = new Set();
  let bridgeSignals = 0;
  let oldest = null;
  let newest = null;

  transactions.forEach((tx) => {
    const timestamp = tx.timestamp || (tx.timeStamp ? Number(tx.timeStamp) * 1000 : null);
    if (timestamp) {
      const date = new Date(timestamp);
      if (!Number.isNaN(date.getTime())) {
        dates.add(date.toISOString().slice(0, 10));
        oldest = !oldest || date < oldest ? date : oldest;
        newest = !newest || date > newest ? date : newest;
      }
    }
    const target = tx.to && (tx.to.hash || tx.to);
    if (target) contracts.add(String(target).toLowerCase());
    const from = tx.from && (tx.from.hash || tx.from);
    if (
      BASE_BRIDGE_ADDRESSES.has(String(target || "").toLowerCase()) ||
      BASE_BRIDGE_ADDRESSES.has(String(from || "").toLowerCase())
    ) {
      bridgeSignals += 1;
    }
  });

  const explorerBalance = Number(addressData.coin_balance || 0) / 1e18;
  const rpcBalance = rpcData && rpcData.balance ? Number(BigInt(rpcData.balance)) / 1e18 : explorerBalance;
  const rpcNonce = rpcData && rpcData.nonce ? Number(BigInt(rpcData.nonce)) : 0;
  const explorerTransactionCount = Number(counters.transactions_count || 0);
  const historyComplete = explorerTransactionCount <= transactions.length;

  return {
    isContract: Boolean(addressData.is_contract),
    isTokenContract: Boolean(addressData.token),
    transactionCount: explorerTransactionCount || rpcNonce || transactions.length || 0,
    activeDays: dates.size,
    uniqueContracts: contracts.size,
    bridgeSignals,
    balanceEth: Number.isFinite(rpcBalance) ? rpcBalance : 0,
    tokenTransferCount: Number(counters.token_transfers_count || tokenTransfers.length || 0),
    historyDays: oldest ? Math.max(1, Math.floor((Date.now() - oldest.getTime()) / 86400000)) : 0,
    historyComplete,
    sources: [
      {
        name: "Base Blockscout",
        detail: historyComplete
          ? `${dates.size} active days across full history`
          : "History exceeds the 10,000-transaction public limit",
        ok: true,
      },
      { name: "Base RPC", detail: "Nonce and ETH balance", ok: Boolean(rpcData) },
      { name: "Token activity", detail: "Transfer diversity signals", ok: true },
    ],
  };
}

async function fetchJson(url, options) {
  const response = await fetch(url, options);
  if (!response.ok) throw new Error(`Request failed (${response.status})`);
  return response.json();
}

async function getLocalPreviewActivity(address) {
  const base = "https://base.blockscout.com/api/v2";
  const explorerRequests = await Promise.all([
    fetchJson(`${base}/addresses/${address}/counters`),
    fetchJson(`${base}/addresses/${address}`),
    fetchJson(
      `https://base.blockscout.com/api?module=account&action=txlist&address=${address}&page=1&offset=10000&sort=asc`,
    ),
    fetchJson(`${base}/addresses/${address}/token-transfers`),
  ]);

  let rpcData = null;
  try {
    const rpc = await fetchJson("https://mainnet.base.org", {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify([
        { jsonrpc: "2.0", id: 1, method: "eth_getBalance", params: [address, "latest"] },
        { jsonrpc: "2.0", id: 2, method: "eth_getTransactionCount", params: [address, "latest"] },
      ]),
    });
    rpcData = {
      balance: rpc.find((item) => item.id === 1)?.result,
      nonce: rpc.find((item) => item.id === 2)?.result,
    };
  } catch (error) {
    rpcData = null;
  }

  return normalizeLocalActivity(
    explorerRequests[0],
    explorerRequests[1],
    Array.isArray(explorerRequests[2].result) ? explorerRequests[2].result : [],
    explorerRequests[3].items || [],
    rpcData,
  );
}

async function fetchActivity(address) {
  const local = ["localhost", "127.0.0.1", ""].includes(window.location.hostname);
  if (local) return getLocalPreviewActivity(address);

  const response = await fetch(`/api/activity?address=${encodeURIComponent(address)}`);
  const data = await response.json().catch(() => ({}));
  if (!response.ok) throw new Error(data.error || "Unable to read this address right now.");
  return data;
}

async function checkAddress() {
  const address = elements.address.value.trim();
  if (!isValidAddress(address)) {
    setStatus("Enter a valid 42-character EVM address beginning with 0x.", "error");
    elements.address.focus();
    return;
  }

  state.address = address;
  elements.button.disabled = true;
  elements.primaryButton.disabled = true;
  elements.button.textContent = "Checking...";
  elements.primaryButton.textContent = "Reading Base activity...";
  setStatus("Checking explorer, RPC, and token activity sources...");

  try {
    state.activity = await fetchActivity(address);
    renderActivity(state.activity);
    renderEstimate();
    setStatus("Estimate ready. It is a transparent scenario model, not official eligibility.", "success");
  } catch (error) {
    state.activity = null;
    setStatus(error.message || "Unable to read this address right now. Try again shortly.", "error");
  } finally {
    elements.button.disabled = false;
    elements.primaryButton.disabled = false;
    elements.button.textContent = "Check address";
    elements.primaryButton.textContent = "Recheck allocation";
  }
}

elements.form.addEventListener("submit", (event) => {
  event.preventDefault();
  checkAddress();
});

elements.primaryButton.addEventListener("click", () => {
  if (elements.address.value.trim()) {
    checkAddress();
  } else {
    elements.address.focus();
    setStatus("Paste your public Base address above to begin.", "error");
  }
});

[elements.fdv, elements.supply, elements.pool, elements.recipients].forEach((control) => {
  control.addEventListener("change", renderEstimate);
});
