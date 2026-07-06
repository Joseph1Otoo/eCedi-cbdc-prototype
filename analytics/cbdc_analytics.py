"""
eCedi on-chain transaction analytics
====================================

Reads the audit-trail events emitted by the ECedi contract and produces the
kind of monitoring a central-bank supervisor would want: issuance vs
redemption, transaction volume and velocity, and holder concentration.

This is deliberately the "regulator's dashboard" side of a CBDC, connecting
the blockchain layer to the monetary-economics questions (money velocity,
concentration, net issuance) that a central bank actually cares about.

Usage
-----
    # 1. Start a local chain and generate activity:
    #      npx hardhat node
    #      npx hardhat run scripts/simulate.js --network localhost
    # 2. Point this script at the deployed address and run it:
    python analytics/cbdc_analytics.py \
        --rpc http://127.0.0.1:8545 \
        --address 0xYourDeployedContractAddress

Dependencies: see analytics/requirements.txt
"""

from __future__ import annotations

import argparse
import json
import os
from collections import defaultdict

import pandas as pd
from web3 import Web3

ZERO = "0x0000000000000000000000000000000000000000"

# Minimal ABI: only the events we need for analytics.
EVENT_ABI = json.loads(
    """
[
  {"anonymous": false, "type": "event", "name": "Issued",
   "inputs": [
     {"indexed": true,  "name": "to",     "type": "address"},
     {"indexed": false, "name": "amount", "type": "uint256"},
     {"indexed": false, "name": "memo", "type": "string"}]},
  {"anonymous": false, "type": "event", "name": "Redeemed",
   "inputs": [
     {"indexed": true,  "name": "from",   "type": "address"},
     {"indexed": false, "name": "amount", "type": "uint256"},
     {"indexed": false, "name": "memo", "type": "string"}]},
  {"anonymous": false, "type": "event", "name": "Transfer",
   "inputs": [
     {"indexed": true, "name": "from",  "type": "address"},
     {"indexed": true, "name": "to",    "type": "address"},
     {"indexed": false,"name": "value", "type": "uint256"}]}
]
"""
)

PESEWAS = 100  # 2 decimals: 100 pesewas = 1 GHS


def to_ghs(pesewas: int) -> float:
    return pesewas / PESEWAS


def fetch_events(w3: Web3, contract, from_block: int = 0) -> pd.DataFrame:
    """Pull all eCedi events into a tidy dataframe."""
    latest = w3.eth.block_number
    rows = []

    for ev_name in ("Issued", "Redeemed", "Transfer"):
        event = getattr(contract.events, ev_name)
        logs = event.get_logs(from_block=from_block, to_block=latest)
        for log in logs:
            args = log["args"]
            if ev_name == "Transfer":
                sender, receiver, amount = args["from"], args["to"], args["value"]
            elif ev_name == "Issued":
                sender, receiver, amount = None, args["to"], args["amount"]
            else:  # Redeemed
                sender, receiver, amount = args["from"], None, args["amount"]

            rows.append(
                {
                    "event": ev_name,
                    "block": log["blockNumber"],
                    "tx_hash": log["transactionHash"].hex(),
                    "from": sender,
                    "to": receiver,
                    "amount_ghs": to_ghs(amount),
                }
            )

    df = pd.DataFrame(rows)
    if not df.empty:
        df = df.sort_values("block").reset_index(drop=True)
    return df


def summarise(df: pd.DataFrame) -> None:
    """Print a supervisor-style summary of eCedi activity."""
    if df.empty:
        print("No eCedi activity found on-chain.")
        return

    issued = df.loc[df.event == "Issued", "amount_ghs"].sum()
    redeemed = df.loc[df.event == "Redeemed", "amount_ghs"].sum()
    in_circulation = issued - redeemed

    # Genuine peer-to-peer payment activity. Every mint and burn also emits a
    # standard ERC-20 Transfer to/from the zero address, so we must exclude
    # those, otherwise issuance and redemption would be counted as "payments".
    transfers = df[df.event == "Transfer"]
    p2p = transfers[(transfers["from"] != ZERO) & (transfers["to"] != ZERO)]
    p2p_volume = p2p["amount_ghs"].sum()

    # Velocity ~= payment volume / money in circulation. A core monetary metric:
    # how many times each eCedi changed hands over the observed window.
    velocity = (p2p_volume / in_circulation) if in_circulation else float("nan")

    print("\n=== eCedi supervisory summary ===")
    print(f"  Total issued (GHS):        {issued:,.2f}")
    print(f"  Total redeemed (GHS):      {redeemed:,.2f}")
    print(f"  Net in circulation (GHS):  {in_circulation:,.2f}")
    print(f"  Payment volume (GHS):      {p2p_volume:,.2f}")
    print(f"  Number of payments:        {len(p2p)}")
    print(f"  Money velocity (turns):    {velocity:.3f}")

    print("\n=== Holder concentration (net position, GHS) ===")
    balances = compute_balances(df)
    conc = holder_concentration(balances)
    for addr, bal in sorted(balances.items(), key=lambda kv: kv[1], reverse=True)[:10]:
        print(f"  {addr}  {bal:,.2f}")
    print(f"\n  Herfindahl-Hirschman Index (0-1): {conc:.4f}")
    print("  (Higher = more concentrated holdings; a diffusion/adoption signal.)")


def compute_balances(df: pd.DataFrame) -> dict[str, float]:
    """Reconstruct net balances per address from Transfer events only.

    Transfer events fully capture every balance change: a mint is a Transfer
    from the zero address and a burn is a Transfer to it. We deliberately ignore
    the Issued/Redeemed rows here, since they duplicate those same movements and
    would double-count. The zero address is skipped so it never appears as a
    holder.
    """
    balances: dict[str, float] = defaultdict(float)
    transfers = df[df.event == "Transfer"]
    for _, r in transfers.iterrows():
        if r["to"] and r["to"] != ZERO:
            balances[r["to"]] += r["amount_ghs"]
        if r["from"] and r["from"] != ZERO:
            balances[r["from"]] -= r["amount_ghs"]
    # Drop dust / zeroed accounts.
    return {a: b for a, b in balances.items() if round(b, 2) != 0}


def holder_concentration(balances: dict[str, float]) -> float:
    """Herfindahl-Hirschman Index of positive holdings (market concentration)."""
    positive = [b for b in balances.values() if b > 0]
    total = sum(positive)
    if total <= 0:
        return float("nan")
    shares = [b / total for b in positive]
    return sum(s * s for s in shares)


def main() -> None:
    parser = argparse.ArgumentParser(description="eCedi on-chain analytics")
    parser.add_argument("--rpc", default=os.environ.get("RPC_URL", "http://127.0.0.1:8545"))
    parser.add_argument("--address", required=True, help="Deployed ECedi address")
    parser.add_argument("--from-block", type=int, default=0)
    parser.add_argument("--csv", default="", help="Optional path to dump the tidy event table")
    args = parser.parse_args()

    w3 = Web3(Web3.HTTPProvider(args.rpc))
    if not w3.is_connected():
        raise SystemExit(f"Could not connect to RPC at {args.rpc}")

    contract = w3.eth.contract(
        address=Web3.to_checksum_address(args.address), abi=EVENT_ABI
    )

    df = fetch_events(w3, contract, from_block=args.from_block)
    if args.csv and not df.empty:
        df.to_csv(args.csv, index=False)
        print(f"Wrote {len(df)} events to {args.csv}")

    summarise(df)


if __name__ == "__main__":
    main()
