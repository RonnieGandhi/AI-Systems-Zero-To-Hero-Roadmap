import type { ProblemContent } from "@/content/content-types";
import { CodeTabs } from "@/content/components";
import React from "react";
import { AsciiDiagram } from "@/components/ascii-diagram";
import Link from "@/components/link";

export const title = "Crypto Wallet";
export const summary = "Design a non-custodial crypto wallet supporting key-pair generation, transaction signing, UTXO-based balance calculation, multi-address management, and immutable transaction log.";
export const category = "Fintech";
export const difficulty = 4;
export const keyFocus = "Signing, Ledger Immutability";

const javaCode = `// ─── JAVA BLUEPRINT ──────────────────────────────────────────────────────────
import java.security.*;
import java.util.*;
import java.util.concurrent.*;
import java.util.concurrent.locks.*;
import java.util.stream.Collectors;

// Represents a unique Unspent Transaction Output
class UTXO {
    private final String txId;
    private final int outputIndex;
    private final double amount;
    private final String ownerAddress;

    public UTXO(String txId, int outputIndex, double amount, String ownerAddress) {
        this.txId = txId;
        this.outputIndex = outputIndex;
        this.amount = amount;
        this.ownerAddress = ownerAddress;
    }

    public String getTxId() { return txId; }
    public int getOutputIndex() { return outputIndex; }
    public double getAmount() { return amount; }
    public String getOwnerAddress() { return ownerAddress; }

    @Override
    public boolean equals(Object o) {
        if (this == o) return true;
        if (!(o instanceof UTXO)) return false;
        UTXO utxo = (UTXO) o;
        return outputIndex == utxo.outputIndex && txId.equals(utxo.txId);
    }

    @Override
    public int hashCode() {
        return Objects.hash(txId, outputIndex);
    }

    @Override
    public String toString() {
        return String.format("UTXO[Tx: %s, Idx: %d, Amt: %.4f, Owner: %s]", 
            txId.substring(0, Math.min(txId.length(), 8)), outputIndex, amount, ownerAddress);
    }
}

// Transaction input pointing to a consumed UTXO
class TransactionInput {
    private final String txId;
    private final int outputIndex;
    private byte[] signature; // Proof of ownership of this UTXO

    public TransactionInput(String txId, int outputIndex) {
        this.txId = txId;
        this.outputIndex = outputIndex;
    }

    public String getTxId() { return txId; }
    public int getOutputIndex() { return outputIndex; }
    public byte[] getSignature() { return signature; }
    public void setSignature(byte[] signature) { this.signature = signature; }
}

// Transaction output creating a new UTXO
class TransactionOutput {
    private final String recipientAddress;
    private final double amount;

    public TransactionOutput(String recipientAddress, double amount) {
        this.recipientAddress = recipientAddress;
        this.amount = amount;
    }

    public String getRecipientAddress() { return recipientAddress; }
    public double getAmount() { return amount; }
}

// A full transaction containing inputs and outputs
class Transaction {
    private final String id;
    private final List<TransactionInput> inputs;
    private final List<TransactionOutput> outputs;
    private final double fee;

    public Transaction(List<TransactionInput> inputs, List<TransactionOutput> outputs, double fee) {
        this.inputs = Collections.unmodifiableList(inputs);
        this.outputs = Collections.unmodifiableList(outputs);
        this.fee = fee;
        this.id = calculateHash();
    }

    public String getId() { return id; }
    public List<TransactionInput> getInputs() { return inputs; }
    public List<TransactionOutput> getOutputs() { return outputs; }
    public double getFee() { return fee; }

    private String calculateHash() {
        try {
            MessageDigest digest = MessageDigest.getInstance("SHA-256");
            StringBuilder sb = new StringBuilder();
            for (TransactionInput in : inputs) {
                sb.append(in.getTxId()).append(in.getOutputIndex());
            }
            for (TransactionOutput out : outputs) {
                sb.append(out.getRecipientAddress()).append(out.getAmount());
            }
            sb.append(fee);
            byte[] hash = digest.digest(sb.toString().getBytes());
            StringBuilder hexString = new StringBuilder();
            for (byte b : hash) {
                String hex = Integer.toHexString(0xff & b);
                if (hex.length() == 1) hexString.append('0');
                hexString.append(hex);
            }
            return hexString.toString();
        } catch (Exception e) {
            throw new RuntimeException("SHA-256 error", e);
        }
    }

    public void sign(PrivateKey privateKey, Map<String, UTXO> utxoPool) throws Exception {
        Signature ecdsa = Signature.getInstance("SHA256withECDSA");
        ecdsa.initSign(privateKey);
        ecdsa.update(id.getBytes());
        byte[] signature = ecdsa.sign();

        for (TransactionInput in : inputs) {
            // Sign the transaction hash with the corresponding key
            in.setSignature(signature);
        }
    }

    public boolean verify(Map<String, PublicKey> addressKeys, Map<String, UTXO> utxoPool) {
        try {
            for (TransactionInput in : inputs) {
                String key = in.getTxId() + ":" + in.getOutputIndex();
                UTXO sourceUTXO = utxoPool.get(key);
                if (sourceUTXO == null) return false;

                PublicKey pubKey = addressKeys.get(sourceUTXO.getOwnerAddress());
                if (pubKey == null) return false;

                Signature ecdsa = Signature.getInstance("SHA256withECDSA");
                ecdsa.initVerify(pubKey);
                ecdsa.update(id.getBytes());
                if (!ecdsa.verify(in.getSignature())) {
                    return false;
                }
            }
            return true;
        } catch (Exception e) {
            return false;
        }
    }
}

// Immutable Block-like structure holding transaction list
class Block {
    private final String hash;
    private final String previousHash;
    private final List<Transaction> transactions;
    private final long timestamp;

    public Block(List<Transaction> transactions, String previousHash) {
        this.transactions = Collections.unmodifiableList(transactions);
        this.previousHash = previousHash;
        this.timestamp = System.currentTimeMillis();
        this.hash = calculateHash();
    }

    public String getHash() { return hash; }
    public String getPreviousHash() { return previousHash; }
    public List<Transaction> getTransactions() { return transactions; }

    private String calculateHash() {
        try {
            MessageDigest digest = MessageDigest.getInstance("SHA-256");
            String data = previousHash + timestamp + transactions.stream()
                .map(Transaction::getId).collect(Collectors.joining());
            byte[] hashBytes = digest.digest(data.getBytes());
            StringBuilder hexString = new StringBuilder();
            for (byte b : hashBytes) {
                String hex = Integer.toHexString(0xff & b);
                if (hex.length() == 1) hexString.append('0');
                hexString.append(hex);
            }
            return hexString.toString();
        } catch (Exception e) {
            throw new RuntimeException(e);
        }
    }
}

// Global Ledger managing immutable blockchain database and thread-safe UTXO mapping
class BlockchainLedger {
    private final List<Block> chain = new CopyOnWriteArrayList<>();
    private final Map<String, UTXO> utxoPool = new ConcurrentHashMap<>();
    private final Map<String, PublicKey> addressKeys = new ConcurrentHashMap<>();
    private final ReentrantReadWriteLock lock = new ReentrantReadWriteLock();

    public BlockchainLedger() {
        // Create genesis block hash
        chain.add(new Block(new ArrayList<>(), "0"));
    }

    public void registerPublicKey(String address, PublicKey pubKey) {
        addressKeys.put(address, pubKey);
    }

    public void mintInitialUTXO(String address, double amount) {
        lock.writeLock().lock();
        try {
            String txId = "genesis-" + UUID.randomUUID().toString().substring(0, 8);
            UTXO utxo = new UTXO(txId, 0, amount, address);
            utxoPool.put(txId + ":0", utxo);
        } finally {
            lock.writeLock().unlock();
        }
    }

    public double getBalance(String address) {
        lock.readLock().lock();
        try {
            return utxoPool.values().stream()
                .filter(u -> u.getOwnerAddress().equals(address))
                .mapToDouble(UTXO::getAmount)
                .sum();
        } finally {
            lock.readLock().unlock();
        }
    }

    public List<UTXO> getUnspentOutputsForAddress(String address) {
        lock.readLock().lock();
        try {
            return utxoPool.values().stream()
                .filter(u -> u.getOwnerAddress().equals(address))
                .collect(Collectors.toList());
        } finally {
            lock.readLock().unlock();
        }
    }

    public boolean submitTransaction(Transaction tx) {
        lock.writeLock().lock();
        try {
            // Verify signature
            if (!tx.verify(addressKeys, utxoPool)) {
                System.out.println("[REJECTED] Transaction signature verification failed: " + tx.getId());
                return false;
            }

            // Verify inputs exist in active UTXO set (Double-Spend prevention)
            double inputSum = 0;
            for (TransactionInput in : tx.getInputs()) {
                String key = in.getTxId() + ":" + in.getOutputIndex();
                UTXO utxo = utxoPool.get(key);
                if (utxo == null) {
                    System.out.println("[REJECTED] Double-Spend or Invalid UTXO input: " + key);
                    return false;
                }
                inputSum += utxo.getAmount();
            }

            // Verify outputs amount + fee matches inputs sum
            double outputSum = tx.getOutputs().stream().mapToDouble(TransactionOutput::getAmount).sum();
            if (Math.abs(inputSum - (outputSum + tx.getFee())) > 1e-9) {
                System.out.println("[REJECTED] Balance mismatch. Input: " + inputSum + ", Output+Fee: " + (outputSum + tx.getFee()));
                return false;
            }

            // Atomically update UTXO pool
            for (TransactionInput in : tx.getInputs()) {
                utxoPool.remove(in.getTxId() + ":" + in.getOutputIndex());
            }
            for (int i = 0; i < tx.getOutputs().size(); i++) {
                TransactionOutput out = tx.getOutputs().get(i);
                UTXO newUTXO = new UTXO(tx.getId(), i, out.getAmount(), out.getRecipientAddress());
                utxoPool.put(tx.getId() + ":" + i, newUTXO);
            }

            // Append to chain
            String prevHash = chain.get(chain.size() - 1).getHash();
            chain.add(new Block(Collections.singletonList(tx), prevHash));
            System.out.println("[SUCCESS] Transaction added to ledger: " + tx.getId() + " | Block Depth: " + chain.size());
            return true;
        } finally {
            lock.writeLock().unlock();
        }
    }
}

// Client Wallet managing multi-address and handling ECDSA credentials
class Wallet {
    private final String name;
    private final Map<String, KeyPair> keys = new ConcurrentHashMap<>();
    private final BlockchainLedger ledger;

    public Wallet(String name, BlockchainLedger ledger) {
        this.name = name;
        this.ledger = ledger;
    }

    public String generateNewAddress() throws Exception {
        KeyPairGenerator keyGen = KeyPairGenerator.getInstance("EC");
        keyGen.initialize(256);
        KeyPair pair = keyGen.generateKeyPair();
        
        // Use simple hex hash of public key as readable address
        byte[] pubBytes = pair.getPublic().getEncoded();
        MessageDigest sha = MessageDigest.getInstance("SHA-256");
        byte[] hash = sha.digest(pubBytes);
        StringBuilder sb = new StringBuilder();
        for (int i = 0; i < 10; i++) { // Limit length for visibility
            sb.append(String.format("%02x", hash[i]));
        }
        String address = name.toLowerCase() + "-" + sb.toString();
        keys.put(address, pair);
        ledger.registerPublicKey(address, pair.getPublic());
        return address;
    }

    public double getBalance() {
        double balance = 0;
        for (String addr : keys.keySet()) {
            balance += ledger.getBalance(addr);
        }
        return balance;
    }

    public Transaction createTransaction(String toAddress, double amount, double fee) throws Exception {
        if (keys.isEmpty()) throw new IllegalStateException("Wallet has no addresses generated.");

        // Aggregate all UTXOs owned by this wallet
        List<UTXO> allUTXOs = new ArrayList<>();
        for (String addr : keys.keySet()) {
            allUTXOs.addAll(ledger.getUnspentOutputsForAddress(addr));
        }

        // Selection: First-Fit Strategy to reach amount + fee
        double target = amount + fee;
        double accumulated = 0;
        List<UTXO> selectedUTXOs = new ArrayList<>();
        for (UTXO utxo : allUTXOs) {
            selectedUTXOs.add(utxo);
            accumulated += utxo.getAmount();
            if (accumulated >= target) break;
        }

        if (accumulated < target) {
            throw new IllegalArgumentException(name + " has insufficient balance! Needed: " + target + ", Available: " + accumulated);
        }

        // Build Inputs
        List<TransactionInput> inputs = new ArrayList<>();
        for (UTXO utxo : selectedUTXOs) {
            inputs.add(new TransactionInput(utxo.getTxId(), utxo.getOutputIndex()));
        }

        // Build Outputs
        List<TransactionOutput> outputs = new ArrayList<>();
        outputs.add(new TransactionOutput(toAddress, amount));

        // Change output returning back to the first address of the sender wallet
        double change = accumulated - target;
        String changeAddress = keys.keySet().iterator().next();
        if (change > 0) {
            outputs.add(new TransactionOutput(changeAddress, change));
        }

        Transaction tx = new Transaction(inputs, outputs, fee);

        // Sign inputs with respective private keys
        for (int i = 0; i < selectedUTXOs.size(); i++) {
            UTXO sourceUTXO = selectedUTXOs.get(i);
            PrivateKey privKey = keys.get(sourceUTXO.getOwnerAddress()).getPrivate();
            tx.sign(privKey, null);
        }

        return tx;
    }
}

public class Main {
    public static void main(String[] args) throws Exception {
        System.out.println("=== INITIALIZING CRYPTO LEDGER AND WALLETS ===");
        BlockchainLedger ledger = new BlockchainLedger();

        Wallet alice = new Wallet("Alice", ledger);
        Wallet bob = new Wallet("Bob", ledger);
        Wallet charlie = new Wallet("Charlie", ledger);

        String aliceAddr1 = alice.generateNewAddress();
        String aliceAddr2 = alice.generateNewAddress();
        String bobAddr = bob.generateNewAddress();
        String charlieAddr = charlie.generateNewAddress();

        // Seed Alice with initial funds via genesis mint
        ledger.mintInitialUTXO(aliceAddr1, 10.0);
        ledger.mintInitialUTXO(aliceAddr2, 15.0);

        System.out.println("Initial Alice Balance: " + alice.getBalance() + " BTC");
        System.out.println("Initial Bob Balance: " + bob.getBalance() + " BTC");

        System.out.println("\\n=== EXECUTE VALID TRANSACTION ===");
        // Alice sends 18.0 BTC to Bob (fee 0.5)
        Transaction tx1 = alice.createTransaction(bobAddr, 18.0, 0.5);
        boolean success1 = ledger.submitTransaction(tx1);
        System.out.println("Alice Balance after Tx1: " + alice.getBalance() + " BTC");
        System.out.println("Bob Balance after Tx1: " + bob.getBalance() + " BTC");

        System.out.println("\\n=== PREVENT DOUBLE-SPEND ===");
        // Try to submit Alice's transaction AGAIN (double spend inputs)
        boolean successDouble = ledger.submitTransaction(tx1);
        System.out.println("Double spend attempt successful? " + successDouble);

        System.out.println("\\n=== CONCURRENT TRANSFERS SIMULATION ===");
        ExecutorService executor = Executors.newFixedThreadPool(3);
        
        // Bob tries to send to Charlie and Alice at the same time
        Runnable task1 = () -> {
            try {
                Transaction tx = bob.createTransaction(charlieAddr, 5.0, 0.2);
                ledger.submitTransaction(tx);
            } catch (Exception e) {
                System.out.println("Task 1 error: " + e.getMessage());
            }
        };

        Runnable task2 = () -> {
            try {
                Transaction tx = bob.createTransaction(aliceAddr1, 12.0, 0.2);
                ledger.submitTransaction(tx);
            } catch (Exception e) {
                System.out.println("Task 2 error: " + e.getMessage());
            }
        };

        executor.submit(task1);
        executor.submit(task2);

        executor.shutdown();
        executor.awaitTermination(3, TimeUnit.SECONDS);

        System.out.println("\\n=== FINAL LEDGER METRICS ===");
        System.out.println("Alice Final balance: " + alice.getBalance() + " BTC");
        System.out.println("Bob Final balance: " + bob.getBalance() + " BTC");
        System.out.println("Charlie Final balance: " + charlie.getBalance() + " BTC");
    }
}
`;

const typescriptCode = `// ─── TYPESCRIPT BLUEPRINT ───────────────────────────────────────────────────
import * as crypto from "crypto";

export class UTXO {
  constructor(
    public readonly txId: string,
    public readonly outputIndex: number,
    public readonly amount: number,
    public readonly ownerAddress: string
  ) {}

  public get key(): string {
    return \`\${this.txId}:\${this.outputIndex}\`;
  }
}

export class TransactionInput {
  public signature?: string;
  constructor(
    public readonly txId: string,
    public readonly outputIndex: number
  ) {}
}

export class TransactionOutput {
  constructor(
    public readonly recipientAddress: string,
    public readonly amount: number
  ) {}
}

export class Transaction {
  public readonly id: string;

  constructor(
    public readonly inputs: TransactionInput[],
    public readonly outputs: TransactionOutput[],
    public readonly fee: number
  ) {
    this.id = this.calculateHash();
  }

  private calculateHash(): string {
    const hash = crypto.createHash("sha256");
    const inputStr = this.inputs.map(i => i.txId + i.outputIndex).join("");
    const outputStr = this.outputs.map(o => o.recipientAddress + o.amount).join("");
    hash.update(inputStr + outputStr + this.fee);
    return hash.digest("hex");
  }

  public sign(privateKey: string): void {
    const sign = crypto.createSign("SHA256");
    sign.update(this.id);
    const signature = sign.sign(privateKey, "hex");
    for (const input of this.inputs) {
      input.signature = signature;
    }
  }

  public verify(addressKeys: Map<string, string>, utxoPool: Map<string, UTXO>): boolean {
    for (const input of this.inputs) {
      const key = \`\${input.txId}:\${input.outputIndex}\`;
      const sourceUTXO = utxoPool.get(key);
      if (!sourceUTXO) return false;

      const pubKey = addressKeys.get(sourceUTXO.ownerAddress);
      if (!pubKey || !input.signature) return false;

      const verify = crypto.createVerify("SHA256");
      verify.update(this.id);
      if (!verify.verify(pubKey, input.signature, "hex")) {
        return false;
      }
    }
    return true;
  }
}

export class Block {
  public readonly hash: string;
  public readonly timestamp: number;

  constructor(
    public readonly transactions: Transaction[],
    public readonly previousHash: string
  ) {
    this.timestamp = Date.now();
    this.hash = this.calculateHash();
  }

  private calculateHash(): string {
    const hash = crypto.createHash("sha256");
    const txData = this.transactions.map(tx => tx.id).join("");
    hash.update(this.previousHash + this.timestamp + txData);
    return hash.digest("hex");
  }
}

export class BlockchainLedger {
  private readonly chain: Block[] = [new Block([], "0")];
  private readonly utxoPool = new Map<string, UTXO>();
  private readonly addressKeys = new Map<string, string>();

  public registerPublicKey(address: string, publicKey: string): void {
    this.addressKeys.set(address, publicKey);
  }

  public mintInitialUTXO(address: string, amount: number): void {
    const txId = "genesis-" + crypto.randomBytes(4).toString("hex");
    const utxo = new UTXO(txId, 0, amount, address);
    this.utxoPool.set(utxo.key, utxo);
  }

  public getBalance(address: string): number {
    let balance = 0;
    for (const utxo of this.utxoPool.values()) {
      if (utxo.ownerAddress === address) {
        balance += utxo.amount;
      }
    }
    return balance;
  }

  public getUnspentOutputsForAddress(address: string): UTXO[] {
    const list: UTXO[] = [];
    for (const utxo of this.utxoPool.values()) {
      if (utxo.ownerAddress === address) {
        list.push(utxo);
      }
    }
    return list;
  }

  public getPool(): Map<string, UTXO> {
    return this.utxoPool;
  }

  public submitTransaction(tx: Transaction): boolean {
    // 1. Signature check
    if (!tx.verify(this.addressKeys, this.utxoPool)) {
      console.log(\`[REJECTED] Signature mismatch for transaction: \${tx.id}\`);
      return false;
    }

    // 2. Double-Spend check
    let inputSum = 0;
    for (const input of tx.inputs) {
      const key = \`\${input.txId}:\${input.outputIndex}\`;
      const utxo = this.utxoPool.get(key);
      if (!utxo) {
        console.log(\`[REJECTED] UTXO double-spend or invalid: \${key}\`);
        return false;
      }
      inputSum += utxo.amount;
    }

    // 3. Balance balance
    const outputSum = tx.outputs.reduce((sum, out) => sum + out.amount, 0);
    if (Math.abs(inputSum - (outputSum + tx.fee)) > 1e-9) {
      console.log(\`[REJECTED] Input balance \${inputSum} doesn't cover Output \${outputSum} + Fee \${tx.fee}\`);
      return false;
    }

    // 4. Atomically mutate UTXO pool
    for (const input of tx.inputs) {
      const key = \`\${input.txId}:\${input.outputIndex}\`;
      this.utxoPool.delete(key);
    }
    for (let i = 0; i < tx.outputs.length; i++) {
      const out = tx.outputs[i];
      const newUTXO = new UTXO(tx.id, i, out.amount, out.recipientAddress);
      this.utxoPool.set(newUTXO.key, newUTXO);
    }

    // Add Block
    const prevHash = this.chain[this.chain.length - 1].hash;
    this.chain.push(new Block([tx], prevHash));
    console.log(\`[SUCCESS] Transaction committed: \${tx.id.substring(0, 10)} | Depth: \${this.chain.length}\`);
    return true;
  }
}

export class Wallet {
  private readonly keys = new Map<string, { publicKey: string; privateKey: string }>();

  constructor(
    public readonly name: string,
    private readonly ledger: BlockchainLedger
  ) {}

  public generateNewAddress(): string {
    const { publicKey, privateKey } = crypto.generateKeyPairSync("ec", {
      namedCurve: "secp256k1",
      publicKeyEncoding: { type: "spki", format: "pem" },
      privateKeyEncoding: { type: "pkcs8", format: "pem" }
    });

    // Make neat hex address
    const hash = crypto.createHash("sha256").update(publicKey).digest("hex").substring(0, 12);
    const address = \`\${this.name.toLowerCase()}-\${hash}\`;
    this.keys.set(address, { publicKey, privateKey });
    this.ledger.registerPublicKey(address, publicKey);
    return address;
  }

  public getBalance(): number {
    let balance = 0;
    for (const addr of this.keys.keys()) {
      balance += this.ledger.getBalance(addr);
    }
    return balance;
  }

  public createTransaction(toAddress: string, amount: number, fee: number): Transaction {
    if (this.keys.size === 0) throw new Error("No addresses generated.");

    const allUTXOs: UTXO[] = [];
    for (const addr of this.keys.keys()) {
      allUTXOs.push(...this.ledger.getUnspentOutputsForAddress(addr));
    }

    const target = amount + fee;
    let accumulated = 0;
    const selectedUTXOs: UTXO[] = [];

    for (const utxo of allUTXOs) {
      selectedUTXOs.push(utxo);
      accumulated += utxo.amount;
      if (accumulated >= target) break;
    }

    if (accumulated < target) {
      throw new Error(\`Insufficient funds. Required: \${target}, Available: \${accumulated}\`);
    }

    const inputs = selectedUTXOs.map(utxo => new TransactionInput(utxo.txId, utxo.outputIndex));
    const outputs = [new TransactionOutput(toAddress, amount)];
    
    const change = accumulated - target;
    const changeAddress = this.keys.keys().next().value!;
    if (change > 0) {
      outputs.push(new TransactionOutput(changeAddress, change));
    }

    const tx = new Transaction(inputs, outputs, fee);

    // Sign each input
    for (let i = 0; i < selectedUTXOs.length; i++) {
      const sourceUTXO = selectedUTXOs[i];
      const privKey = this.keys.get(sourceUTXO.ownerAddress)!.privateKey;
      tx.sign(privKey);
    }

    return tx;
  }
}

// --- Dynamic Simulation Driver ---
function runSimulation() {
  console.log("=== CRYPTO LEDGER RUNNING ===");
  const ledger = new BlockchainLedger();

  const alice = new Wallet("Alice", ledger);
  const bob = new Wallet("Bob", ledger);

  const aliceAddr = alice.generateNewAddress();
  const bobAddr = bob.generateNewAddress();

  ledger.mintInitialUTXO(aliceAddr, 50.0);
  console.log(\`Alice Balance: \${alice.getBalance()} BTC\`);
  console.log(\`Bob Balance: \${bob.getBalance()} BTC\`);

  console.log("\\n--- Executing Payment ---");
  const tx1 = alice.createTransaction(bobAddr, 30.0, 1.0);
  ledger.submitTransaction(tx1);

  console.log(\`Alice Balance: \${alice.getBalance()} BTC\`);
  console.log(\`Bob Balance: \${bob.getBalance()} BTC\`);

  console.log("\\n--- Attempting Double Spend (Re-Submitting Tx1) ---");
  const result = ledger.submitTransaction(tx1);
  console.log(\`Double Spend Status: \${result ? "SUCCESS" : "REJECTED"}\`);
}

runSimulation();
`;

const pythonCode = `# ─── PYTHON BLUEPRINT ─────────────────────────────────────────────────────────
import hashlib
import time
import uuid
from typing import List, Dict, Set
from threading import RLock

class UTXO:
    def __init__(self, tx_id: str, output_index: int, amount: float, owner_address: str):
        self.tx_id = tx_id
        self.output_index = output_index
        self.amount = amount
        self.owner_address = owner_address

    @property
    def key(self) -> str:
        return f"{self.tx_id}:{self.output_index}"

    def __repr__(self):
        return f"UTXO({self.key[:10]}, {self.amount} BTC -> {self.owner_address})"

class TransactionInput:
    def __init__(self, tx_id: str, output_index: int):
        self.tx_id = tx_id
        self.output_index = output_index
        self.signature = None

class TransactionOutput:
    def __init__(self, recipient_address: str, amount: float):
        self.recipient_address = recipient_address
        self.amount = amount

class Transaction:
    def __init__(self, inputs: List[TransactionInput], outputs: List[TransactionOutput], fee: float):
        self.inputs = inputs
        self.outputs = outputs
        self.fee = fee
        self.id = self.calculate_hash()

    def calculate_hash(self) -> str:
        sha = hashlib.sha256()
        inputs_str = "".join([i.tx_id + str(i.output_index) for i in self.inputs])
        outputs_str = "".join([o.recipient_address + str(o.amount) for o in self.outputs])
        sha.update((inputs_str + outputs_str + str(self.fee)).encode())
        return sha.hexdigest()

    def sign(self, private_key: str):
        # Deterministic simulation of cryptographic signatures without external dependency issues
        data_to_sign = self.id + private_key
        signature = hashlib.sha256(data_to_sign.encode()).hexdigest()
        for input_item in self.inputs:
            input_item.signature = signature

    def verify(self, address_keys: Dict[str, str], utxo_pool: Dict[str, UTXO]) -> bool:
        for input_item in self.inputs:
            key = f"{input_item.tx_id}:{input_item.output_index}"
            source_utxo = utxo_pool.get(key)
            if not source_utxo:
                return False

            pub_key = address_keys.get(source_utxo.owner_address)
            if not pub_key or not input_item.signature:
                return False

            # Verify mock deterministic signatures
            expected_signature = hashlib.sha256((self.id + pub_key.replace("pub-", "priv-")).encode()).hexdigest()
            if input_item.signature != expected_signature:
                return False
        return True

class Block:
    def __init__(self, transactions: List[Transaction], previous_hash: str):
        self.transactions = transactions
        self.previous_hash = previous_hash
        self.timestamp = time.time()
        self.hash = self.calculate_hash()

    def calculate_hash(self) -> str:
        sha = hashlib.sha256()
        tx_data = "".join([tx.id for tx in self.transactions])
        sha.update((self.previous_hash + str(self.timestamp) + tx_data).encode())
        return sha.hexdigest()

class BlockchainLedger:
    def __init__(self):
        self.chain = [Block([], "0")]
        self.utxo_pool: Dict[str, UTXO] = {}
        self.address_keys: Dict[str, str] = {}
        self.lock = RLock()

    def register_public_key(self, address: str, public_key: str):
        self.address_keys[address] = public_key

    def mint_initial_utxo(self, address: str, amount: float):
        with self.lock:
            tx_id = f"genesis-{uuid.uuid4().hex[:8]}"
            utxo = UTXO(tx_id, 0, amount, address)
            self.utxo_pool[utxo.key] = utxo

    def get_balance(self, address: str) -> float:
        with self.lock:
            return sum(u.amount for u in self.utxo_pool.values() if u.owner_address == address)

    def get_unspent_outputs(self, address: str) -> List[UTXO]:
        with self.lock:
            return [u for u in self.utxo_pool.values() if u.owner_address == address]

    def submit_transaction(self, tx: Transaction) -> bool:
        with self.lock:
            # 1. Signature Verify
            if not tx.verify(self.address_keys, self.utxo_pool):
                print(f"[REJECTED] Transaction signature mismatch: {tx.id[:10]}")
                return False

            # 2. Check Double-Spend & Spend existence
            input_sum = 0.0
            for in_item in tx.inputs:
                key = f"{in_item.tx_id}:{in_item.output_index}"
                utxo = self.utxo_pool.get(key)
                if not utxo:
                    print(f"[REJECTED] UTXO double-spent or non-existent: {key}")
                    return False
                input_sum += utxo.amount

            # 3. Check Balance
            output_sum = sum(out.amount for out in tx.outputs)
            if abs(input_sum - (output_sum + tx.fee)) > 1e-9:
                print(f"[REJECTED] Inputs ({input_sum}) must cover Outputs ({output_sum}) + Fee ({tx.fee})")
                return False

            # 4. Atomic Updates
            for in_item in tx.inputs:
                key = f"{in_item.tx_id}:{in_item.output_index}"
                del self.utxo_pool[key]

            for index, out in enumerate(tx.outputs):
                new_utxo = UTXO(tx.id, index, out.amount, out.recipient_address)
                self.utxo_pool[new_utxo.key] = new_utxo

            # Link to chain
            prev_hash = self.chain[-1].hash
            self.chain.append(Block([tx], prev_hash))
            print(f"[SUCCESS] Block mined. Tx {tx.id[:10]} appended. Depth: {len(self.chain)}")
            return True

class Wallet:
    def __init__(self, name: str, ledger: BlockchainLedger):
        self.name = name
        self.ledger = ledger
        self.keys = {} # address -> (pub_key, priv_key)

    def generate_new_address(self) -> str:
        # Create unique seed for deterministic mock keypairs
        uid = uuid.uuid4().hex[:8]
        priv_key = f"priv-{self.name.lower()}-{uid}"
        pub_key = f"pub-{self.name.lower()}-{uid}"
        address = f"addr-{self.name.lower()}-{uid}"
        
        self.keys[address] = (pub_key, priv_key)
        self.ledger.register_public_key(address, pub_key)
        return address

    def get_balance(self) -> float:
        return sum(self.ledger.get_balance(addr) for addr in self.keys)

    def create_transaction(self, to_address: str, amount: float, fee: float) -> Transaction:
        if not self.keys:
            raise ValueError("Wallet has no registered addresses.")

        all_utxos: List[UTXO] = []
        for addr in self.keys:
            all_utxos.extend(self.ledger.get_unspent_outputs(addr))

        target = amount + fee
        accumulated = 0.0
        selected_utxos: List[UTXO] = []

        for utxo in all_utxos:
            selected_utxos.append(utxo)
            accumulated += utxo.amount
            if accumulated >= target:
                break

        if accumulated < target:
            raise ValueError(f"Insufficient funds: Have {accumulated} BTC, required {target} BTC")

        inputs = [TransactionInput(u.tx_id, u.output_index) for u in selected_utxos]
        outputs = [TransactionOutput(to_address, amount)]

        change = accumulated - target
        change_address = list(self.keys.keys())[0]
        if change > 0:
            outputs.append(TransactionOutput(change_address, change))

        tx = Transaction(inputs, outputs, fee)

        # Sign with private keys corresponding to UTXO addresses
        for index, utxo in enumerate(selected_utxos):
            _, priv_key = self.keys[utxo.owner_address]
            tx.sign(priv_key)

        return tx

# Simulation Runner
if __name__ == "__main__":
    ledger = BlockchainLedger()
    alice = Wallet("Alice", ledger)
    bob = Wallet("Bob", ledger)

    alice_addr = alice.generate_new_address()
    bob_addr = bob.generate_new_address()

    ledger.mint_initial_utxo(alice_addr, 100.0)
    print(f"Alice balance: {alice.get_balance()} BTC")
    print(f"Bob balance: {bob.get_balance()} BTC")

    print("\\n--- Sending 40 BTC from Alice to Bob ---")
    tx1 = alice.create_transaction(bob_addr, 40.0, 2.0)
    ledger.submit_transaction(tx1)

    print(f"Alice balance: {alice.get_balance()} BTC")
    print(f"Bob balance: {bob.get_balance()} BTC")

    print("\\n--- Simulating double-spend attempt ---")
    double_spend_status = ledger.submit_transaction(tx1)
    print(f"Double-spend accepted? {double_spend_status}")
`;

export const content: ProblemContent = {
  slug: "44-crypto-wallet",
  quickCard: {
    kind: "lld",
    entities: [
      "Wallet",
      "BlockchainLedger",
      "Transaction",
      "TransactionInput",
      "TransactionOutput",
      "UTXO",
      "Block",
    ],
    patterns: [
      { pattern: "Strategy", where: "Signature scheme (ECDSA or Ed25519) and coin selection sit behind swappable algorithms, so `Wallet` and `Transaction` stay unchanged." },
      { pattern: "Single Responsibility", where: "`Wallet` owns keys and coin selection, `Transaction` hashes and signs, `BlockchainLedger` verifies and mutates the UTXO pool." },
    ],
    keyIdea: "A balance is never stored. It is the sum of unspent `UTXO` entries an address owns, and a spend consumes whole outputs and returns change to the sender. The signature covers the transaction hash, so any edit breaks it.",
    hazard: "Double-spend. Under one write lock `submitTransaction()` verifies signatures, checks every input is still in `utxoPool` and inputs equal outputs plus fee, then removes spent UTXOs and adds new ones. A replay finds its inputs gone.",
    extensions: [
      "Add largest-first or minimal-change coin selection as a second strategy to cut input count and fees.",
      "Multi-signature outputs: `verify()` checks a threshold of signatures per input against several registered public keys.",
      "Replace `double` amounts with integer smallest units so the balance check needs no rounding tolerance.",
    ],
  },
  title: "Crypto Wallet",
  order: 44,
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
              <li><strong>Local KeyPair Generation</strong>: Create secure cryptographic key pairs (ECDSA/Ed25519) on-device to enable non-custodial ownership.</li>
              <li><strong>UTXO Balance Derivation</strong>: Calculate wallet balances dynamically by scanning active sets of Unspent Transaction Outputs (UTXOs).</li>
              <li><strong>Local Transaction Signing</strong>: Sign transaction structures with user private keys; verify signatures via derived public keys.</li>
              <li><strong>Double-Spend Guards</strong>: Prevent double-spending by validating UTXO references against the active UTXO set inside the global ledger.</li>
              <li><strong>Change Address Mechanics</strong>: Dynamically calculate changes and route them back to a change address owned by the sender.</li>
            </ul>
          </section>
          <section>
            <h3>Explicit Boundaries (Out-of-Scope)</h3>
            <ul>
              <li><strong>No Real-World P2P Blockchain Consensus Nodes</strong>: Bypasses live peer-to-peer block mining, mempool gossip propagation, or Proof-of-Work solvers.</li>
              <li><strong>No Fiat Banking Integration</strong>: Bypasses direct wire transfers, credit card processors, or fiat-to-crypto exchanges.</li>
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
          <p>A wallet owns key pairs and builds transactions; the ledger keeps the chain of blocks, the live UTXO pool, and registered public keys behind a read-write lock. Each transaction consumes inputs that reference prior UTXOs and creates new outputs. Field and method names mirror the code blueprint.</p>
          <AsciiDiagram diagram={`
Crypto Wallet  ·  UML Class Diagram
==============================================================================================================

  ┌───────────────────────────────────────────────────────────────────────┐        ┌────────────────────────────────────────────────────────┐
  │                                Wallet                                 │        │                    BlockchainLedger                    │
  ├───────────────────────────────────────────────────────────────────────┤        ├────────────────────────────────────────────────────────┤
  │ - name: String                                                        │        │ - chain: List<Block>                                   │
  │ - keys: Map<String, KeyPair>                                          │ holds  │ - utxoPool: Map<String, UTXO>                          │
  │ - ledger: BlockchainLedger                                            │───────▶│ - addressKeys: Map<String, PublicKey>                  │
  ├───────────────────────────────────────────────────────────────────────┤        │ - lock: ReentrantReadWriteLock                         │
  │ + generateNewAddress(): String                                        │        ├────────────────────────────────────────────────────────┤
  │ + getBalance(): double                                                │        │ + submitTransaction(tx): boolean  «AHA atomic verify»  │
  │ + createTransaction(to, amt, fee): Transaction  «coin select + sign»  │        │ + getBalance(addr): double                             │
  └───────────────────────────────────┬───────────────────────────────────┘        └──┬─────────────────────────┬───────────────────────────┘
                                      │                                               │                         │
                                      │ builds                                        │ chain                   │ maintains
                                      ▼                                               ▼                         ▼
  ┌─────────────────────────────────────┐          ┌────────────────────────────────────┐      ┌─────────────────────────┐
  │             Transaction             │          │               Block                │      │          UTXO           │
  ├─────────────────────────────────────┤          ├────────────────────────────────────┤      ├─────────────────────────┤
  │ - id: String  «SHA-256 hash»        │  holds   │ - hash, previousHash: String       │      │ - txId: String          │
  │ - inputs: List<TransactionInput>    │◀─────────│ - transactions: List<Transaction>  │      │ - outputIndex: int      │
  │ - outputs: List<TransactionOutput>  │          │ - timestamp: long                  │      │ - amount: double        │
  │ - fee: double                       │          └────────────────────────────────────┘      │ - ownerAddress: String  │
  ├─────────────────────────────────────┤                                                      └─────────────────────────┘
  │ + sign(privKey)                     │
  │ + verify(keys, pool): boolean       │
  └───────────┬───────────────────┬─────┘
              │                   │
              │ consumes          │ creates
              ▼                   ▼
  ┌──────────────────────┐    ┌─────────────────────────────┐
  │   TransactionInput   │    │      TransactionOutput      │
  ├──────────────────────┤    ├─────────────────────────────┤
  │ - txId: String       │    │ - recipientAddress: String  │
  │ - outputIndex: int   │    │ - amount: double            │
  │ - signature: byte[]  │    └─────────────────────────────┘
  └──────────────────────┘

  AHA: submitTransaction verifies signatures, checks every input is STILL in the UTXO pool,
  then atomically removes spent UTXOs + adds new ones under one lock -> re-submitting = double-spend rejected.
  Balance = SUM of UTXOs you own; spends consume whole outputs and return 'change' to yourself.

  Legend:   ◆── owns    ──▶ builds/maintains/consumes/creates
`} />
          <ul>
            <li><strong>UTXO accounting</strong>: Balance is not a stored number; it is the sum of <code>UTXO</code> entries an address owns, so every spend consumes whole outputs and mints change.</li>
            <li><strong>Immutable transactions</strong>: <code>Transaction</code> derives its id from a hash of its inputs and outputs, so any tampering changes the id and breaks signatures.</li>
            <li><strong>Atomic ledger</strong>: <code>BlockchainLedger</code> verifies, removes spent UTXOs, and appends a block under one lock, making double-spends impossible.</li>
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
            <li><strong>Single Responsibility Principle (SRP)</strong>:
              Isolating key derivation from transaction assembly (UTXO selection) and signature verification processes ensures a robust, testable structure.
            </li>
            <li><strong>Open-Closed Principle (OCP)</strong>:
              Encapsulating signature verification under clear cryptographic verification algorithms allows the system to easily support multiple signature schemes (ECDSA, Ed25519) without modifying core transaction models.
            </li>
          </ul>
        </div>
      ),
    },
    {
      type: "algorithm",
      title: "Algorithm: Coin Selection, Signing & Double-Spend Prevention",
      icon: "∑",
      content: (
        <div className="stack-md">
          <p>A crypto wallet never edits a balance. It spends whole unspent outputs and proves ownership with a signature, while the ledger guarantees the same coin can never be spent twice.</p>
          <h3>Coin Selection Builds A Transaction From Whole Coins</h3>
          <p>To send an amount plus a fee, the wallet gathers its UTXOs and accumulates them until their sum covers the target. Because UTXOs are indivisible, the selected total almost always overshoots, so the wallet adds a second output, the change, sending the remainder back to an address it controls. Inputs minus outputs must equal the fee exactly.</p>
          <h3>Signing Proves Ownership Without Revealing The Key</h3>
          <p>Each transaction is hashed into a deterministic id, then signed with the private key of every input&rsquo;s owning address. Validators verify those signatures against the registered public keys. The aha moment is that the signature covers the transaction hash, so changing even one output invalidates every signature, making transactions tamper-evident by construction.</p>
          <h3>Double-Spend Prevention Is An Atomic Pool Mutation</h3>
          <p>The real correctness guarantee lives in the ledger. Under a single write lock it verifies signatures, confirms every referenced UTXO is still in the pool, checks the value balance, then atomically removes the spent UTXOs and inserts the new ones before appending a block. If the same transaction is submitted twice, its inputs are already gone from the pool on the second attempt, so it is rejected.</p>
          <ol>
            <li>Select UTXOs until their sum covers amount plus fee.</li>
            <li>Create recipient and change outputs, then hash and sign the transaction.</li>
            <li>Under the write lock, verify signatures, inputs, and value balance.</li>
            <li>Atomically remove spent UTXOs, add new ones, and append the block.</li>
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
          <h3>Transaction Building & Broadcast Sequence</h3>
          <ol>
            <li>Wallet initiates a payment: <code>transferFunds(toAddress, amount)</code>.</li>
            <li>Scan the active <code>UTXOSet</code> to collect unspent outputs owned by the sender until their sum satisfies the target transfer amount.</li>
            <li>Create transaction outputs:
              <ol type="a">
                <li>Create an output for the recipient with the target transfer amount.</li>
                <li>Create a 'change' output returning any excess balance back to the sender's address.</li>
              </ol>
            </li>
            <li>Generate unique transaction hash and sign it locally using the sender's private key.</li>
            <li>Verify signature integrity and broadcast to target validators.</li>
            <li>Upon confirmation, atomically remove consumed UTXOs from the active set and register the newly created outputs.</li>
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
            When multiple threads construct or broadcast transactions simultaneously using shared wallets:
          </p>
          <ul>
            <li><strong>Thread-Safe UTXO Isolation</strong>: Use a read-write lock (<code>ReentrantReadWriteLock</code>) on the ledger to ensure atomic verification and transaction validation, preventing race conditions from double-spend transactions.</li>
            <li><strong>Stateless Sign Workflows</strong>: Make signature generation entirely stateless to allow safe parallel execution across thread pools.</li>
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
          <p>Clean reference designs demonstrating UTXO-based balance calculations in Java, TypeScript, and Python.</p>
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
          <p>A crypto wallet is a concurrent ledger with an append-only transaction log and atomic balance mutations, so it connects to other ledger and transactional designs.</p>
          <h3>Related Machine Coding Problems</h3>
          <ul>
            <li><Link prefetch={false} href="/machine-coding/problems/29-stock-brokerage" className="content-internal-link">Stock Brokerage System</Link> shares atomic matching and order-ledger guarantees.</li>
            <li><Link prefetch={false} href="/machine-coding/problems/05-splitwise" className="content-internal-link">Splitwise</Link> shares balance derivation from an immutable transaction history.</li>
            <li><Link prefetch={false} href="/machine-coding/problems/39-in-memory-db-sql" className="content-internal-link">In-Memory Database with SQL</Link> shares transactional, snapshot-style state updates.</li>
          </ul>
          <h3>Design Patterns Used Here</h3>
          <ul>
            <li><Link prefetch={false} href="/machine-coding/design-patterns/strategy" className="content-internal-link">Strategy</Link> swaps coin-selection and signature schemes.</li>
            <li><Link prefetch={false} href="/machine-coding/design-patterns/singleresponsibility" className="content-internal-link">Single Responsibility</Link> separates key management, transaction assembly, and ledger validation.</li>
          </ul>
        </div>
      ),
    },
  ],
};
