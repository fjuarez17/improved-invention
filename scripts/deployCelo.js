const { ethers, network } = require("hardhat");
const fs = require("fs");
const path = require("path");

// Official Self Agent ID (ERC-8004 + Proof-of-Human) registries on Celo.
const SELF_REGISTRIES = {
  42220: "0xaC3DF9ABf80d0F5c020C06B04Cced27763355944", // Celo Mainnet
  11142220: "0x043DaCac8b0771DD5b444bCC88f2f8BBDBEdd379", // Celo Sepolia
};

// Official Celo Mainnet stablecoins & Textile FX rail (Agents Open for Business).
const CELO_MAINNET_ADDRESSES = {
  usdt: "0x48065fbBE25f71C9282ddf5e1cD6D6A887483D5e", // 6 decimals
  wARS: "0x0DC4F92879B7670e5f4e4e6e3c801D229129D90D", // 18 decimals (Ripio wFIAT)
  wBRL: "0xD76f5Faf6888e24D9F04Bf92a0c8B921FE4390e0", // 18 decimals
  wMXN: "0x337E7456B420bD3481e7FA61fA9850343d610d34", // 18 decimals
  wCOP: "0x8a1D45e102e886510e891d2Ec656a708991e2D76", // 18 decimals
  textileReactor: "0xa9AA0a64769cBed4d3B1Ceb4Df01CdE915C235b3",
};

async function main() {
  const [signer] = await ethers.getSigners();
  const deployer = await signer.getAddress();
  const chainId = Number((await ethers.provider.getNetwork()).chainId);

  if (chainId === 10143) {
    throw new Error("deployCelo.js is Celo-only; Monad is not supported on this branch.");
  }

  const owner = process.env.OWNER_ADDRESS || deployer;
  const oracle = process.env.ORACLE_ADDRESS || deployer;
  const selfRegistry =
    process.env.SELF_REGISTRY_ADDRESS || SELF_REGISTRIES[chainId] || ethers.ZeroAddress;
  const payoutToken =
    process.env.PAYOUT_TOKEN_ADDRESS ||
    (chainId === 42220 ? CELO_MAINNET_ADDRESSES.wARS : "");

  if (!payoutToken) {
    throw new Error(
      "Set PAYOUT_TOKEN_ADDRESS for testnet deployments (on Celo Mainnet it defaults to Ripio wARS 18 decimals)."
    );
  }

  console.log(`HumanSignal Celo deploy | Network: ${network.name} (chainId ${chainId}) | Deployer: ${deployer}`);

  const escrow = await ethers.deployContract("HumanSignalEscrow", [
    payoutToken,
    selfRegistry,
    deployer,
  ]);
  await escrow.waitForDeployment();
  const escrowAddress = await escrow.getAddress();
  await (await escrow.setOracleAddress(oracle)).wait();

  if (owner.toLowerCase() !== deployer.toLowerCase()) {
    await (await escrow.transferOwnership(owner)).wait();
    console.log(`Ownership transfer initiated to ${owner} (must call acceptOwnership)`);
  }

  console.log(`HumanSignalEscrow: ${escrowAddress}`);
  console.log(`  payoutToken (wARS 18 dec): ${payoutToken}`);
  console.log(`  selfRegistry (ERC-8004):   ${selfRegistry}`);
  console.log(`  oracle:                    ${oracle}`);

  const deployment = {
    project: "HumanSignal",
    network: network.name,
    chainId,
    escrow: escrowAddress,
    payoutToken,
    payoutDecimals: chainId === 42220 && payoutToken === CELO_MAINNET_ADDRESSES.wARS ? 18 : null,
    selfRegistry,
    oracle,
    owner,
    attributionTag: process.env.ATTRIBUTION_TAG || "celo_22457cbb8899",
    corridor: chainId === 42220 ? CELO_MAINNET_ADDRESSES : undefined,
  };

  const outDir = path.join(__dirname, "..", "deployments");
  fs.mkdirSync(outDir, { recursive: true });
  const outPath = path.join(outDir, `${network.name}.json`);
  fs.writeFileSync(outPath, `${JSON.stringify(deployment, null, 2)}\n`);
  console.log(`Saved ${path.relative(process.cwd(), outPath)}`);
}

main().catch((error) => {
  console.error(error);
  process.exitCode = 1;
});
