const { expect } = require("chai");
const { ethers } = require("hardhat");

// The eCedi is denominated in pesewas (2 decimals). 1 GHS = 100 units.
const GHS = (whole) => BigInt(whole) * 100n;

describe("ECedi CBDC prototype", function () {
  let eCedi, centralBank, gcb, alice, bob, outsider;

  beforeEach(async function () {
    // centralBank = Bank of Ghana, gcb = a commercial bank (participant),
    // alice/bob = end users, outsider = a non-onboarded wallet.
    [centralBank, gcb, alice, bob, outsider] = await ethers.getSigners();

    const ECedi = await ethers.getContractFactory("ECedi");
    eCedi = await ECedi.deploy(centralBank.address);
    await eCedi.waitForDeployment();
  });

  describe("Deployment", function () {
    it("sets name, symbol and pesewa decimals", async function () {
      expect(await eCedi.name()).to.equal("eCedi");
      expect(await eCedi.symbol()).to.equal("eGHS");
      expect(await eCedi.decimals()).to.equal(2);
    });

    it("grants the central bank its roles and allowlists it", async function () {
      const CB_ROLE = await eCedi.CENTRAL_BANK_ROLE();
      expect(await eCedi.hasRole(CB_ROLE, centralBank.address)).to.equal(true);
      expect(await eCedi.allowlisted(centralBank.address)).to.equal(true);
    });
  });

  describe("Onboarding & tiered issuance", function () {
    it("only the central bank can onboard wallets", async function () {
      await expect(
        eCedi.connect(alice).onboard(alice.address)
      ).to.be.revertedWithCustomError(eCedi, "AccessControlUnauthorizedAccount");
    });

    it("issues only to registered participants (two-tier model)", async function () {
      // A wallet that is merely onboarded is not yet a participant.
      await eCedi.onboard(gcb.address);
      await expect(
        eCedi.issue(gcb.address, GHS(1000), "reserve-001")
      ).to.be.revertedWith("eCedi: recipient not participant");

      // Promote to participant, then issuance succeeds.
      await eCedi.addParticipant(gcb.address);
      await expect(eCedi.issue(gcb.address, GHS(1000), "reserve-001"))
        .to.emit(eCedi, "Issued")
        .withArgs(gcb.address, GHS(1000), "reserve-001");

      expect(await eCedi.balanceOf(gcb.address)).to.equal(GHS(1000));
      expect(await eCedi.totalSupply()).to.equal(GHS(1000));
    });

    it("non-central-bank cannot mint", async function () {
      await expect(
        eCedi.connect(gcb).issue(gcb.address, GHS(1), "x")
      ).to.be.revertedWithCustomError(eCedi, "AccessControlUnauthorizedAccount");
    });
  });

  describe("KYC-gated transfers", function () {
    beforeEach(async function () {
      // Onboard bank + one end user, fund the bank.
      await eCedi.onboard(gcb.address);
      await eCedi.addParticipant(gcb.address);
      await eCedi.onboard(alice.address);
      await eCedi.issue(gcb.address, GHS(1000), "reserve-001");
    });

    it("allows transfer to an onboarded wallet", async function () {
      await eCedi.connect(gcb).transfer(alice.address, GHS(200));
      expect(await eCedi.balanceOf(alice.address)).to.equal(GHS(200));
    });

    it("blocks transfer to a non-onboarded wallet", async function () {
      await expect(
        eCedi.connect(gcb).transfer(outsider.address, GHS(50))
      ).to.be.revertedWith("eCedi: recipient not onboarded");
    });
  });

  describe("Emergency controls", function () {
    beforeEach(async function () {
      await eCedi.onboard(gcb.address);
      await eCedi.addParticipant(gcb.address);
      await eCedi.onboard(alice.address);
      await eCedi.issue(gcb.address, GHS(1000), "reserve-001");
    });

    it("pauses and resumes all transfers", async function () {
      await eCedi.pause();
      await expect(
        eCedi.connect(gcb).transfer(alice.address, GHS(10))
      ).to.be.revertedWith("eCedi: transfers paused");

      await eCedi.unpause();
      await eCedi.connect(gcb).transfer(alice.address, GHS(10));
      expect(await eCedi.balanceOf(alice.address)).to.equal(GHS(10));
    });

    it("freezes an individual account both ways", async function () {
      await eCedi.connect(gcb).transfer(alice.address, GHS(100));
      await eCedi.freeze(alice.address);

      await expect(
        eCedi.connect(alice).transfer(gcb.address, GHS(10))
      ).to.be.revertedWith("eCedi: sender frozen");

      await expect(
        eCedi.connect(gcb).transfer(alice.address, GHS(10))
      ).to.be.revertedWith("eCedi: recipient frozen");

      await eCedi.unfreeze(alice.address);
      await eCedi.connect(alice).transfer(gcb.address, GHS(10));
    });
  });

  describe("Redemption", function () {
    it("burns supply and works even while paused", async function () {
      await eCedi.onboard(gcb.address);
      await eCedi.addParticipant(gcb.address);
      await eCedi.issue(gcb.address, GHS(500), "reserve-001");

      await eCedi.pause(); // redemptions must never be trapped
      await expect(eCedi.connect(gcb).redeem(GHS(200), "redeem-001"))
        .to.emit(eCedi, "Redeemed")
        .withArgs(gcb.address, GHS(200), "redeem-001");

      expect(await eCedi.totalSupply()).to.equal(GHS(300));
    });
  });
});
