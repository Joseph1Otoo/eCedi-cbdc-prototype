const { ethers } = require("hardhat");

// Simulates a small two-tier payment system so the analytics layer has data.
// Run against a local node:  npx hardhat run scripts/simulate.js --network localhost
async function main() {
  const [centralBank, gcb, absa, alice, bob, carol] = await ethers.getSigners();

  const ECedi = await ethers.getContractFactory("ECedi");
  const eCedi = await ECedi.deploy(centralBank.address);
  await eCedi.waitForDeployment();
  console.log(`eCedi at ${await eCedi.getAddress()}`);

  const GHS = (n) => BigInt(n) * 100n;

  // Onboard two commercial banks as participants.
  for (const bank of [gcb, absa]) {
    await eCedi.onboard(bank.address);
    await eCedi.addParticipant(bank.address);
  }
  // Onboard three end users (KYC passed).
  for (const user of [alice, bob, carol]) {
    await eCedi.onboard(user.address);
  }

  // Central bank issues to the commercial banks.
  await eCedi.issue(gcb.address, GHS(50000), "issuance-2026-Q1-gcb");
  await eCedi.issue(absa.address, GHS(30000), "issuance-2026-Q1-absa");

  // Banks distribute to end users.
  await eCedi.connect(gcb).transfer(alice.address, GHS(1200));
  await eCedi.connect(gcb).transfer(bob.address, GHS(800));
  await eCedi.connect(absa).transfer(carol.address, GHS(1500));

  // End users transact among themselves.
  await eCedi.connect(alice).transfer(bob.address, GHS(150));
  await eCedi.connect(bob).transfer(carol.address, GHS(75));
  await eCedi.connect(carol).transfer(alice.address, GHS(300));

  // A participant redeems part of its holdings back to the central bank.
  await eCedi.connect(absa).redeem(GHS(5000), "redeem-2026-Q1-absa");

  console.log("Simulation complete. Balances (GHS):");
  for (const [label, s] of [
    ["GCB", gcb], ["Absa", absa], ["Alice", alice], ["Bob", bob], ["Carol", carol],
  ]) {
    const bal = await eCedi.balanceOf(s.address);
    console.log(`  ${label}: ${Number(bal) / 100}`);
  }
  console.log(`Total supply (GHS): ${Number(await eCedi.totalSupply()) / 100}`);
}

main().catch((e) => {
  console.error(e);
  process.exitCode = 1;
});
