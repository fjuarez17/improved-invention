const { expect } = require("chai");
const { ethers } = require("hardhat");
const { loadFixture, time } = require("@nomicfoundation/hardhat-network-helpers");

const ONE = 10n ** 18n;

describe("CeloCognitiveDistributor (Self ZK + Stablecoin / ERC-20 vault)", function () {
  async function deploy() {
    const [owner, oracle, alice, aliceSybilWallet, bob] = await ethers.getSigners();

    // Use CognitionToken as an ERC-20 treasury asset in local tests (works identically for cUSD / USDT / wARS).
    const payoutToken = await ethers.deployContract("CognitionToken", [owner.address, owner.address]);
    const selfRegistry = await ethers.deployContract("MockSelfAgentRegistry");

    const distributor = await ethers.deployContract("CeloCognitiveDistributor", [
      await payoutToken.getAddress(),
      await selfRegistry.getAddress(),
      owner.address,
      100n * ONE,
    ]);
    await distributor.setOracleAddress(oracle.address);

    // Pre-fund the Celo distributor treasury with 1,000 tokens (insolvency impossible).
    await payoutToken.approve(await distributor.getAddress(), 1_000n * ONE);
    await distributor.fund(1_000n * ONE);

    // Register Alice (agentId 1) with a fresh Self Proof-of-Human nullifier 777.
    await selfRegistry.setAgent(1, alice.address, true, true, 777);
    // Register Alice's second wallet (agentId 2) with the SAME human nullifier 777 (Sybil attempt).
    await selfRegistry.setAgent(2, aliceSybilWallet.address, true, true, 777);
    // Register Bob (agentId 3) with a separate human nullifier 888.
    await selfRegistry.setAgent(3, bob.address, true, true, 888);

    return { payoutToken, selfRegistry, distributor, owner, oracle, alice, aliceSybilWallet, bob };
  }

  it("distributes rewards from pre-funded treasury to a Self-verified human and emits receipt", async function () {
    const { payoutToken, distributor, oracle, alice } = await loadFixture(deploy);

    const [verified, nullifier] = await distributor.isVerifiedHuman(alice.address, 1);
    expect(verified).to.equal(true);
    expect(nullifier).to.equal(777n);

    await expect(distributor.connect(oracle).distributeReward(alice.address, 1, 10n * ONE, "bafy-celo-1"))
      .to.emit(distributor, "CeloRewardDistributed")
      .withArgs(alice.address, 1n, 777n, 10n * ONE, "bafy-celo-1");

    expect(await payoutToken.balanceOf(alice.address)).to.equal(10n * ONE);
    expect(await distributor.totalDistributed()).to.equal(10n * ONE);
    expect(await distributor.availableBalance()).to.equal(990n * ONE);
  });

  it("blocks Sybil farming across two wallets sharing the same Self human nullifier", async function () {
    const { distributor, oracle, alice, aliceSybilWallet } = await loadFixture(deploy);

    await distributor.connect(oracle).distributeReward(alice.address, 1, 10n * ONE, "bafy-sybil-1");

    // Second wallet belonging to the same human (nullifier 777) hits cooldown immediately.
    await expect(
      distributor.connect(oracle).distributeReward(aliceSybilWallet.address, 2, 10n * ONE, "bafy-sybil-2"),
    ).to.be.revertedWithCustomError(distributor, "NullifierCooldownActive");

    // After cooldown passes, enforce lifetime per-nullifier cap across both wallets.
    await distributor.setNullifierLimits(120, 15n * ONE);
    await time.increase(121);
    await expect(
      distributor.connect(oracle).distributeReward(aliceSybilWallet.address, 2, 10n * ONE, "bafy-sybil-2"),
    ).to.be.revertedWithCustomError(distributor, "NullifierCapExceeded");

    // Remaining 5 tokens within the 15-token per-human cap succeed.
    await distributor.connect(oracle).distributeReward(aliceSybilWallet.address, 2, 5n * ONE, "bafy-sybil-2");
    expect(await distributor.totalRewardedByNullifier(777)).to.equal(15n * ONE);
  });

  it("rejects unverified, expired, or mismatched Self agent ownership", async function () {
    const { selfRegistry, distributor, oracle, alice, bob } = await loadFixture(deploy);

    // Wrong owner for agentId 1
    await expect(
      distributor.connect(oracle).distributeReward(bob.address, 1, 5n * ONE, "bafy-wrong-owner"),
    ).to.be.revertedWithCustomError(distributor, "NotAgentOwner");

    // Missing human proof
    await selfRegistry.setAgent(10, alice.address, false, true, 999);
    await expect(
      distributor.connect(oracle).distributeReward(alice.address, 10, 5n * ONE, "bafy-no-proof"),
    ).to.be.revertedWithCustomError(distributor, "HumanProofRequired");

    // Expired human proof
    await selfRegistry.setAgent(11, alice.address, true, false, 999);
    await expect(
      distributor.connect(oracle).distributeReward(alice.address, 11, 5n * ONE, "bafy-expired"),
    ).to.be.revertedWithCustomError(distributor, "HumanProofExpired");
  });

  it("prevents duplicate CIDs, caps single claims, and never over-spends treasury", async function () {
    const { distributor, oracle, alice, bob } = await loadFixture(deploy);

    await distributor.connect(oracle).distributeReward(alice.address, 1, 10n * ONE, "bafy-dup-celo");
    await expect(
      distributor.connect(oracle).distributeReward(bob.address, 3, 10n * ONE, "bafy-dup-celo"),
    )
      .to.be.revertedWithCustomError(distributor, "ReasoningAlreadyRewarded")
      .withArgs("bafy-dup-celo");

    await expect(
      distributor.connect(oracle).distributeReward(bob.address, 3, 101n * ONE, "bafy-over-cap"),
    ).to.be.revertedWithCustomError(distributor, "RewardAboveCap");

    // Raise cap above vault balance (990 remaining) -> reverts with InsufficientTreasury
    await distributor.setMaxRewardPerClaim(2_000n * ONE);
    await expect(
      distributor.connect(oracle).distributeReward(bob.address, 3, 1_500n * ONE, "bafy-insolvent"),
    ).to.be.revertedWithCustomError(distributor, "InsufficientTreasury");
  });

  it("restricts distribution to the oracle and configuration to the owner", async function () {
    const { distributor, alice } = await loadFixture(deploy);

    await expect(
      distributor.connect(alice).distributeReward(alice.address, 1, 5n * ONE, "bafy-unauth"),
    ).to.be.revertedWithCustomError(distributor, "NotOracle");

    await expect(distributor.connect(alice).setOracleAddress(alice.address)).to.be.revertedWithCustomError(
      distributor,
      "OwnableUnauthorizedAccount",
    );
  });
});
