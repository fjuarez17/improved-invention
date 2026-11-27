const { expect } = require("chai");
const { ethers } = require("hardhat");

const WARS = (n) => ethers.parseUnits(String(n), 18); // Ripio wARS uses 18 decimals

describe("HumanSignalEscrow (Pay-on-Query pull-claim in wARS 18 dec + Self ZK)", () => {
  async function deployFixture() {
    const [owner, oracle, alice, aliceWallet2, bob, outsider] = await ethers.getSigners();

    // Reuse ERC-20 (18 decimals) as mock wARS token (mints initial supply to owner)
    const wars = await ethers.deployContract("CognitionToken", [owner.address, owner.address]);
    const selfRegistry = await ethers.deployContract("MockSelfAgentRegistry");
    const escrow = await ethers.deployContract("HumanSignalEscrow", [
      await wars.getAddress(),
      await selfRegistry.getAddress(),
      owner.address,
    ]);
    await escrow.setOracleAddress(oracle.address);

    // Fund escrow with 100,000 wARS (18 decimals)
    await wars.approve(await escrow.getAddress(), WARS(100_000));
    await escrow.fund(WARS(100_000));

    // Register Alice (two wallets, same humanNullifier=7001) and Bob (humanNullifier=7002)
    await selfRegistry.setAgent(101, alice.address, true, true, 7001);
    await selfRegistry.setAgent(102, aliceWallet2.address, true, true, 7001);
    await selfRegistry.setAgent(201, bob.address, true, true, 7002);

    return { wars, selfRegistry, escrow, owner, oracle, alice, aliceWallet2, bob, outsider };
  }

  it("credits Pay-on-Query royalties in wARS (18 dec) and lets humans pull-claim across multiple queries", async () => {
    const { wars, escrow, oracle, alice, bob } = await deployFixture();

    const q1 = ethers.id("x402-query-001");
    const q2 = ethers.id("x402-query-002");

    // Query 1 cites Alice (150 wARS) and Bob (150 wARS)
    await escrow.connect(oracle).creditRoyalties(q1, [7001, 7002], [WARS(150), WARS(150)]);
    // Query 2 cites only Alice (300 wARS) -> recurring royalty without extra push tx
    await escrow.connect(oracle).creditRoyalties(q2, [7001], [WARS(300)]);

    expect(await escrow.claimableByNullifier(7001)).to.equal(WARS(450));
    expect(await escrow.claimableByNullifier(7002)).to.equal(WARS(150));
    expect(await escrow.unallocatedBalance()).to.equal(WARS(99_400));

    // Alice withdraws all 450 wARS in ONE pull-claim transaction
    await expect(escrow.connect(alice).claim(101))
      .to.emit(escrow, "RoyaltiesClaimed")
      .withArgs(alice.address, 101, WARS(450));

    expect(await wars.balanceOf(alice.address)).to.equal(WARS(450));
    expect(await escrow.claimableByNullifier(7001)).to.equal(0n);

    // Bob withdraws his 150 wARS
    await escrow.connect(bob).claim(201);
    expect(await wars.balanceOf(bob.address)).to.equal(WARS(150));
  });

  it("prevents double-claiming from a second wallet sharing the same Self humanNullifier", async () => {
    const { escrow, oracle, alice, aliceWallet2 } = await deployFixture();
    await escrow.connect(oracle).creditRoyalties(ethers.id("q-sybil"), [7001], [WARS(200)]);

    await escrow.connect(alice).claim(101);
    await expect(escrow.connect(aliceWallet2).claim(102)).to.be.revertedWithCustomError(
      escrow,
      "NothingToClaim"
    );
  });

  it("blocks duplicate query settlement and never allows over-crediting beyond funded wARS", async () => {
    const { escrow, oracle } = await deployFixture();
    const q = ethers.id("q-replay");

    await escrow.connect(oracle).creditRoyalties(q, [7001], [WARS(500)]);
    await expect(
      escrow.connect(oracle).creditRoyalties(q, [7001], [WARS(500)])
    ).to.be.revertedWithCustomError(escrow, "QueryAlreadySettled");

    // Trying to credit more than remaining unallocated balance reverts (insolvency impossible)
    await expect(
      escrow.connect(oracle).creditRoyalties(ethers.id("q-over"), [7001], [WARS(99_501)])
    ).to.be.revertedWithCustomError(escrow, "InsufficientUnallocatedBalance");
  });

  it("rejects claims when Self proof is expired, missing, or caller does not own agentId", async () => {
    const { selfRegistry, escrow, oracle, alice, outsider } = await deployFixture();
    await escrow.connect(oracle).creditRoyalties(ethers.id("q-auth"), [7001], [WARS(100)]);

    await expect(escrow.connect(outsider).claim(101)).to.be.revertedWithCustomError(
      escrow,
      "NotAgentOwner"
    );

    await selfRegistry.setAgent(101, alice.address, true, false, 7001);
    await expect(escrow.connect(alice).claim(101)).to.be.revertedWithCustomError(
      escrow,
      "HumanProofExpired"
    );
  });
});
