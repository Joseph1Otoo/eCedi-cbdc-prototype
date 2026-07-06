const { ethers } = require("hardhat");

// Seeds an already-deployed ECedi with a little real activity so its on-chain
// history (issuance, onboarding, a transfer) is visible on Etherscan.
//
// Only the deployer (central bank) wallet needs gas, so every action is
// initiated by it: it registers itself as a participant, issues eCedi to
// itself, onboards a demo wallet, and pays that wallet.
//
// Usage:
//   CONTRACT_ADDRESS=0x... npx hardhat run scripts/seed.js --network sepolia
async function main() {
  const address = process.env.CONTRACT_ADDRESS;
  if (!address) throw new Error("Set CONTRACT_ADDRESS to the deployed contract");

  const [centralBank] = await ethers.getSigners();
  const eCedi = await ethers.getContractAt("ECedi", address, centralBank);
  const GHS = (n) => BigInt(n) * 100n;

  // A demo end-user wallet (address only; it just needs to receive).
  const demoUser = ethers.Wallet.createRandom().address;
  console.log("Central bank:", centralBank.address);
  console.log("Demo user:   ", demoUser);

  // Helper: send a tx and wait for it to be mined.
  const send = async (label, txPromise) => {
    const tx = await txPromise;
    console.log(`  ${label} -> ${tx.hash}`);
    await tx.wait();
  };

  // The central bank makes itself a participant so it can hold issuance.
  await send("addParticipant(centralBank)", eCedi.addParticipant(centralBank.address));
  await send("issue 1,000 GHS to central bank", eCedi.issue(centralBank.address, GHS(1000), "issuance-demo-001"));

  // Onboard a KYC-passed end user and pay them 250 GHS.
  await send("onboard(demoUser)", eCedi.onboard(demoUser));
  await send("transfer 250 GHS to demoUser", eCedi.transfer(demoUser, GHS(250)));

  console.log("\nSeed complete.");
  console.log("Central bank balance (GHS):", Number(await eCedi.balanceOf(centralBank.address)) / 100);
  console.log("Demo user balance (GHS):   ", Number(await eCedi.balanceOf(demoUser)) / 100);
  console.log("Total supply (GHS):        ", Number(await eCedi.totalSupply()) / 100);
}

main().catch((e) => {
  console.error(e);
  process.exitCode = 1;
});
