export const NETWORKS = {
  celo: {
    key: "celo",
    label: "Celo Mainnet",
    shortLabel: "Celo Mainnet",
    chainIdHex: "0xa4ec",
    chainId: 42220,
    chainName: "Celo Mainnet",
    nativeCurrency: { name: "CELO", symbol: "CELO", decimals: 18 },
    rpcUrls: ["https://forno.celo.org"],
    blockExplorerUrls: ["https://celoscan.io"],
    distributorAddress: import.meta.env.VITE_CELO_DISTRIBUTOR_ADDRESS || "",
    selfRegistryAddress: "0xaC3DF9ABf80d0F5c020C06B04Cced27763355944",
    payoutSymbol: "wARS",
  },
  celoSepolia: {
    key: "celoSepolia",
    label: "Celo Sepolia",
    shortLabel: "Celo Sepolia",
    chainIdHex: "0xaa044c",
    chainId: 11142220,
    chainName: "Celo Sepolia Testnet",
    nativeCurrency: { name: "CELO", symbol: "CELO", decimals: 18 },
    rpcUrls: ["https://forno.celo-sepolia.celo-testnet.org"],
    blockExplorerUrls: ["https://celo-sepolia.blockscout.com"],
    distributorAddress: import.meta.env.VITE_CELO_SEPOLIA_DISTRIBUTOR_ADDRESS || "",
    selfRegistryAddress: "0x043DaCac8b0771DD5b444bCC88f2f8BBDBEdd379",
    payoutSymbol: "wARS / cUSD",
  },
};

export const CELO_CORRIDOR = {
  agentWallet: "0x8c4e515b7267BEBBf437DDb2f91892A1e38D0554",
  attributionTag: "celo_22457cbb8899",
  usdt: "0x48065fbBE25f71C9282ddf5e1cD6D6A887483D5e",
  wARS: "0x0DC4F92879B7670e5f4e4e6e3c801D229129D90D",
  textileReactor: "0xa9AA0a64769cBed4d3B1Ceb4Df01CdE915C235b3",
  ripioRampUrl:
    "https://ramp.ripio.com/?country=AR&chain=42220&token=WARS&amount=10000&address=0x8c4e515b7267BEBBf437DDb2f91892A1e38D0554",
};

export function resolveInitialNetwork() {
  if (typeof window === "undefined") return "celo";
  const fromQuery = new URLSearchParams(window.location.search).get("network");
  if (fromQuery && NETWORKS[fromQuery]) return fromQuery;
  return "celo";
}

function resolveOracleApi() {
  const fallback = import.meta.env.VITE_ORACLE_API || "http://localhost:8787";
  if (typeof window === "undefined") return fallback;
  const fromQuery = new URLSearchParams(window.location.search).get("oracle");
  if (fromQuery) {
    window.localStorage.setItem("celo.oracleApi", fromQuery);
    return fromQuery;
  }
  return window.localStorage.getItem("celo.oracleApi") || fallback;
}

export const ORACLE_API = resolveOracleApi().replace(/\/$/, "");

export const CELO_DISTRIBUTOR_ABI = [
  "function availableBalance() view returns (uint256)",
  "function totalDistributed() view returns (uint256)",
  "function requireSelfProof() view returns (bool)",
  "function oracleAddress() view returns (address)",
  "function isVerifiedHuman(address user, uint256 agentId) view returns (bool verified, uint256 nullifier)",
];
