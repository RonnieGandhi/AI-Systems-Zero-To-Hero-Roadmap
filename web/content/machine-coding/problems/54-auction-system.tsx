import type { ProblemContent } from "@/content/content-types";
import { CodeTabs } from "@/content/components";
import React from "react";
import { AsciiDiagram } from "@/components/ascii-diagram";
import Link from "@/components/link";

export const title = "Auction System";
export const summary = "Design an auction platform handling high-frequency bidding for limited-time auctions, with reserve prices, proxy bidding, last-minute extension, and concurrent bid safety.";
export const category = "Commerce";
export const difficulty = 4;
export const keyFocus = "Observer, High-freq Bidding";

const javaCode = `// ─── JAVA BLUEPRINT ──────────────────────────────────────────────────────────
import java.util.*;
import java.util.concurrent.*;
import java.util.concurrent.locks.ReentrantLock;

class Bid {
    private final String bidder;
    private final double amount;
    private final long timestamp;

    public Bid(String bidder, double amount, long timestamp) {
        this.bidder = bidder;
        this.amount = amount;
        this.timestamp = timestamp;
    }

    public String getBidder() { return bidder; }
    public double getAmount() { return amount; }
    public long getTimestamp() { return timestamp; }

    @Override
    public String toString() {
        return String.format("Bid{bidder='%s', amount=%.2f, time=%d}", bidder, amount, timestamp);
    }
}

class ProxyBid {
    private final String bidder;
    private final double maxAmount;

    public ProxyBid(String bidder, double maxAmount) {
        this.bidder = bidder;
        this.maxAmount = maxAmount;
    }

    public String getBidder() { return bidder; }
    public double getMaxAmount() { return maxAmount; }
}

interface BidObserver {
    void onBidAccepted(String auctionId, Bid bid);
    void onAuctionClosed(String auctionId, Bid winningBid, boolean reserveMet);
}

class Auction {
    private final String id;
    private final String itemName;
    private final double reservePrice;
    private final double startPrice;
    private final long antiSnipingWindowMillis;
    private final double bidIncrement;
    private final ReentrantLock lock = new ReentrantLock();
    
    private volatile long endTime;
    private Bid currentHighestBid;
    private ProxyBid activeProxyBid;
    private volatile boolean isClosed;

    public Auction(String id, String itemName, double reservePrice, double startPrice, long startTime, long endTime, long antiSnipingWindowMillis, double bidIncrement) {
        this.id = id;
        this.itemName = itemName;
        this.reservePrice = reservePrice;
        this.startPrice = startPrice;
        this.endTime = endTime;
        this.antiSnipingWindowMillis = antiSnipingWindowMillis;
        this.bidIncrement = bidIncrement;
        this.currentHighestBid = new Bid("System", startPrice, startTime);
        this.activeProxyBid = null;
        this.isClosed = false;
    }

    public String getId() { return id; }
    public String getItemName() { return itemName; }
    public double getReservePrice() { return reservePrice; }
    public double getStartPrice() { return startPrice; }
    public long getEndTime() { return endTime; }
    public void extendEndTime(long newEndTime) { this.endTime = newEndTime; }
    public long getAntiSnipingWindowMillis() { return antiSnipingWindowMillis; }
    public double getBidIncrement() { return bidIncrement; }
    public Bid getCurrentHighestBid() { return currentHighestBid; }
    public void setCurrentHighestBid(Bid bid) { this.currentHighestBid = bid; }
    public ProxyBid getActiveProxyBid() { return activeProxyBid; }
    public void setActiveProxyBid(ProxyBid proxyBid) { this.activeProxyBid = proxyBid; }
    public boolean isClosed() { return isClosed; }
    public void setClosed(boolean closed) { this.isClosed = closed; }
    public ReentrantLock getLock() { return lock; }
}

class BidProcessor {
    private final List<BidObserver> observers = new CopyOnWriteArrayList<>();
    private final Map<String, Auction> auctions = new ConcurrentHashMap<>();

    public void registerObserver(BidObserver observer) {
        observers.add(observer);
    }

    public void addAuction(Auction auction) {
        auctions.put(auction.getId(), auction);
    }

    public void processBid(String auctionId, String bidder, double amount) throws Exception {
        Auction auction = auctions.get(auctionId);
        if (auction == null) {
            throw new IllegalArgumentException("Auction not found");
        }

        auction.getLock().lock();
        try {
            long now = System.currentTimeMillis();
            if (auction.isClosed() || now > auction.getEndTime()) {
                throw new IllegalStateException("Auction is closed or ended");
            }

            Bid currentHighest = auction.getCurrentHighestBid();
            double minRequired = currentHighest.getAmount() + auction.getBidIncrement();
            if (amount < minRequired) {
                throw new IllegalArgumentException("Bid amount " + amount + " is lower than minimum required " + minRequired);
            }

            ProxyBid activeProxy = auction.getActiveProxyBid();
            if (activeProxy != null && !activeProxy.getBidder().equals(bidder)) {
                if (amount <= activeProxy.getMaxAmount()) {
                    // Proxy outbids newcomer
                    double autoAmount = Math.min(activeProxy.getMaxAmount(), amount + auction.getBidIncrement());
                    Bid autoBid = new Bid(activeProxy.getBidder(), autoAmount, now);
                    auction.setCurrentHighestBid(autoBid);
                    applyAntiSniping(auction, now);
                    notifyBidAccepted(auctionId, autoBid);
                } else {
                    // Newcomer outbids proxy and pays only the proxy max plus one increment, not the full bid
                    double price = Math.min(amount, activeProxy.getMaxAmount() + auction.getBidIncrement());
                    Bid newBid = new Bid(bidder, price, now);
                    auction.setCurrentHighestBid(newBid);
                    auction.setActiveProxyBid(null); // Proxy beaten
                    applyAntiSniping(auction, now);
                    notifyBidAccepted(auctionId, newBid);
                }
            } else {
                Bid newBid = new Bid(bidder, amount, now);
                auction.setCurrentHighestBid(newBid);
                applyAntiSniping(auction, now);
                notifyBidAccepted(auctionId, newBid);
            }
        } finally {
            auction.getLock().unlock();
        }
    }

    public void registerProxyBid(String auctionId, String bidder, double maxAmount) {
        Auction auction = auctions.get(auctionId);
        if (auction == null) {
            throw new IllegalArgumentException("Auction not found");
        }

        auction.getLock().lock();
        try {
            long now = System.currentTimeMillis();
            if (auction.isClosed() || now > auction.getEndTime()) {
                throw new IllegalStateException("Auction is closed or ended");
            }

            Bid currentHighest = auction.getCurrentHighestBid();
            if (maxAmount <= currentHighest.getAmount()) {
                throw new IllegalArgumentException("Proxy max must be higher than current highest bid");
            }

            ProxyBid newProxy = new ProxyBid(bidder, maxAmount);
            ProxyBid activeProxy = auction.getActiveProxyBid();

            if (activeProxy == null) {
                auction.setActiveProxyBid(newProxy);
                if (!currentHighest.getBidder().equals(bidder)) {
                    double autoAmount = Math.min(maxAmount, currentHighest.getAmount() + auction.getBidIncrement());
                    Bid autoBid = new Bid(bidder, autoAmount, now);
                    auction.setCurrentHighestBid(autoBid);
                    notifyBidAccepted(auctionId, autoBid);
                }
            } else {
                if (bidder.equals(activeProxy.getBidder())) {
                    // Update own proxy max
                    auction.setActiveProxyBid(newProxy);
                } else {
                    // Competing proxies
                    if (maxAmount > activeProxy.getMaxAmount()) {
                        double autoAmount = Math.min(maxAmount, activeProxy.getMaxAmount() + auction.getBidIncrement());
                        Bid autoBid = new Bid(bidder, autoAmount, now);
                        auction.setCurrentHighestBid(autoBid);
                        auction.setActiveProxyBid(newProxy);
                        notifyBidAccepted(auctionId, autoBid);
                    } else {
                        double autoAmount = Math.min(activeProxy.getMaxAmount(), maxAmount + auction.getBidIncrement());
                        Bid autoBid = new Bid(activeProxy.getBidder(), autoAmount, now);
                        auction.setCurrentHighestBid(autoBid);
                        notifyBidAccepted(auctionId, autoBid);
                    }
                }
            }
        } finally {
            auction.getLock().unlock();
        }
    }

    private void applyAntiSniping(Auction auction, long now) {
        long timeLeft = auction.getEndTime() - now;
        if (timeLeft < auction.getAntiSnipingWindowMillis()) {
            long newEndTime = now + auction.getAntiSnipingWindowMillis();
            auction.extendEndTime(newEndTime);
            System.out.println("[AntiSniping] Extended auction " + auction.getId() + " by " + auction.getAntiSnipingWindowMillis() + "ms. New EndTime: " + newEndTime);
        }
    }

    private void notifyBidAccepted(String auctionId, Bid bid) {
        for (BidObserver obs : observers) {
            obs.onBidAccepted(auctionId, bid);
        }
    }

    public void closeAuction(String auctionId) {
        Auction auction = auctions.get(auctionId);
        if (auction == null) return;

        auction.getLock().lock();
        try {
            if (auction.isClosed()) return;
            auction.setClosed(true);

            Bid winningBid = auction.getCurrentHighestBid();
            boolean reserveMet = winningBid.getAmount() >= auction.getReservePrice();

            for (BidObserver obs : observers) {
                obs.onAuctionClosed(auctionId, winningBid, reserveMet);
            }
        } finally {
            auction.getLock().unlock();
        }
    }
}

public class Main {
    public static void main(String[] args) throws Exception {
        System.out.println("=== STARTING AUCTION SYSTEM SIMULATION ===");
        BidProcessor processor = new BidProcessor();

        // Register logger observer
        processor.registerObserver(new BidObserver() {
            @Override
            public void onBidAccepted(String auctionId, Bid bid) {
                System.out.println("[OBSERVER] Bid accepted on " + auctionId + ": " + bid);
            }

            @Override
            public void onAuctionClosed(String auctionId, Bid winningBid, boolean reserveMet) {
                System.out.println("[OBSERVER] Auction " + auctionId + " CLOSED. Winner: " + winningBid + " | Reserve Met: " + reserveMet);
            }
        });

        long start = System.currentTimeMillis();
        long end = start + 2000; // 2 seconds auction duration
        Auction macbook = new Auction("auc-101", "Macbook Pro M4", 1500.0, 1000.0, start, end, 500L, 50.0);
        processor.addAuction(macbook);

        // 1. Worker-thread bidding (each task is awaited so the printed order is deterministic)
        System.out.println("\\n--- Simulating High Frequency Bids ---");
        ExecutorService executor = Executors.newFixedThreadPool(3);

        executor.submit(() -> {
            try {
                processor.processBid("auc-101", "Alice", 1100.0);
            } catch (Exception e) {
                System.out.println("Alice error: " + e.getMessage());
            }
        }).get();

        executor.submit(() -> {
            try {
                processor.processBid("auc-101", "Bob", 1200.0);
            } catch (Exception e) {
                System.out.println("Bob error: " + e.getMessage());
            }
        }).get();

        executor.submit(() -> {
            try {
                // Register a high proxy bid for Charlie
                processor.registerProxyBid("auc-101", "Charlie", 1800.0);
            } catch (Exception e) {
                System.out.println("Charlie error: " + e.getMessage());
            }
        }).get();

        executor.shutdown();
        executor.awaitTermination(1, TimeUnit.SECONDS);

        // 2. Submit normal bid to trigger proxy response
        System.out.println("\\n--- Alice outbidding up to Charlie's proxy ---");
        try {
            processor.processBid("auc-101", "Alice", 1400.0);
        } catch (Exception e) {
            System.out.println("Alice normal bid error: " + e.getMessage());
        }

        // 3. Last second bid to test anti-sniping extension
        System.out.println("\\n--- Dynamic Sniping Trigger ---");
        System.out.println("Current end time: " + macbook.getEndTime());

        // Wait until the real clock is inside the 500ms sniping window
        Thread.sleep(1600);
        try {
            System.out.println("Placing high bid from Dave to outbid Charlie...");
            processor.processBid("auc-101", "Dave", 1900.0);
        } catch (Exception e) {
            System.out.println("Dave bid error: " + e.getMessage());
        }
        System.out.println("Newcomer pays proxy max plus increment: " + (macbook.getCurrentHighestBid().getAmount() == 1850.0));

        // Close auction
        System.out.println("\\n--- Closing Auction ---");
        Thread.sleep(1000);
        processor.closeAuction("auc-101");
        System.out.println("=== AUCTION SYSTEM SIMULATION COMPLETE ===");
    }
}
`;

const typescriptCode = `// ─── TYPESCRIPT BLUEPRINT ───────────────────────────────────────────────────
export class Bid {
  constructor(
    public readonly bidder: string,
    public readonly amount: number,
    public readonly timestamp: number
  ) {}

  public toString(): string {
    return "Bid{bidder='" + this.bidder + "', amount=" + this.amount + ", timestamp=" + this.timestamp + "}";
  }
}

export class ProxyBid {
  constructor(
    public readonly bidder: string,
    public readonly maxAmount: number
  ) {}
}

export interface BidObserver {
  onBidAccepted(auctionId: string, bid: Bid): void;
  onAuctionClosed(auctionId: string, winningBid: Bid, reserveMet: boolean): void;
}

export class Auction {
  public isClosed = false;
  private currentHighestBid: Bid;
  private activeProxyBid: ProxyBid | null = null;

  constructor(
    public readonly id: string,
    public readonly itemName: string,
    public readonly reservePrice: number,
    public readonly startPrice: number,
    public readonly startTime: number,
    public endTime: number,
    public readonly antiSnipingWindowMillis: number,
    public readonly bidIncrement: number
  ) {
    this.currentHighestBid = new Bid("System", startPrice, startTime);
  }

  public getCurrentHighestBid(): Bid {
    return this.currentHighestBid;
  }

  public getActiveProxyBid(): ProxyBid | null {
    return this.activeProxyBid;
  }

  public setProxyBid(proxyBid: ProxyBid | null): void {
    this.activeProxyBid = proxyBid;
  }

  public updateHighestBid(newBid: Bid): boolean {
    if (newBid.amount > this.currentHighestBid.amount) {
      this.currentHighestBid = newBid;
      return true;
    }
    return false;
  }

  public extendEndTime(newEndTime: number): void {
    this.endTime = newEndTime;
  }
}

export class BidProcessor {
  private observers: BidObserver[] = [];
  private auctions = new Map<string, Auction>();

  public registerObserver(observer: BidObserver): void {
    this.observers.push(observer);
  }

  public addAuction(auction: Auction): void {
    this.auctions.set(auction.id, auction);
  }

  public async processBid(auctionId: string, bidder: string, amount: number): Promise<void> {
    const auction = this.auctions.get(auctionId);
    if (!auction) {
      throw new Error("Auction not found");
    }

    const now = Date.now();
    if (auction.isClosed || now > auction.endTime) {
      throw new Error("Auction is closed");
    }

    const currentHighest = auction.getCurrentHighestBid();
    const minRequired = currentHighest.amount + auction.bidIncrement;

    if (amount < minRequired) {
      throw new Error("Bid amount " + amount + " is lower than minimum required " + minRequired);
    }

    const activeProxy = auction.getActiveProxyBid();
    if (activeProxy && activeProxy.bidder !== bidder) {
      if (amount <= activeProxy.maxAmount) {
        const autoAmount = Math.min(activeProxy.maxAmount, amount + auction.bidIncrement);
        const autoBid = new Bid(activeProxy.bidder, autoAmount, now);
        auction.updateHighestBid(autoBid);
        this.applyAntiSniping(auction, now);
        this.notifyObservers(auctionId, autoBid);
      } else {
        // Newcomer outbids proxy and pays only the proxy max plus one increment, not the full bid
        const price = Math.min(amount, activeProxy.maxAmount + auction.bidIncrement);
        const newBid = new Bid(bidder, price, now);
        auction.updateHighestBid(newBid);
        auction.setProxyBid(null); // Proxy beaten
        this.applyAntiSniping(auction, now);
        this.notifyObservers(auctionId, newBid);
      }
    } else {
      const newBid = new Bid(bidder, amount, now);
      auction.updateHighestBid(newBid);
      this.applyAntiSniping(auction, now);
      this.notifyObservers(auctionId, newBid);
    }
  }

  public async registerProxyBid(auctionId: string, bidder: string, maxAmount: number): Promise<void> {
    const auction = this.auctions.get(auctionId);
    if (!auction) {
      throw new Error("Auction not found");
    }

    const now = Date.now();
    if (auction.isClosed || now > auction.endTime) {
      throw new Error("Auction is closed");
    }

    const currentHighest = auction.getCurrentHighestBid();
    if (maxAmount <= currentHighest.amount) {
      throw new Error("Proxy max must be higher than current highest bid");
    }

    const newProxy = new ProxyBid(bidder, maxAmount);
    const activeProxy = auction.getActiveProxyBid();

    if (!activeProxy) {
      auction.setProxyBid(newProxy);
      if (currentHighest.bidder !== bidder) {
        const autoAmount = Math.min(maxAmount, currentHighest.amount + auction.bidIncrement);
        const autoBid = new Bid(bidder, autoAmount, now);
        auction.updateHighestBid(autoBid);
        this.notifyObservers(auctionId, autoBid);
      }
    } else {
      if (bidder === activeProxy.bidder) {
        auction.setProxyBid(newProxy);
      } else {
        if (maxAmount > activeProxy.maxAmount) {
          const autoAmount = Math.min(maxAmount, activeProxy.maxAmount + auction.bidIncrement);
          const autoBid = new Bid(bidder, autoAmount, now);
          auction.updateHighestBid(autoBid);
          auction.setProxyBid(newProxy);
          this.notifyObservers(auctionId, autoBid);
        } else {
          const autoAmount = Math.min(activeProxy.maxAmount, maxAmount + auction.bidIncrement);
          const autoBid = new Bid(activeProxy.bidder, autoAmount, now);
          auction.updateHighestBid(autoBid);
          this.notifyObservers(auctionId, autoBid);
        }
      }
    }
  }

  private applyAntiSniping(auction: Auction, now: number): void {
    const timeLeft = auction.endTime - now;
    if (timeLeft < auction.antiSnipingWindowMillis) {
      const newEndTime = now + auction.antiSnipingWindowMillis;
      auction.extendEndTime(newEndTime);
      console.log("[AntiSniping] Extended " + auction.id + " to " + newEndTime);
    }
  }

  private notifyObservers(auctionId: string, bid: Bid): void {
    for (const obs of this.observers) {
      obs.onBidAccepted(auctionId, bid);
    }
  }

  public closeAuction(auctionId: string): void {
    const auction = this.auctions.get(auctionId);
    if (!auction || auction.isClosed) return;

    auction.isClosed = true;
    const winningBid = auction.getCurrentHighestBid();
    const reserveMet = winningBid.amount >= auction.reservePrice;

    for (const obs of this.observers) {
      obs.onAuctionClosed(auctionId, winningBid, reserveMet);
    }
  }
}

// Simulated Runner
export async function runSimulation() {
  console.log("=== STARTING TS SIMULATION ===");
  const processor = new BidProcessor();

  processor.registerObserver({
    onBidAccepted(auctionId, bid) {
      console.log("[TS Observer] Bid accepted: " + bid.toString());
    },
    onAuctionClosed(auctionId, winningBid, reserveMet) {
      console.log("[TS Observer] Closed: " + auctionId + " | Winner: " + winningBid.bidder + " (" + winningBid.amount + ") | Reserve Met: " + reserveMet);
    }
  });

  const now = Date.now();
  const auction = new Auction("auc-202", "Vintage Watch", 800, 500, now, now + 1500, 400, 20);
  processor.addAuction(auction);

  await processor.processBid("auc-202", "UserA", 550);
  await processor.registerProxyBid("auc-202", "UserB", 700); // Should place 570 auto-bid
  await processor.processBid("auc-202", "UserA", 600); // Should trigger UserB auto-bid of 620
  await processor.processBid("auc-202", "UserC", 800); // Beats UserB's proxy of 700, pays 720
  console.log("Newcomer pays proxy max plus increment: " + (auction.getCurrentHighestBid().amount === 720));
  
  // Close auction
  setTimeout(() => {
    processor.closeAuction("auc-202");
    console.log("=== TS SIMULATION COMPLETE ===");
  }, 1600);
}


// Run the demo (directly executable).
runSimulation();
`;

const pythonCode = `# ─── PYTHON BLUEPRINT ─────────────────────────────────────────────────────────
import time
import threading
from typing import List, Dict, Optional

class Bid:
    def __init__(self, bidder: str, amount: float, timestamp: int):
        self.bidder = bidder
        self.amount = amount
        self.timestamp = timestamp

    def __str__(self):
        return f"Bid(bidder='{self.bidder}', amount={self.amount}, time={self.timestamp})"

class ProxyBid:
    def __init__(self, bidder: str, max_amount: float):
        self.bidder = bidder
        self.max_amount = max_amount

class BidObserver:
    def on_bid_accepted(self, auction_id: str, bid: Bid):
        pass

    def on_auction_closed(self, auction_id: str, winning_bid: Bid, reserve_met: bool):
        pass

class Auction:
    def __init__(self, auction_id: str, item_name: str, reserve_price: float, start_price: float, start_time: int, end_time: int, anti_sniping_window: int, bid_increment: float):
        self.id = auction_id
        self.item_name = item_name
        self.reserve_price = reserve_price
        self.start_price = start_price
        self.start_time = start_time
        self.end_time = end_time
        self.anti_sniping_window = anti_sniping_window
        self.bid_increment = bid_increment
        self.current_highest_bid = Bid("System", start_price, start_time)
        self.active_proxy_bid: Optional[ProxyBid] = None
        self.is_closed = False
        self.lock = threading.Lock()

    def update_highest_bid(self, new_bid: Bid) -> bool:
        if new_bid.amount > self.current_highest_bid.amount:
            self.current_highest_bid = new_bid
            return True
        return False

    def extend_end_time(self, new_end_time: int):
        self.end_time = new_end_time

class BidProcessor:
    def __init__(self):
        self.observers: List[BidObserver] = []
        self.auctions: Dict[str, Auction] = {}
        self.processor_lock = threading.Lock()

    def register_observer(self, observer: BidObserver):
        with self.processor_lock:
            self.observers.append(observer)

    def add_auction(self, auction: Auction):
        with self.processor_lock:
            self.auctions[auction.id] = auction

    def process_bid(self, auction_id: str, bidder: str, amount: float):
        auction = self.auctions.get(auction_id)
        if not auction:
            raise ValueError("Auction not found")

        with auction.lock:
            now = int(time.time() * 1000)
            if auction.is_closed or now > auction.end_time:
                raise RuntimeError("Auction is closed")

            min_required = auction.current_highest_bid.amount + auction.bid_increment
            if amount < min_required:
                raise ValueError(f"Bid {amount} lower than required {min_required}")

            active_proxy = auction.active_proxy_bid
            if active_proxy and active_proxy.bidder != bidder:
                if amount <= active_proxy.max_amount:
                    auto_amount = min(active_proxy.max_amount, amount + auction.bid_increment)
                    auto_bid = Bid(active_proxy.bidder, auto_amount, now)
                    auction.update_highest_bid(auto_bid)
                    self._apply_anti_sniping(auction, now)
                    self._notify_bid_accepted(auction_id, auto_bid)
                else:
                    # Newcomer outbids proxy and pays only the proxy max plus one increment, not the full bid
                    price = min(amount, active_proxy.max_amount + auction.bid_increment)
                    new_bid = Bid(bidder, price, now)
                    auction.update_highest_bid(new_bid)
                    auction.active_proxy_bid = None
                    self._apply_anti_sniping(auction, now)
                    self._notify_bid_accepted(auction_id, new_bid)
            else:
                new_bid = Bid(bidder, amount, now)
                auction.update_highest_bid(new_bid)
                self._apply_anti_sniping(auction, now)
                self._notify_bid_accepted(auction_id, new_bid)

    def register_proxy_bid(self, auction_id: str, bidder: str, max_amount: float):
        auction = self.auctions.get(auction_id)
        if not auction:
            raise ValueError("Auction not found")

        with auction.lock:
            now = int(time.time() * 1000)
            if auction.is_closed or now > auction.end_time:
                raise RuntimeError("Auction is closed")

            current_highest = auction.current_highest_bid
            if max_amount <= current_highest.amount:
                raise ValueError("Proxy max must be higher than current highest bid")

            new_proxy = ProxyBid(bidder, max_amount)
            active_proxy = auction.active_proxy_bid

            if not active_proxy:
                auction.active_proxy_bid = new_proxy
                if current_highest.bidder != bidder:
                    auto_amount = min(max_amount, current_highest.amount + auction.bid_increment)
                    auto_bid = Bid(bidder, auto_amount, now)
                    auction.update_highest_bid(auto_bid)
                    self._notify_bid_accepted(auction_id, auto_bid)
            else:
                if bidder == active_proxy.bidder:
                    auction.active_proxy_bid = new_proxy
                else:
                    if max_amount > active_proxy.max_amount:
                        auto_amount = min(max_amount, active_proxy.max_amount + auction.bid_increment)
                        auto_bid = Bid(bidder, auto_amount, now)
                        auction.update_highest_bid(auto_bid)
                        auction.active_proxy_bid = new_proxy
                        self._notify_bid_accepted(auction_id, auto_bid)
                    else:
                        auto_amount = min(active_proxy.max_amount, max_amount + auction.bid_increment)
                        auto_bid = Bid(active_proxy.bidder, auto_amount, now)
                        auction.update_highest_bid(auto_bid)
                        self._notify_bid_accepted(auction_id, auto_bid)

    def _apply_anti_sniping(self, auction: Auction, now: int):
        time_left = auction.end_time - now
        if time_left < auction.anti_sniping_window:
            new_end = now + auction.anti_sniping_window
            auction.extend_end_time(new_end)
            print(f"[AntiSniping] Extended {auction.id} to {new_end}")

    def _notify_bid_accepted(self, auction_id: str, bid: Bid):
        for obs in self.observers:
            obs.on_bid_accepted(auction_id, bid)

    def close_auction(self, auction_id: str):
        auction = self.auctions.get(auction_id)
        if not auction:
            return

        with auction.lock:
            if auction.is_closed:
                return
            auction.is_closed = True
            winning_bid = auction.current_highest_bid
            reserve_met = winning_bid.amount >= auction.reserve_price

            for obs in self.observers:
                obs.on_auction_closed(auction_id, winning_bid, reserve_met)

# Logger Observer Simulation
class ConsoleObserver(BidObserver):
    def on_bid_accepted(self, auction_id: str, bid: Bid):
        print(f"[Python Observer] Accepted bid on {auction_id}: {bid}")

    def on_auction_closed(self, auction_id: str, winning_bid: Bid, reserve_met: bool):
        print(f"[Python Observer] Closed {auction_id}. Winner: {winning_bid} | Reserve Met: {reserve_met}")

if __name__ == "__main__":
    print("=== STARTING PYTHON SIMULATION ===")
    processor = BidProcessor()
    processor.register_observer(ConsoleObserver())

    start_t = int(time.time() * 1000)
    auction_item = Auction("auc-303", "Signed Guitar", 2000.0, 1000.0, start_t, start_t + 1000, 300, 100.0)
    processor.add_auction(auction_item)

    # Place normal bid
    processor.process_bid("auc-303", "User1", 1100.0)

    # Register competitor proxy
    processor.register_proxy_bid("auc-303", "User2", 1500.0) # User2 should bid 1200.0

    # User1 tries to outbid proxy
    processor.process_bid("auc-303", "User1", 1300.0) # User2 proxy auto-bids to 1400.0

    # A newcomer beats the 1500 proxy with 1700 and pays only 1600
    processor.process_bid("auc-303", "User3", 1700.0)
    print("Newcomer pays proxy max plus increment: " + str(auction_item.current_highest_bid.amount == 1600.0).lower())

    time.sleep(0.8)
    processor.close_auction("auc-303")
    print("=== PYTHON SIMULATION COMPLETE ===")
`;

export const content: ProblemContent = {
  slug: "54-auction-system",
  quickCard: {
    kind: "lld",
    entities: [
      "BidProcessor",
      "Auction",
      "Bid",
      "ProxyBid",
      "BidObserver",
    ],
    patterns: [
      { pattern: "Observer", where: "`BidObserver.onBidAccepted()` and `onAuctionClosed()` feed dashboards, alerts and payment without coupling them to `BidProcessor`." },
      { pattern: "Facade", where: "`BidProcessor` is the one entry point, hiding locking, proxy resolution and anti-sniping." },
    ],
    keyIdea: "A standing `ProxyBid` auto-counters one `bidIncrement` above a challenger, up to its hidden `maxAmount`, so the visible price tracks the second-highest willingness to pay. A bid inside the closing window pushes `endTime` out, which defeats sniping.",
    hazard: "Thousands of bids at close. Each `Auction` owns a `ReentrantLock` serializing its highest-bid and proxy updates, and validation rejects any bid below highest plus increment first. `endTime` is volatile so extensions are seen at once.",
    extensions: [
      "Add a scheduler that calls `closeAuction()` at `endTime` and re-arms its timer whenever anti-sniping extends the deadline.",
      "Dispatch observer callbacks through a queue outside the auction lock so slow listeners cannot stall bidding.",
      "Shard `auctions` across nodes by auction id so each lock stays local to one owner.",
    ],
  },
  lldDepth: {
    probes: [
      {
        question: "Two bidders submit the same amount at the same instant. Who wins and what stops both from winning?",
        answer: "Both calls reach processBid and queue on the Auction ReentrantLock. The first one in sets currentHighestBid. The second then computes minRequired as the new highest plus bidIncrement, fails the amount check and gets an IllegalArgumentException. So exactly one wins, and the order is whoever got the lock first. There is no fairness guarantee, because the lock is not constructed fair, so arrival order at the server is not strictly honored.",
        level: "senior",
      },
      {
        question: "Right now the auction uses System.currentTimeMillis inside processBid. What is the problem and the fix?",
        answer: "processBid, registerProxyBid and applyAntiSniping all read the wall clock directly, so tests must sleep, as Main does with Thread.sleep(1600), and they are flaky. I would inject a Clock interface into BidProcessor and pass now into the private helpers. A test can then set the time to one millisecond before endTime, place a bid, and assert extendEndTime ran. The cost is one more constructor argument and a fake clock in tests.",
        level: "senior",
      },
      {
        question: "A proxy bid of 1800 exists and a newcomer bids 1900. What does the current price become, and what is still missing?",
        answer: "In processBid the newcomer branch now stores the bid at min(amount, proxyMax plus bidIncrement), so the price is 1850 and the newcomer pays just enough. The 1900 is not remembered, though, because activeProxyBid is cleared. A real proxy auction would keep 1900 as the newcomer's hidden maximum, so a later challenger at 1860 would be auto countered. To do that, set activeProxyBid to a ProxyBid for the newcomer with maxAmount equal to amount. The cost is that a plain bid now behaves like a proxy.",
        level: "staff",
      },
      {
        question: "Observers run while the auction lock is held. What can go wrong and how do you change it?",
        answer: "notifyBidAccepted and the onAuctionClosed loop in closeAuction both run inside the lock, so a slow listener such as payment or email blocks every bidder on that auction. A listener that calls back into processBid would also re-enter the lock. I would collect events in a local list inside the lock and dispatch them to an executor after unlock. The cost is that observers may see events slightly later and in a possibly different order across auctions.",
        level: "staff",
      },
      {
        question: "Who closes an auction when endTime passes and nobody is bidding?",
        answer: "Nobody. closeAuction is only called by the caller, and processBid merely rejects late bids using now greater than endTime. So an idle auction stays open forever and the winner is never notified. I would add a ScheduledExecutorService that calls closeAuction at endTime. Since applyAntiSniping can push endTime out, the timer must be re armed after each extension, and closeAuction should recheck the time under the lock to ignore a stale firing.",
        level: "senior",
      },
      {
        question: "How would this scale to 100 thousand live auctions across many servers?",
        answer: "The auctions ConcurrentHashMap and each ReentrantLock are local to one process, so two servers handling the same auction would break the highest bid rule. I would shard by auction id so one owner serves all bids for an auction, which keeps the lock local and cheap. State such as currentHighestBid is persisted with a version check. The cost is rebalancing on failure and a short pause while a new owner loads state.",
        level: "staff",
      },
      {
        question: "Why a per auction lock instead of a single lock on BidProcessor or lock free compare and set on the highest bid?",
        answer: "A single processor lock would make unrelated auctions wait on each other. A compare and set on currentHighestBid alone would not cover the proxy update, anti sniping extension and closed flag, which all must change together. A per Auction lock covers that group and lets different auctions run in parallel. The tradeoff is that a hot auction is serialized, which is acceptable because ordering of bids on one item matters.",
        level: "senior",
      },
    ],
  },
  title: "Auction System",
  order: 54,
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
              <li><strong>High-Frequency Bidding Engine</strong>: Thread-safe core validating, sequencing, and committing thousands of bids per second.</li>
              <li><strong>Ebay-style Proxy Bidding</strong>: Automatic incremental bidding up to a user-configured maximum amount, showing only the minimal required outbid value.</li>
              <li><strong>Anti-Sniping Logic</strong>: Dynamic deadline extension if a valid bid lands within the configured last-minute buffer window (e.g., last 5 minutes).</li>
              <li><strong>Bid Accepted Observers</strong>: Reactive event notification pipelines updating active dashboards, alert subsystems, and payment gateways.</li>
            </ul>
          </section>
          <section>
            <h3>Explicit Boundaries (Out-of-Scope)</h3>
            <ul>
              <li><strong>Payment Gateway Integration</strong>: Actual credit card capture, bank transaction rails, or Stripe/PayPal double-spend settlements.</li>
              <li><strong>KYC / User Identity Checks</strong>: Core profile, bank account validation, background identity checks, or anti-fraud rating models.</li>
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
          <p>The processor coordinates auctions and notifies observers. Each auction holds its current highest bid, an optional active proxy bid, a per-auction lock, and a mutable end time for anti-sniping. Field and method names mirror the Java blueprint (the TypeScript and Python versions name the highest-bid setter <code>updateHighestBid</code>).</p>
          <AsciiDiagram diagram={`
Auction System  ·  UML Class Diagram
================================================================================================================

                                     ┌────────────────────────────────────────────────────────────────────┐
                                     │                            BidProcessor                            │
                                     ├────────────────────────────────────────────────────────────────────┤
                                     │ - observers: List<BidObserver>                                     │
                                     │ - auctions: Map<String, Auction>                                   │
                                     ├────────────────────────────────────────────────────────────────────┤
                                     │ + processBid(auctionId, bidder, amount)  «AHA proxy + anti-snipe»  │
                                     │ + registerProxyBid(..)  + closeAuction(..)                         │
                                     └──────────────────────────────────┬─────────────────────────────────┘
                                                                        │
                            ┌───────────────────────────────────────────┼─────────────────────────────────────┬──────────────────────────────────────┐
                            │ coordinates                               │ tracks                              │ holds                                │ notifies
                            ▼                                           ▼                                     ▼                                      ▼
  ┌───────────────────────────────────────────────────┐      ┌────────────────────┐      ┌────────────────────────────────────────┐      ┌────────────────────────┐
  │                      Auction                      │      │        Bid         │      │                ProxyBid                │      │      «interface»       │
  ├───────────────────────────────────────────────────┤      ├────────────────────┤      ├────────────────────────────────────────┤      │      BidObserver       │
  │ - id, itemName: String                            │      │ - bidder: String   │      │ - bidder: String                       │      ├────────────────────────┤
  │ - reservePrice, startPrice, bidIncrement: double  │      │ - amount: double   │      │ - maxAmount: double  «hidden ceiling»  │      │ + onBidAccepted(..)    │
  │ - endTime, antiSnipingWindowMillis: long          │      │ - timestamp: long  │      └────────────────────────────────────────┘      │ + onAuctionClosed(..)  │
  │ - currentHighestBid: Bid                          │      └────────────────────┘                                                      └────────────────────────┘
  │ - activeProxyBid: ProxyBid                        │
  │ - lock: ReentrantLock                             │
  ├───────────────────────────────────────────────────┤
  │ + setCurrentHighestBid(b)                         │
  │ + extendEndTime(t)                                │
  └───────────────────────────────────────────────────┘

  AHA: a standing proxy auto-counters +1 increment above a challenger, never revealing its max -> the
  visible price tracks the SECOND-highest willingness to pay. A bid inside the closing window EXTENDS
  endTime (anti-snipe). Per-auction lock serializes that auction's updates; other auctions run in parallel.

  Legend:   ◆── owns    ──▶ coordinates/tracks/holds    ▼── notifies observers
`} />
          <ul>
            <li><strong>Per-auction locking</strong>: Each <code>Auction</code> owns its own lock, so hot auctions serialize their own bids without blocking every other auction.</li>
            <li><strong>Hidden maximum</strong>: <code>ProxyBid</code> stores a bidder&rsquo;s secret ceiling and auto-bids the minimum needed, so the visible price rises only as far as competition forces.</li>
            <li><strong>Event fan-out</strong>: <code>BidObserver</code> decouples dashboards, alerts, and settlement from the bidding core.</li>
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
            <li><strong>Observer Pattern</strong>: Used to decouple the core bid processor from peripheral notifications, audit trails, and live analytics dashboards.</li>
            <li><strong>Facade Pattern</strong>: <code>BidProcessor</code> gives callers three simple operations while hiding per-auction locking, proxy resolution, and anti-sniping behind them.</li>
            <li><strong>Single Responsibility Principle (SRP)</strong>: Decouples <code>BidProcessor</code> (rules and synchronization) from <code>Auction</code> (state and schema).</li>
          </ul>
        </div>
      ),
    },
    {
      type: "algorithm",
      title: "Algorithm: Proxy Bidding & Anti-Sniping Extension",
      icon: "∑",
      content: (
        <div className="stack-md">
          <p>A modern auction does more than track the highest number. It bids on your behalf up to a secret ceiling and it refuses to let last-second snipers steal a win, and both behaviors change what the correct update is on every incoming bid.</p>
          <h3>Proxy Bidding Reveals Only What It Must</h3>
          <p>Each bidder can register a hidden maximum. When a challenger bids, the standing proxy automatically counters at just one increment above the challenger, never revealing its true ceiling. The aha moment is that the visible price is driven by the second-highest willingness to pay, not the winner&rsquo;s: the leader pays only enough to stay ahead. Only when a challenger exceeds the proxy&rsquo;s maximum does the proxy lose and the challenger take the lead, which is exactly the eBay dynamic that makes sniping pointless against a sufficiently high proxy.</p>
          <h3>Anti-Sniping Extends The Clock</h3>
          <p>If an accepted bid lands inside the closing window, the auction pushes its end time out to one full window from the moment of that bid. This guarantees every serious bidder a chance to respond, converting a race-the-clock game into a true contest of maximum willingness to pay. The end time is mutable and volatile precisely so this extension is visible immediately to all threads.</p>
          <h3>Correctness Under A Thundering Herd</h3>
          <p>At closing time thousands of bids may arrive at once. A per-auction lock serializes updates to that auction&rsquo;s highest bid and proxy state, so increments are never skipped or double-applied, while different auctions proceed in parallel. Validation rejects any bid below the current highest plus the increment before any state changes, keeping the invariant that the highest bid only ever rises.</p>
          <ol>
            <li>Reject bids below the current highest plus the increment.</li>
            <li>If a competing proxy exists, auto-counter one increment above, up to its max.</li>
            <li>If the new bid exceeds the proxy max, the challenger takes the lead.</li>
            <li>If the bid lands in the closing window, extend the end time.</li>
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
          <h3>Bidding Processing with Proxy Mechanics</h3>
          <ol>
            <li>A bidder submits a bid via <code>processBid</code>.</li>
            <li>The processor validates that the auction is active and that the bid satisfies the minimal increment criteria.</li>
            <li>If an active competitor proxy bid is set on the auction:
              <ul>
                <li>If the new bid is under the proxy limit, the proxy holder automatically outbids the newcomer by one increment.</li>
                <li>If the new bid exceeds the proxy limit, the proxy is invalidated/exhausted, and the newcomer takes the lead at the proxy max plus one increment rather than at the full bid.</li>
              </ul>
            </li>
            <li>The processor evaluates the time remaining. If it falls inside the sniping window, the end time shifts dynamically.</li>
            <li>Observers are notified synchronously through the <code>BidObserver</code> interface while the auction lock is still held, so each listener should return quickly.</li>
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
            Correct, non-overlapping updates matter most in the thundering herd at closing time, so the design uses these mechanisms:
          </p>
          <ul>
            <li><strong>Per-Auction Locks</strong>: Java gives each <code>Auction</code> a <code>ReentrantLock</code> that <code>processBid</code>, <code>registerProxyBid</code>, and <code>closeAuction</code> hold for the whole read-modify-write. Python uses one <code>threading.Lock</code> per auction in the same way. Different auctions never block each other.</li>
            <li><strong>Concurrent Containers</strong>: Java keeps observers in a <code>CopyOnWriteArrayList</code> and auctions in a <code>ConcurrentHashMap</code>. Python guards registration with a processor-level lock.</li>
            <li><strong>Volatile Time Boundaries</strong>: <code>endTime</code> and <code>isClosed</code> are volatile in Java so extensions and closure are visible to all worker threads immediately.</li>
            <li><strong>Documented Limitation</strong>: The TypeScript blueprint is single-threaded and each <code>processBid</code> runs to completion without awaiting, so it needs no lock. Observers are called while the auction lock is held, so a slow listener stalls that auction (see the quick card extensions for queue-based dispatch).</li>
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
          <p>Production-ready reference designs illustrating proxy bidding and anti-sniping execution in Java, TypeScript, and Python.</p>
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
          <p>An auction system is a concurrent, event-driven bidding engine, so it connects to other matching, auction, and observer designs.</p>
          <h3>Related Machine Coding Problems</h3>
          <ul>
            <li><Link prefetch={false} href="/machine-coding/problems/42-ad-serving-engine" className="content-internal-link">Ad-Serving Engine</Link> shares auction mechanics and second-price pricing intuition.</li>
            <li><Link prefetch={false} href="/machine-coding/problems/29-stock-brokerage" className="content-internal-link">Stock Brokerage System</Link> shares high-frequency, lock-protected order matching.</li>
            <li><Link prefetch={false} href="/machine-coding/problems/06-movie-booking-bms" className="content-internal-link">Movie Booking (BookMyShow)</Link> shares concurrency control under a thundering herd.</li>
          </ul>
          <h3>Design Patterns Used Here</h3>
          <ul>
            <li><Link prefetch={false} href="/machine-coding/design-patterns/observer" className="content-internal-link">Observer</Link> broadcasts bid and close events.</li>
            <li><Link prefetch={false} href="/machine-coding/design-patterns/facade" className="content-internal-link">Facade</Link> gives callers one simple entry point over proxy resolution and anti-sniping.</li>
          </ul>
        </div>
      ),
    },
  ],
};
