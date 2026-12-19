"use client";

import type { ProblemContent } from "@/content/content-types";
import { CodeTabs } from "@/content/components";
import React, { useState, useMemo } from "react";
import { AsciiDiagram } from "@/components/ascii-diagram";
import Link from "@/components/link";

export const title = "Discount Engine";
export const summary = "Design a discount engine that applies multiple promotion types (percentage off, flat off, free shipping, BOGO) to an order, enforces stacking rules, and atomically tracks usage limits.";
export const category = "Commerce";
export const difficulty = 3;
export const keyFocus = "Stacking Policy, Atomic Usage";

const javaCode = `// ─── JAVA BLUEPRINT ──────────────────────────────────────────────────────────
import java.util.*;
import java.util.concurrent.*;
import java.util.concurrent.atomic.AtomicInteger;

enum PromotionType {
    PERCENTAGE, FLAT_OFF, FREE_SHIPPING, BOGO
}

enum StackingGroup {
    CART_TOTAL, ITEM_LEVEL, SHIPPING
}

enum StackingPolicy {
    EXCLUSIVE,    // Only the single largest discount applies
    ADDITIVE,     // Every non-exclusive promotion stacks, an exclusive promotion never applies
    BEST_DEAL     // The larger of the best exclusive promotion and the stack of non-exclusive ones
}

class OrderItem {
    private final String itemId;
    private final String category;
    private final double unitPrice;
    private final int quantity;

    public OrderItem(String itemId, String category, double unitPrice, int quantity) {
        this.itemId = itemId;
        this.category = category;
        this.unitPrice = unitPrice;
        this.quantity = quantity;
    }

    public String getItemId() { return itemId; }
    public String getCategory() { return category; }
    public double getUnitPrice() { return unitPrice; }
    public int getQuantity() { return quantity; }
    public double getTotalPrice() { return unitPrice * quantity; }
}

class OrderContext {
    private final String orderId;
    private final String userId;
    private final List<OrderItem> items;
    private final double shippingCost;

    public OrderContext(String orderId, String userId, List<OrderItem> items, double shippingCost) {
        this.orderId = orderId;
        this.userId = userId;
        this.items = items;
        this.shippingCost = shippingCost;
    }

    public String getOrderId() { return orderId; }
    public String getUserId() { return userId; }
    public List<OrderItem> getItems() { return items; }
    public double getShippingCost() { return shippingCost; }
    
    public double getCartSubtotal() {
        return items.stream().mapToDouble(OrderItem::getTotalPrice).sum();
    }
}

class Promotion {
    private final String id;
    private final String code;
    private final PromotionType type;
    private final double value; // Percentage rate (e.g. 0.1) or Flat amount
    private final String targetCategory; // Optional category filter
    private final double minSpendRequirement;
    private final StackingGroup stackingGroup;
    private final boolean isExclusive;
    private final AtomicInteger globalUsageLimit;

    public Promotion(String id, String code, PromotionType type, double value, 
                     String targetCategory, double minSpend, StackingGroup group, 
                     boolean isExclusive, int limit) {
        this.id = id;
        this.code = code;
        this.type = type;
        this.value = value;
        this.targetCategory = targetCategory;
        this.minSpendRequirement = minSpend;
        this.stackingGroup = group;
        this.isExclusive = isExclusive;
        this.globalUsageLimit = new AtomicInteger(limit);
    }

    public String getId() { return id; }
    public String getCode() { return code; }
    public PromotionType getType() { return type; }
    public double getValue() { return value; }
    public String getTargetCategory() { return targetCategory; }
    public double getMinSpendRequirement() { return minSpendRequirement; }
    public StackingGroup getStackingGroup() { return stackingGroup; }
    public boolean isExclusive() { return isExclusive; }
    
    public int getRemainingLimit() { return globalUsageLimit.get(); }
    
    public boolean tryAcquireUsage() {
        while (true) {
            int current = globalUsageLimit.get();
            if (current <= 0) return false;
            if (globalUsageLimit.compareAndSet(current, current - 1)) {
                return true;
            }
        }
    }

    public void releaseUsage() {
        globalUsageLimit.incrementAndGet();
    }
}

class DiscountResult {
    private final Promotion promotion;
    private final double discountAmount;
    private final String description;

    public DiscountResult(Promotion promotion, double discountAmount, String description) {
        this.promotion = promotion;
        this.discountAmount = discountAmount;
        this.description = description;
    }

    public Promotion getPromotion() { return promotion; }
    public double getDiscountAmount() { return discountAmount; }
    public String getDescription() { return description; }
}

interface DiscountStrategy {
    DiscountResult calculateDiscount(OrderContext order, Promotion promo, double currentSubtotal);
}

class PercentageDiscountStrategy implements DiscountStrategy {
    @Override
    public DiscountResult calculateDiscount(OrderContext order, Promotion promo, double currentSubtotal) {
        if (currentSubtotal < promo.getMinSpendRequirement()) {
            return new DiscountResult(promo, 0.0, "Min spend requirement not met");
        }
        
        double discount = 0.0;
        if (promo.getTargetCategory() != null) {
            double categoryTotal = order.getItems().stream()
                .filter(i -> i.getCategory().equalsIgnoreCase(promo.getTargetCategory()))
                .mapToDouble(OrderItem::getTotalPrice).sum();
            discount = categoryTotal * promo.getValue();
        } else {
            discount = currentSubtotal * promo.getValue();
        }
        return new DiscountResult(promo, discount, String.format("%.0f%% discount applied", promo.getValue() * 100));
    }
}

class FlatDiscountStrategy implements DiscountStrategy {
    @Override
    public DiscountResult calculateDiscount(OrderContext order, Promotion promo, double currentSubtotal) {
        if (currentSubtotal < promo.getMinSpendRequirement()) {
            return new DiscountResult(promo, 0.0, "Min spend requirement not met");
        }
        double discount = Math.min(currentSubtotal, promo.getValue());
        return new DiscountResult(promo, discount, String.format("Flat $%.2f off total", promo.getValue()));
    }
}

class FreeShippingStrategy implements DiscountStrategy {
    @Override
    public DiscountResult calculateDiscount(OrderContext order, Promotion promo, double currentSubtotal) {
        if (currentSubtotal < promo.getMinSpendRequirement()) {
            return new DiscountResult(promo, 0.0, "Min spend requirement not met");
        }
        return new DiscountResult(promo, order.getShippingCost(), "Free Shipping Applied");
    }
}

class BogoStrategy implements DiscountStrategy {
    @Override
    public DiscountResult calculateDiscount(OrderContext order, Promotion promo, double currentSubtotal) {
        double discount = 0.0;
        for (OrderItem item : order.getItems()) {
            if (promo.getTargetCategory() == null || item.getCategory().equalsIgnoreCase(promo.getTargetCategory())) {
                int freePairs = item.getQuantity() / 2;
                discount += freePairs * item.getUnitPrice();
            }
        }
        return new DiscountResult(promo, discount, "BOGO Category Promotion Applied");
    }
}

class UsageGuard {
    private final Map<String, Set<String>> userPromoRedemptions = new ConcurrentHashMap<>();

    public boolean checkAndTrackUserLimit(String userId, String promoId) {
        Set<String> redeemed = userPromoRedemptions.computeIfAbsent(userId, k -> ConcurrentHashMap.newKeySet());
        return redeemed.add(promoId);
    }

    public void releaseUserRedemption(String userId, String promoId) {
        Set<String> redeemed = userPromoRedemptions.get(userId);
        if (redeemed != null) {
            redeemed.remove(promoId);
        }
    }
}

class DiscountEngine {
    private final Map<PromotionType, DiscountStrategy> strategies = new HashMap<>();
    private final UsageGuard usageGuard = new UsageGuard();

    public DiscountEngine() {
        strategies.put(PromotionType.PERCENTAGE, new PercentageDiscountStrategy());
        strategies.put(PromotionType.FLAT_OFF, new FlatDiscountStrategy());
        strategies.put(PromotionType.FREE_SHIPPING, new FreeShippingStrategy());
        strategies.put(PromotionType.BOGO, new BogoStrategy());
    }

    public List<DiscountResult> calculateBestDiscounts(OrderContext order, List<Promotion> activePromotions, StackingPolicy policy) {
        List<DiscountResult> applicable = new ArrayList<>();
        double subtotal = order.getCartSubtotal();

        for (Promotion promo : activePromotions) {
            if (promo.getRemainingLimit() <= 0) continue;
            DiscountStrategy strategy = strategies.get(promo.getType());
            if (strategy != null) {
                DiscountResult res = strategy.calculateDiscount(order, promo, subtotal);
                if (res.getDiscountAmount() > 0) {
                    applicable.add(res);
                }
            }
        }

        if (applicable.isEmpty()) return Collections.emptyList();

        List<DiscountResult> finalSelection = new ArrayList<>();

        if (policy == StackingPolicy.EXCLUSIVE) {
            applicable.stream()
                .max(Comparator.comparingDouble(DiscountResult::getDiscountAmount))
                .ifPresent(finalSelection::add);
        } 
        else if (policy == StackingPolicy.BEST_DEAL) {
            // Keep the larger saving: the best single exclusive promotion or the stack of all non-exclusive ones
            List<DiscountResult> stacked = new ArrayList<>();
            double stackedTotal = 0.0;
            DiscountResult bestExclusive = null;
            for (DiscountResult res : applicable) {
                if (res.getPromotion().isExclusive()) {
                    if (bestExclusive == null || res.getDiscountAmount() > bestExclusive.getDiscountAmount()) {
                        bestExclusive = res;
                    }
                } else {
                    stacked.add(res);
                    stackedTotal += res.getDiscountAmount();
                }
            }
            if (bestExclusive != null && bestExclusive.getDiscountAmount() > stackedTotal) {
                finalSelection.add(bestExclusive);
            } else {
                finalSelection.addAll(stacked);
            }
        }
        else if (policy == StackingPolicy.ADDITIVE) {
            // An exclusive promotion never combines with anything, so ADDITIVE stacks only the non-exclusive ones
            applicable.stream().filter(r -> !r.getPromotion().isExclusive()).forEach(finalSelection::add);
        }

        return finalSelection;
    }

    public boolean checkout(OrderContext order, List<DiscountResult> appliedDiscounts) {
        List<Promotion> acquiredPromos = new ArrayList<>();
        boolean success = true;

        try {
            for (DiscountResult res : appliedDiscounts) {
                Promotion promo = res.getPromotion();
                if (!usageGuard.checkAndTrackUserLimit(order.getUserId(), promo.getId())) {
                    success = false;
                    break;
                }
                if (!promo.tryAcquireUsage()) {
                    usageGuard.releaseUserRedemption(order.getUserId(), promo.getId());
                    success = false;
                    break;
                }
                acquiredPromos.add(promo);
            }

            if (!success) {
                rollback(order.getUserId(), acquiredPromos);
                return false;
            }

            boolean paymentSuccess = processPayment(order);
            if (!paymentSuccess) {
                throw new RuntimeException("Payment Failed");
            }
            return true;

        } catch (Exception e) {
            rollback(order.getUserId(), acquiredPromos);
            return false;
        }
    }

    private void rollback(String userId, List<Promotion> acquiredPromos) {
        for (Promotion acquired : acquiredPromos) {
            acquired.releaseUsage();
            usageGuard.releaseUserRedemption(userId, acquired.getId());
        }
    }

    private boolean processPayment(OrderContext order) {
        return true; 
    }
}

public class Main {
    public static void main(String[] args) {
        System.out.println("=== JAVA DISCOUNT ENGINE SIMULATION ===");
        DiscountEngine engine = new DiscountEngine();

        List<OrderItem> items = Arrays.asList(
            new OrderItem("item1", "Electronics", 200.0, 1),
            new OrderItem("item2", "Apparel", 50.0, 2)
        );
        OrderContext order = new OrderContext("ORD123", "USER_A", items, 15.0);

        List<Promotion> promos = Arrays.asList(
            new Promotion("P1", "ELEC10", PromotionType.PERCENTAGE, 0.1, "Electronics", 100.0, StackingGroup.ITEM_LEVEL, false, 5),
            new Promotion("P2", "FLAT20", PromotionType.FLAT_OFF, 20.0, null, 150.0, StackingGroup.CART_TOTAL, false, 10),
            new Promotion("P3", "FREESHIP", PromotionType.FREE_SHIPPING, 0.0, null, 50.0, StackingGroup.SHIPPING, false, 2),
            // Exclusive and worth 45, which is less than the 55 the stack saves, so BEST_DEAL keeps the stack
            new Promotion("P4", "VIP15", PromotionType.PERCENTAGE, 0.15, null, 100.0, StackingGroup.CART_TOTAL, true, 5)
        );

        System.out.println("Calculating best discounts under StackingPolicy.BEST_DEAL...");
        List<DiscountResult> applied = engine.calculateBestDiscounts(order, promos, StackingPolicy.BEST_DEAL);

        for (DiscountResult discount : applied) {
            System.out.println(" - Applied promo: " + discount.getPromotion().getCode() + " | Discount: $" + discount.getDiscountAmount() + " (" + discount.getDescription() + ")");
        }

        boolean checkoutSuccess = engine.checkout(order, applied);
        System.out.println("Checkout status: " + (checkoutSuccess ? "SUCCESS" : "FAILED"));
        System.out.println("Remaining limits: P1=" + promos.get(0).getRemainingLimit() + ", P2=" + promos.get(1).getRemainingLimit());
        System.out.println("=== END OF JAVA SIMULATION ===");
    }
}`;

const typescriptCode = `// ─── TYPESCRIPT BLUEPRINT ────────────────────────────────────────────────────
export enum PromotionType {
  PERCENTAGE = "PERCENTAGE",
  FLAT_OFF = "FLAT_OFF",
  FREE_SHIPPING = "FREE_SHIPPING",
  BOGO = "BOGO"
}

export enum StackingGroup {
  CART_TOTAL = "CART_TOTAL",
  ITEM_LEVEL = "ITEM_LEVEL",
  SHIPPING = "SHIPPING"
}

export enum StackingPolicy {
  EXCLUSIVE = "EXCLUSIVE",
  ADDITIVE = "ADDITIVE",
  BEST_DEAL = "BEST_DEAL"
}

export interface OrderItem {
  itemId: string;
  category: string;
  unitPrice: number;
  quantity: number;
}

export interface OrderContext {
  orderId: string;
  userId: string;
  items: OrderItem[];
  shippingCost: number;
}

export class Promotion {
  private remainingLimit: number;

  constructor(
    public id: string,
    public code: string,
    public type: PromotionType,
    public value: number,
    public targetCategory: string | null,
    public minSpendRequirement: number,
    public stackingGroup: StackingGroup,
    public isExclusive: boolean,
    public limit: number
  ) {
    this.remainingLimit = limit;
  }

  public getRemainingLimit(): number {
    return this.remainingLimit;
  }

  public tryAcquireUsage(): boolean {
    if (this.remainingLimit <= 0) return false;
    this.remainingLimit--;
    return true;
  }

  public releaseUsage(): void {
    this.remainingLimit++;
  }
}

export interface DiscountResult {
  promotion: Promotion;
  discountAmount: number;
  description: string;
}

export interface DiscountStrategy {
  calculateDiscount(order: OrderContext, promo: Promotion, currentSubtotal: number): DiscountResult;
}

export class PercentageDiscountStrategy implements DiscountStrategy {
  public calculateDiscount(order: OrderContext, promo: Promotion, currentSubtotal: number): DiscountResult {
    if (currentSubtotal < promo.minSpendRequirement) {
      return { promotion: promo, discountAmount: 0, description: "Min spend requirement not met" };
    }
    let discount = 0;
    if (promo.targetCategory) {
      const categoryTotal = order.items
        .filter(item => item.category.toLowerCase() === promo.targetCategory?.toLowerCase())
        .reduce((sum, item) => sum + item.unitPrice * item.quantity, 0);
      discount = categoryTotal * promo.value;
    } else {
      discount = currentSubtotal * promo.value;
    }
    return { promotion: promo, discountAmount: discount, description: (promo.value * 100) + "% discount applied" };
  }
}

export class FlatDiscountStrategy implements DiscountStrategy {
  public calculateDiscount(order: OrderContext, promo: Promotion, currentSubtotal: number): DiscountResult {
    if (currentSubtotal < promo.minSpendRequirement) {
      return { promotion: promo, discountAmount: 0, description: "Min spend requirement not met" };
    }
    const discount = Math.min(currentSubtotal, promo.value);
    return { promotion: promo, discountAmount: discount, description: "Flat $" + promo.value + " off total" };
  }
}

export class FreeShippingStrategy implements DiscountStrategy {
  public calculateDiscount(order: OrderContext, promo: Promotion, currentSubtotal: number): DiscountResult {
    if (currentSubtotal < promo.minSpendRequirement) {
      return { promotion: promo, discountAmount: 0, description: "Min spend requirement not met" };
    }
    return { promotion: promo, discountAmount: order.shippingCost, description: "Free Shipping Applied" };
  }
}

export class BogoStrategy implements DiscountStrategy {
  public calculateDiscount(order: OrderContext, promo: Promotion, currentSubtotal: number): DiscountResult {
    let discount = 0;
    for (const item of order.items) {
      if (!promo.targetCategory || item.category.toLowerCase() === promo.targetCategory.toLowerCase()) {
        const freePairs = Math.floor(item.quantity / 2);
        discount += freePairs * item.unitPrice;
      }
    }
    return { promotion: promo, discountAmount: discount, description: "BOGO Category Promotion Applied" };
  }
}

export class UsageGuard {
  private userPromoRedemptions = new Map<string, Set<string>>();

  public checkAndTrackUserLimit(userId: string, promoId: string): boolean {
    if (!this.userPromoRedemptions.has(userId)) {
      this.userPromoRedemptions.set(userId, new Set<string>());
    }
    const redeemed = this.userPromoRedemptions.get(userId)!;
    if (redeemed.has(promoId)) return false;
    redeemed.add(promoId);
    return true;
  }

  public releaseUserRedemption(userId: string, promoId: string): void {
    const redeemed = this.userPromoRedemptions.get(userId);
    if (redeemed) {
      redeemed.delete(promoId);
    }
  }
}

export class DiscountEngine {
  private strategies = new Map<PromotionType, DiscountStrategy>();
  private usageGuard = new UsageGuard();

  constructor() {
    this.strategies.set(PromotionType.PERCENTAGE, new PercentageDiscountStrategy());
    this.strategies.set(PromotionType.FLAT_OFF, new FlatDiscountStrategy());
    this.strategies.set(PromotionType.FREE_SHIPPING, new FreeShippingStrategy());
    this.strategies.set(PromotionType.BOGO, new BogoStrategy());
  }

  public calculateBestDiscounts(
    order: OrderContext, 
    activePromotions: Promotion[], 
    policy: StackingPolicy
  ): DiscountResult[] {
    const subtotal = order.items.reduce((sum, item) => sum + item.unitPrice * item.quantity, 0);
    const applicable: DiscountResult[] = [];

    for (const promo of activePromotions) {
      if (promo.getRemainingLimit() <= 0) continue;
      const strategy = this.strategies.get(promo.type);
      if (strategy) {
        const res = strategy.calculateDiscount(order, promo, subtotal);
        if (res.discountAmount > 0) {
          applicable.push(res);
        }
      }
    }

    if (applicable.length === 0) return [];

    const finalSelection: DiscountResult[] = [];

    if (policy === StackingPolicy.EXCLUSIVE) {
      applicable.sort((a, b) => b.discountAmount - a.discountAmount);
      if (applicable[0]) finalSelection.push(applicable[0]);
    } 
    else if (policy === StackingPolicy.BEST_DEAL) {
      // Keep the larger saving: the best single exclusive promotion or the stack of all non-exclusive ones
      const stacked = applicable.filter(r => !r.promotion.isExclusive);
      const stackedTotal = stacked.reduce((sum, r) => sum + r.discountAmount, 0);
      const bestExclusive = applicable
        .filter(r => r.promotion.isExclusive)
        .sort((a, b) => b.discountAmount - a.discountAmount)[0];
      if (bestExclusive && bestExclusive.discountAmount > stackedTotal) {
        finalSelection.push(bestExclusive);
      } else {
        finalSelection.push(...stacked);
      }
    }
    else if (policy === StackingPolicy.ADDITIVE) {
      // An exclusive promotion never combines with anything, so ADDITIVE stacks only the non-exclusive ones
      finalSelection.push(...applicable.filter(r => !r.promotion.isExclusive));
    }

    return finalSelection;
  }

  public checkout(order: OrderContext, appliedDiscounts: DiscountResult[]): boolean {
    const acquiredPromos: Promotion[] = [];
    let success = true;

    try {
      for (const res of appliedDiscounts) {
        const promo = res.promotion;
        if (!this.usageGuard.checkAndTrackUserLimit(order.userId, promo.id)) {
          success = false;
          break;
        }
        if (!promo.tryAcquireUsage()) {
          this.usageGuard.releaseUserRedemption(order.userId, promo.id);
          success = false;
          break;
        }
        acquiredPromos.push(promo);
      }

      if (!success) {
        this.rollback(order.userId, acquiredPromos);
        return false;
      }

      const paymentSuccess = this.processPayment(order);
      if (!paymentSuccess) {
        throw new Error("Payment Failed");
      }
      return true;

    } catch (e) {
      this.rollback(order.userId, acquiredPromos);
      return false;
    }
  }

  private rollback(userId: string, acquiredPromos: Promotion[]): void {
    for (const acquired of acquiredPromos) {
      acquired.releaseUsage();
      this.usageGuard.releaseUserRedemption(userId, acquired.id);
    }
  }

  private processPayment(order: OrderContext): boolean {
    return true; 
  }
}

export function runDemo() {
  console.log("=== TYPESCRIPT DISCOUNT ENGINE SIMULATION ===");
  const engine = new DiscountEngine();
  
  const order: OrderContext = {
    orderId: "ORD123",
    userId: "USER_A",
    items: [
      { itemId: "item1", category: "Electronics", unitPrice: 200, quantity: 1 },
      { itemId: "item2", category: "Apparel", unitPrice: 50, quantity: 2 }
    ],
    shippingCost: 15
  };

  const promos = [
    new Promotion("P1", "ELEC10", PromotionType.PERCENTAGE, 0.1, "Electronics", 100, StackingGroup.ITEM_LEVEL, false, 5),
    new Promotion("P2", "FLAT20", PromotionType.FLAT_OFF, 20.0, null, 150, StackingGroup.CART_TOTAL, false, 10),
    new Promotion("P3", "FREESHIP", PromotionType.FREE_SHIPPING, 0, null, 50, StackingGroup.SHIPPING, false, 2),
    // Exclusive and worth 45, which is less than the 55 the stack saves, so BEST_DEAL keeps the stack
    new Promotion("P4", "VIP15", PromotionType.PERCENTAGE, 0.15, null, 100, StackingGroup.CART_TOTAL, true, 5)
  ];

  console.log("Calculating best discounts under StackingPolicy.BEST_DEAL...");
  const applied = engine.calculateBestDiscounts(order, promos, StackingPolicy.BEST_DEAL);
  
  for (const discount of applied) {
    console.log(" - Applied promo: " + discount.promotion.code + " | Discount: $" + discount.discountAmount + " (" + discount.description + ")");
  }

  const checkoutSuccess = engine.checkout(order, applied);
  console.log("Checkout status: " + (checkoutSuccess ? "SUCCESS" : "FAILED"));
  console.log("Remaining limits: P1=" + promos[0].getRemainingLimit() + ", P2=" + promos[1].getRemainingLimit());
  console.log("=== END OF TYPESCRIPT SIMULATION ===");
}

// Run the demo (directly executable).
runDemo();
`;

const pythonCode = `# ─── PYTHON BLUEPRINT ────────────────────────────────────────────────────────
from abc import ABC, abstractmethod
from enum import Enum
from typing import List, Dict, Set, Optional

class PromotionType(Enum):
    PERCENTAGE = "PERCENTAGE"
    FLAT_OFF = "FLAT_OFF"
    FREE_SHIPPING = "FREE_SHIPPING"
    BOGO = "BOGO"

class StackingGroup(Enum):
    CART_TOTAL = "CART_TOTAL"
    ITEM_LEVEL = "ITEM_LEVEL"
    SHIPPING = "SHIPPING"

class StackingPolicy(Enum):
    EXCLUSIVE = "EXCLUSIVE"
    ADDITIVE = "ADDITIVE"
    BEST_DEAL = "BEST_DEAL"

class OrderItem:
    def __init__(self, item_id: str, category: str, unit_price: float, quantity: int):
        self.item_id = item_id
        self.category = category
        self.unit_price = unit_price
        self.quantity = quantity

    @property
    def total_price(self) -> float:
        return self.unit_price * self.quantity

class OrderContext:
    def __init__(self, order_id: str, user_id: str, items: List[OrderItem], shipping_cost: float):
        self.order_id = order_id
        self.user_id = user_id
        self.items = items
        self.shipping_cost = shipping_cost

    @property
    def cart_subtotal(self) -> float:
        return sum(item.total_price for item in self.items)

class Promotion:
    def __init__(self, promo_id: str, code: str, promo_type: PromotionType, value: float,
                 target_category: Optional[str], min_spend: float, group: StackingGroup,
                 is_exclusive: bool, limit: int):
        self.id = promo_id
        self.code = code
        self.type = promo_type
        self.value = value
        self.target_category = target_category
        self.min_spend_requirement = min_spend
        self.stacking_group = group
        self.is_exclusive = is_exclusive
        self.remaining_limit = limit

    def try_acquire_usage(self) -> bool:
        if self.remaining_limit <= 0:
            return False
        self.remaining_limit -= 1
        return True

    def release_usage(self) -> None:
        self.remaining_limit += 1

class DiscountResult:
    def __init__(self, promotion: Promotion, discount_amount: float, description: str):
        self.promotion = promotion
        self.discount_amount = discount_amount
        self.description = description

class DiscountStrategy(ABC):
    @abstractmethod
    def calculate_discount(self, order: OrderContext, promo: Promotion, current_subtotal: float) -> DiscountResult:
        ...

class PercentageDiscountStrategy(DiscountStrategy):
    def calculate_discount(self, order: OrderContext, promo: Promotion, current_subtotal: float) -> DiscountResult:
        if current_subtotal < promo.min_spend_requirement:
            return DiscountResult(promo, 0.0, "Min spend requirement not met")
        if promo.target_category:
            base = sum(item.total_price for item in order.items
                       if item.category.lower() == promo.target_category.lower())
        else:
            base = current_subtotal
        return DiscountResult(promo, base * promo.value, str(promo.value * 100) + "% off")

class FlatDiscountStrategy(DiscountStrategy):
    def calculate_discount(self, order: OrderContext, promo: Promotion, current_subtotal: float) -> DiscountResult:
        if current_subtotal < promo.min_spend_requirement:
            return DiscountResult(promo, 0.0, "Min spend requirement not met")
        return DiscountResult(promo, min(current_subtotal, promo.value), "Flat $" + str(promo.value) + " discount")

class FreeShippingStrategy(DiscountStrategy):
    def calculate_discount(self, order: OrderContext, promo: Promotion, current_subtotal: float) -> DiscountResult:
        if current_subtotal < promo.min_spend_requirement:
            return DiscountResult(promo, 0.0, "Min spend requirement not met")
        return DiscountResult(promo, order.shipping_cost, "Free shipping promo")

class BogoStrategy(DiscountStrategy):
    def calculate_discount(self, order: OrderContext, promo: Promotion, current_subtotal: float) -> DiscountResult:
        discount = 0.0
        for item in order.items:
            if not promo.target_category or item.category.lower() == promo.target_category.lower():
                discount += (item.quantity // 2) * item.unit_price
        return DiscountResult(promo, discount, "Buy 1 Get 1 Free category offer")

class UsageGuard:
    def __init__(self):
        self._user_promo_redemptions = {}

    def check_and_track_user_limit(self, user_id: str, promo_id: str) -> bool:
        if user_id not in self._user_promo_redemptions:
            self._user_promo_redemptions[user_id] = set()
        redeemed = self._user_promo_redemptions[user_id]
        if promo_id in redeemed:
            return False
        redeemed.add(promo_id)
        return True

    def release_user_redemption(self, user_id: str, promo_id: str) -> None:
        if user_id in self._user_promo_redemptions:
            self._user_promo_redemptions[user_id].discard(promo_id)

class DiscountEngine:
    def __init__(self):
        self.usage_guard = UsageGuard()
        self.strategies: Dict[PromotionType, DiscountStrategy] = {
            PromotionType.PERCENTAGE: PercentageDiscountStrategy(),
            PromotionType.FLAT_OFF: FlatDiscountStrategy(),
            PromotionType.FREE_SHIPPING: FreeShippingStrategy(),
            PromotionType.BOGO: BogoStrategy(),
        }

    def calculate_best_discounts(self, order: OrderContext, active_promotions: List[Promotion],
                                 policy: StackingPolicy) -> List[DiscountResult]:
        subtotal = order.cart_subtotal
        applicable: List[DiscountResult] = []

        for promo in active_promotions:
            if promo.remaining_limit <= 0:
                continue
            strategy = self.strategies.get(promo.type)
            if strategy is None:
                continue
            res = strategy.calculate_discount(order, promo, subtotal)
            if res.discount_amount > 0:
                applicable.append(res)

        if not applicable:
            return []

        if policy == StackingPolicy.EXCLUSIVE:
            applicable.sort(key=lambda x: x.discount_amount, reverse=True)
            return applicable[:1]

        stacked = [r for r in applicable if not r.promotion.is_exclusive]

        if policy == StackingPolicy.BEST_DEAL:
            # Keep the larger saving: the best single exclusive promotion or the stack of all non-exclusive ones
            stacked_total = sum(r.discount_amount for r in stacked)
            best_exclusive = max((r for r in applicable if r.promotion.is_exclusive),
                                 key=lambda x: x.discount_amount, default=None)
            if best_exclusive and best_exclusive.discount_amount > stacked_total:
                return [best_exclusive]
            return stacked

        # ADDITIVE: an exclusive promotion never combines with anything, so only non-exclusive ones stack
        return stacked

    def checkout(self, order: OrderContext, applied_discounts: List[DiscountResult]) -> bool:
        acquired_promos = []
        success = True

        try:
            for res in applied_discounts:
                promo = res.promotion
                if not self.usage_guard.check_and_track_user_limit(order.user_id, promo.id):
                    success = False
                    break
                if not promo.try_acquire_usage():
                    self.usage_guard.release_user_redemption(order.user_id, promo.id)
                    success = False
                    break
                acquired_promos.append(promo)

            if not success:
                self.rollback(order.user_id, acquired_promos)
                return False

            payment_success = self.process_payment(order)
            if not payment_success:
                raise Exception("Payment Failed")
            return True

        except Exception:
            self.rollback(order.user_id, acquired_promos)
            return False

    def rollback(self, user_id: str, acquired_promos: List[Promotion]) -> None:
        for acquired in acquired_promos:
            acquired.release_usage()
            self.usage_guard.release_user_redemption(user_id, acquired.id)

    def process_payment(self, order: OrderContext) -> bool:
        return True

if __name__ == "__main__":
    print("=== PYTHON DISCOUNT ENGINE SIMULATION ===")
    engine = DiscountEngine()
    
    order = OrderContext(
        order_id="ORD123",
        user_id="USER_A",
        items=[
            OrderItem("item1", "Electronics", 200.0, 1),
            OrderItem("item2", "Apparel", 50.0, 2)
        ],
        shipping_cost=15.0
    )

    promos = [
        Promotion("P1", "ELEC10", PromotionType.PERCENTAGE, 0.1, "Electronics", 100.0, StackingGroup.ITEM_LEVEL, False, 5),
        Promotion("P2", "FLAT20", PromotionType.FLAT_OFF, 20.0, None, 150.0, StackingGroup.CART_TOTAL, False, 10),
        Promotion("P3", "FREESHIP", PromotionType.FREE_SHIPPING, 0.0, None, 50.0, StackingGroup.SHIPPING, False, 2),
        # Exclusive and worth 45, which is less than the 55 the stack saves, so BEST_DEAL keeps the stack
        Promotion("P4", "VIP15", PromotionType.PERCENTAGE, 0.15, None, 100.0, StackingGroup.CART_TOTAL, True, 5)
    ]

    print("Calculating best discounts under StackingPolicy.BEST_DEAL...")
    applied = engine.calculate_best_discounts(order, promos, StackingPolicy.BEST_DEAL)
    
    for discount in applied:
        print(" - Applied promo: " + discount.promotion.code + " | Discount: $" + str(discount.discount_amount) + " (" + discount.description + ")")

    checkout_success = engine.checkout(order, applied)
    print("Checkout status: " + ("SUCCESS" if checkout_success else "FAILED"))
    print("Remaining limits: P1=" + str(promos[0].remaining_limit) + ", P2=" + str(promos[1].remaining_limit))
    print("=== END OF PYTHON SIMULATION ===")
`;

export const content: ProblemContent = {
  slug: "90-discount-engine",
  variantOf: { slug: "36-coupon-management", baseTitle: "Coupon Management System", relation: "variant", same: "Both cap how often a promotion can be redeemed with a counter that is claimed atomically and released on failure, and both pick a stacking policy at checkout.", changes: ["All three blueprints give each promotion type its own `DiscountStrategy`, with free shipping and item-level BOGO, instead of a switch in `Coupon`.", "`UsageGuard` adds a per-user redemption limit on top of the global usage cap, which the base design does not track.", "Checkout also rolls claims back when payment fails, and a promotion can be flagged exclusive so the stacking policy treats it specially.", "Eligibility is just a minimum spend and an optional target category, with no composable `CouponSpecification` rule tree."] },
  quickCard: {
    kind: "lld",
    entities: [
      "DiscountEngine",
      "DiscountStrategy",
      "Promotion",
      "UsageGuard",
      "OrderContext",
      "DiscountResult",
      "StackingPolicy",
    ],
    patterns: [
      { pattern: "Strategy", where: "One `DiscountStrategy` per promotion type, looked up by `PromotionType`, replaces a nested switch." },
      { pattern: "Compare-and-set counters", where: "`Promotion.tryAcquireUsage()` CAS-decrements `globalUsageLimit` in a loop, so no lock is held." },
      { pattern: "Saga rollback", where: "`DiscountEngine.checkout()` tracks each claim and releases all of them on any failure." },
    ],
    keyIdea: "Score and select in separate stages. Each eligible promotion is priced by its own strategy first, then the stacking policy keeps winners. BEST_DEAL compares the best EXCLUSIVE promo with the sum of the non-exclusives and keeps the larger.",
    hazard: "Two checkouts racing for the last use of a coupon. In Java the CAS loop in `tryAcquireUsage()` never goes below zero and `UsageGuard` blocks repeat users. The Python blueprint has no lock, so threaded use needs one.",
    extensions: [
      "Add a category-capped percentage promo as one more `DiscountStrategy` registered in the engine map.",
      "Use `StackingGroup` so promos in one group never combine while other groups still stack.",
      "Persist claims before payment so a crashed checkout can be compensated on restart.",
    ],
  },
  lldDepth: {
    probes: [
      {
        question: "Marketing wants a tiered promotion, such as 5 percent over 100 dollars and 10 percent over 200. What changes?",
        answer: "Add a TieredPercentageStrategy that implements DiscountStrategy, add a TIERED constant to PromotionType, and register the strategy in the DiscountEngine constructor map. calculateBestDiscounts and checkout do not change, because they only look up a strategy by type. The tier table has to live somewhere, and Promotion has only a single value field, so either add a tiers field to Promotion or give the strategy its own config. The cost is one more enum entry and a field that most promotions leave empty.",
        level: "senior",
      },
      {
        question: "StackingGroup exists on every Promotion. Is it used, and how would you make it mean one per group?",
        answer: "It is not used. calculateBestDiscounts never calls getStackingGroup, so a CART_TOTAL and an ITEM_LEVEL promotion stack, and so do two CART_TOTAL promotions. To enforce one promotion per group, build a map from StackingGroup to the best DiscountResult while collecting the non exclusive results, and then use the map values as the stack. That edit sits entirely inside the ADDITIVE and BEST_DEAL branches. The cost is a policy choice, because the best by amount can differ from the best for the customer after other discounts apply.",
        level: "senior",
      },
      {
        question: "Can the stacked discounts add up to more than the order total?",
        answer: "Yes. Each strategy prices against the original subtotal, and nothing caps the sum. A 100 percent PercentageDiscountStrategy promotion stacked with a flat promotion discounts more than the cart, because only FlatDiscountStrategy clamps itself to the subtotal. Free shipping adds the shipping cost on top. Add a final pass in calculateBestDiscounts that limits the total to the subtotal plus shipping and trims the last results. You must also decide an application order, because percent after flat gives a different amount than percent before flat.",
        level: "staff",
      },
      {
        question: "A client retries checkout with the same order after a lost response. What happens today?",
        answer: "The first call succeeded and left the user redemption recorded in UsageGuard for good, so the retry fails checkAndTrackUserLimit and checkout returns false. The customer is told their paid order failed. Add an outcome map keyed by orderId in DiscountEngine and claim the key with putIfAbsent before any promotion is acquired. A retry returns the stored outcome. On rollback, remove the key so a real retry can run. The cost is a map that needs expiry.",
        level: "senior",
      },
      {
        question: "Two checkouts compete for the last use of P1. One then fails on P2 and releases P1. What does the other one see?",
        answer: "While the first checkout holds the claim, tryAcquireUsage on the other checkout sees zero and returns false, so the second order is rejected even though the use is handed back moments later. There is no lock, so this is the price of never blocking. Reduce it by checking all promotions first and retrying the whole checkout once after a short pause. A full fix holds claims as reservations that are only visible as spent after payment. Also, releaseUsage has no upper bound, so a double rollback would raise a counter above its limit.",
        level: "staff",
      },
      {
        question: "How do you test the payment failure rollback?",
        answer: "processPayment is a private method that always returns true, so a test cannot reach the failure branch. Extract a PaymentGateway interface and pass it to the DiscountEngine constructor, then use a fake that returns false or throws. After checkout, assert it returns false, getRemainingLimit is back at its starting value, and a second checkout by the same user for the same promotion succeeds, which proves releaseUserRedemption ran. Add a 200 thread test on a promotion with limit one and assert one success.",
        level: "senior",
      },
      {
        question: "The cap and the per user limit move to a database shared by many servers. What replaces the CAS loop and the saga?",
        answer: "tryAcquireUsage becomes one conditional update that lowers the remaining count only where it is above zero, and the affected row count says whether the claim won. UsageGuard becomes a unique key on user and promotion, where a duplicate insert means a repeat. The in memory rollback no longer survives a crash between claim and payment, so store each claim as a reservation with an expiry that a successful payment confirms and a sweeper releases. The price is a round trip per promotion at checkout.",
        level: "staff",
      },
      {
        question: "The minimum spend check is repeated in the strategies. Is that a problem?",
        answer: "Yes. PercentageDiscountStrategy, FlatDiscountStrategy and FreeShippingStrategy each repeat the same check, and BogoStrategy skips it, so a BOGO promotion with a minimum spend applies to any cart. The percentage strategy also compares the whole cart subtotal for a category promotion, not the category total. Move eligibility into one step that the engine runs before calling a strategy, either as a method on Promotion or a small list of rule objects. Strategies then only price. The cost is that the engine now knows about eligibility.",
        level: "senior",
      },
    ],
  },
  title: "Discount Engine",
  order: 90,
  sections: [
    {
      type: "requirements-scope",
      title: "Requirements & Scope",
      icon: "✦",
      content: (
        <div className="stack-md">
          <section>
            <h3>Functional Specifications</h3>
            <ul>
              <li><strong>Dynamic Promotion Applicability</strong>: Computes multi-level discounts including Percentage off, Flat Amount off, Free Shipping, and Buy One Get One (BOGO) deals.</li>
              <li><strong>Smart Stacking Policy Resolver</strong>: Supports resolving discounts with <code>EXCLUSIVE</code> rules (only best promo), <code>ADDITIVE</code> rules (stack every non-exclusive promo), and <code>BEST_DEAL</code> optimization (the larger of the best exclusive promo and the non-exclusive stack).</li>
              <li><strong>Atomic Usage Safeguards</strong>: Locks global promotion pools and tracks per-user redemption limits atomically, ensuring thread safety and automatic recovery on transaction failure.</li>
            </ul>
          </section>
          <section>
            <h3>Operational Constraints</h3>
            <ul>
              <li><strong>Thread Concurrency</strong>: Must handle thousands of checkouts per second without race conditions or negative limit overflows.</li>
              <li><strong>Atomic Payment Rollbacks</strong>: In the event of a checkout checkout failures, previously claimed usage counters must be perfectly rolled back.</li>
            </ul>
          </section>
        </div>
      ),
    },
    {
      type: "class-diagram",
      title: "Architecture & Entities",
      icon: "◫",
      content: (
        <div className="stack-md">
          <p>The engine resolves a promotion type to a discount strategy, scores every eligible promotion against the order context, applies the stacking policy, then guards redemption through atomic usage counters. Field and method names mirror the code blueprint.</p>
          <AsciiDiagram diagram={`
Discount Engine  ·  UML Class Diagram
========================================================================================================================

                                             ┌──────────────────────────────────────────────────────────────────────────┐
                                             │                              DiscountEngine                              │
                                             ├──────────────────────────────────────────────────────────────────────────┤
                                             │ - strategies: Map<PromotionType, DiscountStrategy>                       │
                                             │ - usageGuard: UsageGuard                                                 │
                                             ├──────────────────────────────────────────────────────────────────────────┤
                                             │ + calculateBestDiscounts(order, promos, policy)  «AHA score then stack»  │
                                             │ + checkout(order, applied)  «AHA saga rollback»                          │
                                             └────────────────────────────────────┬─────────────────────────────────────┘
                                                                                  │
                          ┌───────────────────────────────────────────────────────┼─────────────────────────────────────────────────────────┐
                          │ delegates                                             │ guards                                                  │ acquires
                          ▼                                                       ▼                                                         ▼
  ┌──────────────────────────────────────────────┐      ┌───────────────────────────────────────────────────┐      ┌─────────────────────────────────────────────────┐
  │                  interface                   │      │                    UsageGuard                     │      │                    Promotion                    │
  │               DiscountStrategy               │      ├───────────────────────────────────────────────────┤      ├─────────────────────────────────────────────────┤
  ├──────────────────────────────────────────────┤      │ - userPromoRedemptions: Map<String, Set<String>>  │      │ - id, code: String  type: PromotionType         │
  │ + calculateDiscount(order, promo, subtotal)  │      ├───────────────────────────────────────────────────┤      │ - value, minSpendRequirement: double            │
  └───────────────────────△──────────────────────┘      │ + checkAndTrackUserLimit(userId, promoId)         │      │ - isExclusive: boolean                          │
                          ┊                             └───────────────────────────────────────────────────┘      │ - globalUsageLimit: AtomicInteger               │
                          ┊                                                                                        ├─────────────────────────────────────────────────┤
               implements ┊                                                                                        │ + tryAcquireUsage()  «AHA CAS»  releaseUsage()  │
                          ┊                                                                                        └─────────────────────────────────────────────────┘
                          ┊
                 ┌────────┴─────────────────────┬───────────────────────────┬───────────────────────┐
                 ┊                              ┊                           ┊                       ┊
  ┌──────────────┴─────────────┐    ┌───────────┴──────────┐    ┌───────────┴──────────┐    ┌───────┴──────┐
  │ PercentageDiscountStrategy │    │ FlatDiscountStrategy │    │ FreeShippingStrategy │    │ BogoStrategy │
  ├────────────────────────────┤    ├──────────────────────┤    ├──────────────────────┤    ├──────────────┤
  └────────────────────────────┘    └──────────────────────┘    └──────────────────────┘    └──────────────┘
                                                                                   order context + line items -> priced DiscountResult

┌────────────────────────────┐      ┌─────────────────────────────────────┐      ┌───────────────────────────┐
│        OrderContext        │      │              OrderItem              │      │      DiscountResult       │
├────────────────────────────┤      ├─────────────────────────────────────┤      ├───────────────────────────┤
│ - orderId, userId: String  │      │ - itemId, category: String          │      │ - promotion: Promotion    │
│ - items: List<OrderItem>   │      │ - unitPrice: double  quantity: int  │      │ - discountAmount: double  │
│ - shippingCost: double     │      └─────────────────────────────────────┘      │ - description: String     │
└────────────────────────────┘                                                   └───────────────────────────┘

  AHA: scoring and selection are SEPARATE. Each promotion is priced by its own strategy, THEN a policy keeps the winners.
  BEST_DEAL compares the best single EXCLUSIVE vs the SUM of non-exclusives and keeps the larger = true max saving.
  Redemption is atomic: tryAcquireUsage() CAS-decrements a global limit; any failure triggers a Saga rollback of every claim.

  Legend:   ──▶ association    △ implements    CAS = compare-and-set    «interface» = contract
`} />
          <ul>
            <li><strong>DiscountEngine</strong>: Orchestrates scoring, stacking resolution, and transactional checkout with rollback.</li>
            <li><strong>DiscountStrategy</strong>: Interface implemented by one calculator per promotion type (percentage, flat, free shipping, BOGO).</li>
            <li><strong>UsageGuard and Promotion</strong>: Enforce per-user redemption and global limits via atomic compare-and-set so no coupon overspends.</li>
          </ul>
        </div>
      ),
    },
    {
      type: "design-patterns",
      title: "Design Patterns Applied",
      icon: "⬡",
      content: (
        <div className="stack-md">
          <ul>
            <li><strong>Strategy Pattern</strong>: Encapsulates discount logic per promotion type (BOGO, Percentage, Flat) dynamically, avoiding complex nested conditional switches.</li>
            <li><strong>Optimistic Atomic Operations</strong>: Leverages Compare-And-Swap (CAS) state primitives inside <code>Promotion</code> to bypass expensive system-level locks.</li>
            <li><strong>Saga/Transactional Recovery Pattern</strong>: Ensures promotional claims are queued sequentially and rolled back completely if downstream checkout steps fail.</li>
          </ul>
        </div>
      ),
    },
    {
      type: "algorithm",
      title: "Algorithm: Polymorphic Scoring, Stacking Resolution & Atomic Redemption",
      icon: "∑",
      content: (
        <div className="stack-md">
          <p>The engine answers two questions: which combination of promotions gives the shopper the most money off, and how to claim them without ever letting a limited coupon be redeemed more times than allowed.</p>
          <h3>Polymorphic Scoring</h3>
          <p>Each promotion type knows how to value itself. The engine looks up a strategy by type and asks it for a discount amount against the current order, so adding a new promotion type means adding a strategy rather than editing a growing switch. The aha moment is that scoring and selection are separate stages: every eligible promotion is priced independently first, then a policy decides which ones survive.</p>
          <h3>Stacking Resolution</h3>
          <p>Stacking is where naive engines lose money or give too much away. Under EXCLUSIVE only the single largest discount wins. Under ADDITIVE every non-exclusive promotion combines, and an exclusive promotion is never applied because it cannot be combined with anything, and Java, TypeScript and Python all follow that one rule. Under BEST_DEAL the engine compares the best exclusive promotion against the summed non-exclusive stack and keeps whichever is larger, with a tie going to the stack, which is the choice that actually maximizes the shopper's saving. Each selection is one linear pass over the priced list.</p>
          <h3>Atomic Redemption And Rollback</h3>
          <p>Selecting a discount is not the same as spending its budget. At checkout the engine acquires each promotion sequentially: it records a per-user redemption and decrements a global counter with compare-and-set, so two concurrent checkouts can never drive a limit below zero. If any acquire fails or payment is rejected, a Saga rollback releases every counter already claimed, leaving the system exactly as it started.</p>
          <ol>
            <li>Score every eligible promotion through its type-specific strategy.</li>
            <li>Resolve the stacking policy to a final set of discounts.</li>
            <li>Acquire each promotion atomically with per-user and global guards.</li>
            <li>Commit on payment success, or roll back all claims on any failure.</li>
          </ol>
        </div>
      ),
    },
    {
      type: "execution-workflows",
      title: "Checkout & Rollback Workflow",
      icon: "{ }",
      content: (
        <div className="stack-md">
          <h3>Sequence of Operations</h3>
          <ol>
            <li><strong>Applicability Check</strong>: Scan all active campaigns. Discard expired rules or rule subsets missing minimum cart values.</li>
            <li><strong>Resolve Stacking Rules</strong>: Apply stacking policies to resolve competing deals to a unified list.</li>
            <li><strong>Atomic Locking</strong>: Try locking resources sequentially using CAS on <code>globalUsageLimit</code> counters.</li>
            <li><strong>Payment Gateway Callback</strong>: Process credit/crypto card payment transaction.</li>
            <li><strong>Commit or Rollback</strong>: On failure, trigger Saga rollbacks to increment all acquired counts immediately.</li>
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
          <h3>Shared State And The Races It Invites</h3>
          <p>Two pieces of state are shared across checkouts and mutated by them. The first is the global usage counter on each <code>Promotion</code>, which <code>tryAcquireUsage()</code> decrements, <code>releaseUsage()</code> restores and <code>calculateBestDiscounts()</code> reads. The second is the per-user redemption map inside <code>UsageGuard</code>, which <code>checkAndTrackUserLimit()</code> and <code>releaseUserRedemption()</code> update. The strategy map in <code>DiscountEngine</code> is filled once in the constructor and only read afterward, and the engine never mutates <code>OrderContext</code>, so neither needs a guard.</p>
          <ul>
            <li>Two checkouts see one use left on a promotion. Both read the counter as 1 and both decrement it, so a one-use promotion is redeemed twice or the counter drops to minus one.</li>
            <li>The same shopper submits a checkout from two tabs at once. Both ask whether this user already redeemed the promotion, both hear no, and the per-user limit is bypassed.</li>
            <li>One checkout claims the last use of P1, then fails on P2 and releases P1. A second checkout that arrived in that window saw zero remaining and was rejected, even though the use was handed back a moment later.</li>
          </ul>
          <h3>The Guard In Each Language</h3>
          <p>Java uses no locks. <code>Promotion.tryAcquireUsage()</code> reads the <code>AtomicInteger</code> in a loop, gives up when it is zero or less, and otherwise calls <code>compareAndSet(current, current - 1)</code>, retrying when another thread won the race. That makes the check and the decrement one indivisible step, so the counter can never go below zero. <code>UsageGuard</code> gets the same property for users from <code>ConcurrentHashMap.computeIfAbsent</code> and a concurrent key set whose <code>add</code> returns false on a repeat, so exactly one of two simultaneous requests wins. Each step is atomic on its own, but <code>checkout()</code> as a whole is not. It relies on compensation through <code>rollback()</code> instead of holding a lock across the sequence, which costs the brief spurious rejection described in the third race and buys the fact that no thread ever blocks another.</p>
          <p>TypeScript relies on the single-threaded event loop. <code>checkout()</code> and <code>tryAcquireUsage()</code> are fully synchronous, so no other callback can run between the zero check and the decrement, and the plain number and <code>Set</code> are safe as written. That guarantee lasts only while there is no <code>await</code> inside the claim loop. It also does not extend across Worker threads or multiple Node processes, because each one would own a separate copy of every counter.</p>
          <p>The Python blueprint has no lock at all, and it is the one version that is not safe for threads. <code>try_acquire_usage()</code> tests <code>remaining_limit</code> and then runs <code>remaining_limit -= 1</code> as separate steps. The method body is so short that CPython rarely switches threads in the middle of it, but that is an implementation detail rather than a promise, and a free-threaded build removes even that. <code>check_and_track_user_limit()</code> is more exposed, because it calls <code>set()</code> between the membership test and the store, which gives the interpreter a point to switch. Two threads can then each create a fresh set for a new user and lose one of the redemptions, so a duplicate redemption by the same user is easy to reproduce. The demo runs on a single thread, so its output is correct. A threaded server would need a <code>threading.Lock</code> per <code>Promotion</code> around acquire and release, plus one lock in <code>UsageGuard</code> around its check and add. Under <code>asyncio</code> the same code is safe for the reason given for TypeScript.</p>
          <h3>What The Blueprint Does Not Guard</h3>
          <p>The usage counters protect the cap, but they do not turn a checkout into a transaction. Several gaps remain, and each has a standard production fix.</p>
          <ul>
            <li>The <code>getRemainingLimit()</code> filter inside <code>calculateBestDiscounts()</code> is advisory. Another order can take the last use between pricing and checkout, in which case <code>checkout()</code> returns false for the whole basket and the caller must price it again.</li>
            <li>There is no idempotency key. A successful checkout leaves the user redemption recorded for good, so a client retry of the same order after a lost response is rejected as a repeat use. Production keys each claim by <code>orderId</code> so a retry returns the original outcome.</li>
            <li>All state is in memory and per process, so the cap is not shared across servers, and once the counters are persisted a crash between acquire and payment would strand claims. Production moves the cap into the database as one conditional update that decrements only while the remaining value is above zero, enforces the per-user limit with a unique key on user and promotion, and holds claims as reservations with an expiry that a successful payment confirms.</li>
            <li><code>releaseUsage()</code> increments without an upper bound, so a double rollback would push a counter above its original limit. The blueprint calls it once per claim, but a retry-safe version would cap the value.</li>
          </ul>
          <h3>A Test That Exposes A Broken Guard</h3>
          <p>Create one promotion with a limit of one and start 200 threads that each check out the same basket for a different user, all released together by a latch. Assert that exactly one checkout returns true and that the remaining limit is zero. Then repeat with a single user across 50 threads and a large limit, and assert exactly one success. Swapping the atomic counter or the concurrent key set for plain unsynchronized ones will typically fail both assertions, and in Python the same-user test is the one most likely to fail first.</p>
        </div>
      ),
    },
    {
      type: "code-blueprint",
      title: "Clean Code Blueprint",
      icon: "›",
      content: (
        <div className="stack-md">
          <p>Production reference implementations showcasing polymorphic discount engines, stacking resolution logic, and lock releases in Java, TypeScript, and Python.</p>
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
          <p>A discount engine combines polymorphic pricing rules with atomic usage accounting and transactional rollback, so it touches cart, order, and comparison designs.</p>
          <h3>Related Machine Coding Problems</h3>
          <ul>
            <li><Link prefetch={false} href="/machine-coding/problems/85-shopping-cart-merge" className="content-internal-link">Shopping Cart Merge</Link> feeds the order context that discounts price.</li>
            <li><Link prefetch={false} href="/machine-coding/problems/87-order-manager" className="content-internal-link">Order Management System</Link> shares Saga-style commit and rollback on checkout.</li>
            <li><Link prefetch={false} href="/machine-coding/problems/89-price-compare" className="content-internal-link">Price Comparison Engine</Link> shares best-deal selection over competing prices.</li>
          </ul>
          <h3>Design Patterns Used Here</h3>
          <ul>
            <li><Link prefetch={false} href="/machine-coding/design-patterns/strategy" className="content-internal-link">Strategy</Link> encapsulates one discount calculation per promotion type.</li>
            <li><Link prefetch={false} href="/machine-coding/design-patterns/openclosed" className="content-internal-link">Open/Closed</Link> adds new promotion types without touching the engine.</li>
          </ul>
        </div>
      ),
    },
  ],
};

// Stateful React Simulator
interface SimPromotion {
  id: string;
  code: string;
  type: "PERCENTAGE" | "FLAT_OFF" | "FREE_SHIPPING" | "BOGO";
  value: number;
  targetCategory: string | null;
  minSpend: number;
  isExclusive: boolean;
  limit: number;
  remaining: number;
}

interface CartItem {
  id: string;
  category: "Electronics" | "Apparel" | "Books" | "Grocery";
  name: string;
  price: number;
  quantity: number;
}

interface LogEntry {
  timestamp: string;
  message: string;
  type: "info" | "success" | "warn" | "error";
}

function Simulator() {
  // Demo Catalog
  const catalog = [
    { id: "e1", category: "Electronics", name: "Premium Wireless Earbuds", price: 120 },
    { id: "a1", category: "Apparel", name: "Heavyweight Cotton Hoodie", price: 80 },
    { id: "b1", category: "Books", name: "System Design Blueprint Vol 1", price: 45 },
    { id: "g1", category: "Grocery", name: "Organic Ceremonial Match Set", price: 30 }
  ] as const;

  // State Variables
  const [cart, setCart] = useState<CartItem[]>([
    { id: "e1", category: "Electronics", name: "Premium Wireless Earbuds", price: 120, quantity: 1 },
    { id: "a1", category: "Apparel", name: "Heavyweight Cotton Hoodie", price: 80, quantity: 2 }
  ]);

  const [promotions, setPromotions] = useState<SimPromotion[]>([
    {
      id: "P1",
      code: "WELCOME20",
      type: "PERCENTAGE",
      value: 0.20,
      targetCategory: null,
      minSpend: 100,
      isExclusive: false,
      limit: 20,
      remaining: 18
    },
    {
      id: "P2",
      code: "SUPERFLAT",
      type: "FLAT_OFF",
      value: 30.00,
      targetCategory: null,
      minSpend: 150,
      isExclusive: false,
      limit: 10,
      remaining: 8
    },
    {
      id: "P3",
      code: "FREE_SHIP",
      type: "FREE_SHIPPING",
      value: 15.00, // Shipping fee discount
      targetCategory: null,
      minSpend: 50,
      isExclusive: false,
      limit: 5,
      remaining: 4
    },
    {
      id: "P4",
      code: "BOGO_APPAREL",
      type: "BOGO",
      value: 0,
      targetCategory: "Apparel",
      minSpend: 0,
      isExclusive: false,
      limit: 8,
      remaining: 6
    },
    {
      id: "P5",
      code: "VIP_EXCLUSIVE",
      type: "PERCENTAGE",
      value: 0.35,
      targetCategory: null,
      minSpend: 200,
      isExclusive: true,
      limit: 5,
      remaining: 5
    }
  ]);

  const [stackingPolicy, setStackingPolicy] = useState<"EXCLUSIVE" | "ADDITIVE" | "BEST_DEAL">("BEST_DEAL");
  const [simulateFailure, setSimulateFailure] = useState<boolean>(false);
  const [logs, setLogs] = useState<LogEntry[]>([
    { timestamp: "13:50:00", message: "Discount engine initialized with 5 active policies.", type: "info" }
  ]);

  const shippingCost = 15.00;

  // Add Log Entry Helper
  const addLog = (message: string, type: "info" | "success" | "warn" | "error" = "info") => {
    const time = new Date().toTimeString().split(" ")[0];
    setLogs(prev => [{ timestamp: time, message, type }, ...prev]);
  };

  // Cart Subtotal Calculation
  const subtotal = useMemo(() => {
    return cart.reduce((sum, item) => sum + item.price * item.quantity, 0);
  }, [cart]);

  // Dynamic Discount Solver
  const calculationBreakdown = useMemo(() => {
    const applicable: { promo: SimPromotion; amount: number; desc: string }[] = [];

    promotions.forEach(promo => {
      if (promo.remaining <= 0) return;

      let amount = 0;
      let desc = "";

      if (promo.type === "PERCENTAGE") {
        if (subtotal >= promo.minSpend) {
          if (promo.targetCategory) {
            const catSum = cart
              .filter(item => item.category === promo.targetCategory)
              .reduce((s, i) => s + i.price * i.quantity, 0);
            amount = catSum * promo.value;
            desc = `${promo.value * 100}% off Category: ${promo.targetCategory}`;
          } else {
            amount = subtotal * promo.value;
            desc = `${promo.value * 100}% off entire cart`;
          }
        }
      }
      else if (promo.type === "FLAT_OFF") {
        if (subtotal >= promo.minSpend) {
          amount = Math.min(subtotal, promo.value);
          desc = `$${promo.value} Flat Off`;
        }
      }
      else if (promo.type === "FREE_SHIPPING") {
        if (subtotal >= promo.minSpend) {
          amount = shippingCost;
          desc = "Free standard shipping ($15 savings)";
        }
      }
      else if (promo.type === "BOGO") {
        cart.forEach(item => {
          if (!promo.targetCategory || item.category === promo.targetCategory) {
            const freePairs = Math.floor(item.quantity / 2);
            amount += freePairs * item.price;
          }
        });
        if (amount > 0) {
          desc = `BOGO Free Item discount on ${promo.targetCategory}`;
        }
      }

      if (amount > 0) {
        applicable.push({ promo, amount, desc });
      }
    });

    // Resolve stacking policies
    let finalApplied: { promo: SimPromotion; amount: number; desc: string }[] = [];

    if (stackingPolicy === "EXCLUSIVE") {
      // Find single highest
      const highest = [...applicable].sort((a, b) => b.amount - a.amount)[0];
      if (highest) finalApplied = [highest];
    }
    else if (stackingPolicy === "BEST_DEAL") {
      // Find highest single exclusive OR sum of all compatible non-exclusives
      const exclusives = applicable.filter(a => a.promo.isExclusive);
      const nonExclusives = applicable.filter(a => !a.promo.isExclusive);

      const bestExclusive = [...exclusives].sort((a, b) => b.amount - a.amount)[0];
      const totalNonExclusives = nonExclusives.reduce((sum, r) => sum + r.amount, 0);

      if (bestExclusive && bestExclusive.amount > totalNonExclusives) {
        finalApplied = [bestExclusive];
      } else {
        finalApplied = nonExclusives;
      }
    }
    else {
      // ADDITIVE - stack all non-exclusives
      finalApplied = applicable.filter(a => !a.promo.isExclusive);
    }

    const totalDiscount = finalApplied.reduce((sum, item) => sum + item.amount, 0);
    const shippingDiscount = finalApplied.some(item => item.promo.type === "FREE_SHIPPING") ? shippingCost : 0;
    const itemDiscounts = totalDiscount - shippingDiscount;

    const finalSubtotal = Math.max(0, subtotal - itemDiscounts);
    const finalShipping = Math.max(0, shippingCost - shippingDiscount);
    const grandTotal = finalSubtotal + finalShipping;

    return {
      applied: finalApplied,
      totalDiscount,
      grandTotal,
      finalSubtotal,
      finalShipping
    };
  }, [promotions, cart, subtotal, stackingPolicy]);

  // Cart Mutation Helpers
  const addToCart = (catalogId: string) => {
    const item = catalog.find(i => i.id === catalogId);
    if (!item) return;

    setCart(prev => {
      const existing = prev.find(i => i.id === catalogId);
      if (existing) {
        return prev.map(i => i.id === catalogId ? { ...i, quantity: i.quantity + 1 } : i);
      }
      return [...prev, { ...item, quantity: 1 }];
    });
    addLog(`Added 1x ${item.name} to cart.`, "info");
  };

  const removeOne = (id: string) => {
    setCart(prev => prev.map(item => {
      if (item.id === id) {
        const nextQty = item.quantity - 1;
        return nextQty > 0 ? { ...item, quantity: nextQty } : null;
      }
      return item;
    }).filter((x): x is CartItem => x !== null));
    addLog(`Decremented item quantity.`, "info");
  };

  // Perform Atomic checkout simulation
  const handleCheckout = () => {
    addLog("Initiating checkout sequence...", "info");
    addLog("Evaluating active rule conditions against OrderContext...", "info");

    const appliedSet = calculationBreakdown.applied;
    if (appliedSet.length === 0) {
      addLog(`Checkout completed. No active promotions applied. Total Paid: $${(subtotal + shippingCost).toFixed(2)}`, "success");
      return;
    }

    addLog(`Applying stacking strategy policy: ${stackingPolicy}`, "info");

    // Atomic Acquire step
    addLog("Acquiring locks on promotion pools atomically...", "info");
    let locksSucceeded = true;
    const lockedIds: string[] = [];

    for (const applied of appliedSet) {
      const currentPromo = promotions.find(p => p.id === applied.promo.id);
      if (!currentPromo || currentPromo.remaining <= 0) {
        locksSucceeded = false;
        addLog(`Lock acquisition failed for code: ${applied.promo.code}. Pool exhausted.`, "error");
        break;
      }
      lockedIds.push(applied.promo.id);
    }

    if (!locksSucceeded) {
      addLog("Transaction aborted. Rollback initiated on partial locks.", "warn");
      return;
    }

    // Temporarily acquire pool levels
    setPromotions(prev =>
      prev.map(p => lockedIds.includes(p.id) ? { ...p, remaining: p.remaining - 1 } : p)
    );
    lockedIds.forEach(id => {
      const code = promotions.find(p => p.id === id)?.code;
      addLog(`Acquired lock on promo pool [${code}]. Remaining limit decremented.`, "success");
    });

    // Simulated Gateway Authorization
    addLog("Triggering credit authorization gateway callback...", "info");
    setTimeout(() => {
      if (simulateFailure) {
        addLog("Payment Gateway rejected token! Error code: GW_402_PAYMENT_REQUIRED", "error");
        // Transaction Rollback
        setPromotions(prev =>
          prev.map(p => lockedIds.includes(p.id) ? { ...p, remaining: p.remaining + 1 } : p)
        );
        addLog("Saga Compensator triggered. Released pool locks. Counters restored.", "warn");
      } else {
        addLog("Payment successfully authorized by processor.", "success");
        addLog(`Checkout complete! Saved $${calculationBreakdown.totalDiscount.toFixed(2)} on invoice.`, "success");
      }
    }, 800);
  };

  const handleReset = () => {
    setPromotions([
      { id: "P1", code: "WELCOME20", type: "PERCENTAGE", value: 0.20, targetCategory: null, minSpend: 100, isExclusive: false, limit: 20, remaining: 18 },
      { id: "P2", code: "SUPERFLAT", type: "FLAT_OFF", value: 30.00, targetCategory: null, minSpend: 150, isExclusive: false, limit: 10, remaining: 8 },
      { id: "P3", code: "FREE_SHIP", type: "FREE_SHIPPING", value: 15.00, targetCategory: null, minSpend: 50, isExclusive: false, limit: 5, remaining: 4 },
      { id: "P4", code: "BOGO_APPAREL", type: "BOGO", value: 0, targetCategory: "Apparel", minSpend: 0, isExclusive: false, limit: 8, remaining: 6 },
      { id: "P5", code: "VIP_EXCLUSIVE", type: "PERCENTAGE", value: 0.35, targetCategory: null, minSpend: 200, isExclusive: true, limit: 5, remaining: 5 }
    ]);
    setCart([
      { id: "e1", category: "Electronics", name: "Premium Wireless Earbuds", price: 120, quantity: 1 },
      { id: "a1", category: "Apparel", name: "Heavyweight Cotton Hoodie", price: 80, quantity: 2 }
    ]);
    setLogs([{ timestamp: "13:50:00", message: "Discount pools successfully reset.", type: "info" }]);
  };

  return (
    <div style={{
      padding: "24px",
      background: "rgba(15, 17, 26, 0.95)",
      borderRadius: "16px",
      border: "1px solid rgba(255, 255, 255, 0.08)",
      color: "#f1f5f9",
      fontFamily: "Inter, sans-serif",
      display: "flex",
      flexDirection: "column",
      gap: "24px"
    }}>

      {/* Header Panel */}
      <div style={{ display: "flex", justifyContent: "space-between", alignItems: "center" }}>
        <div>
          <h2 style={{ fontSize: "1.45rem", fontWeight: 700, color: "#fff", margin: 0, display: "flex", alignItems: "center", gap: "10px" }}>
            <span style={{ color: "#10b981" }}>❖</span> Atomic Discount &amp; Promotion Engine
          </h2>
          <p style={{ color: "#94a3b8", fontSize: "0.85rem", marginTop: "4px" }}>
            Multi-rule stacking policies, automatic best-deal calculation, and thread-safe Saga checkout rollbacks.
          </p>
        </div>
        <button onClick={handleReset} style={{
          background: "rgba(255,255,255,0.08)", border: "none", color: "#fff", padding: "8px 16px", borderRadius: "8px", fontSize: "0.8rem", cursor: "pointer", transition: "all 0.2s"
        }}
          onMouseOver={e => e.currentTarget.style.background = "rgba(255,255,255,0.12)"}
          onMouseOut={e => e.currentTarget.style.background = "rgba(255,255,255,0.08)"}>🔄 Reset Pools</button>
      </div>

      <div style={{ display: "grid", gridTemplateColumns: "1fr 1.1fr", gap: "24px" }}>

        {/* Left Column: Cart & Operations */}
        <div style={{ display: "flex", flexDirection: "column", gap: "20px" }}>

          {/* Shop Item Selector */}
          <div style={{
            background: "rgba(255, 255, 255, 0.02)",
            border: "1px solid rgba(255, 255, 255, 0.06)",
            borderRadius: "12px",
            padding: "16px"
          }}>
            <h3 style={{ fontSize: "0.95rem", color: "#10b981", margin: "0 0 12px 0", fontWeight: 650 }}>🛍️ Add Mock Items to Order</h3>
            <div style={{ display: "grid", gridTemplateColumns: "1fr 1fr", gap: "10px" }}>
              {catalog.map(item => (
                <button
                  key={item.id}
                  onClick={() => addToCart(item.id)}
                  style={{
                    background: "rgba(255,255,255,0.04)",
                    border: "1px solid rgba(255,255,255,0.06)",
                    borderRadius: "8px",
                    padding: "10px",
                    color: "#f1f5f9",
                    cursor: "pointer",
                    textAlign: "left",
                    transition: "all 0.2s"
                  }}
                  onMouseOver={e => e.currentTarget.style.borderColor = "#10b981"}
                  onMouseOut={e => e.currentTarget.style.borderColor = "rgba(255,255,255,0.06)"}
                >
                  <div style={{ fontSize: "0.75rem", color: "#94a3b8" }}>{item.category}</div>
                  <div style={{ fontSize: "0.8rem", fontWeight: "bold", whiteSpace: "nowrap", overflow: "hidden", textOverflow: "ellipsis" }}>{item.name}</div>
                  <div style={{ fontSize: "0.8rem", color: "#10b981", marginTop: "2px" }}>${item.price.toFixed(2)}</div>
                </button>
              ))}
            </div>
          </div>

          {/* Cart Breakdown */}
          <div style={{
            background: "rgba(255, 255, 255, 0.02)",
            border: "1px solid rgba(255, 255, 255, 0.06)",
            borderRadius: "12px",
            padding: "16px"
          }}>
            <h3 style={{ fontSize: "0.95rem", color: "#10b981", margin: "0 0 12px 0", fontWeight: 650 }}>🛒 Cart Item Registry</h3>
            {cart.length === 0 ? (
              <p style={{ color: "#64748b", fontSize: "0.8rem", textAlign: "center", margin: "20px 0" }}>Your current order is empty.</p>
            ) : (
              <div style={{ display: "flex", flexDirection: "column", gap: "10px" }}>
                {cart.map(item => (
                  <div key={item.id} style={{
                    display: "flex",
                    justifyContent: "space-between",
                    alignItems: "center",
                    background: "rgba(255, 255, 255, 0.02)",
                    padding: "8px 12px",
                    borderRadius: "8px"
                  }}>
                    <div>
                      <span style={{ fontSize: "0.85rem", fontWeight: "bold" }}>{item.name}</span>
                      <div style={{ fontSize: "0.75rem", color: "#64748b" }}>${item.price} each • Subtotal: ${(item.price * item.quantity).toFixed(2)}</div>
                    </div>
                    <div style={{ display: "flex", alignItems: "center", gap: "8px" }}>
                      <button onClick={() => removeOne(item.id)} style={{
                        background: "rgba(239, 68, 68, 0.12)", border: "none", color: "#fca5a5", width: "24px", height: "24px", borderRadius: "6px", cursor: "pointer"
                      }}>-</button>
                      <span style={{ fontSize: "0.85rem", fontWeight: "bold", minWidth: "20px", textAlign: "center" }}>{item.quantity}</span>
                      <button onClick={() => addToCart(item.id)} style={{
                        background: "rgba(16, 185, 129, 0.12)", border: "none", color: "#a7f3d0", width: "24px", height: "24px", borderRadius: "6px", cursor: "pointer"
                      }}>+</button>
                    </div>
                  </div>
                ))}
              </div>
            )}
          </div>

          {/* Stacking Rule Options */}
          <div style={{
            background: "rgba(255, 255, 255, 0.02)",
            border: "1px solid rgba(255, 255, 255, 0.06)",
            borderRadius: "12px",
            padding: "16px"
          }}>
            <h3 style={{ fontSize: "0.95rem", color: "#10b981", margin: "0 0 12px 0", fontWeight: 650 }}>⚙️ Stacking Policy Configuration</h3>
            <div style={{ display: "flex", flexDirection: "column", gap: "8px" }}>
              {(["EXCLUSIVE", "ADDITIVE", "BEST_DEAL"] as const).map(policy => (
                <label key={policy} style={{
                  display: "flex",
                  alignItems: "center",
                  gap: "10px",
                  padding: "10px",
                  background: stackingPolicy === policy ? "rgba(16, 185, 129, 0.08)" : "rgba(255,255,255,0.01)",
                  border: `1px solid ${stackingPolicy === policy ? "#10b981" : "rgba(255,255,255,0.06)"}`,
                  borderRadius: "8px",
                  cursor: "pointer",
                  fontSize: "0.8rem",
                  transition: "all 0.2s"
                }}>
                  <input
                    type="radio"
                    name="policy"
                    checked={stackingPolicy === policy}
                    onChange={() => setStackingPolicy(policy)}
                    style={{ accentColor: "#10b981" }}
                  />
                  <div>
                    <span style={{ fontWeight: "bold" }}>{policy}</span>
                    <span style={{ display: "block", fontSize: "0.7rem", color: "#64748b", marginTop: "2px" }}>
                      {policy === "EXCLUSIVE" && "Only apply the single best eligible coupon code."}
                      {policy === "ADDITIVE" && "Stack all valid coupons in succession."}
                      {policy === "BEST_DEAL" && "Intelligently pick optimal set (Exclusive vs Stacking sum)."}
                    </span>
                  </div>
                </label>
              ))}
            </div>
          </div>

        </div>

        {/* Right Column: Calculations & Logging Console */}
        <div style={{ display: "flex", flexDirection: "column", gap: "20px" }}>

          {/* Active Campaigns Counters */}
          <div style={{
            background: "rgba(255, 255, 255, 0.02)",
            border: "1px solid rgba(255, 255, 255, 0.06)",
            borderRadius: "12px",
            padding: "16px"
          }}>
            <h3 style={{ fontSize: "0.95rem", color: "#10b981", margin: "0 0 12px 0", fontWeight: 650 }}>🎟️ Global Campaign Stock (Atomic)</h3>
            <div style={{ display: "flex", flexDirection: "column", gap: "8px" }}>
              {promotions.map(promo => {
                const isApplied = calculationBreakdown.applied.some(x => x.promo.id === promo.id);
                return (
                  <div key={promo.id} style={{
                    display: "flex",
                    justifyContent: "space-between",
                    alignItems: "center",
                    background: isApplied ? "rgba(16, 185, 129, 0.06)" : "rgba(255,255,255,0.01)",
                    border: `1px solid ${isApplied ? "#10b981" : "rgba(255,255,255,0.06)"}`,
                    padding: "8px 12px",
                    borderRadius: "8px"
                  }}>
                    <div>
                      <span style={{ fontWeight: "bold", fontSize: "0.8rem", color: isApplied ? "#10b981" : "#f1f5f9" }}>{promo.code}</span>
                      <span style={{ fontSize: "0.7rem", color: "#64748b", marginLeft: "8px" }}>
                        ({promo.type === "BOGO" ? "BOGO" : promo.type === "FREE_SHIPPING" ? "Free Ship" : promo.value * 100 + "%"})
                      </span>
                    </div>
                    <div style={{ fontSize: "0.8rem" }}>
                      <span style={{ color: promo.remaining <= 3 ? "#ef4444" : "#10b981", fontWeight: "bold" }}>
                        {promo.remaining}
                      </span>
                      <span style={{ color: "#64748b" }}> / {promo.limit} left</span>
                    </div>
                  </div>
                );
              })}
            </div>
          </div>

          {/* Pricing Ledger Card */}
          <div style={{
            background: "rgba(255, 255, 255, 0.02)",
            border: "1px solid rgba(255, 255, 255, 0.06)",
            borderRadius: "12px",
            padding: "20px"
          }}>
            <h3 style={{ fontSize: "0.95rem", color: "#10b981", margin: "0 0 16px 0", fontWeight: 650 }}>💳 Invoice Summary</h3>
            <div style={{ display: "flex", flexDirection: "column", gap: "10px", fontSize: "0.85rem" }}>
              <div style={{ display: "flex", justifyContent: "space-between" }}>
                <span style={{ color: "#94a3b8" }}>Cart Subtotal:</span>
                <span>${subtotal.toFixed(2)}</span>
              </div>
              <div style={{ display: "flex", justifyContent: "space-between" }}>
                <span style={{ color: "#94a3b8" }}>Est. Standard Shipping:</span>
                <span>${shippingCost.toFixed(2)}</span>
              </div>

              {/* Discount Lines */}
              {calculationBreakdown.applied.map((line, idx) => (
                <div key={idx} style={{ display: "flex", justifyContent: "space-between", color: "#10b981" }}>
                  <span>✓ Promo [{line.promo.code}] applied:</span>
                  <span>-${line.amount.toFixed(2)}</span>
                </div>
              ))}

              <div style={{ height: "1px", background: "rgba(255,255,255,0.08)", margin: "8px 0" }}></div>

              <div style={{ display: "flex", justifyContent: "space-between", fontSize: "1.05rem", fontWeight: "bold" }}>
                <span>Grand Total:</span>
                <span style={{ color: "#10b981" }}>${calculationBreakdown.grandTotal.toFixed(2)}</span>
              </div>
            </div>

            {/* Checkbox for Simulate failure */}
            <div style={{ margin: "20px 0 10px 0" }}>
              <label style={{ display: "flex", alignItems: "center", gap: "8px", fontSize: "0.75rem", cursor: "pointer", color: "#94a3b8" }}>
                <input
                  type="checkbox"
                  checked={simulateFailure}
                  onChange={(e) => setSimulateFailure(e.target.checked)}
                  style={{ accentColor: "#ef4444" }}
                />
                ⚠️ Simulate Gateway Credit/Debit card payment failure
              </label>
            </div>

            <button
              onClick={handleCheckout}
              disabled={cart.length === 0}
              style={{
                width: "100%",
                background: cart.length === 0 ? "rgba(255,255,255,0.02)" : "#10b981",
                border: "none",
                borderRadius: "8px",
                color: cart.length === 0 ? "#64748b" : "#0f111a",
                padding: "12px",
                fontWeight: "bold",
                cursor: cart.length === 0 ? "not-allowed" : "pointer",
                transition: "all 0.2s"
              }}
            >
              Checkout Order &amp; Apply Promos
            </button>
          </div>

          {/* Logs Console */}
          <div style={{
            background: "rgba(0, 0, 0, 0.4)",
            border: "1px solid rgba(255, 255, 255, 0.08)",
            borderRadius: "12px",
            padding: "16px",
            height: "220px",
            display: "flex",
            flexDirection: "column"
          }}>
            <div style={{ display: "flex", justifyContent: "space-between", alignItems: "center", marginBottom: "10px" }}>
              <span style={{ fontSize: "0.75rem", fontWeight: "bold", color: "#94a3b8", textTransform: "uppercase" }}>🖳 Atomic Locks &amp; Saga State Log</span>
              <button onClick={() => setLogs([])} style={{ background: "none", border: "none", color: "#64748b", fontSize: "0.7rem", cursor: "pointer" }}>Clear logs</button>
            </div>
            <div style={{
              flex: 1,
              overflowY: "auto",
              display: "flex",
              flexDirection: "column",
              gap: "6px",
              fontFamily: "monospace",
              fontSize: "0.75rem"
            }}>
              {logs.map((log, idx) => (
                <div key={idx} style={{
                  color: log.type === "success" ? "#4ade80" : log.type === "error" ? "#f87171" : log.type === "warn" ? "#fbbf24" : "#94a3b8"
                }}>
                  [{log.timestamp}] {log.message}
                </div>
              ))}
            </div>
          </div>

        </div>

      </div>

    </div>
  );
}
