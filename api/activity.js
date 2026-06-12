const BLOCKSCOUT_API = "https://base.blockscout.com/api/v2";
const BASE_RPC = "https://mainnet.base.org";
const HISTORY_LIMIT = 10000;
const BASE_BRIDGE_ADDRESSES = new Set([
  "0x4200000000000000000000000000000000000007",
  "0x4200000000000000000000000000000000000010",
]);

function isAddress(value) {
  return /^0x[a-fA-F0-9]{40}$/.test(value || "");
}

async function json(url, options = {}) {
  const response = await fetch(url, {
    ...options,
    headers: {
      Accept: "application/json",
      ...(options.headers || {}),
    },
  });
  if (!response.ok) throw new Error(`Request returned ${response.status}`);
  return response.json();
}

async function getTransactionHistory(address) {
  const data = await json(
    `https://base.blockscout.com/api?module=account&action=txlist&address=${address}&page=1&offset=${HISTORY_LIMIT}&sort=asc`,
  );
  return Array.isArray(data.result) ? data.result : [];
}

async function getExplorerData(address) {
  const [counters, addressData, transactions, tokenTransfers] = await Promise.all([
    json(`${BLOCKSCOUT_API}/addresses/${address}/counters`),
    json(`${BLOCKSCOUT_API}/addresses/${address}`),
    getTransactionHistory(address),
    json(`${BLOCKSCOUT_API}/addresses/${address}/token-transfers`).catch(() => ({ items: [] })),
  ]);

  return {
    counters,
    addressData,
    transactions,
    tokenTransfers: tokenTransfers.items || [],
  };
}

async function getRpcData(address) {
  const payload = [
    { jsonrpc: "2.0", id: 1, method: "eth_getBalance", params: [address, "latest"] },
    { jsonrpc: "2.0", id: 2, method: "eth_getTransactionCount", params: [address, "latest"] },
  ];
  const result = await json(BASE_RPC, {
    method: "POST",
    headers: { "Content-Type": "application/json" },
    body: JSON.stringify(payload),
  });
  return {
    balance: result.find((item) => item.id === 1)?.result,
    nonce: result.find((item) => item.id === 2)?.result,
  };
}

function buildActivity(explorer, rpc) {
  const activeDays = new Set();
  const contracts = new Set();
  let bridgeSignals = 0;
  let oldest = null;
  let newest = null;

  (explorer?.transactions || []).forEach((tx) => {
    const timestamp = tx.timestamp || (tx.timeStamp ? Number(tx.timeStamp) * 1000 : null);
    if (timestamp) {
      const date = new Date(timestamp);
      if (!Number.isNaN(date.getTime())) {
        activeDays.add(date.toISOString().slice(0, 10));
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

  const explorerBalance = Number(explorer?.addressData?.coin_balance || 0) / 1e18;
  const rpcBalance = rpc?.balance ? Number(BigInt(rpc.balance)) / 1e18 : explorerBalance;
  const rpcNonce = rpc?.nonce ? Number(BigInt(rpc.nonce)) : 0;
  const counterTransactions = Number(explorer?.counters?.transactions_count || 0);
  const transferCount = Number(
    explorer?.counters?.token_transfers_count || explorer?.tokenTransfers?.length || 0,
  );
  const historyDays = oldest ? Math.max(1, Math.floor((Date.now() - oldest.getTime()) / 86400000)) : 0;
  const historyComplete = counterTransactions <= (explorer?.transactions?.length || 0);

  return {
    isContract: Boolean(explorer?.addressData?.is_contract),
    isTokenContract: Boolean(explorer?.addressData?.token),
    transactionCount: counterTransactions || rpcNonce || explorer?.transactions?.length || 0,
    activeDays: activeDays.size,
    uniqueContracts: contracts.size,
    bridgeSignals,
    balanceEth: Number.isFinite(rpcBalance) ? rpcBalance : 0,
    tokenTransferCount: transferCount,
    historyDays,
    sampledTransactions: explorer?.transactions?.length || 0,
    historyComplete,
    sources: [
      {
        name: "Base Blockscout",
        detail: historyComplete
          ? `${activeDays.size} active days across full history`
          : `History exceeds the ${HISTORY_LIMIT.toLocaleString()}-transaction public limit`,
        ok: Boolean(explorer),
      },
      {
        name: "Base RPC",
        detail: "Nonce and ETH balance",
        ok: Boolean(rpc),
      },
      {
        name: "Token activity",
        detail: "Transfer diversity signals",
        ok: Boolean(explorer?.tokenTransfers),
      },
    ],
  };
}

module.exports = async function handler(request, response) {
  const address = String(request.query.address || "").trim();
  if (!isAddress(address)) {
    response.status(400).json({ error: "Please provide a valid 0x wallet address." });
    return;
  }

  const encoded = encodeURIComponent(address);
  const [explorerResult, rpcResult] = await Promise.allSettled([
    getExplorerData(encoded),
    getRpcData(address),
  ]);

  const explorer = explorerResult.status === "fulfilled" ? explorerResult.value : null;
  const rpc = rpcResult.status === "fulfilled" ? rpcResult.value : null;

  if (!explorer && !rpc) {
    response.status(502).json({ error: "Base data sources are temporarily unavailable. Try again shortly." });
    return;
  }

  response.setHeader("Cache-Control", "s-maxage=60, stale-while-revalidate=300");
  response.status(200).json(buildActivity(explorer, rpc));
};
