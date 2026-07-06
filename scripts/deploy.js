const { ethers, network } = require("hardhat");

// Deploys the ECedi contract. The deployer acts as the Bank of Ghana.
async function main() {
  const [deployer] = await ethers.getSigners();
  console.log(`Network:  ${network.name}`);
  console.log(`Deployer (central bank): ${deployer.address}`);

  const ECedi = await ethers.getContractFactory("ECedi");
  const eCedi = await ECedi.deploy(deployer.address);
  await eCedi.waitForDeployment();

  const address = await eCedi.getAddress();
  console.log(`eCedi deployed to: ${address}`);
  console.log("\nNext steps:");
  console.log(`  - Verify on Etherscan: npx hardhat verify --network ${network.name} ${address} ${deployer.address}`);
  console.log("  - Record this address in the README and analytics/config.");
}

main().catch((error) => {
  console.error(error);
  process.exitCode = 1;
});
