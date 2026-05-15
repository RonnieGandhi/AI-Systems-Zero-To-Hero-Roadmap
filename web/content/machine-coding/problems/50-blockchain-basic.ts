export const title = "Basic Blockchain";
export const summary = "Design a simplified blockchain data structure supporting block creation with transactions, proof-of-work mining, chain validation, and chain fork resolution.";
export const category = "Infrastructure";
export const difficulty = 3;
export const keyFocus = "Hashing, Chain Validation";
export const content = `# Basic Blockchain

## Problem statement

Design a simplified blockchain data structure supporting block creation with transactions, proof-of-work mining, chain validation, and chain fork resolution.

## Core entities

- \`Transaction\` with sender, receiver, amount, and digital signature
- \`Block\` with index, timestamp, \`List<Transaction>\`, nonce, previousHash, and hash
- \`Blockchain\` as an ordered \`List<Block>\` with genesis block
- \`MiningService\` finding a nonce such that \`hash(block) < difficulty target\`
- \`ChainValidator\` verifying hash integrity and transaction signatures

## Key design decisions

- Block hash: \`SHA-256(index + timestamp + transactions + nonce + previousHash)\` — any change invalidates all subsequent blocks
- Proof-of-work: increment nonce until hash starts with N zeros — computational puzzle
- Chain selection: in a fork, the longest valid chain wins (Nakamoto consensus)

## Critical interview points

- Immutability: tampering with block B requires re-mining B and all subsequent blocks — computationally infeasible at scale
- 51% attack: if attacker controls >50% of hash power, they can rewrite history — handled at network/incentive level
- Merkle tree: transactions hashed into a Merkle root — enables efficient transaction inclusion proof

## Interview checklist

1. Implement \`Block\` with SHA-256 hash over all fields
2. Implement \`mine(transactions)\` iterating nonce until difficulty target met
3. \`validateChain()\`: verify each block's hash and previousHash linkage
4. Implement fork resolution: replace chain if incoming chain is longer and valid
5. Discuss Merkle tree for transaction integrity proofs`;
