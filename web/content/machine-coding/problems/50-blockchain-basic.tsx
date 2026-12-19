import type { ProblemContent } from "@/content/content-types";
import { CodeTabs } from "@/content/components";
import React from "react";
import { AsciiDiagram } from "@/components/ascii-diagram";
import Link from "@/components/link";

export const title = "Basic Blockchain";
export const summary = "Design a simplified blockchain data structure supporting block creation with transactions, proof-of-work mining, chain validation, and chain fork resolution.";
export const category = "Infrastructure";
export const difficulty = 3;
export const keyFocus = "Hashing, Chain Validation";

const javaCode = `// ─── JAVA BLUEPRINT ──────────────────────────────────────────────────────────
import java.nio.charset.StandardCharsets;
import java.security.MessageDigest;
import java.security.NoSuchAlgorithmException;
import java.util.*;
import java.util.concurrent.locks.ReentrantReadWriteLock;

class Transaction {
    private final String sender;
    private final String recipient;
    private final double amount;
    private final String signature;
    private final long timestamp;

    public Transaction(String sender, String recipient, double amount, String signature) {
        this.sender = sender;
        this.recipient = recipient;
        this.amount = amount;
        this.signature = signature;
        this.timestamp = System.currentTimeMillis();
    }

    public String getSender() { return sender; }
    public String getRecipient() { return recipient; }
    public double getAmount() { return amount; }
    public String getSignature() { return signature; }
    public long getTimestamp() { return timestamp; }

    public String hashValue() {
        try {
            String data = sender + ":" + recipient + ":" + amount + ":" + signature + ":" + timestamp;
            MessageDigest digest = MessageDigest.getInstance("SHA-256");
            byte[] hashBytes = digest.digest(data.getBytes(StandardCharsets.UTF_8));
            StringBuilder sb = new StringBuilder();
            for (byte b : hashBytes) {
                sb.append(String.format("%02x", b));
            }
            return sb.toString();
        } catch (NoSuchAlgorithmException e) {
            throw new RuntimeException(e);
        }
    }

    public boolean verifySignature() {
        // Simplified cryptographic verification simulation
        if (sender.equals("GENESIS")) return true;
        return signature != null && !signature.isEmpty() && signature.startsWith("sig_");
    }

    @Override
    public String toString() {
        return sender + "->" + recipient + ":" + amount + "[" + signature + "]";
    }
}

class Block {
    private final int index;
    private final long timestamp;
    private final List<Transaction> transactions;
    private final String previousHash;
    private String hash;
    private int nonce;

    public Block(int index, List<Transaction> transactions, String previousHash) {
        this.index = index;
        this.timestamp = System.currentTimeMillis();
        this.transactions = new ArrayList<>(transactions);
        this.previousHash = previousHash;
        this.nonce = 0;
        this.hash = calculateHash();
    }

    public Block(int index, long timestamp, List<Transaction> transactions, String previousHash, int nonce, String hash) {
        this.index = index;
        this.timestamp = timestamp;
        this.transactions = new ArrayList<>(transactions);
        this.previousHash = previousHash;
        this.nonce = nonce;
        this.hash = hash;
    }

    public String calculateHash() {
        try {
            StringBuilder txData = new StringBuilder();
            for (Transaction tx : transactions) {
                txData.append(tx.hashValue());
            }
            String data = index + ":" + timestamp + ":" + txData.toString() + ":" + previousHash + ":" + nonce;
            MessageDigest digest = MessageDigest.getInstance("SHA-256");
            byte[] hashBytes = digest.digest(data.getBytes(StandardCharsets.UTF_8));
            StringBuilder sb = new StringBuilder();
            for (byte b : hashBytes) {
                sb.append(String.format("%02x", b));
            }
            return sb.toString();
        } catch (NoSuchAlgorithmException e) {
            throw new RuntimeException("SHA-256 algorithm not found", e);
        }
    }

    public void mineBlock(int difficulty) {
        String target = new String(new char[difficulty]).replace('\\0', '0');
        while (!hash.substring(0, difficulty).equals(target)) {
            nonce++;
            hash = calculateHash();
        }
    }

    public int getIndex() { return index; }
    public long getTimestamp() { return timestamp; }
    public List<Transaction> getTransactions() { return new ArrayList<>(transactions); }
    public String getPreviousHash() { return previousHash; }
    public String getHash() { return hash; }
    public int getNonce() { return nonce; }
    
    // For deliberate tampering testing
    public void tamperTransaction(int index, Transaction tamperedTx) {
        this.transactions.set(index, tamperedTx);
    }
}

class Blockchain {
    private List<Block> chain;
    private final int difficulty;
    private final ReentrantReadWriteLock rwLock = new ReentrantReadWriteLock();

    public Blockchain(int difficulty) {
        this.chain = new ArrayList<>();
        this.difficulty = difficulty;
        // Genesis block
        Block genesis = new Block(0, new ArrayList<>(), "0");
        genesis.mineBlock(difficulty);
        chain.add(genesis);
    }

    public Block getLatestBlock() {
        rwLock.readLock().lock();
        try {
            return chain.get(chain.size() - 1);
        } finally {
            rwLock.readLock().unlock();
        }
    }

    public void addBlock(Block newBlock) {
        rwLock.writeLock().lock();
        try {
            Block tip = chain.get(chain.size() - 1);
            if (!newBlock.getPreviousHash().equals(tip.getHash())) {
                throw new IllegalArgumentException("Block does not extend the current tip");
            }
            newBlock.mineBlock(difficulty);
            chain.add(newBlock);
        } finally {
            rwLock.writeLock().unlock();
        }
    }

    public boolean isChainValid() {
        rwLock.readLock().lock();
        try {
            return isValidChain(this.chain, this.difficulty);
        } finally {
            rwLock.readLock().unlock();
        }
    }

    public static boolean isValidChain(List<Block> chainToValidate, int difficulty) {
        String target = new String(new char[difficulty]).replace('\\0', '0');

        // 0. The genesis block anchors the chain, so it is verified too
        if (chainToValidate.isEmpty()) return false;
        Block genesis = chainToValidate.get(0);
        if (genesis.getIndex() != 0
                || !genesis.getPreviousHash().equals("0")
                || !genesis.getHash().equals(genesis.calculateHash())
                || !genesis.getHash().substring(0, difficulty).equals(target)) {
            System.out.println("[VALIDATION FAILURE] Genesis block is invalid.");
            return false;
        }

        for (int i = 1; i < chainToValidate.size(); i++) {
            Block currentBlock = chainToValidate.get(i);
            Block previousBlock = chainToValidate.get(i - 1);

            // 1. Verify self-hash integrity
            if (!currentBlock.getHash().equals(currentBlock.calculateHash())) {
                System.out.println("[VALIDATION FAILURE] Block " + currentBlock.getIndex() + " hash has been modified.");
                return false;
            }

            // 2. Verify chain linkage
            if (!currentBlock.getPreviousHash().equals(previousBlock.getHash())) {
                System.out.println("[VALIDATION FAILURE] Block " + currentBlock.getIndex() + " previous hash mismatch.");
                return false;
            }

            // 3. Verify Proof-of-Work difficulty prefix
            if (!currentBlock.getHash().substring(0, difficulty).equals(target)) {
                System.out.println("[VALIDATION FAILURE] Block " + currentBlock.getIndex() + " does not meet Proof of Work target.");
                return false;
            }

            // 4. Verify transactions inside the block
            for (Transaction tx : currentBlock.getTransactions()) {
                if (!tx.verifySignature()) {
                    System.out.println("[VALIDATION FAILURE] Invalid transaction signature detected in Block " + currentBlock.getIndex());
                    return false;
                }
            }
        }
        return true;
    }

    public boolean resolveFork(List<Block> newChain) {
        rwLock.writeLock().lock();
        try {
            if (newChain.size() > this.chain.size() && isValidChain(newChain, this.difficulty)) {
                System.out.println("[CONSENSUS] Fork resolved! Accepted longer chain of length " + newChain.size());
                this.chain = new ArrayList<>(newChain);
                return true;
            }
            System.out.println("[CONSENSUS] Rejected incoming fork. Local chain is equal/longer or invalid.");
            return false;
        } finally {
            rwLock.writeLock().unlock();
        }
    }

    public List<Block> getChain() {
        rwLock.readLock().lock();
        try {
            return new ArrayList<>(chain);
        } finally {
            rwLock.readLock().unlock();
        }
    }
}

public class Main {
    public static void main(String[] args) {
        System.out.println("=== INITIALIZING BLOCKCHAIN SIMULATOR (DIFFICULTY = 2) ===");
        Blockchain mainChain = new Blockchain(2);

        System.out.println("\\n=== 1. MINING INITIAL TRANSACTIONS ===");
        List<Transaction> block1Tx = Arrays.asList(
            new Transaction("Alice", "Bob", 50.0, "sig_alice_123"),
            new Transaction("Bob", "Charlie", 25.0, "sig_bob_456")
        );
        Block block1 = new Block(1, block1Tx, mainChain.getLatestBlock().getHash());
        mainChain.addBlock(block1);
        System.out.println("Mined Block 1: " + block1.getHash());

        List<Transaction> block2Tx = Arrays.asList(
            new Transaction("Charlie", "David", 10.0, "sig_charlie_789")
        );
        Block block2 = new Block(2, block2Tx, mainChain.getLatestBlock().getHash());
        mainChain.addBlock(block2);
        System.out.println("Mined Block 2: " + block2.getHash());
        System.out.println("Blockchain length: " + mainChain.getChain().size() + " | Is Valid: " + mainChain.isChainValid());

        System.out.println("\\n=== 2. SIMULATING A LONGER VALID FORK (Nakamoto Consensus) ===");
        // Duplicate the chain state up to block 1 to simulate a fork starting from block 1
        List<Block> forkChain = new ArrayList<>();
        forkChain.add(mainChain.getChain().get(0));
        forkChain.add(mainChain.getChain().get(1));

        // Create alternative Block 2 and 3 on the fork chain
        List<Transaction> forkBlock2Tx = Arrays.asList(
            new Transaction("Bob", "Eve", 40.0, "sig_bob_eve_fork")
        );
        Block forkBlock2 = new Block(2, forkBlock2Tx, forkChain.get(forkChain.size() - 1).getHash());
        forkBlock2.mineBlock(2);
        forkChain.add(forkBlock2);

        List<Transaction> forkBlock3Tx = Arrays.asList(
            new Transaction("Eve", "Alice", 15.0, "sig_eve_alice_fork")
        );
        Block forkBlock3 = new Block(3, forkBlock3Tx, forkChain.get(forkChain.size() - 1).getHash());
        forkBlock3.mineBlock(2);
        forkChain.add(forkBlock3);

        System.out.println("Attempting fork resolution with fork chain length " + forkChain.size());
        boolean resolved = mainChain.resolveFork(forkChain);
        System.out.println("Fork resolution status: " + resolved);
        System.out.println("New main blockchain length: " + mainChain.getChain().size());

        System.out.println("\\n=== 3. TAMPER DETECTION SYSTEM ===");
        System.out.println("Deliberately tampering block 1 with illegal transaction...");
        Block hackedBlock = mainChain.getChain().get(1);
        Transaction hackedTx = new Transaction("Alice", "Hacker", 9999.0, "sig_alice_stolen");
        hackedBlock.tamperTransaction(0, hackedTx);

        System.out.println("Checking blockchain validity after tampering...");
        boolean isValid = mainChain.isChainValid();
        System.out.println("Validity Status: " + isValid + " (Expected: false)");

        System.out.println("\\n=== 4. FORGED GENESIS BLOCK ===");
        Block forgedGenesis = new Block(0, new ArrayList<>(), "forged");
        forgedGenesis.mineBlock(2);
        List<Block> forgedChain = new ArrayList<>();
        forgedChain.add(forgedGenesis);
        System.out.println("Forged genesis chain valid: " + Blockchain.isValidChain(forgedChain, 2) + " (Expected: false)");
    }
}
`;

const typescriptCode = `// ─── TYPESCRIPT BLUEPRINT ───────────────────────────────────────────────────
import * as crypto from "crypto";

export class Transaction {
  public readonly timestamp: number;

  constructor(
    public readonly sender: string,
    public readonly recipient: string,
    public readonly amount: number,
    public readonly signature: string
  ) {
    this.timestamp = Date.now();
  }

  public hashValue(): string {
    const data = \`\${this.sender}:\${this.recipient}:\${this.amount}:\${this.signature}:\${this.timestamp}\`;
    return crypto.createHash("sha256").update(data).digest("hex");
  }

  public verifySignature(): boolean {
    if (this.sender === "GENESIS") return true;
    return !!this.signature && this.signature.startsWith("sig_");
  }

  public toString(): string {
    return \`\${this.sender}->\${this.recipient}:\${this.amount}[\${this.signature}]\`;
  }
}

export class Block {
  public timestamp: number;
  public nonce = 0;
  public hash: string;
  public readonly transactions: Transaction[];

  constructor(
    public readonly index: number,
    transactions: Transaction[],
    public readonly previousHash: string,
    timestamp?: number,
    nonce?: number,
    hash?: string
  ) {
    this.transactions = [...transactions];
    this.timestamp = timestamp ?? Date.now();
    this.nonce = nonce ?? 0;
    this.hash = hash ?? this.calculateHash();
  }

  public calculateHash(): string {
    const txData = this.transactions.map(tx => tx.hashValue()).join("");
    const data = \`\${this.index}:\${this.timestamp}:\${txData}:\${this.previousHash}:\${this.nonce}\`;
    return crypto.createHash("sha256").update(data).digest("hex");
  }

  public mineBlock(difficulty: number): void {
    const target = "0".repeat(difficulty);
    while (this.hash.substring(0, difficulty) !== target) {
      this.nonce++;
      this.hash = this.calculateHash();
    }
  }

  public tamperTransaction(index: number, tamperedTx: Transaction): void {
    this.transactions[index] = tamperedTx;
  }
}

export class Blockchain {
  private chain: Block[] = [];

  constructor(public readonly difficulty: number) {
    const genesis = new Block(0, [], "0");
    genesis.mineBlock(difficulty);
    this.chain.push(genesis);
  }

  public getLatestBlock(): Block {
    return this.chain[this.chain.length - 1];
  }

  public addBlock(newBlock: Block): void {
    if (newBlock.previousHash !== this.getLatestBlock().hash) {
      throw new Error("Block does not extend the current tip");
    }
    newBlock.mineBlock(this.difficulty);
    this.chain.push(newBlock);
  }

  public isChainValid(): boolean {
    return Blockchain.isValidChain(this.chain, this.difficulty);
  }

  public static isValidChain(chainToValidate: Block[], difficulty: number): boolean {
    const target = "0".repeat(difficulty);

    // The genesis block anchors the chain, so it is verified too
    if (chainToValidate.length === 0) return false;
    const genesis = chainToValidate[0];
    if (
      genesis.index !== 0 ||
      genesis.previousHash !== "0" ||
      genesis.hash !== genesis.calculateHash() ||
      genesis.hash.substring(0, difficulty) !== target
    ) {
      console.log("[VALIDATION] Genesis block is invalid.");
      return false;
    }

    for (let i = 1; i < chainToValidate.length; i++) {
      const currentBlock = chainToValidate[i];
      const previousBlock = chainToValidate[i - 1];

      if (currentBlock.hash !== currentBlock.calculateHash()) {
        console.log(\`[VALIDATION] Hash mismatch in block \${currentBlock.index}\`);
        return false;
      }

      if (currentBlock.previousHash !== previousBlock.hash) {
        console.log(\`[VALIDATION] Connection broken between \${previousBlock.index} and \${currentBlock.index}\`);
        return false;
      }

      if (currentBlock.hash.substring(0, difficulty) !== target) {
        console.log(\`[VALIDATION] Block \${currentBlock.index} does not satisfy difficulty requirement.\`);
        return false;
      }

      for (const tx of currentBlock.transactions) {
        if (!tx.verifySignature()) {
          console.log(\`[VALIDATION] Invalid transaction signature in block \${currentBlock.index}\`);
          return false;
        }
      }
    }

    return true;
  }

  public resolveFork(newChain: Block[]): boolean {
    if (newChain.length > this.chain.length && Blockchain.isValidChain(newChain, this.difficulty)) {
      console.log(\`[CONSENSUS] Swapping to longer chain of size \${newChain.length}\`);
      this.chain = [...newChain];
      return true;
    }
    console.log("[CONSENSUS] Rejected alternative fork.");
    return false;
  }

  public getChain(): Block[] {
    return [...this.chain];
  }
}

export class Main {
  public static run(): void {
    console.log("=== TYPESCRIPT BLOCKCHAIN SIMULATOR ===");
    const blockchain = new Blockchain(2);

    console.log("\\n=== 1. MINING VALID TRANSACTIONS ===");
    const b1Tx = [new Transaction("Alice", "Bob", 100, "sig_alice")];
    const block1 = new Block(1, b1Tx, blockchain.getLatestBlock().hash);
    blockchain.addBlock(block1);

    console.log(\`Latest Hash: \${blockchain.getLatestBlock().hash}\`);
    console.log(\`Validity: \${blockchain.isChainValid()}\`);

    console.log("\\n=== 2. DETECTING FRAUDULENT TAMPERING ===");
    const hackedTx = new Transaction("Alice", "Hacker", 10000, "sig_hacker");
    blockchain.getChain()[1].tamperTransaction(0, hackedTx);

    console.log(\`Validity after tamper: \${blockchain.isChainValid()} (Expected: false)\`);

    console.log("\\n=== 3. FORGED GENESIS BLOCK ===");
    const forgedGenesis = new Block(0, [], "forged");
    forgedGenesis.mineBlock(blockchain.difficulty);
    console.log(\`Forged genesis chain valid: \${Blockchain.isValidChain([forgedGenesis], blockchain.difficulty)} (Expected: false)\`);
  }
}


// Run the demo (directly executable).
Main.run();
`;

const pythonCode = `# ─── PYTHON BLUEPRINT ─────────────────────────────────────────────────────────
import hashlib
import time
from threading import RLock
from typing import List

class Transaction:
    def __init__(self, sender: str, recipient: str, amount: float, signature: str):
        self.sender = sender
        self.recipient = recipient
        self.amount = amount
        self.signature = signature
        self.timestamp = time.time()

    def hash_value(self) -> str:
        data = f"{self.sender}:{self.recipient}:{self.amount}:{self.signature}:{self.timestamp}"
        return hashlib.sha256(data.encode('utf-8')).hexdigest()

    def verify_signature(self) -> bool:
        if self.sender == "GENESIS":
            return True
        return bool(self.signature and self.signature.startswith("sig_"))

    def to_string(self) -> str:
        return f"{self.sender}->{self.recipient}:{self.amount}[{self.signature}]"

class Block:
    def __init__(self, index: int, transactions: List[Transaction], previous_hash: str, timestamp: float = None, nonce: int = 0, block_hash: str = None):
        self.index = index
        self.timestamp = timestamp if timestamp is not None else time.time()
        self.transactions = list(transactions)
        self.previous_hash = previous_hash
        self.nonce = nonce
        self.hash = block_hash if block_hash is not None else self.calculate_hash()

    def calculate_hash(self) -> str:
        tx_data = "".join([tx.hash_value() for tx in self.transactions])
        data = f"{self.index}:{self.timestamp}:{tx_data}:{self.previous_hash}:{self.nonce}"
        return hashlib.sha256(data.encode('utf-8')).hexdigest()

    def mine_block(self, difficulty: int):
        target = "0" * difficulty
        while self.hash[:difficulty] != target:
            self.nonce += 1
            self.hash = self.calculate_hash()

    def tamper_transaction(self, index: int, tampered_tx: Transaction):
        self.transactions[index] = tampered_tx

class Blockchain:
    def __init__(self, difficulty: int):
        self.difficulty = difficulty
        self.chain: List[Block] = []
        self.lock = RLock()
        
        # Mine genesis block
        genesis = Block(0, [], "0")
        genesis.mine_block(difficulty)
        self.chain.append(genesis)

    def get_latest_block(self) -> Block:
        with self.lock:
            return self.chain[-1]

    def add_block(self, new_block: Block):
        with self.lock:
            if new_block.previous_hash != self.chain[-1].hash:
                raise ValueError("Block does not extend the current tip")
            new_block.mine_block(self.difficulty)
            self.chain.append(new_block)

    def is_chain_valid(self) -> bool:
        with self.lock:
            return self.is_valid_chain(self.chain, self.difficulty)

    @staticmethod
    def is_valid_chain(chain_to_validate: List[Block], difficulty: int) -> bool:
        target = "0" * difficulty

        # The genesis block anchors the chain, so it is verified too
        if not chain_to_validate:
            return False
        genesis = chain_to_validate[0]
        if (genesis.index != 0 or genesis.previous_hash != "0"
                or genesis.hash != genesis.calculate_hash()
                or genesis.hash[:difficulty] != target):
            print("[VALIDATION] Genesis block is invalid.")
            return False

        for i in range(1, len(chain_to_validate)):
            current = chain_to_validate[i]
            previous = chain_to_validate[i - 1]

            if current.hash != current.calculate_hash():
                print(f"[VALIDATION] Hash altered at block {current.index}")
                return False
            
            if current.previous_hash != previous.hash:
                print(f"[VALIDATION] Broken pointer at block {current.index}")
                return False
            
            if current.hash[:difficulty] != target:
                print(f"[VALIDATION] Inadequate PoW difficulty at block {current.index}")
                return False

            for tx in current.transactions:
                if not tx.verify_signature():
                    print(f"[VALIDATION] Fraudulent signature at block {current.index}")
                    return False
        return True

    def resolve_fork(self, new_chain: List[Block]) -> bool:
        with self.lock:
            if len(new_chain) > len(self.chain) and self.is_valid_chain(new_chain, self.difficulty):
                print(f"[CONSENSUS] Swapped local chain to fork chain of length {len(new_chain)}")
                self.chain = list(new_chain)
                return True
            print("[CONSENSUS] Fork rejected.")
            return False

    def get_chain(self) -> List[Block]:
        with self.lock:
            return list(self.chain)

if __name__ == '__main__':
    print("=== PYTHON BLOCKCHAIN SIMULATION ===")
    bc = Blockchain(difficulty=2)
    
    print("\\n=== 1. MINING VALID BLOCKS ===")
    txs = [Transaction("Alice", "Bob", 42.0, "sig_alice_good")]
    b1 = Block(1, txs, bc.get_latest_block().hash)
    bc.add_block(b1)
    
    print(f"Blockchain length: {len(bc.get_chain())}")
    print(f"Is valid: {bc.is_chain_valid()}")
    
    print("\\n=== 2. TAMPER ATTACK ===")
    bc.get_chain()[1].tamper_transaction(0, Transaction("Alice", "Hacker", 99999.0, "sig_alice_good"))
    print(f"Is valid post-tampering: {bc.is_chain_valid()} (Expected: False)")

    print("\\n=== FORGED GENESIS BLOCK ===")
    forged_genesis = Block(0, [], "forged")
    forged_genesis.mine_block(bc.difficulty)
    print(f"Forged genesis chain valid: {Blockchain.is_valid_chain([forged_genesis], bc.difficulty)} (Expected: False)")
`;

export const content: ProblemContent = {
  slug: "50-blockchain-basic",
  quickCard: {
    kind: "lld",
    entities: [
      "Blockchain",
      "Block",
      "Transaction",
    ],
    patterns: [
      { pattern: "Read-Write Lock", where: "`Blockchain` read-locks `getLatestBlock()`, `isChainValid()` and `getChain()` and write-locks `addBlock()` and `resolveFork()`." },
      { pattern: "Immutable Value Object", where: "`Transaction` has only final fields, so a recorded transfer cannot change after creation." },
    ],
    keyIdea: "A block hash covers its contents plus `previousHash`, so editing old history breaks every later link and one linear pass catches it. `mineBlock()` searches a nonce for N leading zeros, which makes rewriting history expensive.",
    hazard: "A reader validating while a miner appends or a fork replaces the chain. `rwLock` guards both, `addBlock()` rejects a block that is not on the tip, and `getChain()` copies only the list.",
    extensions: [
      "Mine outside the write lock and lock only to append after re-checking `previousHash` against the tip, so readers are not stalled during PoW.",
      "Pick the winning fork by accumulated work instead of raw length once difficulty can vary between blocks.",
      "Replace the stub in `verifySignature()` with real public-key signature verification.",
    ],
  },
  lldDepth: {
    probes: [
      {
        question: "Why does editing a transaction in an old block get caught by isChainValid?",
        answer: "Block.calculateHash hashes each Transaction through hashValue, plus the index, timestamp, previousHash and nonce. After tamperTransaction swaps a transaction, the recomputed hash no longer equals the stored hash, so the first check in isValidChain fails. An attacker would have to remine that block and every later block, because each previousHash must match. That is why proof of work makes rewriting history expensive.",
        level: "senior",
      },
      {
        question: "Mining happens inside addBlock under the write lock. What is the cost and how do you fix it?",
        answer: "mineBlock can run for a long time, and during that time getLatestBlock, isChainValid and getChain all block on the read lock. To fix it, mine in the caller before addBlock, then take the write lock only to re check that previousHash still equals the tip and append. If the tip moved, throw away the work and remine. The cost is wasted CPU when two miners race on one tip.",
        level: "senior",
      },
      {
        question: "Two miners build a block from the same tip at the same time. What does the current code do?",
        answer: "Whoever gets the write lock first runs mineBlock and appends. The second thread then runs addBlock, sees that its previousHash no longer equals the new tip, and throws IllegalArgumentException before mining. So the links stay correct, but the loser must catch the exception, rebuild from getLatestBlock and try again. Without the tip check the chain would hold two blocks pointing at the same parent.",
        level: "senior",
      },
      {
        question: "What does isValidChain still not check that a real chain must?",
        answer: "It now verifies the genesis block first, requiring index 0, previousHash \"0\", a matching hash and the proof of work prefix, so a forged first block is rejected. It still does not compare each later block index with its position, and a transaction only needs a signature starting with sig_. Nothing checks balances, so Alice can spend money she does not have, and the same transaction can appear in two blocks. Add an account state replay inside isValidChain, and a duplicate transaction hash check.",
        level: "staff",
      },
      {
        question: "resolveFork picks the longer chain. What goes wrong with this rule, and what do you change?",
        answer: "Length counts blocks and not work. An attacker can build a long chain at a tiny difficulty. Since Blockchain takes one fixed difficulty today, a validated chain is fine, but once difficulty varies, store it in Block and sum the work per block, then compare totals in resolveFork. Also the transactions in the dropped branch are lost, so return them to a pending pool, or the users must resend.",
        level: "staff",
      },
      {
        question: "Fork blocks share Block objects with the main chain. Why does that matter?",
        answer: "getChain returns a new list but the same Block instances, and Block.tamperTransaction can change them. In the demo, forkChain reuses block 0 and block 1 from the main chain, so tampering a block changes both views. Return deep copies, or make Block fully immutable by removing tamperTransaction and exposing an unmodifiable transaction list. The cost is memory for copies, though blocks are small compared with a database.",
        level: "senior",
      },
      {
        question: "How do you test mining and fork resolution without waiting on random nonce searches?",
        answer: "Use difficulty 1 or 2 so mineBlock finishes quickly, because the loop is deterministic for fixed block data. Build Blocks through the second constructor with a fixed timestamp, so hashes repeat across runs. Then assert isChainValid for a good chain, flip one transaction through tamperTransaction and assert false, and call resolveFork with a longer valid list and an equal length list, expecting true and false.",
        level: "staff",
      },
    ],
  },
  title: "Basic Blockchain",
  order: 50,
  sections: [
    {
      type: "requirements-scope",
      title: "Requirements & System Scope",
      icon: "✦",
      content: (
        <div className="stack-md">
          <section>
            <h3>Functional Scope (In-Scope)</h3>
            <ul>
              <li><strong>Immutability Chain Linking</strong>: Each block stores the preceding block's cryptographic hash, forming an append-only verifiable chain.</li>
              <li><strong>Proof-of-Work (PoW) Mining</strong>: Increments nonces repeatedly to resolve complex hashing constraints matching the target difficulty.</li>
              <li><strong>Digital Signatures &amp; Transactions</strong>: Each transaction carries a signature that <code>verifySignature()</code> checks. The check is a stub (a <code>sig_</code> prefix test) standing in for real public-key verification.</li>
              <li><strong>Fork Resolution (Nakamoto Consensus)</strong>: Resolves discrepancies by evaluating competitive chains and selecting the longest valid chain.</li>
            </ul>
          </section>
          <section>
            <h3>Explicit Boundaries (Out-of-Scope)</h3>
            <ul>
              <li><strong>Peer-to-Peer Networking</strong>: Omits full gossiping network transport protocols (gRPC, TCP sockets).</li>
              <li><strong>Advanced Smart Contracts</strong>: Excludes executing EVM bytecode or transaction-based decentralized state machines.</li>
            </ul>
          </section>
        </div>
      ),
    },
    {
      type: "class-diagram",
      title: "Class Diagram & Entity Relationships",
      icon: "◫",
      content: (
        <div className="stack-md">
          <p>The blockchain holds an ordered list of blocks behind a read-write lock. Each block links to the previous one by hash, carries its transactions, and stores the nonce that satisfied proof-of-work. Each transaction is signed. Field and method names mirror the code blueprint.</p>
          <AsciiDiagram diagram={`
Basic Blockchain  ·  UML Class Diagram
================================================================================================================

                      ┌────────────────────────────────────────────────────────┐
                      │                       Blockchain                       │
                      ├────────────────────────────────────────────────────────┤
                      │ - chain: List<Block>                                   │
                      │ - difficulty: int                                      │
                      │ - rwLock: ReentrantReadWriteLock                       │
                      ├────────────────────────────────────────────────────────┤
                      │ + addBlock(b)  «mines then appends»                    │
                      │ + isChainValid(): boolean                              │
                      │ + resolveFork(newChain): boolean  «AHA longest valid»  │
                      └────────────────────────────┬───────────────────────────┘
                                                   │
                          ┌────────────────────────┴────────────────────────┐
                          │ contains Blocks                                 │ carries Transactions
                          ▼                                                 ▼
  ┌──────────────────────────────────────────────┐          ┌───────────────────────────────┐
  │                    Block                     │          │          Transaction          │
  ├──────────────────────────────────────────────┤          ├───────────────────────────────┤
  │ - index: int                                 │          │ - sender, recipient: String   │
  │ - timestamp: long                            │          │ - amount: double              │
  │ - transactions: List<Transaction>            │          │ - signature: String           │
  │ - previousHash, hash: String                 │          │ - timestamp: long             │
  │ - nonce: int                                 │          ├───────────────────────────────┤
  ├──────────────────────────────────────────────┤          │ + hashValue(): String         │
  │ + calculateHash(): String                    │          │ + verifySignature(): boolean  │
  │ + mineBlock(difficulty)  «PoW nonce search»  │          └───────────────────────────────┘
  └──────────────────────────────────────────────┘

  Block ── holds ──▶ Transaction  (each block packs many signed transactions)

  AHA: block.hash = SHA-256(contents + previousHash) -> edit any old block and every forward link breaks.
  mineBlock brute-forces nonce until hash has N leading zeros (PoW) = expensive to rewrite history.
  resolveFork adopts the LONGEST VALID chain (equal work per block at fixed difficulty) = Nakamoto consensus.

  Legend:   ◆── owns    ──▶ contains/carries/holds    hash links Block[i] → Block[i-1]
`} />
          <ul>
            <li><strong>Hash chaining</strong>: Each <code>Block</code> stores the previous block&rsquo;s hash, so altering any block breaks every link after it and is instantly detectable.</li>
            <li><strong>Proof-of-work</strong>: <code>mineBlock</code> brute-forces the nonce until the hash meets the difficulty prefix, making history expensive to rewrite.</li>
            <li><strong>Longest-chain consensus</strong>: <code>Blockchain</code> resolves forks by adopting the longest valid chain, the heart of Nakamoto consensus.</li>
          </ul>
        </div>
      ),
    },
    {
      type: "design-patterns",
      title: "Design Patterns & SOLID Principles",
      icon: "⬡",
      content: (
        <div className="stack-md">
          <ul>
            <li><strong>Read-Write Lock</strong>: <code>Blockchain</code> guards the chain with a <code>ReentrantReadWriteLock</code> in Java (an <code>RLock</code> in Python), so readers share access while <code>addBlock()</code> and <code>resolveFork()</code> take the write lock.</li>
            <li><strong>Immutable Value Object</strong>: <code>Transaction</code> has only final fields, so a recorded transfer never changes after creation.</li>
            <li><strong>Single Responsibility Principle (SRP)</strong>: <code>Transaction</code> models a transfer, while <code>Block</code> owns hashing and mining and <code>Blockchain</code> owns the chain and consensus.</li>
          </ul>
        </div>
      ),
    },
    {
      type: "algorithm",
      title: "Algorithm: Proof-of-Work Mining & Chain Validation",
      icon: "∑",
      content: (
        <div className="stack-md">
          <p>A blockchain is a tamper-evident log. Its security does not come from secrecy but from two linked ideas: every block commits to the one before it, and appending a block is made deliberately expensive.</p>
          <h3>Hash Linking Makes Tampering Detectable</h3>
          <p>Each block&rsquo;s hash is computed over its contents plus the previous block&rsquo;s hash. The aha moment is that this creates a domino effect: change one transaction in an old block and its hash changes, which no longer matches the next block&rsquo;s stored previous-hash, which breaks every link from there forward. Validation simply recomputes each block&rsquo;s hash and checks it against both the stored value and the next block&rsquo;s pointer, so any edit anywhere in history is caught in a single linear pass.</p>
          <h3>Proof-of-Work Makes Rewriting Expensive</h3>
          <p>Mining searches for a nonce such that the block&rsquo;s hash starts with a required number of leading zeros. Because a good hash function is unpredictable, the only way to find such a nonce is to try values until one works, which costs real computation. That cost is the whole point: to rewrite block N an attacker must redo the proof-of-work for N and every block after it, faster than the honest network extends the chain.</p>
          <h3>Longest Valid Chain Wins</h3>
          <p>When two valid chains exist, the node adopts the longer one, because the longer chain represents more accumulated work. Fork resolution therefore validates the incoming chain end to end and swaps only if it is both longer and valid, which is exactly how competing histories reconcile without any central authority.</p>
          <ol>
            <li>Build a block referencing the latest block&rsquo;s hash.</li>
            <li>Increment the nonce until the hash meets the difficulty target.</li>
            <li>Validate by recomputing hashes, checking links, PoW, and signatures.</li>
            <li>On a fork, adopt the incoming chain only if it is longer and fully valid.</li>
          </ol>
        </div>
      ),
    },
    {
      type: "execution-workflows",
      title: "Core Execution Workflows",
      icon: "{ }",
      content: (
        <div className="stack-md">
          <h3>Block Verification and Consensus</h3>
          <ol>
            <li>The caller builds a candidate block from its transactions and the latest block&rsquo;s hash (there is no memory pool in this blueprint).</li>
            <li><code>addBlock()</code> takes the write lock and rejects the block unless its <code>previousHash</code> matches the tip.</li>
            <li>The block increments <code>nonce</code> until its hash starts with N zeros.</li>
            <li>The mined block is appended to the chain.</li>
            <li>Upon receiving an alternate chain fork, the <code>resolveFork()</code> workflow evaluates length and validates cryptographic integrity before executing a hot-swap.</li>
          </ol>
        </div>
      ),
    },
    {
      type: "concurrency-strategy",
      title: "Concurrency & Thread Safety Strategy",
      icon: "⛨",
      content: (
        <div className="stack-md">
          <p>
            Mining is CPU heavy and chain readers must never see a half-updated list, so access to the chain is serialized as follows.
          </p>
          <ul>
            <li><strong>Read-write lock</strong>: In Java, <code>addBlock()</code> and <code>resolveFork()</code> take the write lock, while <code>getLatestBlock()</code>, <code>isChainValid()</code> and <code>getChain()</code> take the read lock. Python uses a single <code>RLock</code> for the same methods. Mining runs inside the write lock, so readers wait for the whole proof-of-work.</li>
            <li><strong>Tip check</strong>: <code>addBlock()</code> rejects a block whose <code>previousHash</code> is not the current tip, so two threads that built candidates from the same tip cannot both append and corrupt the links.</li>
            <li><strong>Shallow copies</strong>: <code>getChain()</code> returns a new list, but the <code>Block</code> objects inside are shared and mutable. The tamper demo relies on this.</li>
            <li><strong>TypeScript</strong>: The blueprint has no lock because the event loop runs each method to completion.</li>
          </ul>
        </div>
      ),
    },
    {
      type: "code-blueprint",
      title: "Complete Clean Code Blueprint",
      icon: "›",
      content: (
        <div className="stack-md">
          <p>Clean reference designs demonstrating basic proof-of-work blockchain in Java, TypeScript, and Python.</p>
          <CodeTabs
            java={javaCode}
            typescript={typescriptCode}
            python={pythonCode}
          />
        </div>
      ),
    },
    {
      type: "related-concepts",
      title: "Related Problems & Concepts",
      icon: "🔗",
      content: (
        <div className="stack-md">
          <p>A blockchain is a hash-linked, append-only ledger with proof-of-work and consensus, so it connects to other ledger and hashing designs.</p>
          <h3>Related Machine Coding Problems</h3>
          <ul>
            <li><Link prefetch={false} href="/machine-coding/problems/44-crypto-wallet" className="content-internal-link">Crypto Wallet</Link> builds transactions and signatures that ride on a chain like this.</li>
            <li><Link prefetch={false} href="/machine-coding/problems/30-distributed-id-gen" className="content-internal-link">Distributed ID Generator</Link> shares deterministic hashing and collision resistance.</li>
            <li><Link prefetch={false} href="/machine-coding/problems/39-in-memory-db-sql" className="content-internal-link">In-Memory Database with SQL</Link> shares append-only, snapshot-style state and validation.</li>
          </ul>
          <h3>Design Patterns Used Here</h3>
          <ul>
            <li><Link prefetch={false} href="/machine-coding/design-patterns/readwritelock" className="content-internal-link">Read-Write Lock</Link> lets validators and readers share the chain while miners and fork swaps write exclusively.</li>
          </ul>
        </div>
      ),
    },
  ],
};

