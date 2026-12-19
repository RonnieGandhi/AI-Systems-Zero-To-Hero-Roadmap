"use client";

import type { ProblemContent } from "@/content/content-types";
import { CodeTabs } from "@/content/components";
import React, { useState, useMemo } from "react";
import { AsciiDiagram } from "@/components/ascii-diagram";
import Link from "@/components/link";

export const title = "Shopping Cart (Guest Merge)";
export const summary = "Design a shopping cart supporting both guest (session-based) and authenticated (account-based) modes, with cart merge on login and conflict resolution when items exist in both carts.";
export const category = "Commerce";
export const difficulty = 2;
export const keyFocus = "Guest vs Logged-in Merge";

const javaCode = `// ─── JAVA BLUEPRINT ──────────────────────────────────────────────────────────
import java.util.*;
import java.util.concurrent.*;

enum MergePolicy {
    KEEP_GUEST,
    KEEP_USER,
    SUM_QUANTITIES,
    PREFER_HIGHER_QTY
}

class CartItem {
    private final String productId;
    private int quantity;
    private final double unitPrice;
    private final long addedAt;

    public CartItem(String productId, int quantity, double unitPrice) {
        this.productId = productId;
        this.quantity = quantity;
        this.unitPrice = unitPrice;
        this.addedAt = System.currentTimeMillis();
    }

    public String getProductId() { return productId; }
    public int getQuantity() { return quantity; }
    public double getUnitPrice() { return unitPrice; }
    public long getAddedAt() { return addedAt; }

    public void setQuantity(int quantity) { this.quantity = quantity; }
}

class Cart {
    private final String cartId; // sessionId or userId
    private final Map<String, CartItem> items = new ConcurrentHashMap<>();
    private long lastUpdated;

    public Cart(String cartId) {
        this.cartId = cartId;
        this.lastUpdated = System.currentTimeMillis();
    }

    public String getCartId() { return cartId; }
    public Map<String, CartItem> getItems() { return items; }
    public long getLastUpdated() { return lastUpdated; }

    // synchronized on the cart itself, the same monitor merge holds, so an add never lands mid-merge
    public synchronized void addItem(String productId, int qty, double price) {
        items.merge(productId, new CartItem(productId, qty, price), (oldVal, newVal) -> {
            oldVal.setQuantity(oldVal.getQuantity() + qty);
            return oldVal;
        });
        lastUpdated = System.currentTimeMillis();
    }

    public synchronized void clear() {
        items.clear();
        lastUpdated = System.currentTimeMillis();
    }
}

class InventoryService {
    private final Map<String, Integer> stockRegistry = new ConcurrentHashMap<>();

    public void setStock(String productId, int qty) {
        stockRegistry.put(productId, qty);
    }

    public int getAvailableStock(String productId) {
        return stockRegistry.getOrDefault(productId, 0);
    }
}

class MergeResult {
    private final Cart mergedCart;
    private final List<String> notifications;

    public MergeResult(Cart mergedCart, List<String> notifications) {
        this.mergedCart = mergedCart;
        this.notifications = notifications;
    }

    public Cart getMergedCart() { return mergedCart; }
    public List<String> getNotifications() { return notifications; }
}

class CartMergeService {
    private final Map<String, Cart> guestCarts = new ConcurrentHashMap<>();
    private final Map<String, Cart> userCarts = new ConcurrentHashMap<>();
    private final InventoryService inventoryService;

    public CartMergeService(InventoryService inventoryService) {
        this.inventoryService = inventoryService;
    }

    public Cart getGuestCart(String sessionId) {
        return guestCarts.computeIfAbsent(sessionId, Cart::new);
    }

    public Cart getUserCart(String userId) {
        return userCarts.computeIfAbsent(userId, Cart::new);
    }

    public MergeResult merge(String sessionId, String userId, MergePolicy policy) {
        // Claim the guest cart atomically so concurrent merges of one session cannot both apply it
        Cart guestCart = guestCarts.remove(sessionId);
        Cart userCart = getUserCart(userId);
        List<String> notifications = new ArrayList<>();

        if (guestCart == null || guestCart.getItems().isEmpty()) {
            return new MergeResult(userCart, notifications);
        }

        // Serialized per user cart, the same monitor Cart.addItem uses
        synchronized (userCart) {
            // Phase 1: plan every line using reads only, so a failure changes nothing
            Map<String, Integer> plannedQty = new LinkedHashMap<>(); // 0 means remove the line
            List<String> pendingNotes = new ArrayList<>();
            try {
                for (CartItem guestItem : guestCart.getItems().values()) {
                    String prodId = guestItem.getProductId();
                    CartItem userItem = userCart.getItems().get(prodId);

                    int targetQty = 0;
                    if (userItem == null) {
                        targetQty = guestItem.getQuantity();
                    } else {
                        switch (policy) {
                            case KEEP_GUEST:
                                targetQty = guestItem.getQuantity();
                                break;
                            case KEEP_USER:
                                targetQty = userItem.getQuantity();
                                break;
                            case SUM_QUANTITIES:
                                targetQty = userItem.getQuantity() + guestItem.getQuantity();
                                break;
                            case PREFER_HIGHER_QTY:
                                targetQty = Math.max(userItem.getQuantity(), guestItem.getQuantity());
                                break;
                        }
                    }

                    // Inventory Validation Check
                    int availableStock = inventoryService.getAvailableStock(prodId);
                    if (availableStock <= 0) {
                        pendingNotes.add("Removed product: " + prodId + " (Out of Stock)");
                        plannedQty.put(prodId, 0);
                    } else if (targetQty > availableStock) {
                        pendingNotes.add("Reduced qty of: " + prodId + " from " + targetQty + " to " + availableStock + " due to limited stock.");
                        plannedQty.put(prodId, availableStock);
                    } else {
                        plannedQty.put(prodId, targetQty);
                    }
                }
            } catch (RuntimeException e) {
                guestCarts.putIfAbsent(sessionId, guestCart); // nothing was applied, so the guest can log in again
                throw e;
            }

            // Phase 2: apply the plan with plain writes that cannot fail
            for (Map.Entry<String, Integer> entry : plannedQty.entrySet()) {
                String prodId = entry.getKey();
                int qty = entry.getValue();
                CartItem userItem = userCart.getItems().get(prodId);
                if (qty == 0) {
                    userCart.getItems().remove(prodId);
                } else if (userItem != null) {
                    userItem.setQuantity(qty);
                } else {
                    userCart.addItem(prodId, qty, guestCart.getItems().get(prodId).getUnitPrice());
                }
            }
            notifications.addAll(pendingNotes);
        }

        return new MergeResult(userCart, notifications);
    }
}

class FlakyInventory extends InventoryService {
    @Override
    public int getAvailableStock(String productId) {
        if (productId.equals("keyboard")) throw new RuntimeException("inventory unavailable");
        return super.getAvailableStock(productId);
    }
}

public class Main {
    public static void main(String[] args) {
        System.out.println("=== JAVA SHOPPING CART MERGE SIMULATION ===");
        InventoryService inventory = new InventoryService();
        inventory.setStock("laptop", 2);
        inventory.setStock("headphones", 0);
        inventory.setStock("keyboard", 5);

        CartMergeService service = new CartMergeService(inventory);

        // Guest session adding items
        String sessionId = "guest-session-999";
        Cart guestCart = service.getGuestCart(sessionId);
        guestCart.addItem("laptop", 3, 1200.0);
        guestCart.addItem("headphones", 1, 250.0);

        // Authenticated user cart has some existing items
        String userId = "user-alice";
        Cart userCart = service.getUserCart(userId);
        userCart.addItem("laptop", 1, 1200.0);
        userCart.addItem("keyboard", 1, 150.0);

        System.out.println("Guest Cart Qty of laptop: " + guestCart.getItems().get("laptop").getQuantity());
        System.out.println("User Cart Qty of laptop: " + userCart.getItems().get("laptop").getQuantity());

        // Perform merge
        System.out.println("\\nLogging in guest to merge carts with PREFER_HIGHER_QTY policy...");
        MergeResult result = service.merge(sessionId, userId, MergePolicy.PREFER_HIGHER_QTY);

        System.out.println("Merge complete. Notifications:");
        for (String note : result.getNotifications()) {
            System.out.println(" - " + note);
        }

        System.out.println("\\nFinal Merged User Cart Items:");
        for (CartItem item : result.getMergedCart().getItems().values()) {
            System.out.println("Product: " + item.getProductId() + ", Qty: " + item.getQuantity() + ", Price: $" + item.getUnitPrice());
        }

        // A failure partway through leaves both carts untouched and keeps the guest cart
        InventoryService flakyStock = new FlakyInventory();
        flakyStock.setStock("laptop", 5);
        flakyStock.setStock("keyboard", 5);
        CartMergeService flaky = new CartMergeService(flakyStock);
        Cart g = flaky.getGuestCart("guest-2");
        g.addItem("laptop", 2, 1200.0);
        g.addItem("keyboard", 1, 150.0);
        flaky.getUserCart("user-bob").addItem("laptop", 1, 1200.0);
        try {
            flaky.merge("guest-2", "user-bob", MergePolicy.SUM_QUANTITIES);
        } catch (RuntimeException e) {
            System.out.println("Merge failed: " + e.getMessage());
        }
        System.out.println("Guest cart kept with " + flaky.getGuestCart("guest-2").getItems().size() + " lines, user laptop qty still "
                + flaky.getUserCart("user-bob").getItems().get("laptop").getQuantity());
        System.out.println("=== END OF JAVA SIMULATION ===");
    }
}
`;

const typescriptCode = `// ─── TYPESCRIPT BLUEPRINT ────────────────────────────────────────────────────
export enum MergePolicy {
  KEEP_GUEST = "KEEP_GUEST",
  KEEP_USER = "KEEP_USER",
  SUM_QUANTITIES = "SUM_QUANTITIES",
  PREFER_HIGHER_QTY = "PREFER_HIGHER_QTY"
}

export class CartItem {
  public addedAt: number = Date.now();

  constructor(
    public productId: string,
    public quantity: number,
    public unitPrice: number
  ) {}
}

export class Cart {
  public items = new Map<string, CartItem>();
  public lastUpdated: number = Date.now();

  constructor(public cartId: string) {}

  public addItem(productId: string, qty: number, price: number): void {
    const existing = this.items.get(productId);
    if (existing) {
      existing.quantity += qty;
    } else {
      this.items.set(productId, new CartItem(productId, qty, price));
    }
    this.lastUpdated = Date.now();
  }

  public clear(): void {
    this.items.clear();
    this.lastUpdated = Date.now();
  }
}

export class InventoryService {
  private stockRegistry = new Map<string, number>();

  public setStock(productId: string, qty: number): void {
    this.stockRegistry.set(productId, qty);
  }

  public getAvailableStock(productId: string): number {
    return this.stockRegistry.get(productId) ?? 0;
  }
}

export interface MergeResult {
  mergedCart: Cart;
  notifications: string[];
}

export class CartMergeService {
  private guestCarts = new Map<string, Cart>();
  private userCarts = new Map<string, Cart>();

  constructor(private inventoryService: InventoryService) {}

  public getGuestCart(sessionId: string): Cart {
    if (!this.guestCarts.has(sessionId)) {
      this.guestCarts.set(sessionId, new Cart(sessionId));
    }
    return this.guestCarts.get(sessionId)!;
  }

  public getUserCart(userId: string): Cart {
    if (!this.userCarts.has(userId)) {
      this.userCarts.set(userId, new Cart(userId));
    }
    return this.userCarts.get(userId)!;
  }

  public merge(sessionId: string, userId: string, policy: MergePolicy): MergeResult {
    // Claim the guest cart up front so a repeated merge cannot apply it twice
    const guestCart = this.guestCarts.get(sessionId);
    this.guestCarts.delete(sessionId);
    const userCart = this.getUserCart(userId);
    const notifications: string[] = [];

    if (!guestCart || guestCart.items.size === 0) {
      return { mergedCart: userCart, notifications };
    }

    // Phase 1: plan every line using reads only, so a failure changes nothing
    const plannedQty = new Map<string, number>(); // 0 means remove the line
    const pendingNotes: string[] = [];
    try {
      for (const guestItem of guestCart.items.values()) {
        const prodId = guestItem.productId;
        const userItem = userCart.items.get(prodId);

        let targetQty = 0;
        if (!userItem) {
          targetQty = guestItem.quantity;
        } else {
          switch (policy) {
            case MergePolicy.KEEP_GUEST:
              targetQty = guestItem.quantity;
              break;
            case MergePolicy.KEEP_USER:
              targetQty = userItem.quantity;
              break;
            case MergePolicy.SUM_QUANTITIES:
              targetQty = userItem.quantity + guestItem.quantity;
              break;
            case MergePolicy.PREFER_HIGHER_QTY:
              targetQty = Math.max(userItem.quantity, guestItem.quantity);
              break;
          }
        }

        // Stock Check
        const availableStock = this.inventoryService.getAvailableStock(prodId);
        if (availableStock <= 0) {
          pendingNotes.push("Removed product: " + prodId + " (Out of Stock)");
          plannedQty.set(prodId, 0);
        } else if (targetQty > availableStock) {
          pendingNotes.push("Reduced qty of: " + prodId + " from " + targetQty + " to " + availableStock + " due to limited stock.");
          plannedQty.set(prodId, availableStock);
        } else {
          plannedQty.set(prodId, targetQty);
        }
      }
    } catch (e) {
      if (!this.guestCarts.has(sessionId)) this.guestCarts.set(sessionId, guestCart); // nothing was applied
      throw e;
    }

    // Phase 2: apply the plan with plain writes that cannot fail
    for (const [prodId, qty] of plannedQty) {
      const userItem = userCart.items.get(prodId);
      if (qty === 0) {
        userCart.items.delete(prodId);
      } else if (userItem) {
        userItem.quantity = qty;
      } else {
        userCart.addItem(prodId, qty, guestCart.items.get(prodId)!.unitPrice);
      }
    }
    notifications.push(...pendingNotes);

    return { mergedCart: userCart, notifications };
  }
}

class FlakyInventory extends InventoryService {
  public getAvailableStock(productId: string): number {
    if (productId === "keyboard") throw new Error("inventory unavailable");
    return super.getAvailableStock(productId);
  }
}

// ─── TYPESCRIPT RUNNER / TEST DRIVER ─────────────────────────────────────────
async function runDemo() {
  console.log("=== TS SHOPPING CART MERGE DEMO ===");
  const inventory = new InventoryService();
  inventory.setStock("laptop", 2);
  inventory.setStock("headphones", 0);
  inventory.setStock("keyboard", 5);

  const service = new CartMergeService(inventory);

  const sessionId = "guest-session-999";
  const guestCart = service.getGuestCart(sessionId);
  guestCart.addItem("laptop", 3, 1200.0);
  guestCart.addItem("headphones", 1, 250.0);

  const userId = "user-alice";
  const userCart = service.getUserCart(userId);
  userCart.addItem("laptop", 1, 1200.0);
  userCart.addItem("keyboard", 1, 150.0);

  console.log("Guest Cart Qty of laptop: " + guestCart.items.get("laptop")?.quantity);
  console.log("User Cart Qty of laptop: " + userCart.items.get("laptop")?.quantity);

  console.log("\\nLogging in guest to merge carts with PREFER_HIGHER_QTY policy...");
  const result = service.merge(sessionId, userId, MergePolicy.PREFER_HIGHER_QTY);

  console.log("Merge complete. Notifications:");
  result.notifications.forEach(note => console.log(" - " + note));

  console.log("\\nFinal Merged User Cart Items:");
  for (const item of result.mergedCart.items.values()) {
    console.log("Product: " + item.productId + ", Qty: " + item.quantity + ", Price: $" + item.unitPrice);
  }

  // A failure partway through leaves both carts untouched and keeps the guest cart
  const flakyStock = new FlakyInventory();
  flakyStock.setStock("laptop", 5);
  flakyStock.setStock("keyboard", 5);
  const flaky = new CartMergeService(flakyStock);
  const g = flaky.getGuestCart("guest-2");
  g.addItem("laptop", 2, 1200.0);
  g.addItem("keyboard", 1, 150.0);
  flaky.getUserCart("user-bob").addItem("laptop", 1, 1200.0);
  try {
    flaky.merge("guest-2", "user-bob", MergePolicy.SUM_QUANTITIES);
  } catch (e: any) {
    console.log("Merge failed: " + e.message);
  }
  console.log("Guest cart kept with " + flaky.getGuestCart("guest-2").items.size + " lines, user laptop qty still "
    + flaky.getUserCart("user-bob").items.get("laptop")?.quantity);
  console.log("=== END OF TS DEMO ===");
}
runDemo();
`;

const pythonCode = `# ─── PYTHON BLUEPRINT ────────────────────────────────────────────────────────
import time
import threading
from enum import Enum
from typing import Dict, List, Tuple

class MergePolicy(Enum):
    KEEP_GUEST = "KEEP_GUEST"
    KEEP_USER = "KEEP_USER"
    SUM_QUANTITIES = "SUM_QUANTITIES"
    PREFER_HIGHER_QTY = "PREFER_HIGHER_QTY"

class CartItem:
    def __init__(self, product_id: str, quantity: int, unit_price: float):
        self.product_id = product_id
        self.quantity = quantity
        self.unit_price = unit_price
        self.added_at = int(time.time() * 1000)

class Cart:
    def __init__(self, cart_id: str):
        self._lock = threading.RLock()
        self.cart_id = cart_id
        self.items: Dict[str, CartItem] = {}
        self.last_updated = int(time.time() * 1000)

    def add_item(self, product_id: str, qty: int, price: float) -> None:
        with self._lock:
            if product_id in self.items:
                self.items[product_id].quantity += qty
            else:
                self.items[product_id] = CartItem(product_id, qty, price)
            self.last_updated = int(time.time() * 1000)

    def clear(self) -> None:
        with self._lock:
            self.items.clear()
            self.last_updated = int(time.time() * 1000)

class InventoryService:
    def __init__(self):
        self._lock = threading.RLock()
        self.stock_registry: Dict[str, int] = {}

    def set_stock(self, product_id: str, qty: int) -> None:
        with self._lock:
            self.stock_registry[product_id] = qty

    def get_available_stock(self, product_id: str) -> int:
        with self._lock:
            return self.stock_registry.get(product_id, 0)

class CartMergeService:
    def __init__(self, inventory_service: InventoryService):
        self.inventory_service = inventory_service
        self._lock = threading.RLock()
        self.guest_carts: Dict[str, Cart] = {}
        self.user_carts: Dict[str, Cart] = {}

    def get_guest_cart(self, session_id: str) -> Cart:
        with self._lock:
            if session_id not in self.guest_carts:
                self.guest_carts[session_id] = Cart(session_id)
            return self.guest_carts[session_id]

    def get_user_cart(self, user_id: str) -> Cart:
        with self._lock:
            if user_id not in self.user_carts:
                self.user_carts[user_id] = Cart(user_id)
            return self.user_carts[user_id]

    def merge(self, session_id: str, user_id: str, policy: MergePolicy) -> Tuple[Cart, List[str]]:
        with self._lock:
            # Claim the guest cart up front so a repeated merge cannot apply it twice
            guest_cart = self.guest_carts.pop(session_id, None)
            user_cart = self.get_user_cart(user_id)
            notifications = []

            if not guest_cart:
                return user_cart, notifications

            with guest_cart._lock, user_cart._lock:
                guest_items = list(guest_cart.items.values())
                if not guest_items:
                    return user_cart, notifications

                # Phase 1: plan every line using reads only, so a failure changes nothing
                planned_qty: Dict[str, int] = {}  # 0 means remove the line
                pending_notes: List[str] = []
                try:
                    for guest_item in guest_items:
                        prod_id = guest_item.product_id
                        user_item = user_cart.items.get(prod_id)

                        target_qty = 0
                        if not user_item:
                            target_qty = guest_item.quantity
                        else:
                            if policy == MergePolicy.KEEP_GUEST:
                                target_qty = guest_item.quantity
                            elif policy == MergePolicy.KEEP_USER:
                                target_qty = user_item.quantity
                            elif policy == MergePolicy.SUM_QUANTITIES:
                                target_qty = user_item.quantity + guest_item.quantity
                            elif policy == MergePolicy.PREFER_HIGHER_QTY:
                                target_qty = max(user_item.quantity, guest_item.quantity)

                        # Available stock checks
                        available_stock = self.inventory_service.get_available_stock(prod_id)
                        if available_stock <= 0:
                            pending_notes.append("Removed product: " + prod_id + " (Out of Stock)")
                            planned_qty[prod_id] = 0
                        elif target_qty > available_stock:
                            pending_notes.append("Reduced qty of: " + prod_id + " from " + str(target_qty) + " to " + str(available_stock) + " due to limited stock.")
                            planned_qty[prod_id] = available_stock
                        else:
                            planned_qty[prod_id] = target_qty
                except Exception:
                    self.guest_carts.setdefault(session_id, guest_cart)  # nothing was applied
                    raise

                # Phase 2: apply the plan with plain writes that cannot fail
                for prod_id, qty in planned_qty.items():
                    user_item = user_cart.items.get(prod_id)
                    if qty == 0:
                        user_cart.items.pop(prod_id, None)
                    elif user_item:
                        user_item.quantity = qty
                    else:
                        user_cart.add_item(prod_id, qty, guest_cart.items[prod_id].unit_price)
                notifications.extend(pending_notes)

            return user_cart, notifications

class FlakyInventory(InventoryService):
    def get_available_stock(self, product_id: str) -> int:
        if product_id == "keyboard":
            raise RuntimeError("inventory unavailable")
        return super().get_available_stock(product_id)

# ─── PYTHON RUNNER / TEST DRIVER ─────────────────────────────────────────────
if __name__ == "__main__":
    print("=== PYTHON SHOPPING CART MERGE SIMULATION ===")
    inventory = InventoryService()
    inventory.set_stock("laptop", 2)
    inventory.set_stock("headphones", 0)
    inventory.set_stock("keyboard", 5)

    service = CartMergeService(inventory)

    session_id = "guest-session-999"
    guest_cart = service.get_guest_cart(session_id)
    guest_cart.add_item("laptop", 3, 1200.0)
    guest_cart.add_item("headphones", 1, 250.0)

    user_id = "user-alice"
    user_cart = service.get_user_cart(user_id)
    user_cart.add_item("laptop", 1, 1200.0)
    user_cart.add_item("keyboard", 1, 150.0)

    print("Guest Cart Qty of laptop: " + str(guest_cart.items["laptop"].quantity))
    print("User Cart Qty of laptop: " + str(user_cart.items["laptop"].quantity))

    print()
    print("Logging in guest to merge carts with PREFER_HIGHER_QTY policy...")
    merged_cart, notifications = service.merge(session_id, user_id, MergePolicy.PREFER_HIGHER_QTY)

    print("Merge complete. Notifications:")
    for note in notifications:
        print(" - " + note)

    print()
    print("Final Merged User Cart Items:")
    for item in merged_cart.items.values():
        print("Product: " + item.product_id + ", Qty: " + str(item.quantity) + ", Price: $" + str(item.unit_price))


    # A failure partway through leaves both carts untouched and keeps the guest cart
    flaky_stock = FlakyInventory()
    flaky_stock.set_stock("laptop", 5)
    flaky_stock.set_stock("keyboard", 5)
    flaky = CartMergeService(flaky_stock)
    g = flaky.get_guest_cart("guest-2")
    g.add_item("laptop", 2, 1200.0)
    g.add_item("keyboard", 1, 150.0)
    flaky.get_user_cart("user-bob").add_item("laptop", 1, 1200.0)
    try:
        flaky.merge("guest-2", "user-bob", MergePolicy.SUM_QUANTITIES)
    except RuntimeError as e:
        print("Merge failed: " + str(e))
    print("Guest cart kept with " + str(len(flaky.get_guest_cart("guest-2").items)) + " lines, user laptop qty still "
          + str(flaky.get_user_cart("user-bob").items["laptop"].quantity))
    print("=== END OF PYTHON SIMULATION ===")
`;

// Helper interfaces for stateful simulator
interface SimProduct {
  id: string;
  name: string;
  price: number;
  stock: number;
}

interface SimCartItem {
  productId: string;
  quantity: number;
}

enum MergePolicy {
  KEEP_GUEST = "KEEP_GUEST",
  KEEP_USER = "KEEP_USER",
  SUM_QUANTITIES = "SUM_QUANTITIES",
  PREFER_HIGHER_QTY = "PREFER_HIGHER_QTY"
}

export const content: ProblemContent = {
  slug: "85-shopping-cart-merge",
  variantOf: { slug: "61-ecommerce-cart", baseTitle: "E-commerce Cart & Checkout", relation: "variant", same: "Both keep carts as items keyed by product id with a quantity and price, and both merge a guest cart into the logged-in user's cart.", changes: ["Duplicate products are settled by a `MergePolicy` such as KEEP_GUEST or PREFER_HIGHER_QTY, where the base always sums quantities.", "Live stock clamps each resolved quantity, removing sold-out lines and trimming shortfalls, with a notification for each change.", "The guest cart is discarded after the merge so repeated logins cannot double-apply it, which the base does not do.", "Promotions, tax, shipping and order placement are dropped so the article focuses on merging."] },
  quickCard: {
    kind: "lld",
    entities: [
      "CartMergeService",
      "Cart",
      "CartItem",
      "InventoryService",
      "MergeResult",
      "MergePolicy",
    ],
    patterns: [
      { pattern: "Facade", where: "`CartMergeService.merge()` hides the stock check, quantity trim, notifications and guest cleanup behind one call." },
      { pattern: "Dependency Injection", where: "`CartMergeService` receives its `InventoryService` through the constructor and only calls `getAvailableStock()`." },
    ],
    keyIdea: "Both carts are maps keyed by `productId`, so merge is one linear pass over guest items with no cross-join. The policy only settles the quantity of a duplicate, then live stock clamps every resolved quantity before the guest cart is dropped.",
    hazard: "Logging in twice must not double-apply guest items. `merge()` removes the guest cart from the map first, so it is a move and only one concurrent merge can claim it. Stock is read but never reserved.",
    extensions: [
      "Add a `MergePolicy` that keeps the newer line by comparing `CartItem.addedAt`.",
      "Reserve stock during the merge instead of only reading availability, so a later checkout cannot lose the units.",
      "Expire abandoned guest carts with a sweeper keyed on `Cart.lastUpdated`.",
    ],
  },
  lldDepth: {
    probes: [
      {
        question: "With KEEP_USER and a sold out product that is already in the user's cart, what does merge do to it?",
        answer: "It removes the user's own line. The stock check runs after the policy for every guest item, and when getAvailableStock is zero merge calls userCart.getItems().remove(prodId) and adds an Out of Stock notice, even though KEEP_USER means the user's side should win. So stock overrides policy by design. That is usually right, since a sold out line cannot be bought, but the notice should say that an existing line was removed so the shopper is not surprised.",
        level: "senior",
      },
      {
        question: "InventoryService starts throwing in the middle of merge. What state are the carts left in?",
        answer: "Unchanged. merge first resolves every line into plannedQty using reads only, and the inventory call happens in that phase. If it throws, the catch puts the guest cart back with guestCarts.putIfAbsent and rethrows, so the user cart was never touched and the shopper can log in again. Only after planning succeeds does merge apply plain writes that cannot fail. What remains is that stock can change between planning and applying, since stock is read and never reserved.",
        level: "senior",
      },
      {
        question: "The guest saw a laptop at 1200 and the user's cart line says 1100. Which price survives a merge?",
        answer: "The user's. merge only copies guestItem.getUnitPrice when there is no user line, and for a duplicate it just calls setQuantity on the user's CartItem, whatever the policy says. Also Cart.addItem ignores a new price when the product already exists. CartItem stores a price captured at add time, so both numbers can be stale. The safer model keeps only productId and quantity in the cart and reads the live price at display and checkout.",
        level: "senior",
      },
      {
        question: "The user adds a keyboard from their phone while a login merge runs on the web. Is any update lost?",
        answer: "Not in the cart itself. Cart.addItem and Cart.clear are synchronized methods, so they take the same monitor as synchronized (userCart) in merge, and an add waits until the merge finishes. The merge reads quantities and writes the plan under that one monitor. What remains is that CartItem.quantity is a plain int read by getters outside the lock, so a display read can be slightly stale, and the TypeScript version relies on the event loop instead.",
        level: "senior",
      },
      {
        question: "Add a policy that keeps the newer line. What do you touch, and is the enum and switch still the right shape?",
        answer: "Add NEWER_WINS to MergePolicy and a case in the switch in CartMergeService.merge. The catch is that addedAt is set once in the CartItem constructor, and addItem on an existing line keeps the old object, so it means first added, not last changed. I would add an updatedAt field. With four policies the switch is fine. Past six or so, a QuantityResolver interface per policy keeps merge closed to change, at the cost of more small classes.",
        level: "staff",
      },
      {
        question: "How do you test all policy and stock combinations without a real inventory?",
        answer: "CartMergeService takes a concrete InventoryService, so I would extract an interface or just use setStock on a real in memory one. Then write a table with the four MergePolicy values against stock of zero, below the target, and equal to the target, for lines in both carts and in one cart only. Assert the final quantity and the exact notification text. A second test calls merge twice for one session and expects the second call to change nothing.",
        level: "senior",
      },
      {
        question: "Stock is read but never reserved. What is the smallest change that stops two shoppers from both getting the last unit?",
        answer: "Reserving inside merge is not enough, because a reserved unit then sits in a cart that may never check out. The smallest correct step is an atomic tryReserve on InventoryService using ConcurrentHashMap.compute, called at checkout, so only one buyer decrements the last unit. Merge keeps only its advisory clamp and its notices. If product wants holds in the cart, add an expiry to each hold and release it when a line is removed or Cart.lastUpdated goes stale.",
        level: "staff",
      },
      {
        question: "Login requests now land on several servers. What happens to the guest claim, and what else must change?",
        answer: "guestCarts.remove is atomic only inside one process, so two servers can both merge the same session and double count under SUM_QUANTITIES. Store carts in a shared database and claim the guest cart with a transaction that deletes it and returns its rows, or a conditional update on a version. Save the merge result under the session id so a retried login request returns the same MergeResult. Abandoned guest carts need a TTL sweeper using lastUpdated, which is stored but unused today.",
        level: "staff",
      },
    ],
  },
  title: "Shopping Cart (Guest Merge)",
  order: 85,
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
              <li><strong>Guest vs Logged-In Modes</strong>: Keeps anonymous session carts and user account carts in two separate maps owned by <code>CartMergeService</code>.</li>
              <li><strong>Selectable Conflict Resolution</strong>: The caller picks one merge policy per call from <code>KEEP_GUEST</code>, <code>KEEP_USER</code>, <code>SUM_QUANTITIES</code> and <code>PREFER_HIGHER_QTY</code>.</li>
              <li><strong>Real-Time Inventory Validation</strong>: Reads stock on merge, trimming quantities that exceed it and removing out-of-stock items.</li>
              <li><strong>Adjustment Notices</strong>: Every stock removal or reduction is recorded as a message in the <code>MergeResult</code> so the caller can show it to the shopper.</li>
            </ul>
          </section>
          <section>
            <h3>Out-of-Scope Boundaries</h3>
            <ul>
              <li><strong>Payment Integration Gateways</strong>: Excludes checkout transactions to focus strictly on session and inventory reconciliations.</li>
              <li><strong>Persistent Cookie Store TTLs</strong>: Relies on simple React states to represent short-term cookie memory.</li>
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
          <p>The merge service owns both guest and user carts, reconciles them under a chosen policy, validates against inventory, and returns a result bundling the merged cart with notifications. Field and method names mirror the code blueprint.</p>
          <AsciiDiagram diagram={`
Shopping Cart (Guest Merge)  ·  UML Class Diagram
========================================================================================================================

                                                         ┌───────────────────────────────────────────────────────────┐
                                                         │                     CartMergeService                      │
                                                         ├───────────────────────────────────────────────────────────┤
                                                         │ - guestCarts: Map<String, Cart>                           │
                                                         │ - userCarts: Map<String, Cart>                            │
                                                         │ - inventoryService: InventoryService                      │
                                                         ├───────────────────────────────────────────────────────────┤
                                                         │ + merge(sessionId, userId, policy)  «AHA policy + clamp»  │
                                                         │ + getGuestCart(sessionId)  getUserCart(userId)            │
                                                         └─────────────────────────────┬─────────────────────────────┘
                                                                                       │
                    ┌───────────────────────────────────────────────┬──────────────────┴───────────────────────────┬───────────────────────────────────────┐
                    │ holds carts                                   │ checks stock                                 │ returns                               │ resolves by
                    ▼                                               ▼                                              ▼                                       ▼
  ┌───────────────────────────────────┐    ┌─────────────────────────────────────────────────┐    ┌────────────────────────────────┐    ┌────────────────────────────────────┐
  │               Cart                │    │                InventoryService                 │    │          MergeResult           │    │               «enum»               │
  ├───────────────────────────────────┤    ├─────────────────────────────────────────────────┤    ├────────────────────────────────┤    │            MergePolicy             │
  │ - cartId: String                  │    │ - stockRegistry: Map<String, Integer>           │    │ - mergedCart: Cart             │    ├────────────────────────────────────┤
  │ - items: Map<String, CartItem>    │    ├─────────────────────────────────────────────────┤    │ - notifications: List<String>  │    │ KEEP_GUEST, KEEP_USER              │
  │ - lastUpdated: long               │    │ + getAvailableStock(productId)  «clamp source»  │    └────────────────────────────────┘    │ SUM_QUANTITIES, PREFER_HIGHER_QTY  │
  ├───────────────────────────────────┤    └─────────────────────────────────────────────────┘                                          └────────────────────────────────────┘
  │ + addItem(productId, qty, price)  │
  │ + clear()                         │
  └─────────────────┬─────────────────┘
                    │ maps productId -> CartItem
                    │
                    ▼
  ┌─────────────────────────────────────┐
  │              CartItem               │
  ├─────────────────────────────────────┤
  │ - productId: String                 │
  │ - quantity: int                     │
  │ - unitPrice: double  addedAt: long  │
  └─────────────────────────────────────┘

  AHA: both carts are Map<productId, CartItem>, so merge is ONE linear pass over guest items (no cross-join). Policy resolves
  duplicates: KEEP_GUEST / KEEP_USER / SUM / max(). Then INVENTORY CLAMPS: 0 stock -> remove + notify; shortfall -> trim + notify.
  Guest session is DISCARDED after merge, so logging in twice cannot double-apply guest items (idempotent move, not copy).

  Legend:   ──▶ association    «enum» merge policy    clamp = min(resolvedQty, availableStock)    map key = productId
`} />
          <ul>
            <li><strong>Cart and CartItem</strong>: Model an item-keyed bin with quantity and unit price, shared by both guest and user sides.</li>
            <li><strong>CartMergeService</strong>: Reconciles the two carts by policy, trims against stock, discards the guest session, and emits notifications.</li>
            <li><strong>InventoryService and MergeResult</strong>: Supply the live stock lookup and carry the merged cart plus any adjustment alerts back to the caller.</li>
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
            <li><strong>Facade Pattern</strong>: Exposes a single unified entry point (<code>merge</code>) that hides inventory checking, quantity adjustments, notification building, and guest cart removal.</li>
            <li><strong>Dependency Injection</strong>: <code>CartMergeService</code> receives its <code>InventoryService</code> through the constructor and only calls <code>getAvailableStock</code>, so a test or a different stock source can be supplied.</li>
            <li><strong>Enum-Selected Policy</strong>: The conflict rule is a <code>MergePolicy</code> enum value handled by a switch inside <code>merge</code>. It is a lightweight stand-in for Strategy and not a set of strategy classes.</li>
          </ul>
        </div>
      ),
    },
    {
      type: "algorithm",
      title: "Algorithm: Policy-Driven Merge With Inventory Clamping",
      icon: "∑",
      content: (
        <div className="stack-md">
          <p>Merging two carts looks trivial until the same product appears in both and the real-world stock does not cover what the shopper wants. The algorithm resolves conflicts by policy, then clamps everything to what is actually available.</p>
          <h3>Key By Product, Resolve By Policy</h3>
          <p>Both carts are maps keyed by product id, which turns merge into a single pass over the guest items. For a product that exists only on the guest side, it moves over unchanged. For a product in both carts, the chosen policy decides the quantity: keep the guest value, keep the user value, sum them, or take the higher of the two. The aha moment is that keying by product reduces an apparent cross-join to one linear scan, and the policy is just a switch on the enum at the decision point.</p>
          <h3>Inventory Clamping And Notifications</h3>
          <p>A resolved quantity is only a request and stock has the final say. After resolving each item, the service reads live availability and clamps: zero stock removes the line and records an out-of-stock notice, a shortfall trims the quantity to what remains and records a reduction notice, and sufficient stock passes through untouched. Every adjustment is reported so the shopper understands why their cart changed, rather than silently losing items.</p>
          <h3>Idempotent Session Cleanup And All-Or-Nothing Apply</h3>
          <p>The guest session cart is removed from the guest map before any item is processed, so logging in twice cannot double-apply the same guest items. The merge is effectively a move, not a copy, which keeps the result stable under retries. Every line is first resolved into a plan using reads only, and the plan is applied only if all lines resolved. If a stock lookup fails, the guest cart is put back and the user cart is untouched, so a failure never loses the rest of the guest cart.</p>
          <ol>
            <li>Iterate guest items against the product-keyed user cart.</li>
            <li>Resolve each conflict with the selected merge policy.</li>
            <li>Clamp the resolved quantity to live stock and record adjustments in a plan.</li>
            <li>Apply the plan only when every line resolved, otherwise restore the guest cart.</li>
            <li>Discard the guest session so repeated logins stay idempotent.</li>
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
          <h3>Guest Merge & Stock Check Execution Workflow</h3>
          <ol>
            <li><strong>Trigger Authentication Login</strong>:
              <ol type="a">
                <li>Load current <code>GuestCart</code> associated with anonymous <code>sessionId</code>.</li>
                <li>Load target <code>UserCart</code> associated with authenticated <code>userId</code>.</li>
              </ol>
            </li>
            <li><strong>Merge & Conflict Resolution</strong>:
              <ol type="a">
                <li>For each product in guest cart: if it also exists in user cart, resolve quantities using policy (e.g., <code>max(GuestQty, UserQty)</code>).</li>
                <li>If the product only exists in the guest cart, its guest quantity becomes the target.</li>
              </ol>
            </li>
            <li><strong>Real-time Stock Constraints</strong>:
              <ol type="a">
                <li>Query available stock. If stock is 0, plan to delete the item from the cart and add a notification: &ldquo;Removed item (Out of Stock)&rdquo;.</li>
                <li>If stock is less than resolved quantity, plan to reduce the quantity to the available stock and add a warning notification.</li>
                <li>Once every line is planned, apply the plan to the user cart. If any lookup failed, put the guest cart back and leave the user cart untouched.</li>
                <li>On success the guest cart stays removed from the guest map, and the merged lines now live in the user cart.</li>
              </ol>
            </li>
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
            The main race is a user logging in on a phone and a browser at the same moment, so two merges target the same guest session and the same user cart.
          </p>
          <ul>
            <li><strong>Atomic Guest Claim</strong>: The guest and user maps are <code>ConcurrentHashMap</code> instances in Java, and <code>merge</code> removes the guest cart with <code>remove</code> before doing any work. Only one concurrent merge receives it, so a <code>SUM_QUANTITIES</code> merge cannot count the same guest items twice.</li>
            <li><strong>Per-Cart Serialization</strong>: Java wraps the plan and apply phases in <code>synchronized (userCart)</code>, and <code>Cart.addItem</code> and <code>Cart.clear</code> are synchronized methods on the same monitor, so an add cannot land between the read and the write of a quantity. Python holds the service lock plus both cart locks for the whole merge. TypeScript runs on one event loop thread, so the merge never interleaves.</li>
            <li><strong>Known Limitation</strong>: Stock is only read and never reserved, so two merges for different users can both see the same last units as available. A production system would reserve stock, which this blueprint leaves out on purpose.</li>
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
          <p>Production reference implementations demonstrating conflict solvers, inventory integrations, and clean cleanup mechanisms in Java, TypeScript, and Python.</p>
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
          <p>Cart merge is a conflict-resolution problem layered over inventory validation, so it connects to other commerce and reconciliation designs.</p>
          <h3>Related Machine Coding Problems</h3>
          <ul>
            <li><Link prefetch={false} href="/machine-coding/problems/86-inventory-advanced" className="content-internal-link">Inventory Management (Advanced)</Link> shares stock reservation and availability checks.</li>
            <li><Link prefetch={false} href="/machine-coding/problems/87-order-manager" className="content-internal-link">Order Manager</Link> shares the post-cart checkout lifecycle.</li>
            <li><Link prefetch={false} href="/machine-coding/problems/90-discount-engine" className="content-internal-link">Discount Engine</Link> shares pluggable policy evaluation over cart contents.</li>
          </ul>
          <h3>Design Patterns Used Here</h3>
          <ul>
            <li><Link prefetch={false} href="/machine-coding/design-patterns/facade" className="content-internal-link">Facade</Link> hides the stock check, trim, notifications and cleanup behind <code>merge</code>.</li>
          </ul>
        </div>
      ),
    },
  ],
};

// Stateful React Simulator
function Simulator() {
  const [products, setProducts] = useState<SimProduct[]>([
    { id: "laptop", name: "Pro Laptop", price: 1200, stock: 2 },
    { id: "headphones", name: "Noise Cancelling Headphones", price: 250, stock: 0 }, // Out of stock
    { id: "keyboard", name: "Mechanical Keyboard", price: 150, stock: 5 },
    { id: "mouse", name: "Wireless Mouse", price: 80, stock: 10 }
  ]);

  const [guestCart, setGuestCart] = useState<SimCartItem[]>([
    { productId: "laptop", quantity: 3 }, // Exceeds stock
    { productId: "headphones", quantity: 1 }, // Out of stock
    { productId: "mouse", quantity: 2 }
  ]);

  const [userCart, setUserCart] = useState<SimCartItem[]>([
    { productId: "laptop", quantity: 1 },
    { productId: "keyboard", quantity: 1 }
  ]);

  const [mergePolicy, setMergePolicy] = useState(MergePolicy.PREFER_HIGHER_QTY as MergePolicy);
  const [notifications, setNotifications] = useState([] as string[]);
  const [isMerged, setIsMerged] = useState<boolean>(false);

  // Helper: Get product details
  const getProduct = (id: string) => products.find(p => p.id === id);

  // Dynamic Stock controls
  const handleUpdateStock = (id: string, newStock: number) => {
    setProducts(prev =>
      prev.map(p => (p.id === id ? { ...p, stock: Math.max(0, newStock) } : p))
    );
  };

  // Add Item to Guest Cart
  const handleAddToGuestCart = (productId: string) => {
    setGuestCart(prev => {
      const existing = prev.find(item => item.productId === productId);
      if (existing) {
        return prev.map(item =>
          item.productId === productId ? { ...item, quantity: item.quantity + 1 } : item
        );
      }
      return [...prev, { productId, quantity: 1 }];
    });
  };

  // Add Item to User Cart
  const handleAddToUserCart = (productId: string) => {
    setUserCart(prev => {
      const existing = prev.find(item => item.productId === productId);
      if (existing) {
        return prev.map(item =>
          item.productId === productId ? { ...item, quantity: item.quantity + 1 } : item
        );
      }
      return [...prev, { productId, quantity: 1 }];
    });
  };

  // Trigger Merge
  const handleMergeCarts = () => {
    const alerts: string[] = [];
    const merged = new Map<string, number>();

    // Load initial user cart items
    userCart.forEach(item => {
      merged.set(item.productId, item.quantity);
    });

    // Merge guest cart items
    guestCart.forEach(guestItem => {
      const prodId = guestItem.productId;
      const prod = getProduct(prodId);
      const userQty = merged.get(prodId);

      let targetQty = 0;
      if (userQty === undefined) {
        targetQty = guestItem.quantity;
      } else {
        switch (mergePolicy) {
          case MergePolicy.KEEP_GUEST:
            targetQty = guestItem.quantity;
            break;
          case MergePolicy.KEEP_USER:
            targetQty = userQty;
            break;
          case MergePolicy.SUM_QUANTITIES:
            targetQty = userQty + guestItem.quantity;
            break;
          case MergePolicy.PREFER_HIGHER_QTY:
            targetQty = Math.max(userQty, guestItem.quantity);
            break;
        }
      }

      // Check stock
      const stock = prod ? prod.stock : 0;
      if (stock <= 0) {
        alerts.push("⚠️ Removed product: " + (prod?.name || prodId) + " (Out of Stock)");
        merged.delete(prodId);
      } else if (targetQty > stock) {
        alerts.push("⚠️ Reduced qty of: " + (prod?.name || prodId) + " from " + targetQty + " to " + stock + " due to limited stock.");
        merged.set(prodId, stock);
      } else {
        merged.set(prodId, targetQty);
      }
    });

    // Check user-only items stock as well
    merged.forEach((qty, prodId) => {
      const prod = getProduct(prodId);
      const stock = prod ? prod.stock : 0;
      if (stock <= 0) {
        alerts.push("⚠️ Removed product: " + (prod?.name || prodId) + " (Out of Stock)");
        merged.delete(prodId);
      } else if (qty > stock) {
        alerts.push("⚠️ Reduced qty of: " + (prod?.name || prodId) + " from " + qty + " to " + stock + " due to limited stock.");
        merged.set(prodId, stock);
      }
    });

    // Reconstruct list
    const finalItems: SimCartItem[] = [];
    merged.forEach((quantity, productId) => {
      finalItems.push({ productId, quantity });
    });

    setUserCart(finalItems);
    setGuestCart([]); // Clear guest session cart
    setNotifications(alerts);
    setIsMerged(true);
  };

  const handleResetCarts = () => {
    setGuestCart([
      { productId: "laptop", quantity: 3 },
      { productId: "headphones", quantity: 1 },
      { productId: "mouse", quantity: 2 }
    ]);
    setUserCart([
      { productId: "laptop", quantity: 1 },
      { productId: "keyboard", quantity: 1 }
    ]);
    setNotifications([]);
    setIsMerged(false);
  };

  return (
    <div className="simulator-box" style={{
      padding: "20px",
      background: "rgba(30, 30, 45, 0.6)",
      borderRadius: "16px",
      border: "1px solid rgba(255, 255, 255, 0.08)",
      fontFamily: "system-ui, sans-serif"
    }}>
      <h2 style={{ color: "#fff", marginBottom: "15px", display: "flex", alignItems: "center", gap: "10px" }}>
        <span>❖</span> Guest & Logged-in Cart Merger Simulator
      </h2>
      <p style={{ color: "#8ab4f8", fontSize: "0.9rem", marginBottom: "20px" }}>
        Configure stock balances, choose dynamic merge policies, simulate user logins, and resolve out-of-stock discrepancies on the fly.
      </p>

      {/* Main Grid */}
      <div style={{ display: "grid", gridTemplateColumns: "1.1fr 1fr", gap: "20px" }}>

        {/* Left Side: Carts states */}
        <div style={{ display: "flex", flexDirection: "column", gap: "20px" }}>

          {/* Guest Cart */}
          <div style={{ background: "rgba(255, 255, 255, 0.03)", padding: "15px", borderRadius: "10px" }}>
            <h4 style={{ color: "#fcd34d", margin: "0 0 10px 0", display: "flex", justifyContent: "space-between", alignItems: "center" }}>
              <span>🛒 Anonymous Guest Cart (Session)</span>
              {!isMerged && (
                <span style={{ fontSize: "0.75rem", background: "rgba(252, 211, 77, 0.15)", color: "#fcd34d", padding: "2px 6px", borderRadius: "4px" }}>
                  Active Session
                </span>
              )}
            </h4>

            {guestCart.length === 0 ? (
              <div style={{ textAlign: "center", color: "#64748b", fontSize: "0.85rem", padding: "15px", background: "rgba(0,0,0,0.15)", borderRadius: "6px" }}>
                {isMerged ? "Session Cart Cleared (Merged into User Account)" : "Guest Cart is Empty."}
              </div>
            ) : (
              <div style={{ display: "flex", flexDirection: "column", gap: "8px" }}>
                {guestCart.map(item => {
                  const prod = getProduct(item.productId);
                  return (
                    <div key={item.productId} style={{
                      display: "flex",
                      justifyContent: "space-between",
                      padding: "8px 12px",
                      background: "rgba(0,0,0,0.2)",
                      borderRadius: "6px",
                      fontSize: "0.85rem",
                      color: "#fff"
                    }}>
                      <span>{prod?.name || item.productId}</span>
                      <span style={{ color: "#fcd34d", fontWeight: "bold" }}>Qty: {item.quantity}</span>
                    </div>
                  );
                })}
              </div>
            )}
          </div>

          {/* User Account Cart */}
          <div style={{ background: "rgba(255, 255, 255, 0.03)", padding: "15px", borderRadius: "10px" }}>
            <h4 style={{ color: "#60a5fa", margin: "0 0 10px 0", display: "flex", justifyContent: "space-between", alignItems: "center" }}>
              <span>👤 Authenticated User Cart (Alice)</span>
              <span style={{ fontSize: "0.75rem", background: "rgba(96, 165, 250, 0.15)", color: "#60a5fa", padding: "2px 6px", borderRadius: "4px" }}>
                Persistent Store
              </span>
            </h4>

            {userCart.length === 0 ? (
              <div style={{ textAlign: "center", color: "#64748b", fontSize: "0.85rem", padding: "15px", background: "rgba(0,0,0,0.15)", borderRadius: "6px" }}>
                User Cart is Empty.
              </div>
            ) : (
              <div style={{ display: "flex", flexDirection: "column", gap: "8px" }}>
                {userCart.map(item => {
                  const prod = getProduct(item.productId);
                  return (
                    <div key={item.productId} style={{
                      display: "flex",
                      justifyContent: "space-between",
                      padding: "8px 12px",
                      background: "rgba(0,0,0,0.2)",
                      borderRadius: "6px",
                      fontSize: "0.85rem",
                      color: "#fff"
                    }}>
                      <span>{prod?.name || item.productId}</span>
                      <span style={{ color: "#60a5fa", fontWeight: "bold" }}>Qty: {item.quantity}</span>
                    </div>
                  );
                })}
              </div>
            )}
          </div>

          {/* Actions & Merge Policies */}
          <div style={{ background: "rgba(255, 255, 255, 0.03)", padding: "15px", borderRadius: "10px" }}>
            <h4 style={{ color: "#fff", margin: "0 0 10px 0" }}>Merge Trigger Panel</h4>

            <div style={{ display: "flex", flexDirection: "column", gap: "10px" }}>
              <div>
                <label style={{ display: "block", fontSize: "0.8rem", color: "#cbd5e1", marginBottom: "6px" }}>
                  Select Conflict Resolution Policy:
                </label>
                <select
                  value={mergePolicy}
                  onChange={e => setMergePolicy(e.target.value as MergePolicy)}
                  disabled={isMerged}
                  style={{
                    width: "100%",
                    padding: "8px",
                    background: "rgba(0,0,0,0.3)",
                    border: "1px solid rgba(255,255,255,0.1)",
                    borderRadius: "6px",
                    color: "#fff"
                  }}
                >
                  <option value={MergePolicy.PREFER_HIGHER_QTY}>PREFER_HIGHER_QTY (max of both)</option>
                  <option value={MergePolicy.SUM_QUANTITIES}>SUM_QUANTITIES (Add quantities)</option>
                  <option value={MergePolicy.KEEP_GUEST}>KEEP_GUEST (Overwrites duplicate items)</option>
                  <option value={MergePolicy.KEEP_USER}>KEEP_USER (Ignores duplicates from guest)</option>
                </select>
              </div>

              <div style={{ display: "flex", gap: "10px", marginTop: "5px" }}>
                <button
                  onClick={handleMergeCarts}
                  disabled={isMerged}
                  style={{
                    flex: "1.2",
                    padding: "10px",
                    background: isMerged ? "rgba(255,255,255,0.06)" : "#10b981",
                    color: isMerged ? "#64748b" : "#fff",
                    border: "none",
                    borderRadius: "6px",
                    cursor: isMerged ? "default" : "pointer",
                    fontWeight: "bold",
                    transition: "all 0.2s"
                  }}
                >
                  {isMerged ? "Carts Merged ✅" : "🔐 Log In & Merge"}
                </button>
                {isMerged && (
                  <button
                    onClick={handleResetCarts}
                    style={{
                      flex: "0.8",
                      padding: "10px",
                      background: "rgba(255,255,255,0.1)",
                      color: "#fff",
                      border: "none",
                      borderRadius: "6px",
                      cursor: "pointer",
                      fontWeight: "bold"
                    }}
                  >
                    Reset Simulation
                  </button>
                )}
              </div>
            </div>
          </div>

        </div>

        {/* Right Side: Inventory Registry & Notifications */}
        <div style={{ display: "flex", flexDirection: "column", gap: "20px" }}>

          {/* Inventory Controls */}
          <div style={{ background: "rgba(255, 255, 255, 0.03)", padding: "15px", borderRadius: "10px" }}>
            <h4 style={{ color: "#fff", margin: "0 0 10px 0" }}>Inventory Registry Status</h4>
            <p style={{ fontSize: "0.8rem", color: "#94a3b8", marginBottom: "12px" }}>
              Configure stock levels on the fly to see how the merge service prevents double-booking or out-of-stock errors.
            </p>

            <div style={{ display: "flex", flexDirection: "column", gap: "10px" }}>
              {products.map(p => (
                <div key={p.id} style={{
                  padding: "8px 12px",
                  background: "rgba(0,0,0,0.2)",
                  borderRadius: "6px",
                  display: "flex",
                  justifyContent: "space-between",
                  alignItems: "center"
                }}>
                  <div>
                    <div style={{ fontWeight: "bold", fontSize: "0.85rem", color: "#fff" }}>{p.name}</div>
                    <div style={{ fontSize: "0.75rem", color: "#64748b" }}>Cost: ${p.price}</div>
                  </div>

                  {/* Stock updater controls */}
                  <div style={{ display: "flex", alignItems: "center", gap: "8px" }}>
                    <button
                      onClick={() => handleUpdateStock(p.id, p.stock - 1)}
                      style={{ width: "24px", height: "24px", background: "rgba(255,255,255,0.1)", color: "#fff", border: "none", borderRadius: "4px", cursor: "pointer" }}
                    >
                      -
                    </button>
                    <span style={{
                      fontSize: "0.85rem",
                      fontWeight: "bold",
                      width: "30px",
                      textAlign: "center",
                      color: p.stock === 0 ? "#ef4444" : "#10b981"
                    }}>
                      {p.stock}
                    </span>
                    <button
                      onClick={() => handleUpdateStock(p.id, p.stock + 1)}
                      style={{ width: "24px", height: "24px", background: "rgba(255,255,255,0.1)", color: "#fff", border: "none", borderRadius: "4px", cursor: "pointer" }}
                    >
                      +
                    </button>
                  </div>
                </div>
              ))}
            </div>

            {/* Quick add items to cart */}
            <div style={{ marginTop: "15px", borderTop: "1px solid rgba(255,255,255,0.06)", paddingTop: "12px" }}>
              <div style={{ fontSize: "0.8rem", color: "#cbd5e1", marginBottom: "8px", fontWeight: "bold" }}>Add Items to Carts:</div>
              <div style={{ display: "flex", flexDirection: "column", gap: "8px" }}>
                {products.map(p => (
                  <div key={p.id} style={{ display: "flex", justifyContent: "space-between", alignItems: "center" }}>
                    <span style={{ fontSize: "0.75rem", color: "#cbd5e1" }}>{p.name}</span>
                    <div style={{ display: "flex", gap: "6px" }}>
                      <button
                        onClick={() => handleAddToGuestCart(p.id)}
                        disabled={isMerged}
                        style={{ fontSize: "0.7rem", padding: "3px 6px", background: "rgba(252, 211, 77, 0.15)", color: "#fcd34d", border: "1px solid rgba(252, 211, 77, 0.3)", borderRadius: "4px", cursor: isMerged ? "default" : "pointer" }}
                      >
                        + Guest
                      </button>
                      <button
                        onClick={() => handleAddToUserCart(p.id)}
                        style={{ fontSize: "0.7rem", padding: "3px 6px", background: "rgba(96, 165, 250, 0.15)", color: "#60a5fa", border: "1px solid rgba(96, 165, 250, 0.3)", borderRadius: "4px", cursor: "pointer" }}
                      >
                        + User
                      </button>
                    </div>
                  </div>
                ))}
              </div>
            </div>

          </div>

          {/* Merge Alerts / Notifications */}
          <div style={{ background: "rgba(255, 255, 255, 0.03)", padding: "15px", borderRadius: "10px", flex: "1" }}>
            <h4 style={{ color: "#fff", margin: "0 0 10px 0" }}>System Reconcile Notifications</h4>

            {notifications.length === 0 ? (
              <div style={{ textAlign: "center", color: "#64748b", fontSize: "0.8rem", padding: "20px" }}>
                {isMerged ? "Clean Merge! No inventory issues or adjustments needed." : "Trigger login to run reconciliation."}
              </div>
            ) : (
              <div style={{ display: "flex", flexDirection: "column", gap: "8px" }}>
                {notifications.map((note, index) => (
                  <div key={index} style={{
                    padding: "8px 12px",
                    background: "rgba(239, 68, 68, 0.1)",
                    borderLeft: "3px solid #ef4444",
                    borderRadius: "4px",
                    fontSize: "0.75rem",
                    color: "#fca5a5"
                  }}>
                    {note}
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
