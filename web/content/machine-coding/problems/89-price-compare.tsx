"use client";

import type { ProblemContent } from "@/content/content-types";
import { CodeTabs } from "@/content/components";
import React, { useState } from "react";
import { AsciiDiagram } from "@/components/ascii-diagram";
import Link from "@/components/link";

export const title = "Price Comparison Engine";
export const summary = "Design a price comparison engine that ingests product prices from multiple retailers, normalizes product entities across sources, detects the same product, and serves the best-price query.";
export const category = "Commerce";
export const difficulty = 2;
export const keyFocus = "Normalization, Entity Matching";

const javaCode = `// ─── JAVA BLUEPRINT ──────────────────────────────────────────────────────────
import java.util.*;
import java.util.concurrent.*;

class RetailerProduct {
    private final String retailerId;
    private final String rawTitle;
    private final double price;
    private final String currency;
    private final String barcode; // UPC/GTIN
    private final String url;

    public RetailerProduct(String retailerId, String rawTitle, double price, String currency, String barcode, String url) {
        this.retailerId = retailerId;
        this.rawTitle = rawTitle;
        this.price = price;
        this.currency = currency;
        this.barcode = barcode;
        this.url = url;
    }

    public String getRetailerId() { return retailerId; }
    public String getRawTitle() { return rawTitle; }
    public double getPrice() { return price; }
    public String getCurrency() { return currency; }
    public String getBarcode() { return barcode; }
    public String getUrl() { return url; }
}

class NormalizedProduct {
    private final String canonicalId;
    private final String cleanedTitle;
    private final String brand;
    private final String model;
    private final String barcode;

    public NormalizedProduct(String canonicalId, String cleanedTitle, String brand, String model, String barcode) {
        this.canonicalId = canonicalId;
        this.cleanedTitle = cleanedTitle;
        this.brand = brand;
        this.model = model;
        this.barcode = barcode;
    }

    public String getCanonicalId() { return canonicalId; }
    public String getCleanedTitle() { return cleanedTitle; }
    public String getBrand() { return brand; }
    public String getModel() { return model; }
    public String getBarcode() { return barcode; }
}

class RetailerPrice {
    private final String retailerId;
    private final double price;
    private final String currency;
    private final String url;
    private final long lastUpdated;

    public RetailerPrice(String retailerId, double price, String currency, String url) {
        this.retailerId = retailerId;
        this.price = price;
        this.currency = currency;
        this.url = url;
        this.lastUpdated = System.currentTimeMillis();
    }

    public String getRetailerId() { return retailerId; }
    public double getPrice() { return price; }
    public String getCurrency() { return currency; }
    public String getUrl() { return url; }
    public long getLastUpdated() { return lastUpdated; }

    public boolean isStale(long maxAgeMs) {
        return (System.currentTimeMillis() - lastUpdated) > maxAgeMs;
    }
}

class Normalizer {
    public NormalizedProduct normalize(String rawTitle, String barcode) {
        String cleaned = rawTitle.toLowerCase()
            .replaceAll("(?i)\\\\b(unlocked|model|refurbished|oem)\\\\b.*", "")
            .trim();
        
        String brand = "Generic";
        if (cleaned.contains("apple") || cleaned.contains("iphone")) {
            brand = "Apple";
        } else if (cleaned.contains("samsung") || cleaned.contains("galaxy")) {
            brand = "Samsung";
        } else if (cleaned.contains("sony")) {
            brand = "Sony";
        }

        String model = cleaned;
        if (cleaned.startsWith(brand.toLowerCase())) {
            model = cleaned.substring(brand.length()).trim();
        }

        String canonicalId = "CAN-" + UUID.randomUUID().toString().substring(0, 8).toUpperCase();
        return new NormalizedProduct(canonicalId, cleaned, brand, model, barcode);
    }
}

class EntityMatcher {
    public double calculateJaccard(String s1, String s2) {
        if (s1 == null || s2 == null) return 0.0;
        Set<String> words1 = new HashSet<>(Arrays.asList(s1.toLowerCase().split("\\\\s+")));
        Set<String> words2 = new HashSet<>(Arrays.asList(s2.toLowerCase().split("\\\\s+")));
        
        Set<String> intersection = new HashSet<>(words1);
        intersection.retainAll(words2);
        
        Set<String> union = new HashSet<>(words1);
        union.addAll(words2);
        
        if (union.isEmpty()) return 0.0;
        return (double) intersection.size() / union.size();
    }

    public NormalizedProduct match(RetailerProduct rawProduct, Collection<NormalizedProduct> catalog) {
        if (rawProduct.getBarcode() != null && !rawProduct.getBarcode().isEmpty()) {
            for (NormalizedProduct np : catalog) {
                if (rawProduct.getBarcode().equals(np.getBarcode())) {
                    return np;
                }
            }
        }
        
        double bestSim = 0.0;
        NormalizedProduct bestMatch = null;
        String rawCleaned = rawProduct.getRawTitle().toLowerCase()
            .replaceAll("(?i)\\\\b(unlocked|model|refurbished|oem)\\\\b.*", "").trim();

        for (NormalizedProduct np : catalog) {
            double sim = calculateJaccard(rawCleaned, np.getCleanedTitle());
            if (sim > 0.65 && sim > bestSim) {
                bestSim = sim;
                bestMatch = np;
            }
        }
        return bestMatch;
    }
}

class PriceIndex {
    // canonical id -> retailer id -> latest price, so a retailer has one row per product
    private final Map<String, Map<String, RetailerPrice>> prices = new ConcurrentHashMap<>();

    public void addPrice(String canonicalId, RetailerPrice price) {
        prices.computeIfAbsent(canonicalId, k -> new ConcurrentHashMap<>()).put(price.getRetailerId(), price);
    }

    public List<RetailerPrice> getPrices(String canonicalId) {
        Map<String, RetailerPrice> byRetailer = prices.get(canonicalId);
        return byRetailer == null ? Collections.emptyList() : new ArrayList<>(byRetailer.values());
    }
}

class BestPriceService {
    private final PriceIndex priceIndex;
    private final long maxAgeMs;

    public BestPriceService(PriceIndex priceIndex, long maxAgeHours) {
        this.priceIndex = priceIndex;
        this.maxAgeMs = maxAgeHours * 60 * 60 * 1000L;
    }

    public List<RetailerPrice> getBestPrices(String canonicalId) {
        List<RetailerPrice> activePrices = new ArrayList<>();
        for (RetailerPrice rp : priceIndex.getPrices(canonicalId)) {
            if (!rp.isStale(maxAgeMs)) {
                activePrices.add(rp);
            }
        }
        activePrices.sort(Comparator.comparingDouble(RetailerPrice::getPrice));
        return activePrices;
    }
}

public class Main {
    public static void main(String[] args) {
        System.out.println("=== JAVA PRICE COMPARISON ENGINE SIMULATION ===");
        EntityMatcher matcher = new EntityMatcher();
        PriceIndex priceIndex = new PriceIndex();
        
        List<NormalizedProduct> catalog = new CopyOnWriteArrayList<>();

        NormalizedProduct np1 = new NormalizedProduct("CAN-IPHONE15", "apple iphone 15 pro 128gb", "Apple", "iphone 15 pro 128gb", "195949018442");
        catalog.add(np1);

        priceIndex.addPrice("CAN-IPHONE15", new RetailerPrice("Amazon", 999.00, "USD", "http://amazon.com/iphone15"));
        priceIndex.addPrice("CAN-IPHONE15", new RetailerPrice("Walmart", 979.99, "USD", "http://walmart.com/iphone15"));

        System.out.println("Ingesting raw product feeds...");
        
        RetailerProduct feed1 = new RetailerProduct("BestBuy", "Apple iPhone 15 Pro (128GB) Unlocked Model", 989.00, "USD", "195949018442", "http://bestbuy.com/iphone15");
        NormalizedProduct matched1 = matcher.match(feed1, catalog);
        if (matched1 != null) {
            System.out.println("✅ Matched [Exact Barcode]: " + feed1.getRawTitle() + " -> " + matched1.getCanonicalId());
            priceIndex.addPrice(matched1.getCanonicalId(), new RetailerPrice(feed1.getRetailerId(), feed1.getPrice(), feed1.getCurrency(), feed1.getUrl()));
        }

        RetailerProduct feed2 = new RetailerProduct("Target", "Apple iPhone 15 Pro Space Gray 128GB", 995.00, "USD", "", "http://target.com/iphone15");
        NormalizedProduct matched2 = matcher.match(feed2, catalog);
        if (matched2 != null) {
            System.out.println("✅ Matched [Fuzzy Title]: " + feed2.getRawTitle() + " -> " + matched2.getCanonicalId());
            priceIndex.addPrice(matched2.getCanonicalId(), new RetailerPrice(feed2.getRetailerId(), feed2.getPrice(), feed2.getCurrency(), feed2.getUrl()));
        }

        BestPriceService bestPriceService = new BestPriceService(priceIndex, 24);
        List<RetailerPrice> bestPrices = bestPriceService.getBestPrices("CAN-IPHONE15");
        
        System.out.println("\\nBest Prices for Apple iPhone 15 Pro 128GB (Ascending):");
        for (RetailerPrice rp : bestPrices) {
            System.out.println(" - " + rp.getRetailerId() + ": $" + rp.getPrice() + " (URL: " + rp.getUrl() + ")");
        }

        // A repeat feed from Walmart replaces its old row instead of sitting beside it
        priceIndex.addPrice("CAN-IPHONE15", new RetailerPrice("Walmart", 949.99, "USD", "http://walmart.com/iphone15"));
        int walmartRows = 0;
        double walmartPrice = 0.0;
        for (RetailerPrice rp : priceIndex.getPrices("CAN-IPHONE15")) {
            if (rp.getRetailerId().equals("Walmart")) {
                walmartRows++;
                walmartPrice = rp.getPrice();
            }
        }
        System.out.println("Walmart rows after reprice: " + walmartRows + " | latest $" + walmartPrice);

        System.out.println("=== END OF JAVA SIMULATION ===");
    }
}
`;

const typescriptCode = `// ─── TYPESCRIPT BLUEPRINT ────────────────────────────────────────────────────
export interface RetailerProduct {
  retailerId: string;
  rawTitle: string;
  price: number;
  currency: string;
  barcode: string;
  url: string;
}

export interface NormalizedProduct {
  canonicalId: string;
  cleanedTitle: string;
  brand: string;
  model: string;
  barcode: string;
}

export class RetailerPrice {
  public lastUpdated: number = Date.now();

  constructor(
    public retailerId: string,
    public price: number,
    public currency: string,
    public url: string
  ) {}

  public isStale(maxAgeMs: number): boolean {
    return (Date.now() - this.lastUpdated) > maxAgeMs;
  }
}

export class Normalizer {
  public normalize(rawTitle: string, barcode: string): NormalizedProduct {
    const cleaned = rawTitle.toLowerCase()
      .replace(/\\b(unlocked|model|refurbished|oem)\\b.*/gi, "")
      .trim();

    let brand = "Generic";
    if (cleaned.includes("apple") || cleaned.includes("iphone")) {
      brand = "Apple";
    } else if (cleaned.includes("samsung") || cleaned.includes("galaxy")) {
      brand = "Samsung";
    } else if (cleaned.includes("sony")) {
      brand = "Sony";
    }

    let model = cleaned;
    if (cleaned.startsWith(brand.toLowerCase())) {
      model = cleaned.substring(brand.length).trim();
    }

    const canonicalId = "CAN-" + Math.random().toString(36).substring(2, 8).toUpperCase();
    return { canonicalId, cleanedTitle: cleaned, brand, model, barcode };
  }
}

export class EntityMatcher {
  public calculateJaccard(s1: string, s2: string): number {
    if (!s1 || !s2) return 0.0;
    const words1 = new Set(s1.toLowerCase().split(/\\s+/));
    const words2 = new Set(s2.toLowerCase().split(/\\s+/));
    
    const intersection = new Set([...words1].filter(x => words2.has(x)));
    const union = new Set([...words1, ...words2]);
    
    if (union.size === 0) return 0.0;
    return intersection.size / union.size;
  }

  public match(rawProduct: RetailerProduct, catalog: NormalizedProduct[]): NormalizedProduct | null {
    if (rawProduct.barcode) {
      for (const np of catalog) {
        if (rawProduct.barcode === np.barcode) {
          return np;
        }
      }
    }

    let bestSim = 0.0;
    let bestMatch: NormalizedProduct | null = null;
    const rawCleaned = rawProduct.rawTitle.toLowerCase()
      .replace(/\\b(unlocked|model|refurbished|oem)\\b.*/gi, "")
      .trim();

    for (const np of catalog) {
      const sim = this.calculateJaccard(rawCleaned, np.cleanedTitle);
      if (sim > 0.65 && sim > bestSim) {
        bestSim = sim;
        bestMatch = np;
      }
    }
    return bestMatch;
  }
}

export class PriceIndex {
  // canonical id -> retailer id -> latest price, so a retailer has one row per product
  private prices: Map<string, Map<string, RetailerPrice>> = new Map();

  public addPrice(canonicalId: string, price: RetailerPrice): void {
    if (!this.prices.has(canonicalId)) {
      this.prices.set(canonicalId, new Map());
    }
    this.prices.get(canonicalId)!.set(price.retailerId, price);
  }

  public getPrices(canonicalId: string): RetailerPrice[] {
    return Array.from(this.prices.get(canonicalId)?.values() ?? []);
  }
}

export class BestPriceService {
  private priceIndex: PriceIndex;
  private maxAgeMs: number;

  constructor(priceIndex: PriceIndex, maxAgeHours: number) {
    this.priceIndex = priceIndex;
    this.maxAgeMs = maxAgeHours * 60 * 60 * 1000;
  }

  public getBestPrices(canonicalId: string): RetailerPrice[] {
    const activePrices = this.priceIndex.getPrices(canonicalId).filter(
      rp => !rp.isStale(this.maxAgeMs)
    );
    return activePrices.sort((a, b) => a.price - b.price);
  }
}

export function runDemo() {
  console.log("=== TYPESCRIPT PRICE COMPARISON ENGINE SIMULATION ===");
  const matcher = new EntityMatcher();
  const priceIndex = new PriceIndex();
  
  const catalog: NormalizedProduct[] = [];
  
  const np1: NormalizedProduct = {
    canonicalId: "CAN-IPHONE15",
    cleanedTitle: "apple iphone 15 pro 128gb",
    brand: "Apple",
    model: "iphone 15 pro 128gb",
    barcode: "195949018442"
  };
  catalog.push(np1);
  
  priceIndex.addPrice("CAN-IPHONE15", new RetailerPrice("Amazon", 999.00, "USD", "http://amazon.com/iphone15"));
  priceIndex.addPrice("CAN-IPHONE15", new RetailerPrice("Walmart", 979.99, "USD", "http://walmart.com/iphone15"));
  
  console.log("Ingesting raw product feeds...");
  
  const feed1: RetailerProduct = {
    retailerId: "BestBuy",
    rawTitle: "Apple iPhone 15 Pro (128GB) Unlocked Model",
    price: 989.00,
    currency: "USD",
    barcode: "195949018442",
    url: "http://bestbuy.com/iphone15"
  };
  
  const matched1 = matcher.match(feed1, catalog);
  if (matched1) {
    console.log("✅ Matched [Exact Barcode]: " + feed1.rawTitle + " -> " + matched1.canonicalId);
    priceIndex.addPrice(matched1.canonicalId, new RetailerPrice(feed1.retailerId, feed1.price, feed1.currency, feed1.url));
  }
  
  const feed2: RetailerProduct = {
    retailerId: "Target",
    rawTitle: "Apple iPhone 15 Pro Space Gray 128GB",
    price: 995.00,
    currency: "USD",
    barcode: "",
    url: "http://target.com/iphone15"
  };
  
  const matched2 = matcher.match(feed2, catalog);
  if (matched2) {
    console.log("✅ Matched [Fuzzy Title]: " + feed2.rawTitle + " -> " + matched2.canonicalId);
    priceIndex.addPrice(matched2.canonicalId, new RetailerPrice(feed2.retailerId, feed2.price, feed2.currency, feed2.url));
  }
  
  const bestPriceService = new BestPriceService(priceIndex, 24);
  const bestPrices = bestPriceService.getBestPrices("CAN-IPHONE15");
  
  console.log("\\nBest Prices for Apple iPhone 15 Pro 128GB (Ascending):");
  for (const rp of bestPrices) {
    console.log(" - " + rp.retailerId + ": $" + rp.price + " (URL: " + rp.url + ")");
  }
  
  console.log("=== END OF TYPESCRIPT SIMULATION ===");
};


// Run the demo (directly executable).
runDemo();
`;

const pythonCode = `# ─── PYTHON BLUEPRINT ────────────────────────────────────────────────────────
import time
import re
import uuid
from typing import Dict, List, Set, Optional, Tuple

class RetailerProduct:
    def __init__(self, retailer_id: str, raw_title: str, price: float, currency: str, barcode: str, url: str):
        self.retailer_id = retailer_id
        self.raw_title = raw_title
        self.price = price
        self.currency = currency
        self.barcode = barcode
        self.url = url


class NormalizedProduct:
    def __init__(self, canonical_id: str, cleaned_title: str, brand: str, model: str, barcode: str):
        self.canonical_id = canonical_id
        self.cleaned_title = cleaned_title
        self.brand = brand
        self.model = model
        self.barcode = barcode


class RetailerPrice:
    def __init__(self, retailer_id: str, price: float, currency: str, url: str):
        self.retailer_id = retailer_id
        self.price = price
        self.currency = currency
        self.url = url
        self.last_updated = time.time()

    def is_stale(self, max_age_seconds: float) -> bool:
        return (time.time() - self.last_updated) > max_age_seconds


class Normalizer:
    def normalize(self, raw_title: str, barcode: str) -> NormalizedProduct:
        cleaned = re.sub(r'(?i)\\b(unlocked|model|refurbished|oem)\\b.*', '', raw_title).strip().lower()
        
        brand = "Generic"
        if "apple" in cleaned or "iphone" in cleaned:
            brand = "Apple"
        elif "samsung" in cleaned or "galaxy" in cleaned:
            brand = "Samsung"
        elif "sony" in cleaned:
            brand = "Sony"
            
        model = cleaned
        if cleaned.startswith(brand.lower()):
            model = cleaned[len(brand):].strip()
            
        canonical_id = "CAN-" + str(uuid.uuid4())[:8].upper()
        return NormalizedProduct(canonical_id, cleaned, brand, model, barcode)


class EntityMatcher:
    def calculate_jaccard(self, s1: str, s2: str) -> float:
        if not s1 or not s2:
            return 0.0
        words1 = set(re.findall(r'\\w+', s1.lower()))
        words2 = set(re.findall(r'\\w+', s2.lower()))
        
        intersection = words1.intersection(words2)
        union = words1.union(words2)
        
        if not union:
            return 0.0
        return len(intersection) / len(union)

    def match(self, raw_product: RetailerProduct, catalog: List[NormalizedProduct]) -> Optional[NormalizedProduct]:
        if raw_product.barcode:
            for np in catalog:
                if raw_product.barcode == np.barcode:
                    return np
                    
        best_sim = 0.0
        best_match = None
        raw_cleaned = re.sub(r'(?i)\\b(unlocked|model|refurbished|oem)\\b.*', '', raw_product.raw_title).strip().lower()
        
        for np in catalog:
            sim = self.calculate_jaccard(raw_cleaned, np.cleaned_title)
            if sim > 0.65 and sim > best_sim:
                best_sim = sim
                best_match = np
        return best_match


class PriceIndex:
    def __init__(self):
        # canonical id -> retailer id -> latest price, so a retailer has one row per product
        self._prices = {}

    def add_price(self, canonical_id: str, price: RetailerPrice):
        self._prices.setdefault(canonical_id, {})[price.retailer_id] = price

    def get_prices(self, canonical_id: str) -> List[RetailerPrice]:
        return list(self._prices.get(canonical_id, {}).values())


class BestPriceService:
    def __init__(self, price_index: PriceIndex, max_age_hours: float):
        self.price_index = price_index
        self.max_age_seconds = max_age_hours * 3600

    def get_best_prices(self, canonical_id: str) -> List[RetailerPrice]:
        active_prices = [
            rp for rp in self.price_index.get_prices(canonical_id)
            if not rp.is_stale(self.max_age_seconds)
        ]
        active_prices.sort(key=lambda x: x.price)
        return active_prices


if __name__ == "__main__":
    print("=== PYTHON PRICE COMPARISON ENGINE SIMULATION ===")
    matcher = EntityMatcher()
    price_index = PriceIndex()
    
    catalog = []
    
    np1 = NormalizedProduct("CAN-IPHONE15", "apple iphone 15 pro 128gb", "Apple", "iphone 15 pro 128gb", "195949018442")
    catalog.append(np1)
    
    price_index.add_price("CAN-IPHONE15", RetailerPrice("Amazon", 999.00, "USD", "http://amazon.com/iphone15"))
    price_index.add_price("CAN-IPHONE15", RetailerPrice("Walmart", 979.99, "USD", "http://walmart.com/iphone15"))
    
    print("Ingesting raw product feeds...")
    
    feed1 = RetailerProduct("BestBuy", "Apple iPhone 15 Pro (128GB) Unlocked Model", 989.00, "USD", "195949018442", "http://bestbuy.com/iphone15")
    matched1 = matcher.match(feed1, catalog)
    if matched1:
        print("✅ Matched [Exact Barcode]: " + feed1.raw_title + " -> " + matched1.canonical_id)
        price_index.add_price(matched1.canonical_id, RetailerPrice(feed1.retailer_id, feed1.price, feed1.currency, feed1.url))
        
    feed2 = RetailerProduct("Target", "Apple iPhone 15 Pro Space Gray 128GB", 995.00, "USD", "", "http://target.com/iphone15")
    matched2 = matcher.match(feed2, catalog)
    if matched2:
        print("✅ Matched [Fuzzy Title]: " + feed2.raw_title + " -> " + matched2.canonical_id)
        price_index.add_price(matched2.canonical_id, RetailerPrice(feed2.retailer_id, feed2.price, feed2.currency, feed2.url))
        
    best_price_service = BestPriceService(price_index, 24)
    best_prices = best_price_service.get_best_prices("CAN-IPHONE15")
    
    print("\\nBest Prices for Apple iPhone 15 Pro 128GB (Ascending):")
    for rp in best_prices:
        print(" - " + rp.retailer_id + ": $" + str(rp.price) + " (URL: " + rp.url + ")")
        
    # A repeat feed from Walmart replaces its old row instead of sitting beside it
    price_index.add_price("CAN-IPHONE15", RetailerPrice("Walmart", 949.99, "USD", "http://walmart.com/iphone15"))
    walmart_rows = [rp for rp in price_index.get_prices("CAN-IPHONE15") if rp.retailer_id == "Walmart"]
    print("Walmart rows after reprice: " + str(len(walmart_rows)) + " | latest $" + str(walmart_rows[0].price))

    print("=== END OF PYTHON SIMULATION ===")
`;

export const content: ProblemContent = {
  slug: "89-price-compare",
  quickCard: {
    kind: "lld",
    entities: [
      "BestPriceService",
      "PriceIndex",
      "Normalizer",
      "EntityMatcher",
      "RetailerProduct",
      "NormalizedProduct",
      "RetailerPrice",
    ],
    patterns: [
      { pattern: "Factory", where: "`Normalizer.normalize()` builds a cleaned `NormalizedProduct` with brand and model from a raw title and barcode." },
      { pattern: "Single Responsibility", where: "Normalizing, matching and indexing live in separate classes, so each can change alone." },
    ],
    keyIdea: "Match the cheapest and most certain way first. Lowercase and strip marketing tokens so titles become word sets, resolve by exact barcode, and only then accept Jaccard above 0.65. Filter by TTL before sorting so the winner is a price a shopper can still get.",
    hazard: "A cheap but expired price winning the query. `BestPriceService.getBestPrices()` drops entries failing `isStale(maxAgeMs)` before sorting ascending. Java keeps prices in a `ConcurrentHashMap` of `CopyOnWriteArrayList`.",
    extensions: [
      "Convert `RetailerPrice` values to one currency before sorting so mixed-currency offers compare fairly.",
      "Swap `calculateJaccard` for Levenshtein or embeddings behind the same match call.",
      "Keep a price history per canonical id to drive trend charts and price-drop alerts.",
    ],
  },
  lldDepth: {
    probes: [
      {
        question: "Walmart lowers its price and feeds the same product again. What does getBestPrices return?",
        answer: "One Walmart row with the new price. PriceIndex keeps a ConcurrentHashMap per canonical id keyed by retailer id, and addPrice does a put, so the earlier row is replaced and a raised price no longer hides behind an old lower one. getPrices copies the values into a new list. The cost is losing history, which then needs its own append only store. A late feed with an older timestamp would also overwrite a newer row, so put should compare lastUpdated.",
        level: "senior",
      },
      {
        question: "A feed has no barcode and says 256GB while the catalog holds the 128GB phone. Does it merge?",
        answer: "It does. Titles become word sets, so apple iphone 15 pro 128gb and apple iphone 15 pro 256gb share four of six words. That is 0.667 and it passes the 0.65 gate in EntityMatcher.match. Raising the threshold is brittle. I would have Normalizer extract attributes such as storage and color into new NormalizedProduct fields and require them to be equal before Jaccard runs. A missing attribute then goes to review instead of merging. The cost is a richer parser per product category.",
        level: "staff",
      },
      {
        question: "Two retailers send the first listing of a new product at the same moment and neither matches. What happens?",
        answer: "Both calls to EntityMatcher.match return null, so each caller runs Normalizer.normalize, which builds a random canonical id. The result is two canonical products for one item. The CopyOnWriteArrayList catalog keeps iteration safe but does not make match then add atomic. I would key canonical creation by barcode in a ConcurrentHashMap with computeIfAbsent, or hold one lock around match and add. With no barcode, a later merge job must join the duplicates and move their prices.",
        level: "staff",
      },
      {
        question: "How do you test that a cheap expired price never wins?",
        answer: "RetailerPrice stamps System.currentTimeMillis in its constructor and isStale reads the same clock, so a test cannot create an old price. I would inject a Clock into RetailerPrice or pass lastUpdated in. Then add a cheap price, advance the fake clock past maxAgeHours, add a dearer fresh price, and assert getBestPrices returns only the fresh one. Also test the boundary. isStale uses a strict greater than, so a price exactly at maxAgeMs still counts as fresh.",
        level: "senior",
      },
      {
        question: "Retailers now quote in several currencies. What changes?",
        answer: "getBestPrices sorts by raw price and ignores RetailerPrice.currency, so a 900 euro row can beat a 950 dollar row wrongly. I would give BestPriceService a rate lookup interface and convert each fresh price to one display currency before the sort. Money should move from double to a long in minor units. The seam is the comparator, and RetailerPrice stays as the stored original. The failure mode is a missing or stale rate, so flag or skip those rows instead of guessing.",
        level: "senior",
      },
      {
        question: "The catalog reaches millions of products and feeds arrive in bulk. What do you fix first?",
        answer: "EntityMatcher.match loops over the whole catalog even for the barcode check, so it is O(n) today and not the O(1) lookup the diagram implies. The fuzzy pass then scores every title. I would keep a Map from barcode to NormalizedProduct for the first tier and bucket the fuzzy tier by brand so only that brand's titles are scored. PriceIndex also never removes stale rows, so lists grow without bound and every query sorts them again. Prune on write or with a sweeper.",
        level: "staff",
      },
      {
        question: "We want to try embeddings next to Jaccard and compare results first. How do you do it?",
        answer: "There is no matcher interface today, so calculateJaccard sits inside EntityMatcher. I would add a small scorer interface with a score method, move Jaccard into one implementation, and let match keep the barcode tier first and ask the scorer for the fuzzy tier. A shadow wrapper runs both scorers, returns the Jaccard answer, and logs disagreements. I would also pull the title cleaning into one method, because match and Normalizer.normalize each repeat the same regex and could drift apart.",
        level: "senior",
      },
    ],
  },
  title: "Price Comparison Engine",
  order: 89,
  sections: [
    {
      type: "requirements-scope",
      title: "Requirements & System Scope",
      icon: "✦",
      content: (
        <div className="stack-md">
          <section>
            <h3>Functional Specifications (In-Scope)</h3>
            <ul>
              <li><strong>Raw Data Ingestion</strong>: Aggregates real-time price feeds across diverse external retailers.</li>
              <li><strong>Smart Product Normalizer</strong>: Standardizes text, strips marketing fluff, and extracts brand metadata models.</li>
              <li><strong>Hybrid Entity Matcher</strong>: Employs exact barcode checks first, falling back to Jaccard word overlaps.</li>
              <li><strong>Real-time Staleness Evaluator</strong>: Skips prices that exceed the configured maximum age when a best-price query runs.</li>
            </ul>
          </section>
          <section>
            <h3>Out-of-Scope Boundaries</h3>
            <ul>
              <li><strong>Fulfillment Logistics Tracking</strong>: Excludes tracking carrier locations or warehouse inventory updates.</li>
              <li><strong>Voucher Coupon Scraping</strong>: Excludes scanning external voucher databases for local rebates.</li>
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
          <p>A raw retailer product flows through a normalizer and matcher into a canonical product, whose per-retailer prices live in an index that the best-price service queries. Field and method names mirror the code blueprint.</p>
          <AsciiDiagram diagram={`
Price Comparison Engine  ·  UML Class Diagram
========================================================================================================================

                                                          ┌──────────────────────────────────────────────────────┐
                                                          │                   BestPriceService                   │
                                                          ├──────────────────────────────────────────────────────┤
                                                          │ - priceIndex: PriceIndex                             │
                                                          │ - maxAgeMs: long                                     │
                                                          ├──────────────────────────────────────────────────────┤
                                                          │ + getBestPrices(canonicalId)  «AHA fresh then sort»  │
                                                          └───────────────────────────┬──────────────────────────┘
                                                                                      │
                           ┌──────────────────────────────────────────────────────────┴┬──────────────────────────────────────────────────────────┐
                           │ caller cleans                                             │ caller resolves                                          │ reads index
                           ▼                                                           ▼                                                          ▼
  ┌────────────────────────────────────────────────┐      ┌─────────────────────────────────────────────────────────┐      ┌─────────────────────────────────────────────┐
  │                   Normalizer                   │      │                      EntityMatcher                      │      │                 PriceIndex                  │
  ├────────────────────────────────────────────────┤      ├─────────────────────────────────────────────────────────┤      ├─────────────────────────────────────────────┤
  │ + normalize(rawTitle, barcode)  «strip noise»  │      │ + match(rawProduct, catalog)  «AHA barcode -> Jaccard»  │      │ - prices: Map<String, Map<retailer, Price>> │
  └────────────────────────────────────────────────┘      │ + calculateJaccard(s1, s2)                              │      ├─────────────────────────────────────────────┤
                                                          └─────────────────────────────────────────────────────────┘      │ + addPrice(id, price)  getPrices(id)        │
                                                                                                                           └─────────────────────────────────────────────┘
                                                                                      raw feed -> canonical -> timestamped prices
                                         ┌────────────────────────────────────────────┼─────────────────────────────────────────────┐
                                         │                                            │                                             │
                                         ▼                                            ▼                                             ▼
                      ┌────────────────────────────────────┐      ┌──────────────────────────────────────┐      ┌──────────────────────────────────────┐
                      │          RetailerProduct           │      │          NormalizedProduct           │      │            RetailerPrice             │
                      ├────────────────────────────────────┤      ├──────────────────────────────────────┤      ├──────────────────────────────────────┤
                      │ - retailerId, rawTitle: String     │      │ - canonicalId, cleanedTitle: String  │      │ - retailerId: String  price: double  │
                      │ - price: double  currency: String  │      │ - brand, model: String               │      │ - url: String  lastUpdated: long     │
                      │ - barcode, url: String             │      │ - barcode: String                    │      ├──────────────────────────────────────┤
                      └────────────────────────────────────┘      └──────────────────────────────────────┘      │ + isStale(maxAgeMs)  «TTL»           │
                                                                                                                └──────────────────────────────────────┘

  AHA: cleanest-first matching. Normalize (lowercase + strip 'unlocked/refurbished/...') turns text matching into a SET compare.
  Resolve by EXACT barcode (certain, O(1) key) BEFORE fuzzy Jaccard = |A∩B| / |A∪B| above a 0.65 threshold (bounds bad merges).
  Best-price query FILTERS stale prices by TTL first, THEN sorts ascending, so a cheap-but-stale price can never win.

  Note: BestPriceService only reads PriceIndex. The caller wires Normalizer, EntityMatcher and PriceIndex together.

  Legend:   ──▶ association    Jaccard = word-set overlap    TTL = max price age    barcode = exact identity key
`} />
          <ul>
            <li><strong>RetailerProduct and NormalizedProduct</strong>: The messy ingested listing versus the cleaned canonical entity with brand, model, and barcode.</li>
            <li><strong>Normalizer and EntityMatcher</strong>: Strip marketing noise, then resolve the listing to a canonical product by exact barcode first, fuzzy title second.</li>
            <li><strong>PriceIndex and BestPriceService</strong>: Store timestamped per-retailer prices and serve the freshest ascending-price list.</li>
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
            <li><strong>Factory Pattern</strong>: <code>Normalizer.normalize()</code> is a simple factory that constructs a cleaned <code>NormalizedProduct</code> with brand and model from a raw title and barcode.</li>
            <li><strong>Single Responsibility Principle</strong>: Normalizing, matching, price storage, and the best-price query each live in their own class.</li>
            <li><strong>Matching Order, Not Strategy</strong>: <code>EntityMatcher.match()</code> hard-codes the exact barcode lookup first and the Jaccard fallback second. There is no matcher interface, so a Levenshtein or embedding scorer would replace <code>calculateJaccard</code> in place.</li>
          </ul>
        </div>
      ),
    },
    {
      type: "algorithm",
      title: "Algorithm: Title Normalization, Two-Tier Entity Resolution & Freshest-Price Query",
      icon: "∑",
      content: (
        <div className="stack-md">
          <p>The hard part of price comparison is not sorting numbers. It is deciding that two differently worded listings are the same product and then keeping only prices that are still trustworthy.</p>
          <h3>Normalization As Noise Removal</h3>
          <p>Retailer titles are full of marketing noise: casing and suffixes like unlocked, model, refurbished, or oem. Normalization lowercases the title and cuts everything from the first of those tokens onward so comparison operates on a stable core string, and it extracts a brand so related listings cluster. The aha moment is that cleaning the input first turns an open-ended text problem into a much cheaper set comparison.</p>
          <h3>Two-Tier Entity Resolution</h3>
          <p>Matching runs cheapest-first. If a barcode is present it is an exact identifier, so a direct lookup resolves the product with certainty and zero ambiguity. Only when no barcode matches does the system fall back to fuzzy matching, computing Jaccard word overlap against canonical titles and accepting the best candidate above a confidence threshold. Trying the exact key before the fuzzy scan keeps the common case fast and the uncertain case bounded, and the threshold guards against sloppy merges.</p>
          <h3>Freshest-Price Query With Staleness</h3>
          <p>Prices decay. Each retailer price carries a timestamp, and the best-price query first filters out anything older than a configurable TTL, then sorts the survivors ascending. Filtering before sorting means a cheap but stale price never wins, so the answer reflects what a shopper could actually pay right now.</p>
          <ol>
            <li>Normalize the title by lowercasing and stripping marketing tokens.</li>
            <li>Resolve by exact barcode, then fall back to Jaccard title matching.</li>
            <li>Accept a fuzzy match only above the similarity threshold.</li>
            <li>Drop stale prices by TTL, then sort the rest ascending.</li>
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
          <h3>Entity Matching and Best-Price Query Workflow</h3>
          <ol>
            <li><strong>Ingest Feed</strong>: Receive raw data payload (Title, Barcode, Price, Retailer).</li>
            <li><strong>Clean the Title</strong>: <code>EntityMatcher.match()</code> lowercases the raw title and cuts it at the first unlocked, model, refurbished, or oem token. <code>Normalizer.normalize()</code> applies the same cleaning when a new canonical product is created, and also derives the brand and model.</li>
            <li><strong>Search the Catalog</strong>:
              <ol type="a">
                <li>If the feed has a barcode, scan the catalog for an identical barcode and return that canonical product.</li>
                <li>Otherwise compute Jaccard overlap against every canonical title and return the best one above 0.65.</li>
                <li>If nothing matches, <code>match()</code> returns null. The blueprint driver skips that feed, and creating a new canonical product is left to the caller.</li>
              </ol>
            </li>
            <li><strong>Index the Price</strong>: Add a <code>RetailerPrice</code> stamped with the current time under the canonical id. Stale entries stay in the list until a query skips them.</li>
            <li><strong>Serve Queries</strong>: <code>getBestPrices()</code> drops entries older than the maximum age and sorts the rest ascending, so the lowest fresh price comes first.</li>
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
            Feeds write prices while shoppers query them, so the price index is the only shared mutable state.
          </p>
          <ul>
            <li><strong>Java</strong>: <code>PriceIndex</code> holds a <code>ConcurrentHashMap</code> from canonical id to a per-retailer <code>ConcurrentHashMap</code>, so a new feed replaces that retailer&rsquo;s row, and <code>getPrices</code> hands a query a copied list that stays stable while feeds keep writing. <code>RetailerPrice</code> is immutable, and the demo catalog is a <code>CopyOnWriteArrayList</code> so matching never sees a half-updated list.</li>
            <li><strong>TypeScript and Python</strong>: Plain maps and lists with no locking. TypeScript is single-threaded, and Python would need a lock around <code>add_price</code> if feeds ran on threads. This limitation is deliberate to keep the blueprint short.</li>
            <li><strong>At scale</strong>: Sort prices in a concurrent skip list map and shard the catalog by brand so unrelated products match in parallel. The blueprints do not implement either.</li>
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
          <p>Production reference implementations demonstrating normalization cleanups, Jaccard matching, and price querying in Java, TypeScript, and Python.</p>
          <CodeTabs
            java={javaCode}
            typescript={typescriptCode}
            python={pythonCode}
          />
        </div>
      ),
    },
    {
      type: "interactive-simulator",
      title: "Interactive Simulator",
      icon: "❖",
      content: <Simulator />,
    },
    {
      type: "related-concepts",
      title: "Related Problems & Concepts",
      icon: "🔗",
      content: (
        <div className="stack-md">
          <p>A price comparison engine ingests, normalizes, de-duplicates by entity, and serves a ranked query, so it connects to other catalog and matching designs.</p>
          <h3>Related Machine Coding Problems</h3>
          <ul>
            <li><Link prefetch={false} href="/machine-coding/problems/88-review-system" className="content-internal-link">Review & Rating System</Link> shares Jaccard-based text matching and aggregation.</li>
            <li><Link prefetch={false} href="/machine-coding/problems/84-video-rec-engine" className="content-internal-link">Video Recommendation Engine</Link> shares ranked retrieval over a catalog.</li>
            <li><Link prefetch={false} href="/machine-coding/problems/86-inventory-advanced" className="content-internal-link">Inventory Management (Advanced)</Link> shares multi-source product state aggregation.</li>
          </ul>
          <h3>Design Patterns Used Here</h3>
          <ul>
            <li><Link prefetch={false} href="/machine-coding/design-patterns/factory" className="content-internal-link">Factory</Link> builds the cleaned canonical product from a raw listing.</li>
            <li><Link prefetch={false} href="/machine-coding/design-patterns/singleresponsibility" className="content-internal-link">Single Responsibility</Link> separates normalization, matching, and indexing.</li>
          </ul>
        </div>
      ),
    },
  ],
};

// Stateful React Simulator
interface SimCanonicalProduct {
  canonicalId: string;
  cleanedTitle: string;
  brand: string;
  model: string;
  barcode: string;
  prices: Record<string, { price: number; timestamp: number }>;
}

function Simulator() {
  const [canonicalCatalog, setCanonicalCatalog] = useState<SimCanonicalProduct[]>([
    {
      canonicalId: "CAN-IPHONE15",
      cleanedTitle: "apple iphone 15 pro 128gb",
      brand: "Apple",
      model: "iphone 15 pro 128gb",
      barcode: "195949018442",
      prices: {
        Amazon: { price: 999.00, timestamp: Date.now() },
        Walmart: { price: 979.99, timestamp: Date.now() }
      }
    },
    {
      canonicalId: "CAN-GALAXY24",
      cleanedTitle: "samsung galaxy s24 ultra 256gb",
      brand: "Samsung",
      model: "galaxy s24 ultra 256gb",
      barcode: "887276856117",
      prices: {
        BestBuy: { price: 1299.99, timestamp: Date.now() - 30 * 60 * 60 * 1000 }, // 30 hours old (stale)
        Amazon: { price: 1199.00, timestamp: Date.now() }
      }
    }
  ]);

  const [inputRetailer, setInputRetailer] = useState("Amazon");
  const [inputRawTitle, setInputRawTitle] = useState("Apple iPhone 15 Pro 128GB Unlocked Model A3102 Space Grey");
  const [inputBarcode, setInputBarcode] = useState("195949018442");
  const [inputPrice, setInputPrice] = useState(989.00);
  const [selectedProductId, setSelectedProductId] = useState("CAN-IPHONE15");
  const [maxAgeHours, setMaxAgeHours] = useState(24);
  const [logs, setLogs] = useState<string[]>(["🔄 Comparison engine initialized."]);

  // Clean raw title
  const normalizeTitle = (title: string) => {
    return title.toLowerCase()
      .replace(/\b(unlocked|model|refurbished|oem|unlocked model)\b.*/gi, "")
      .trim();
  };

  const calculateJaccard = (s1: string, s2: string) => {
    const words1 = new Set(s1.toLowerCase().split(/\s+/));
    const words2 = new Set(s2.toLowerCase().split(/\s+/));
    const intersection = new Set([...words1].filter(x => words2.has(x)));
    const union = new Set([...words1, ...words2]);
    return union.size === 0 ? 0 : intersection.size / union.size;
  };

  const handleIngest = (e: React.FormEvent) => {
    e.preventDefault();
    const newLogs: string[] = [];

    newLogs.push(`📥 Ingesting feed from ${inputRetailer}: "${inputRawTitle}"`);

    // 1. Normalize
    const cleaned = normalizeTitle(inputRawTitle);
    newLogs.push(`🧹 Normalization Complete: "${cleaned}"`);

    // 2. Entity Matching
    let matchedProd: SimCanonicalProduct | null = null;
    let matchType = "";

    // 2a. Barcode match
    if (inputBarcode) {
      matchedProd = canonicalCatalog.find(p => p.barcode === inputBarcode) || null;
      if (matchedProd) matchType = "Exact Barcode Match";
    }

    // 2b. Fuzzy Title match
    if (!matchedProd) {
      let bestSim = 0;
      canonicalCatalog.forEach(p => {
        const sim = calculateJaccard(cleaned, p.cleanedTitle);
        if (sim > 0.65 && sim > bestSim) {
          bestSim = sim;
          matchedProd = p;
        }
      });
      if (matchedProd) matchType = `Fuzzy Jaccard Match (sim: ${(bestSim * 100).toFixed(0)}%)`;
    }

    if (matchedProd) {
      newLogs.push(`🔗 Match Identified [${matchType}]: Canonical ID: ${matchedProd.canonicalId}`);
      // Update catalog entry with new prices
      const updatedCatalog = canonicalCatalog.map(p => {
        if (p.canonicalId === matchedProd!.canonicalId) {
          return {
            ...p,
            prices: {
              ...p.prices,
              [inputRetailer]: { price: inputPrice, timestamp: Date.now() }
            }
          };
        }
        return p;
      });
      setCanonicalCatalog(updatedCatalog);
    } else {
      newLogs.push(`➕ No matches identified. Spawning new Canonical Entity in Catalog!`);
      const newId = "CAN-" + Math.random().toString(36).substring(2, 6).toUpperCase();
      let brand = "Generic";
      if (cleaned.includes("apple") || cleaned.includes("iphone")) brand = "Apple";
      else if (cleaned.includes("samsung") || cleaned.includes("galaxy")) brand = "Samsung";

      const newProd: SimCanonicalProduct = {
        canonicalId: newId,
        cleanedTitle: cleaned,
        brand,
        model: cleaned,
        barcode: inputBarcode,
        prices: {
          [inputRetailer]: { price: inputPrice, timestamp: Date.now() }
        }
      };
      setCanonicalCatalog(prev => [...prev, newProd]);
      setSelectedProductId(newId);
    }

    setLogs(prev => [...newLogs, ...prev]);
  };

  const getActivePricesForSelected = () => {
    const prod = canonicalCatalog.find(p => p.canonicalId === selectedProductId);
    if (!prod) return [];

    const now = Date.now();
    const limit = maxAgeHours * 60 * 60 * 1000;

    return Object.entries(prod.prices).map(([retailer, data]) => {
      const ageHours = (now - data.timestamp) / (60 * 60 * 1000);
      const isStale = ageHours > maxAgeHours;
      return {
        retailer,
        price: data.price,
        ageHours: Number(ageHours.toFixed(1)),
        isStale
      };
    }).sort((a, b) => a.price - b.price);
  };

  const handleUpdatePriceTime = (retailerName: string) => {
    // Set selected price date to yesterday (to simulate staleness)
    setCanonicalCatalog(prev =>
      prev.map(p => {
        if (p.canonicalId === selectedProductId && p.prices[retailerName]) {
          return {
            ...p,
            prices: {
              ...p.prices,
              [retailerName]: {
                ...p.prices[retailerName],
                timestamp: Date.now() - 30 * 60 * 60 * 1000 // 30 hours old
              }
            }
          };
        }
        return p;
      })
    );
    setLogs(prev => [`🔧 Simulated price updates for ${retailerName} set to STALE (30 hours old).`, ...prev]);
  };

  const activePrices = getActivePricesForSelected();
  const selectedProduct = canonicalCatalog.find(p => p.canonicalId === selectedProductId);

  const handleResetCatalog = () => {
    setCanonicalCatalog([
      {
        canonicalId: "CAN-IPHONE15",
        cleanedTitle: "apple iphone 15 pro 128gb",
        brand: "Apple",
        model: "iphone 15 pro 128gb",
        barcode: "195949018442",
        prices: {
          Amazon: { price: 999.00, timestamp: Date.now() },
          Walmart: { price: 979.99, timestamp: Date.now() }
        }
      },
      {
        canonicalId: "CAN-GALAXY24",
        cleanedTitle: "samsung galaxy s24 ultra 256gb",
        brand: "Samsung",
        model: "galaxy s24 ultra 256gb",
        barcode: "887276856117",
        prices: {
          BestBuy: { price: 1299.99, timestamp: Date.now() - 30 * 60 * 60 * 1000 },
          Amazon: { price: 1199.00, timestamp: Date.now() }
        }
      }
    ]);
    setSelectedProductId("CAN-IPHONE15");
    setLogs(["🔄 Simulator Catalog reset successfully."]);
  };

  return (
    <div style={{
      padding: "24px",
      background: "rgba(15, 17, 26, 0.95)",
      borderRadius: "16px",
      border: "1px solid rgba(255, 255, 255, 0.08)",
      color: "#f1f5f9",
      fontFamily: "Inter, sans-serif"
    }}>

      {/* Header */}
      <div style={{ display: "flex", justifyContent: "space-between", alignItems: "center", marginBottom: "24px" }}>
        <div>
          <h2 style={{ fontSize: "1.5rem", fontWeight: 700, color: "#fff", margin: 0, display: "flex", alignItems: "center", gap: "10px" }}>
            <span style={{ color: "#38bdf8" }}>❖</span> Price Comparison and Entity Normalizer Simulator
          </h2>
          <p style={{ color: "#94a3b8", fontSize: "0.85rem", marginTop: "4px" }}>
            Clean marketing strings, match products using barcodes, calculate Jaccard similarities, and purge stale feeds.
          </p>
        </div>
        <button onClick={handleResetCatalog} style={{
          background: "rgba(255,255,255,0.08)", border: "none", color: "#fff", padding: "8px 14px", borderRadius: "8px", fontSize: "0.8rem", cursor: "pointer"
        }}>🔄 Reset Catalog</button>
      </div>

      {/* Grid Layout */}
      <div style={{ display: "grid", gridTemplateColumns: "1.2fr 1fr", gap: "24px" }}>

        {/* Left Side: Ingest Forms & Logs */}
        <div style={{ display: "flex", flexDirection: "column", gap: "20px" }}>

          {/* Feed Ingest Form */}
          <div style={{
            background: "rgba(255, 255, 255, 0.02)",
            border: "1px solid rgba(255, 255, 255, 0.08)",
            borderRadius: "12px",
            padding: "20px"
          }}>
            <h3 style={{ fontSize: "1.1rem", color: "#38bdf8", margin: "0 0 16px 0" }}>📥 Ingest Retailer Pricing Feed</h3>

            <form onSubmit={handleIngest} style={{ display: "grid", gridTemplateColumns: "1fr 1fr", gap: "14px" }}>
              <div>
                <label style={{ fontSize: "0.8rem", color: "#94a3b8", display: "block", marginBottom: "6px" }}>Retailer Source</label>
                <select value={inputRetailer} onChange={(e) => setInputRetailer(e.target.value)} style={{
                  width: "100%", background: "rgba(0,0,0,0.3)", border: "1px solid rgba(255,255,255,0.15)", color: "#fff", padding: "8px 12px", borderRadius: "6px", fontSize: "0.85rem", outline: "none"
                }}>
                  <option value="Amazon">Amazon</option>
                  <option value="Walmart">Walmart</option>
                  <option value="Target">Target</option>
                  <option value="BestBuy">Best Buy</option>
                </select>
              </div>

              <div>
                <label style={{ fontSize: "0.8rem", color: "#94a3b8", display: "block", marginBottom: "6px" }}>Feed Price ($)</label>
                <input type="number" step="0.01" min="1" value={inputPrice} onChange={(e) => setInputPrice(Number(e.target.value))} style={{
                  width: "100%", background: "rgba(0,0,0,0.3)", border: "1px solid rgba(255,255,255,0.15)", color: "#fff", padding: "8px 12px", borderRadius: "6px", fontSize: "0.85rem", outline: "none"
                }} />
              </div>

              <div style={{ gridColumn: "span 2" }}>
                <label style={{ fontSize: "0.8rem", color: "#94a3b8", display: "block", marginBottom: "6px" }}>Raw Title Listing</label>
                <input type="text" value={inputRawTitle} onChange={(e) => setInputRawTitle(e.target.value)} style={{
                  width: "100%", background: "rgba(0,0,0,0.3)", border: "1px solid rgba(255,255,255,0.15)", color: "#fff", padding: "8px 12px", borderRadius: "6px", fontSize: "0.85rem", outline: "none"
                }} />
              </div>

              <div style={{ gridColumn: "span 2" }}>
                <label style={{ fontSize: "0.8rem", color: "#94a3b8", display: "block", marginBottom: "6px" }}>Barcode / UPC (Optional)</label>
                <input type="text" value={inputBarcode} onChange={(e) => setInputBarcode(e.target.value)} style={{
                  width: "100%", background: "rgba(0,0,0,0.3)", border: "1px solid rgba(255,255,255,0.15)", color: "#fff", padding: "8px 12px", borderRadius: "6px", fontSize: "0.85rem", outline: "none"
                }} />
              </div>

              <button type="submit" style={{
                gridColumn: "span 2", background: "#0284c7", color: "#fff", border: "none", padding: "10px", borderRadius: "8px", fontWeight: "bold", cursor: "pointer", transition: "background 0.2s"
              }}>⚡ Ingest and Normalize Feed</button>

            </form>
          </div>

          {/* Normalization & Processing Logs */}
          <div style={{
            background: "rgba(0,0,0,0.3)",
            border: "1px solid rgba(255,255,255,0.08)",
            borderRadius: "12px",
            padding: "20px"
          }}>
            <h4 style={{ margin: "0 0 12px 0", fontSize: "0.9rem", color: "#38bdf8", display: "flex", justifyContent: "space-between", alignItems: "center" }}>
              <span>📜 Processing and Matching Engine Logs</span>
              <button onClick={() => setLogs([])} style={{ background: "none", border: "none", color: "#64748b", cursor: "pointer", fontSize: "0.75rem" }}>Clear</button>
            </h4>
            <div style={{
              height: "150px",
              overflowY: "auto",
              fontSize: "0.75rem",
              fontFamily: "monospace",
              color: "#a7f3d0",
              display: "flex",
              flexDirection: "column",
              gap: "4px"
            }}>
              {logs.length === 0 ? (
                <div style={{ color: "#64748b", textAlign: "center", paddingTop: "45px" }}>No logs recorded yet. Ingest a raw feed above!</div>
              ) : (
                logs.map((log, idx) => (
                  <div key={idx} style={{ whiteSpace: "pre-wrap" }}>{log}</div>
                ))
              )}
            </div>
          </div>

        </div>

        {/* Right Side: Catalog & Prices */}
        <div style={{ display: "flex", flexDirection: "column", gap: "20px" }}>

          {/* Canonical catalog selector */}
          <div style={{
            background: "rgba(255, 255, 255, 0.02)",
            border: "1px solid rgba(255, 255, 255, 0.08)",
            borderRadius: "12px",
            padding: "20px"
          }}>
            <h3 style={{ fontSize: "1.1rem", color: "#38bdf8", margin: "0 0 12px 0" }}>📂 Canonical Index Catalog</h3>
            <label style={{ fontSize: "0.8rem", color: "#94a3b8", display: "block", marginBottom: "6px" }}>Select Canonical Product</label>
            <select value={selectedProductId} onChange={(e) => setSelectedProductId(e.target.value)} style={{
              width: "100%", background: "rgba(0,0,0,0.3)", border: "1px solid rgba(255,255,255,0.15)", color: "#fff", padding: "8px 12px", borderRadius: "6px", fontSize: "0.85rem", outline: "none"
            }}>
              {canonicalCatalog.map(p => (
                <option key={p.canonicalId} value={p.canonicalId}>{p.brand} - {p.cleanedTitle} ({p.canonicalId})</option>
              ))}
            </select>

            {selectedProduct && (
              <div style={{ marginTop: "12px", fontSize: "0.8rem", background: "rgba(0,0,0,0.2)", padding: "10px", borderRadius: "6px" }}>
                <div><strong>Brand:</strong> {selectedProduct.brand}</div>
                <div><strong>Model:</strong> {selectedProduct.model}</div>
                <div><strong>UPC Barcode:</strong> {selectedProduct.barcode || "N/A"}</div>
              </div>
            )}
          </div>

          {/* Pricing matrix with Staleness checks */}
          <div style={{
            background: "rgba(255, 255, 255, 0.02)",
            border: "1px solid rgba(255, 255, 255, 0.08)",
            borderRadius: "12px",
            padding: "20px"
          }}>
            <div style={{ display: "flex", justifyContent: "space-between", alignItems: "center", marginBottom: "16px" }}>
              <h3 style={{ fontSize: "1.1rem", color: "#38bdf8", margin: 0 }}>📊 Retailer Prices Array</h3>

              {/* Staleness Threshold Slider */}
              <div style={{ display: "flex", alignItems: "center", gap: "8px" }}>
                <span style={{ fontSize: "0.75rem", color: "#64748b" }}>Max Age: {maxAgeHours}h</span>
                <input type="range" min="1" max="48" step="1" value={maxAgeHours} onChange={(e) => setMaxAgeHours(Number(e.target.value))} style={{ width: "80px", accentColor: "#38bdf8", cursor: "pointer" }} />
              </div>
            </div>

            {activePrices.length === 0 ? (
              <div style={{ textAlign: "center", color: "#64748b", padding: "30px", background: "rgba(0,0,0,0.2)", borderRadius: "8px" }}>No active pricing matches for selected item.</div>
            ) : (
              <div style={{ display: "flex", flexDirection: "column", gap: "10px" }}>
                {activePrices.map((p, idx) => (
                  <div key={p.retailer} style={{
                    background: p.isStale ? "rgba(239, 68, 68, 0.04)" : "rgba(255,255,255,0.03)",
                    border: p.isStale ? "1px solid rgba(239, 68, 68, 0.15)" : "1px solid rgba(255,255,255,0.06)",
                    padding: "10px 14px",
                    borderRadius: "8px",
                    display: "flex",
                    justifyContent: "space-between",
                    alignItems: "center",
                    opacity: p.isStale ? 0.6 : 1
                  }}>
                    <div>
                      <div style={{ display: "flex", alignItems: "center", gap: "8px" }}>
                        <span style={{ fontWeight: "bold", fontSize: "0.85rem" }}>{p.retailer}</span>
                        {idx === 0 && !p.isStale && (
                          <span style={{ background: "rgba(16, 185, 129, 0.15)", color: "#34d399", padding: "1px 4px", borderRadius: "3px", fontSize: "0.6rem" }}>Best Price</span>
                        )}
                        {p.isStale && (
                          <span style={{ background: "rgba(239, 68, 68, 0.15)", color: "#f87171", padding: "1px 4px", borderRadius: "3px", fontSize: "0.6rem" }}>Stale (Filtered)</span>
                        )}
                      </div>
                      <span style={{ fontSize: "0.7rem", color: "#64748b" }}>Age: {p.ageHours} hours ago</span>
                    </div>

                    <div style={{ display: "flex", alignItems: "center", gap: "10px" }}>
                      <span style={{ fontSize: "1.1rem", fontWeight: "bold", color: p.isStale ? "#ef4444" : "#10b981" }}>${p.price.toFixed(2)}</span>
                      {!p.isStale && (
                        <button onClick={() => handleUpdatePriceTime(p.retailer)} style={{
                          background: "none", border: "none", color: "#64748b", cursor: "pointer", fontSize: "0.75rem"
                        }}>⏱️ Fail</button>
                      )}
                    </div>
                  </div>
                ))}
              </div>
            )}
          </div>

        </div>

      </div>

    </div>
  );
}
