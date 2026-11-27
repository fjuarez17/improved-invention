export const NETWORKS = {
  monadTestnet: {
    key: "monadTestnet",
    label: "Monad Testnet",
    shortLabel: "Monad",
    chainIdHex: "0x279f",
    chainId: 10143,
    chainName: "Monad Testnet",
    nativeCurrency: { name: "MON", symbol: "MON", decimals: 18 },
    rpcUrls: ["https://testnet-rpc.monad.xyz/"],
    blockExplorerUrls: ["https://testnet.monadexplorer.com"],
    tokenAddress: import.meta.env.VITE_TOKEN_ADDRESS || "0x3721E5c3162FEA106ddC42baBAcEF09664EF625F",
    vestingAddress: import.meta.env.VITE_VESTING_ADDRESS || "0xe5b63EE0BF037a0535E7f13a406019b3b7D5DF9A",
    distributorAddress: "",
    selfRegistryAddress: "",
    payoutSymbol: "COGN",
    isCelo: false,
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
    tokenAddress: import.meta.env.VITE_CELO_SEPOLIA_TOKEN_ADDRESS || "",
    vestingAddress: import.meta.env.VITE_CELO_SEPOLIA_VESTING_ADDRESS || "",
    distributorAddress: import.meta.env.VITE_CELO_SEPOLIA_DISTRIBUTOR_ADDRESS || "",
    selfRegistryAddress: "0x043DaCac8b0771DD5b444bCC88f2f8BBDBEdd379",
    payoutSymbol: "cUSD / COGN",
    isCelo: true,
  },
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
    tokenAddress: import.meta.env.VITE_CELO_TOKEN_ADDRESS || "",
    vestingAddress: import.meta.env.VITE_CELO_VESTING_ADDRESS || "",
    distributorAddress: import.meta.env.VITE_CELO_DISTRIBUTOR_ADDRESS || "",
    selfRegistryAddress: "0xaC3DF9ABf80d0F5c020C06B04Cced27763355944",
    payoutSymbol: "USDT / wARS / COGN",
    isCelo: true,
  },
};

export const MONAD_TESTNET = NETWORKS.monadTestnet;
export const TOKEN_ADDRESS = MONAD_TESTNET.tokenAddress;
export const VESTING_ADDRESS = MONAD_TESTNET.vestingAddress;
export const EXPLORER = MONAD_TESTNET.blockExplorerUrls[0];

export function resolveInitialNetwork() {
  if (typeof window === "undefined") return "monadTestnet";
  const fromQuery = new URLSearchParams(window.location.search).get("network");
  if (fromQuery && NETWORKS[fromQuery]) return fromQuery;
  return "monadTestnet";
}

// The oracle URL can be overridden at runtime with ?oracle=https://... (persisted in
// localStorage) so the published dApp can be repointed without a rebuild.
function resolveOracleApi() {
  const fallback = import.meta.env.VITE_ORACLE_API || "http://localhost:8787";
  if (typeof window === "undefined") return fallback;
  const fromQuery = new URLSearchParams(window.location.search).get("oracle");
  if (fromQuery) {
    window.localStorage.setItem("cogn.oracleApi", fromQuery);
    return fromQuery;
  }
  return window.localStorage.getItem("cogn.oracleApi") || fallback;
}

export const ORACLE_API = resolveOracleApi().replace(/\/$/, "");

export const TOKEN_ABI = [
  "function name() view returns (string)",
  "function symbol() view returns (string)",
  "function decimals() view returns (uint8)",
  "function totalSupply() view returns (uint256)",
  "function balanceOf(address) view returns (uint256)",
  "function MAX_SUPPLY() view returns (uint256)",
  "function MINING_ALLOCATION() view returns (uint256)",
  "function totalMined() view returns (uint256)",
  "function remainingMiningSupply() view returns (uint256)",
  "function oracleAddress() view returns (address)",
  "function maxRewardPerMint() view returns (uint256)",
  "function owner() view returns (address)",
  "function pendingOwner() view returns (address)",
  "function acceptOwnership()",
  "event CognitiveRewardMinted(address indexed user, uint256 amount, string reasoningCid)",
];

export const VESTING_ABI = [
  "function scheduleCount() view returns (uint256)",
  "function getSchedule(uint256) view returns (tuple(address beneficiary,uint256 total,uint256 tgeAmount,uint256 released,uint64 start,uint64 cliff,uint64 duration,string category))",
  "function vestedAmount(uint256) view returns (uint256)",
  "function releasableAmount(uint256) view returns (uint256)",
  "function release(uint256)",
  "function owner() view returns (address)",
  "function pendingOwner() view returns (address)",
  "function acceptOwnership()",
];

export const CELO_DISTRIBUTOR_ABI = [
  "function availableBalance() view returns (uint256)",
  "function totalDistributed() view returns (uint256)",
  "function requireSelfProof() view returns (bool)",
  "function oracleAddress() view returns (address)",
  "function isVerifiedHuman(address user, uint256 agentId) view returns (bool verified, uint256 nullifier)",
];
