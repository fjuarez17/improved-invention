const { ethers, network } = require("hardhat");
const fs = require("fs");
const path = require("path");
const { ALLOCATIONS, tgeAmount } = require("./tokenomics");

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

// Default to wARS on Celo Mainnet (or override with PAYOUT_TOKEN_ADDRESS for USD₮ / $COGN).
const DEFAULT_STABLECOINS = {
  42220: CELO_MAINNET_ADDRESSES.wARS,
};

function wallets(deployer) {
  return {
    owner: process.env.OWNER_ADDRESS || deployer,
    oracle: process.env.ORACLE_ADDRESS || deployer,
    treasury: process.env.TREASURY_ADDRESS || deployer,
    team: process.env.TEAM_ADDRESS || deployer,
    investors: process.env.INVESTORS_ADDRESS || deployer,
    airdrop: process.env.AIRDROP_ADDRESS || deployer,
  };
}

async function main() {
  const [signer] = await ethers.getSigners();
  const deployer = await signer.getAddress();
  const chainId = Number((await ethers.provider.getNetwork()).chainId);
  const w = wallets(deployer);

  if (chainId === 10143) {
    throw new Error("deployCelo.js is Celo-only; use scripts/deploy.js for Monad Testnet.");
  }

  console.log(`Celo deploy | Network: ${network.name} (chainId ${chainId}) | Deployer: ${deployer}`);

  // 1. Deploy $COGN + Vesting on Celo (same audited ERC-20 + irrevocable vesting, isolated from Monad).
  const token = await ethers.deployContract("CognitionToken", [deployer, deployer]);
  await token.waitForDeployment();
  const tokenAddress = await token.getAddress();
  console.log(`CognitionToken (Celo): ${tokenAddress}`);

  const vesting = await ethers.deployContract("CognitionVesting", [tokenAddress, deployer]);
  await vesting.waitForDeployment();
  const vestingAddress = await vesting.getAddress();
  console.log(`CognitionVesting (Celo): ${vestingAddress}`);

  await (await token.setOracleAddress(w.oracle)).wait();
  await (await token.transfer(w.airdrop, ALLOCATIONS.airdrop.amount)).wait();

  const locked = ["treasury", "team", "investors"];
  const lockedTotal = locked.reduce((acc, key) => acc + ALLOCATIONS[key].amount, 0n);
  await (await token.transfer(vestingAddress, lockedTotal)).wait();

  const start = (await ethers.provider.getBlock("latest")).timestamp;
  for (const key of locked) {
    const a = ALLOCATIONS[key];
    await (
      await vesting.createSchedule(w[key], a.label, a.amount, tgeAmount(a), start, a.cliff, a.duration)
    ).wait();
  }

  // 2. Deploy CeloCognitiveDistributor (Self Agent ID ERC-8004 + Stablecoin / $COGN payout vault).
  const selfRegistry =
    process.env.SELF_REGISTRY_ADDRESS || SELF_REGISTRIES[chainId] || ethers.ZeroAddress;
  const payoutToken =
    process.env.PAYOUT_TOKEN_ADDRESS || DEFAULT_STABLECOINS[chainId] || tokenAddress;
  const maxRewardPerClaim = BigInt(
    process.env.CELO_MAX_REWARD_PER_CLAIM || ethers.parseUnits("10", payoutToken === tokenAddress ? 18 : 6).toString(),
  );

  const distributor = await ethers.deployContract("CeloCognitiveDistributor", [
    payoutToken,
    selfRegistry,
    deployer,
    maxRewardPerClaim,
  ]);
  await distributor.waitForDeployment();
  const distributorAddress = await distributor.getAddress();
  console.log(`CeloCognitiveDistributor: ${distributorAddress}`);
  console.log(`  payoutToken:  ${payoutToken}`);
  console.log(`  selfRegistry: ${selfRegistry}`);

  await (await distributor.setOracleAddress(w.oracle)).wait();

  if (w.owner.toLowerCase() !== deployer.toLowerCase()) {
    await (await token.transferOwnership(w.owner)).wait();
    await (await vesting.transferOwnership(w.owner)).wait();
    await (await distributor.transferOwnership(w.owner)).wait();
    console.log(`Ownership transfer initiated to ${w.owner} (must accept via acceptOwnership)`);
  }

  const deployment = {
    network: network.name,
    chainId,
    token: tokenAddress,
    vesting: vestingAddress,
    distributor: distributorAddress,
    payoutToken,
    selfRegistry,
    oracle: w.oracle,
    wallets: w,
    tgeTimestamp: start,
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
