export const title = "Crypto Wallet";
export const summary = "Design a non-custodial crypto wallet supporting key-pair generation, transaction signing, UTXO-based balance calculation, multi-address management, and immutable transaction log.";
export const category = "Fintech";
export const difficulty = 4;
export const keyFocus = "Signing, Ledger Immutability";
export const content = `# Crypto Wallet

## Problem statement

Design a non-custodial crypto wallet supporting key-pair generation, transaction signing, UTXO-based balance calculation, multi-address management, and immutable transaction log.

## Core entities

- \`KeyPair\` with private key (Ed25519/secp256k1) and derived public key + address
- \`Transaction\` with inputs (UTXO refs), outputs (address + amount), signature, and txHash
- \`UTXO\` (unspent transaction output) with txId, outputIndex, amount, ownerAddress
- \`UTXOSet\` tracking all unspent outputs; the source of truth for balance
- \`TransactionSigner\` creating digital signatures using private key

## Key design decisions

- UTXO model: balance = sum of all UTXOs owned by address; no mutable account balance field
- Signing: \`signature = sign(privateKey, sha256(transaction_data))\`; verify with public key before broadcast
- Immutable ledger: transactions are append-only; no deletion — invalid TXs are just unconfirmed

## Critical interview points

- Double-spend: two transactions consuming same UTXO — first confirmed wins; second rejected by UTXO set
- HD wallet: hierarchical deterministic key derivation (BIP32) generates child keys from single seed
- Cold storage: private keys never exposed to online system — sign offline, broadcast signed TX

## Interview checklist

1. Model \`UTXO\` set and balance derivation
2. Implement transaction construction: select UTXOs, create outputs
3. Sign transaction with private key; verify signature
4. Mark consumed UTXOs as spent on confirmation
5. Discuss multi-sig wallets and threshold signature schemes`;
