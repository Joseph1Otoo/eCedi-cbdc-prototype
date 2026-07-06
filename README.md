# eCedi — A Central Bank Digital Currency (CBDC) Prototype

> An educational prototype of a retail **central bank digital currency** modelled
> on the Bank of Ghana's **eCedi**, implemented as an Ethereum smart contract with
> a Python on-chain analytics layer. It demonstrates the design features that
> distinguish a CBDC from an ordinary cryptocurrency: single-issuer control,
> tiered distribution, KYC-gated access, emergency safeguards, and full
> supervisory auditability.
>
> **This is a research/portfolio prototype, not production software and not
> affiliated with the Bank of Ghana.**

## Live deployment (Sepolia testnet)

The contract is deployed and running on the Ethereum **Sepolia** public testnet:

- **Contract address:** `0x60Ce88F8E74782680558d6Bfa18E9d01D1CFF837`
- **Explorer:** https://sepolia.etherscan.io/address/0x60Ce88F8E74782680558d6Bfa18E9d01D1CFF837

Anyone can inspect its transactions and state on-chain. (Sepolia is a test
network; the eCedi here carries no monetary value.)

---

## Why this project exists

A central bank digital currency is *not* a cryptocurrency. It is central-bank
money in digital form, and it inherits the central bank's responsibilities:
controlling the money supply, enforcing anti-money-laundering (AML) and
know-your-customer (KYC) rules, maintaining financial stability, and giving
supervisors visibility into the payment system. This repository shows, in
working code, how those requirements translate into smart-contract design and
into the monitoring analytics a supervisor would run on top.

Ghana's eCedi (piloted by the Bank of Ghana from 2021) is used here as the
concrete reference case, including its denomination in **pesewas** (100 pesewas
= 1 Ghana cedi), represented as a 2-decimal token.

## What it demonstrates

| CBDC requirement | How it is modelled here |
| --- | --- |
| **Single authorised issuer** | Only `CENTRAL_BANK_ROLE` can `issue` (mint) or is trusted to manage the system. Supply is a policy lever, not open to anyone. |
| **Two-tier distribution** | The central bank issues only to `PARTICIPANT_ROLE` institutions (commercial banks / PSPs), which then distribute to end users — mirroring real CBDC architecture. |
| **KYC / tiered access** | Only allowlisted (onboarded) wallets can receive eCedi. Non-onboarded addresses are rejected at transfer time. |
| **AML / enforcement** | The central bank can `freeze` individual accounts (e.g. fraud or court order). |
| **Financial-stability safeguard** | The central bank can `pause` the whole system; redemptions remain possible even while paused so funds are never trapped. |
| **Redemption** | Participants can `redeem` (burn) digital cash back to reserves. |
| **Supervisory auditability** | Every issuance, redemption, onboarding and freeze emits an event; the Python layer turns that stream into monetary-policy metrics. |

## Architecture

```
                +---------------------------+
                |   Bank of Ghana (issuer)  |   CENTRAL_BANK_ROLE
                +-------------+-------------+
                              | issue()
              +---------------+----------------+
              v                                v
     +------------------+            +------------------+
     | Commercial bank  |            | Commercial bank  |  PARTICIPANT_ROLE
     +--------+---------+            +---------+--------+
              | transfer                       | transfer
      +-------+-------+                 +-------+-------+
      v               v                 v               v
   Wallet          Wallet            Wallet          Wallet     (KYC-onboarded)
                              |
                              v
                +---------------------------+
                |   Python analytics layer  |  reads events via web3.py
                |  (velocity, concentration, |
                |   net issuance, dashboards)|
                +---------------------------+
```

## Repository layout

```
contracts/ECedi.sol          The CBDC smart contract (Solidity + OpenZeppelin)
test/ECedi.test.js           Full Hardhat test suite (roles, KYC, pause, freeze, redeem)
scripts/deploy.js            Deploy to a network (local or Sepolia testnet)
scripts/simulate.js          Generate a two-tier payment scenario for the analytics
analytics/cbdc_analytics.py  On-chain supervisory analytics (web3.py + pandas)
analytics/requirements.txt   Python dependencies
hardhat.config.js            Hardhat + Sepolia + Etherscan configuration
```

## Quick start

### 1. Smart contract (Node.js required)

```bash
npm install
npm test          # runs the full test suite
```

### 2. Run a local chain and simulate payments

```bash
# Terminal 1: a local blockchain
npx hardhat node

# Terminal 2: deploy + generate a two-tier payment scenario
npx hardhat run scripts/simulate.js --network localhost
# note the printed contract address
```

### 3. Analytics (Python 3.10+)

```bash
cd analytics
pip install -r requirements.txt
python cbdc_analytics.py --rpc http://127.0.0.1:8545 --address 0xYourAddress
```

Example output:

```
=== eCedi supervisory summary ===
  Total issued (GHS):        80,000.00
  Total redeemed (GHS):       5,000.00
  Net in circulation (GHS):  75,000.00
  Payment volume (GHS):       4,025.00
  Number of payments:        6
  Money velocity (turns):    0.054

=== Holder concentration (net position, GHS) ===
  ...
  Herfindahl-Hirschman Index (0-1): 0.51xx
```

### 4. (Optional) Deploy to the public Sepolia testnet

```bash
cp .env.example .env      # fill in a testnet RPC URL + throwaway private key
npx hardhat run scripts/deploy.js --network sepolia
npx hardhat verify --network sepolia <address> <centralBankAddress>
```

Once deployed and verified, add the contract address here so anyone can inspect
it on Etherscan.

## Design notes and trade-offs

- **Privacy vs oversight.** This prototype favours full supervisory visibility.
  A production CBDC would layer on privacy techniques (e.g. tiered anonymity for
  small payments, zero-knowledge proofs) to balance user privacy against AML —
  an explicit, deliberate omission here.
- **Offline payments.** Real retail CBDC designs require an offline mode; this
  on-chain prototype does not model that.
- **Not audited.** The contract has not undergone a professional security audit
  and must not be used with real value.

## Roadmap

- [ ] Add a Streamlit dashboard over the analytics layer.
- [ ] Add a time-series (ARIMA) forecast of transaction volume.
- [ ] Model interest-bearing vs non-interest-bearing balances (monetary-policy transmission).
- [ ] Add per-transaction holding limits (a common retail-CBDC control).

## Author

**Joseph Otoo** — PhD Applied Statistics; econometrics, machine
learning, and financial-data engineering.
[ResearchGate](https://www.researchgate.net/profile/Joseph-Otoo) ·
[Website](https://sites.google.com/view/josephotoo/home)

## License

MIT — see [LICENSE](LICENSE).
