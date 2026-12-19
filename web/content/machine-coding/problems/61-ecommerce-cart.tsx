import type { ProblemContent } from "@/content/content-types";
import { CodeTabs } from "@/content/components";
import React from "react";
import { AsciiDiagram } from "@/components/ascii-diagram";
import Link from "@/components/link";

export const title = "E-commerce Cart & Checkout";
export const summary = "Design a shopping cart and checkout system supporting item management, promo code application, tax calculation by jurisdiction, shipping cost estimation, and order placement.";
export const category = "Commerce";
export const difficulty = 3;
export const keyFocus = "Promotion Engine, Tax Logic";

const javaCode = `// ─── JAVA BLUEPRINT ──────────────────────────────────────────────────────────
import java.util.*;
import java.util.concurrent.*;
import java.util.concurrent.atomic.AtomicInteger;
import java.util.concurrent.locks.ReentrantLock;
import java.util.stream.Collectors;

enum TaxCategory {
    PHYSICAL_GOODS, DIGITAL_GOODS, FOOD, MEDICINE
}

class Product {
    private final String productId;
    private final String name;
    private final double weightKg;
    private final double basePrice;
    private volatile double livePrice;
    private final TaxCategory taxCategory;

    public Product(String productId, String name, double weightKg, double basePrice, TaxCategory taxCategory) {
        this.productId = productId;
        this.name = name;
        this.weightKg = weightKg;
        this.basePrice = basePrice;
        this.livePrice = basePrice;
        this.taxCategory = taxCategory;
    }

    public String getProductId() { return productId; }
    public String getName() { return name; }
    public double getWeightKg() { return weightKg; }
    public double getBasePrice() { return basePrice; }
    public double getLivePrice() { return livePrice; }
    public void setLivePrice(double livePrice) { this.livePrice = livePrice; }
    public TaxCategory getTaxCategory() { return taxCategory; }
}

class CartItem {
    private final String productId;
    private int quantity;
    private final double snapshotPrice; // Snapshot pricing pattern

    public CartItem(String productId, int quantity, double snapshotPrice) {
        this.productId = productId;
        this.quantity = quantity;
        this.snapshotPrice = snapshotPrice;
    }

    public String getProductId() { return productId; }
    public int getQuantity() { return quantity; }
    public void setQuantity(int quantity) { this.quantity = quantity; }
    public double getSnapshotPrice() { return snapshotPrice; }
}

class Cart {
    private final String cartId;
    private final String userId; // Null if guest/anonymous
    private final Map<String, CartItem> items = new ConcurrentHashMap<>();

    public Cart(String cartId, String userId) {
        this.cartId = cartId;
        this.userId = userId;
    }

    public String getCartId() { return cartId; }
    public String getUserId() { return userId; }
    public Collection<CartItem> getItems() { return items.values(); }

    public void addItem(Product product, int quantity) {
        items.compute(product.getProductId(), (id, currentItem) -> {
            if (currentItem == null) {
                return new CartItem(id, quantity, product.getLivePrice());
            } else {
                currentItem.setQuantity(currentItem.getQuantity() + quantity);
                return currentItem;
            }
        });
    }

    // Copies a line as is. Weight and tax category are not stored on the line, checkout reads them from the catalog.
    public void addLine(String productId, int quantity, double snapshotPrice) {
        items.compute(productId, (id, currentItem) -> {
            if (currentItem == null) {
                return new CartItem(id, quantity, snapshotPrice);
            }
            currentItem.setQuantity(currentItem.getQuantity() + quantity);
            return currentItem;
        });
    }

    public void removeItem(String productId) {
        items.remove(productId);
    }
}

interface Promotion {
    String getCode();
    int getPriority(); // Prioritized application order
    double apply(double currentSubtotal, Collection<CartItem> items);
}

class PercentagePromo implements Promotion {
    private final String code;
    private final double discountPercentage;
    private final int priority;

    public PercentagePromo(String code, double discountPercentage, int priority) {
        this.code = code;
        this.discountPercentage = discountPercentage;
        this.priority = priority;
    }

    @Override
    public String getCode() { return code; }
    @Override
    public int getPriority() { return priority; }
    @Override
    public double apply(double currentSubtotal, Collection<CartItem> items) {
        return currentSubtotal * (1.0 - (discountPercentage / 100.0));
    }
}

class BulkDiscountPromo implements Promotion {
    private final String code;
    private final String targetProductId;
    private final int minQty;
    private final double discountPerItem;
    private final int priority;

    public BulkDiscountPromo(String code, String targetProductId, int minQty, double discountPerItem, int priority) {
        this.code = code;
        this.targetProductId = targetProductId;
        this.minQty = minQty;
        this.discountPerItem = discountPerItem;
        this.priority = priority;
    }

    @Override
    public String getCode() { return code; }
    @Override
    public int getPriority() { return priority; }
    @Override
    public double apply(double currentSubtotal, Collection<CartItem> items) {
        double totalDiscount = 0.0;
        for (CartItem item : items) {
            if (item.getProductId().equals(targetProductId) && item.getQuantity() >= minQty) {
                totalDiscount += item.getQuantity() * discountPerItem;
            }
        }
        return Math.max(0.0, currentSubtotal - totalDiscount);
    }
}

class TaxCalculator {
    private final Map<String, Map<TaxCategory, Double>> taxRules = new ConcurrentHashMap<>();

    public void addRule(String jurisdiction, TaxCategory category, double rate) {
        taxRules.computeIfAbsent(jurisdiction, k -> new ConcurrentHashMap<>()).put(category, rate);
    }

    public double calculateTax(String jurisdiction, TaxCategory category, double amount) {
        Map<TaxCategory, Double> rules = taxRules.get(jurisdiction);
        if (rules == null) return 0.0;
        double rate = rules.getOrDefault(category, 0.0);
        return amount * rate;
    }
}

class ShippingEstimator {
    public double estimateShipping(String destinationZip, double totalWeightKg) {
        double baseRate = 5.00;
        double weightSurcharge = totalWeightKg * 1.50;
        return baseRate + weightSurcharge;
    }
}

class OrderService {
    private final ConcurrentHashMap<String, AtomicInteger> inventory = new ConcurrentHashMap<>();
    private final ConcurrentHashMap<String, ReentrantLock> productLocks = new ConcurrentHashMap<>();

    public void addInventory(String productId, int qty) {
        inventory.put(productId, new AtomicInteger(qty));
    }

    // High performance fine-grained locking with deadlock prevention
    public String placeOrder(Cart cart, String jurisdiction, String promoCode, Map<String, Product> productCatalog, TaxCalculator taxCalculator, ShippingEstimator shippingEstimator, List<Promotion> activePromos) {
        if (cart.getItems().isEmpty()) {
            throw new IllegalArgumentException("Cart is empty.");
        }

        // Sort items by Product ID to guarantee a global lock acquisition order (prevents deadlocks)
        List<CartItem> sortedItems = cart.getItems().stream()
            .sorted(Comparator.comparing(CartItem::getProductId))
            .collect(Collectors.toList());

        List<ReentrantLock> locksToAcquire = new ArrayList<>();
        for (CartItem item : sortedItems) {
            locksToAcquire.add(productLocks.computeIfAbsent(item.getProductId(), k -> new ReentrantLock()));
        }

        // Acquire locks in sorted sequence
        for (ReentrantLock lock : locksToAcquire) {
            lock.lock();
        }

        try {
            // 1. Double-check stock under lock
            for (CartItem item : sortedItems) {
                AtomicInteger stock = inventory.get(item.getProductId());
                if (stock == null || stock.get() < item.getQuantity()) {
                    throw new IllegalStateException("Insufficient inventory for product: " + item.getProductId());
                }
            }

            // 2. Deduct inventory atomically
            for (CartItem item : sortedItems) {
                inventory.get(item.getProductId()).addAndGet(-item.getQuantity());
            }

            // 3. Compute Subtotal based on Snapshot prices
            double subtotal = 0.0;
            double totalWeight = 0.0;
            for (CartItem item : sortedItems) {
                subtotal += item.getSnapshotPrice() * item.getQuantity();
                Product p = productCatalog.get(item.getProductId());
                if (p != null) {
                    totalWeight += p.getWeightKg() * item.getQuantity();
                }
            }

            // 4. Apply promo
            double discountedSubtotal = subtotal;
            if (promoCode != null) {
                Optional<Promotion> promoOpt = activePromos.stream()
                    .filter(p -> p.getCode().equalsIgnoreCase(promoCode))
                    .findFirst();
                if (promoOpt.isPresent()) {
                    discountedSubtotal = promoOpt.get().apply(subtotal, cart.getItems());
                }
            }

            // 5. Compute Tax proportionally split across items
            double tax = 0.0;
            for (CartItem item : sortedItems) {
                Product p = productCatalog.get(item.getProductId());
                if (p != null) {
                    double itemShare = (item.getSnapshotPrice() * item.getQuantity()) / subtotal;
                    double itemDiscountedPrice = discountedSubtotal * itemShare;
                    tax += taxCalculator.calculateTax(jurisdiction, p.getTaxCategory(), itemDiscountedPrice);
                }
            }

            // 6. Estimating shipping
            double shipping = shippingEstimator.estimateShipping(jurisdiction, totalWeight);
            double grandTotal = discountedSubtotal + tax + shipping;

            return "ORDER-" + UUID.randomUUID().toString().substring(0, 8).toUpperCase() + " | Paid: $" + Math.round(grandTotal * 100.0) / 100.0;
        } finally {
            // Release locks in reverse order
            for (int i = locksToAcquire.size() - 1; i >= 0; i--) {
                locksToAcquire.get(i).unlock();
            }
        }
    }

    // Merge Guest Cart into User's Auth Cart
    public void mergeCarts(Cart guestCart, Cart userCart) {
        for (CartItem item : guestCart.getItems()) {
            userCart.getItems().stream()
                .filter(x -> x.getProductId().equals(item.getProductId()))
                .findFirst()
                .ifPresentOrElse(
                    existing -> existing.setQuantity(existing.getQuantity() + item.getQuantity()),
                    () -> userCart.addLine(item.getProductId(), item.getQuantity(), item.getSnapshotPrice())
                );
        }
    }
}

public class Main {
    public static void main(String[] args) throws InterruptedException {
        System.out.println("=== STARTING E-COMMERCE CART & CHECKOUT SIMULATION ===");
        OrderService orderService = new OrderService();
        TaxCalculator taxCalculator = new TaxCalculator();
        ShippingEstimator shippingEstimator = new ShippingEstimator();
        System.out.println("Shipping check (zip NY-10001, 2.0 kg): " + String.format("%.2f", shippingEstimator.estimateShipping("NY-10001", 2.0)));

        // 1. Setup tax rates
        taxCalculator.addRule("NY-10001", TaxCategory.PHYSICAL_GOODS, 0.08); // 8%
        taxCalculator.addRule("NY-10001", TaxCategory.DIGITAL_GOODS, 0.04);  // 4%
        taxCalculator.addRule("NY-10001", TaxCategory.FOOD, 0.00);           // Tax free food

        // 2. Catalog & Inventory Setup
        Map<String, Product> catalog = new ConcurrentHashMap<>();
        Product ps5 = new Product("prod-ps5", "PlayStation 5", 4.5, 499.99, TaxCategory.PHYSICAL_GOODS);
        Product milk = new Product("prod-milk", "Organic Milk", 1.0, 3.49, TaxCategory.FOOD);
        
        catalog.put(ps5.getProductId(), ps5);
        catalog.put(milk.getProductId(), milk);

        orderService.addInventory("prod-ps5", 2); // Extremely hot item: Only 2 units!
        orderService.addInventory("prod-milk", 100);

        List<Promotion> promotions = List.of(
            new PercentagePromo("SAVE10", 10.0, 1),
            new BulkDiscountPromo("MILKLOVE", "prod-milk", 3, 0.50, 2)
        );

        // 3. Guest cart merge test
        System.out.println("--- Testing Anonymous Cart Merging ---");
        Cart guestCart = new Cart("cart-guest", null);
        guestCart.addItem(milk, 2);

        Cart userCart = new Cart("cart-user", "user-789");
        userCart.addItem(milk, 1);

        orderService.mergeCarts(guestCart, userCart);
        System.out.println("  User cart items after merging guest cart:");
        for (CartItem ci : userCart.getItems()) {
            System.out.println("    Product: " + ci.getProductId() + ", Qty: " + ci.getQuantity() + ", Snapshot Price: $" + ci.getSnapshotPrice());
        }

        // 4. Concurrency Checkout Test (High contention on limited stock)
        System.out.println("\\n--- Concurrent Checkout Race ---");
        ExecutorService executor = Executors.newFixedThreadPool(5);
        CountDownLatch latch = new CountDownLatch(1);

        Runnable checkoutUserA = () -> {
            try {
                latch.await();
                Cart cartA = new Cart("cart-A", "user-A");
                cartA.addItem(ps5, 2); // Wants all remaining stock!
                String receipt = orderService.placeOrder(cartA, "NY-10001", "SAVE10", catalog, taxCalculator, shippingEstimator, promotions);
                System.out.println("  [SUCCESS] User A checkout succeeded: " + receipt);
            } catch (Exception e) {
                System.out.println("  [FAILED] User A checkout failed: " + e.getMessage());
            }
        };

        Runnable checkoutUserB = () -> {
            try {
                latch.await();
                Cart cartB = new Cart("cart-B", "user-B");
                cartB.addItem(ps5, 1); // Wants 1 unit
                String receipt = orderService.placeOrder(cartB, "NY-10001", "SAVE10", catalog, taxCalculator, shippingEstimator, promotions);
                System.out.println("  [SUCCESS] User B checkout succeeded: " + receipt);
            } catch (Exception e) {
                System.out.println("  [FAILED] User B checkout failed: " + e.getMessage());
            }
        };

        executor.submit(checkoutUserA);
        executor.submit(checkoutUserB);

        latch.countDown();
        executor.shutdown();
        executor.awaitTermination(2, TimeUnit.SECONDS);

        System.out.println("=== E-COMMERCE CART & CHECKOUT SIMULATION COMPLETE ===");
    }
}
`;

const typescriptCode = `// ─── TYPESCRIPT BLUEPRINT ────────────────────────────────────────────────────
export enum TaxCategory {
  PHYSICAL_GOODS = "PHYSICAL_GOODS",
  DIGITAL_GOODS = "DIGITAL_GOODS",
  FOOD = "FOOD",
  MEDICINE = "MEDICINE"
}

export interface Product {
  productId: string;
  name: string;
  weightKg: number;
  basePrice: number;
  livePrice: number;
  taxCategory: TaxCategory;
}

export interface CartItem {
  productId: string;
  quantity: number;
  snapshotPrice: number; // Snapshot pricing pattern
}

export class Cart {
  public cartId: string;
  public userId?: string;
  public items: Map<string, CartItem> = new Map();

  constructor(cartId: string, userId?: string) {
    this.cartId = cartId;
    this.userId = userId;
  }

  public addItem(product: Product, quantity: number): void {
    if (this.items.has(product.productId)) {
      const existing = this.items.get(product.productId)!;
      existing.quantity += quantity;
    } else {
      this.items.set(product.productId, {
        productId: product.productId,
        quantity,
        snapshotPrice: product.livePrice
      });
    }
  }

  public removeItem(productId: string): void {
    this.items.delete(productId);
  }
}

export interface Promotion {
  code: string;
  priority: number;
  apply(currentSubtotal: number, items: CartItem[]): number;
}

export class PercentagePromo implements Promotion {
  constructor(public code: string, public discountPercentage: number, public priority: number) {}

  public apply(currentSubtotal: number): number {
    return currentSubtotal * (1 - this.discountPercentage / 100);
  }
}

export class BulkDiscountPromo implements Promotion {
  constructor(
    public code: string,
    public targetProductId: string,
    public minQty: number,
    public discountPerItem: number,
    public priority: number
  ) {}

  public apply(currentSubtotal: number, items: CartItem[]): number {
    const targetItem = items.find(i => i.productId === this.targetProductId);
    if (targetItem && targetItem.quantity >= this.minQty) {
      return Math.max(0, currentSubtotal - targetItem.quantity * this.discountPerItem);
    }
    return currentSubtotal;
  }
}

export class TaxCalculator {
  private taxRules = new Map<string, Map<TaxCategory, number>>();

  public addRule(jurisdiction: string, category: TaxCategory, rate: number): void {
    if (!this.taxRules.has(jurisdiction)) {
      this.taxRules.set(jurisdiction, new Map());
    }
    this.taxRules.get(jurisdiction)!.set(category, rate);
  }

  public calculateTax(jurisdiction: string, category: TaxCategory, amount: number): number {
    const rules = this.taxRules.get(jurisdiction);
    if (!rules) return 0;
    const rate = rules.get(category) || 0;
    return amount * rate;
  }
}

export class ShippingEstimator {
  public estimateShipping(destinationZip: string, totalWeightKg: number): number {
    const baseRate = 5.0;
    const weightSurcharge = totalWeightKg * 1.5;
    return baseRate + weightSurcharge;
  }
}

export class OrderService {
  private inventory = new Map<string, number>();

  public addInventory(productId: string, qty: number): void {
    this.inventory.set(productId, qty);
  }

  public placeOrder(
    cart: Cart,
    jurisdiction: string,
    promoCode: string | null,
    productCatalog: Map<string, Product>,
    taxCalculator: TaxCalculator,
    shippingEstimator: ShippingEstimator,
    activePromos: Promotion[]
  ): string {
    const cartItems = Array.from(cart.items.values());

    // 1. Stock checks
    for (const item of cartItems) {
      const stock = this.inventory.get(item.productId) || 0;
      if (stock < item.quantity) {
        throw new Error("Insufficient stock for: " + item.productId);
      }
    }

    // 2. Stock deductions
    for (const item of cartItems) {
      const stock = this.inventory.get(item.productId) || 0;
      this.inventory.set(item.productId, stock - item.quantity);
    }

    // 3. Subtotal
    let subtotal = 0;
    let totalWeight = 0;
    for (const item of cartItems) {
      subtotal += item.snapshotPrice * item.quantity;
      const p = productCatalog.get(item.productId);
      if (p) {
        totalWeight += p.weightKg * item.quantity;
      }
    }

    // 4. Promo
    let discountedSubtotal = subtotal;
    if (promoCode) {
      const promo = activePromos.find(p => p.code.toLowerCase() === promoCode.toLowerCase());
      if (promo) {
        discountedSubtotal = promo.apply(subtotal, cartItems);
      }
    }

    // 5. Tax
    let tax = 0;
    for (const item of cartItems) {
      const p = productCatalog.get(item.productId);
      if (p) {
        const itemShare = (item.snapshotPrice * item.quantity) / subtotal;
        const itemDiscountedPrice = discountedSubtotal * itemShare;
        tax += taxCalculator.calculateTax(jurisdiction, p.taxCategory, itemDiscountedPrice);
      }
    }

    // 6. Shipping
    const shipping = shippingEstimator.estimateShipping(jurisdiction, totalWeight);
    const grandTotal = discountedSubtotal + tax + shipping;

    return "ORDER-" + Math.random().toString(36).substr(2, 9).toUpperCase() + " | Paid: $" + grandTotal.toFixed(2);
  }

  public mergeCarts(guestCart: Cart, userCart: Cart): void {
    for (const [id, item] of Array.from(guestCart.items.entries())) {
      if (userCart.items.has(id)) {
        userCart.items.get(id)!.quantity += item.quantity;
      } else {
        userCart.items.set(id, { ...item });
      }
    }
  }
}

export function runDemoSimulation(): void {
  console.log("=== RUNNING TS CART checkout SIMULATION ===");
  const service = new OrderService();
  const tax = new TaxCalculator();
  const shipping = new ShippingEstimator();
  console.log("Shipping check (zip NY-10001, 2.0 kg): " + shipping.estimateShipping("NY-10001", 2.0).toFixed(2));

  tax.addRule("90210", TaxCategory.PHYSICAL_GOODS, 0.08);

  const ps5: Product = {
    productId: "p-ps5",
    name: "PS5",
    weightKg: 5,
    basePrice: 500,
    livePrice: 500,
    taxCategory: TaxCategory.PHYSICAL_GOODS
  };

  const catalog = new Map<string, Product>([["p-ps5", ps5]]);
  service.addInventory("p-ps5", 5);

  const myCart = new Cart("cart-1");
  myCart.addItem(ps5, 2);

  const receipt = service.placeOrder(myCart, "90210", null, catalog, tax, shipping, []);
  console.log("Placed Order! Details: " + receipt);
  console.log("=== TS CART SIMULATION COMPLETE ===");
}


// Run the demo (directly executable).
runDemoSimulation();
`;

const pythonCode = `# ─── PYTHON BLUEPRINT ────────────────────────────────────────────────────────
import uuid
import threading
from enum import Enum
from typing import List, Dict, Optional, Collection

class TaxCategory(Enum):
    PHYSICAL_GOODS = "PHYSICAL_GOODS"
    DIGITAL_GOODS = "DIGITAL_GOODS"
    FOOD = "FOOD"
    MEDICINE = "MEDICINE"

class Product:
    def __init__(self, product_id: str, name: str, weight_kg: float, base_price: float, tax_category: TaxCategory):
        self.product_id = product_id
        self.name = name
        self.weight_kg = weight_kg
        self.base_price = base_price
        self.live_price = base_price
        self.tax_category = tax_category

class CartItem:
    def __init__(self, product_id: str, quantity: int, snapshot_price: float):
        self.product_id = product_id
        self.quantity = quantity
        self.snapshot_price = snapshot_price

class Cart:
    def __init__(self, cart_id: str, user_id: Optional[str] = None):
        self.cart_id = cart_id
        self.user_id = user_id
        self.items: Dict[str, CartItem] = {}

    def add_item(self, product: Product, quantity: int) -> None:
        if product.product_id in self.items:
            self.items[product.product_id].quantity += quantity
        else:
            self.items[product.product_id] = CartItem(
                product.product_id, quantity, product.live_price
            )

    def remove_item(self, product_id: str) -> None:
        if product_id in self.items:
            del self.items[product_id]

class Promotion:
    def __init__(self, code: str, discount_pct: float, priority: int):
        self.code = code
        self.discount_pct = discount_pct
        self.priority = priority

    def apply(self, current_subtotal: float, items: Collection[CartItem]) -> float:
        return current_subtotal * (1.0 - (self.discount_pct / 100.0))

class BulkDiscountPromo(Promotion):
    def __init__(self, code: str, target_product_id: str, min_qty: int, discount_per_item: float, priority: int):
        super().__init__(code, 0.0, priority)
        self.target_product_id = target_product_id
        self.min_qty = min_qty
        self.discount_per_item = discount_per_item

    def apply(self, current_subtotal: float, items: Collection[CartItem]) -> float:
        discount = 0.0
        for item in items:
            if item.product_id == self.target_product_id and item.quantity >= self.min_qty:
                discount += item.quantity * self.discount_per_item
        return max(0.0, current_subtotal - discount)

class TaxCalculator:
    def __init__(self):
        self.tax_rules: Dict[str, Dict[TaxCategory, float]] = {}

    def add_rule(self, jurisdiction: str, category: TaxCategory, rate: float) -> None:
        self.tax_rules.setdefault(jurisdiction, {})[category] = rate

    def calculate_tax(self, jurisdiction: str, category: TaxCategory, amount: float) -> float:
        rules = self.tax_rules.get(jurisdiction)
        if not rules:
            return 0.0
        rate = rules.get(category, 0.0)
        return amount * rate

class ShippingEstimator:
    def estimate_shipping(self, destination_zip: str, total_weight_kg: float) -> float:
        base_rate = 5.0
        weight_surcharge = total_weight_kg * 1.5
        return base_rate + weight_surcharge

class OrderService:
    def __init__(self):
        self.inventory: Dict[str, int] = {}
        self.product_locks: Dict[str, threading.Lock] = {}
        self._global_lock = threading.Lock()

    def _get_product_lock(self, product_id: str) -> threading.Lock:
        with self._global_lock:
            if product_id not in self.product_locks:
                self.product_locks[product_id] = threading.Lock()
            return self.product_locks[product_id]

    def add_inventory(self, product_id: str, qty: int) -> None:
        self.inventory[product_id] = qty

    def place_order(self, cart: Cart, jurisdiction: str, promo_code: Optional[str], product_catalog: Dict[str, Product], tax_calculator: TaxCalculator, shipping_estimator: ShippingEstimator, active_promos: List[Promotion]) -> str:
        # Sort keys to prevent deadlocks
        sorted_ids = sorted(cart.items.keys())
        locks = [self._get_product_lock(pid) for pid in sorted_ids]

        # Acquire all locks in order
        for lock in locks:
            lock.acquire()

        try:
            # 1. Check inventory
            for item in cart.items.values():
                stock = self.inventory.get(item.product_id, 0)
                if stock < item.quantity:
                    raise ValueError(f"Insufficient stock for product {item.product_id}")

            # 2. Deduct inventory
            for item in cart.items.values():
                self.inventory[item.product_id] -= item.quantity

            # 3. Subtotal
            subtotal = 0.0
            total_weight = 0.0
            for item in cart.items.values():
                subtotal += item.snapshot_price * item.quantity
                p = product_catalog.get(item.product_id)
                if p:
                    total_weight += p.weight_kg * item.quantity

            # 4. Promo code
            discounted_subtotal = subtotal
            if promo_code:
                promo = next((p for p in active_promos if p.code.lower() == promo_code.lower()), None)
                if promo:
                    discounted_subtotal = promo.apply(subtotal, cart.items.values())

            # 5. Tax
            tax = 0.0
            for item in cart.items.values():
                p = product_catalog.get(item.product_id)
                if p:
                    item_share = (item.snapshot_price * item.quantity) / subtotal
                    item_discounted_price = discounted_subtotal * item_share
                    tax += tax_calculator.calculate_tax(jurisdiction, p.tax_category, item_discounted_price)

            # 6. Shipping
            shipping = shipping_estimator.estimate_shipping(jurisdiction, total_weight)
            grand_total = discounted_subtotal + tax + shipping

            return f"ORDER-{uuid.uuid4().hex[:8].upper()} | Paid: \\\${grand_total:.2f}"
        finally:
            # Release all locks in reverse order
            for lock in reversed(locks):
                lock.release()

    def merge_carts(self, guest_cart: Cart, user_cart: Cart) -> None:
        for item in guest_cart.items.values():
            if item.product_id in user_cart.items:
                user_cart.items[item.product_id].quantity += item.quantity
            else:
                user_cart.items[item.product_id] = CartItem(
                    item.product_id, item.quantity, item.snapshot_price
                )

if __name__ == "__main__":
    print("=== STARTING PYTHON CHECKOUT SIMULATION ===")
    service = OrderService()
    tax = TaxCalculator()
    shipping = ShippingEstimator()
    print(f"Shipping check (zip NY-10001, 2.0 kg): {shipping.estimate_shipping('NY-10001', 2.0):.2f}")

    tax.add_rule("90210", TaxCategory.PHYSICAL_GOODS, 0.08)

    ps5 = Product("p-ps5", "PS5", 5.0, 500.0, TaxCategory.PHYSICAL_GOODS)
    catalog = {"p-ps5": ps5}
    service.add_inventory("p-ps5", 10)

    cart = Cart("c-1")
    cart.add_item(ps5, 2)

    receipt = service.place_order(cart, "90210", None, catalog, tax, shipping, [])
    print(f"Receipt: {receipt}")
    print("=== PYTHON CHECKOUT SIMULATION COMPLETE ===")
`;

export const content: ProblemContent = {
  slug: "61-ecommerce-cart",
  quickCard: {
    kind: "lld",
    entities: [
      "OrderService",
      "Cart",
      "CartItem",
      "Promotion",
      "PercentagePromo",
      "BulkDiscountPromo",
      "TaxCalculator",
      "ShippingEstimator",
    ],
    patterns: [
      { pattern: "Strategy", where: "`PercentagePromo` and `BulkDiscountPromo` implement `Promotion`, so new discount types plug in without touching checkout." },
      { pattern: "Lock Ordering", where: "`placeOrder()` sorts product ids and takes each `ReentrantLock` in that order, so two checkouts cannot wait on each other in a cycle." },
      { pattern: "Single Responsibility", where: "`ShippingEstimator` weight math stays apart from `TaxCalculator` jurisdiction rules." },
    ],
    keyIdea: "Freeze `CartItem.snapshotPrice` at add time and apply the `Promotion` that matches the entered code. Then split a cart-wide discount across items proportionally so each share is taxed at its own category rate.",
    hazard: "Two shoppers locking the same products in opposite order deadlock. `OrderService.placeOrder()` sorts product ids, takes each `ReentrantLock` in that order, then re-checks stock and deducts before releasing.",
    extensions: [
      "Roll back the stock deduction when payment fails by undoing the checkout operations in reverse order.",
      "Add a stacking rule or coupon cap as one more `Promotion` with its own priority.",
      "Hold stock for a few minutes while the shopper pays instead of deducting at checkout.",
    ],
  },
  lldDepth: {
    probes: [
      {
        question: "Marketing wants to stack SAVE10 with a flat five dollar coupon. What breaks in placeOrder?",
        answer: "placeOrder finds one Promotion with findFirst and calls apply once, so stacking needs a list of matching promos. Every Promotion already has getPriority but nothing sorts on it. I would collect matching promos, sort by priority, and fold apply over the running subtotal. Order matters because percent then flat differs from flat then percent. The cost is that the proportional tax split now sees only the final discounted subtotal, so tests must pin the order.",
        level: "senior",
      },
      {
        question: "Two shoppers check out the last PS5 at the same moment. How does the code stop an oversell?",
        answer: "placeOrder takes the ReentrantLock for each product, then re-reads the AtomicInteger stock and throws IllegalStateException if it is short. Only after every line passes does it call addAndGet with a negative quantity. The loser sees the already reduced stock and fails cleanly with nothing deducted. The check and the deduction both sit inside the lock, so the atomic counter alone would not be enough, because a check then deduct across two lines could interleave.",
        level: "senior",
      },
      {
        question: "Why sort the items before locking, and what if you drop the sort?",
        answer: "The sort by productId gives every checkout the same global lock order. Without it, a cart with A then B and a cart with B then A can each hold one lock and wait on the other forever. With the sort, the later thread simply queues on the first shared product. The cost is that all locks are held for the whole pricing step, so slow tax or shipping code would lengthen contention. I would move pricing before locking and keep only check and deduct inside.",
        level: "senior",
      },
      {
        question: "Payment can fail after placeOrder deducted stock. How do you add rollback without double restoring?",
        answer: "Today placeOrder deducts inside the locks and never undoes it. I would split it into reserve and confirm. Reserve deducts stock and returns a reservation with a time to live. A failed payment calls release, which does addAndGet with a positive quantity under the same sorted locks. Confirm marks the reservation used so a second release becomes a no-op. The failure mode is a crash between reserve and confirm, which needs an expiry sweep to return stock.",
        level: "staff",
      },
      {
        question: "The inventory map lives in one JVM. What breaks when checkout runs on many servers?",
        answer: "The ReentrantLock map and AtomicInteger counters only protect threads inside one process. With many servers, two nodes can both pass the stock check and both deduct, so you oversell. I would move the counter to a database row or Redis and replace the check and deduct with one conditional decrement that fails when stock is below the quantity. Sorted ordering still helps if you lock rows in a transaction. The cost is a network round trip per product and retries on conflict.",
        level: "staff",
      },
      {
        question: "How would you test the guest cart merge and proportional tax deterministically?",
        answer: "Both are plain computation, so I feed fixed inputs with no threads. For tax, build a cart with a taxed PS5 and tax free milk, apply a PercentagePromo, and assert the item share math through TaxCalculator rules, using a tolerance since values are doubles. For the merge, I would assert tax category and weight survive. Today mergeCarts rebuilds a Product with weight 0 and PHYSICAL_GOODS for new lines, which is a defect that a test would expose.",
        level: "senior",
      },
      {
        question: "Why is money a double here, and what would you change?",
        answer: "Prices, discounts and tax all use double, so sums like subtotal times a share can drift by fractions of a cent and the final Math.round hides it. I would store minor units as long in CartItem.snapshotPrice and in Promotion.apply, and round once per line when TaxCalculator returns tax. The cost is touching every signature, but receipts then match the ledger exactly. A BigDecimal with a fixed rounding mode is the alternative when rates are fractional.",
        level: "staff",
      },
    ],
  },
  title: "E-commerce Cart & Checkout",
  order: 61,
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
              <li><strong>Snapshot Pricing Protection</strong>: Freezes the unit cost at the precise millisecond of cart insertion, mitigating mid-checkout pricing shifts.</li>
              <li><strong>Pluggable Promotion Application</strong>: Supports standard percentage discounts and item-specific bulk triggers, each looked up by promo code and carrying a priority field that a stacking rule could sort on.</li>
              <li><strong>Modular Tax & Shipping Estimators</strong>: Calculates location-based jurisdictional taxes and volumetric freight surcharges dynamically.</li>
              <li><strong>Session Cart Merge Pipelines</strong>: Safely reconciles anonymous guest cart items into authenticated user balances on login.</li>
            </ul>
          </section>
          <section>
            <h3>Explicit Boundaries (Out-of-Scope)</h3>
            <ul>
              <li><strong>Direct ACH/Credit Payment Routing</strong>: Payments are captured via simulated gateway tokens without card validations or bank routing handshakes.</li>
              <li><strong>Physical Warehouse Fulfillment</strong>: Excludes packing logistics, barcode labels creation, and delivery vehicle dispatching.</li>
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
          <p>The order service is the checkout coordinator: it guards inventory with per-product locks and leans on three collaborators, a promotion family, a jurisdiction-aware tax calculator, and a shipping estimator. A cart holds items that each freeze their price at insertion. Field and method names mirror the code blueprint.</p>
          <AsciiDiagram diagram={`
E-commerce Cart & Checkout  ·  UML Class Diagram
================================================================================================================

                                        ┌────────────────────────────────────────────────────────────────────────────┐
                                        │                                OrderService                                │
                                        ├────────────────────────────────────────────────────────────────────────────┤
                                        │ - inventory: Map<String, AtomicInteger>                                    │
                                        │ - productLocks: Map<String, ReentrantLock>                                 │
                                        ├────────────────────────────────────────────────────────────────────────────┤
                                        │ + placeOrder(cart, jurisdiction, promo, ..)  «AHA sorted-lock + prop tax»  │
                                        │ + mergeCarts(guest, user)                                                  │
                                        │ + addInventory(id, qty)                                                    │
                                        └──────────────────────────────────────┬─────────────────────────────────────┘
                                                                               │
                   ┌────────────────────────────────────┬──────────────────────┴───────────────────────┬─────────────────────────────────────────────────┐
                   │ checks out                         │ applies                                      │ queries                                         │ estimates
                   ▼                                    ▼                                              ▼                                                 ▼
  ┌─────────────────────────────────┐     ┌───────────────────────────┐     ┌────────────────────────────────────────────────────┐     ┌──────────────────────────────────┐
  │              Cart               │     │        «interface»        │     │                   TaxCalculator                    │     │        ShippingEstimator         │
  ├─────────────────────────────────┤     │         Promotion         │     ├────────────────────────────────────────────────────┤     ├──────────────────────────────────┤
  │ - cartId, userId: String        │     ├───────────────────────────┤     │ - taxRules: Map<String, Map<TaxCategory, Double>>  │     │ + estimateShipping(zip, weight)  │
  │ - items: Map<String, CartItem>  │     │ + getPriority()           │     ├────────────────────────────────────────────────────┤     └──────────────────────────────────┘
  ├─────────────────────────────────┤     │ + apply(subtotal, items)  │     │ + calculateTax(j, cat, amt)                        │
  │ + addItem(product, qty)         │     └───────────────────────────┘     └────────────────────────────────────────────────────┘
  └────────────────┬────────────────┘
                   │ contains
                   ▼
  ┌────────────────────────────────────┐
  │              CartItem              │
  ├────────────────────────────────────┤
  │ - productId: String                │
  │ - quantity: int                    │
  │ - snapshotPrice: double  «frozen»  │
  └────────────────────────────────────┘

  Cart ── contains ──▶ CartItem (snapshotPrice frozen at add-to-cart)
  Promotion ◁── implemented by: PercentagePromo, BulkDiscountPromo (picked by promo code, priority carried)

  AHA: the matching promo is applied to the subtotal. A cart-wide coupon is split per item
  PROPORTIONALLY then taxed by each item's category, so tax-free food stays untaxed beside a taxed TV.
  Multi-item checkout sorts productIds and locks in that global order -> no deadlock; re-check + deduct atomically.

  Legend:   ──▶ checks out/applies/queries    ▼── contains    ◁── implements    «frozen» snapshot price
`} />
          <ul>
            <li><strong>CartItem</strong>: Stores an immutable price snapshot so payment never depends on a live catalog lookup.</li>
            <li><strong>Promotion family</strong>: <code>PercentagePromo</code> and <code>BulkDiscountPromo</code> implement one interface, so new discount types plug in without touching checkout.</li>
            <li><strong>Pluggable tax and shipping</strong>: <code>TaxCalculator</code> and <code>ShippingEstimator</code> isolate jurisdiction rules and freight math from the order flow.</li>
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
            <li><strong>Strategy Pattern (Promotions)</strong>: <code>PercentagePromo</code> and <code>BulkDiscountPromo</code> implement <code>Promotion</code>, so <code>placeOrder</code> applies whichever one matches the entered code through <code>apply</code> and a new discount type needs no checkout change. <code>TaxCalculator</code> is a single class driven by a rule table and not a family of tax strategies.</li>
            <li><strong>Single Responsibility Principle (SRP)</strong>: Decouples shipping weight estimation from tax rules.</li>
          </ul>
        </div>
      ),
    },
    {
      type: "algorithm",
      title: "Algorithm: Promotion Ordering, Proportional Tax & Deadlock-Free Checkout",
      icon: "∑",
      content: (
        <div className="stack-md">
          <p>Checkout looks like simple arithmetic but hides three traps: freezing prices and picking the discount, how a cart-level discount splits across differently taxed items, and how to deduct stock for many products at once without deadlocking.</p>
          <h3>Snapshot Pricing And Promotion Lookup</h3>
          <p>Each line item freezes its unit price when added to the cart, so a mid-session price change never surprises the shopper at payment. Checkout then finds the one <code>Promotion</code> whose code matches the entered code and applies it to the snapshot subtotal, which keeps the final price deterministic and auditable. Every promotion also carries a priority, and the blueprint does not sort on it yet. Stacking several promotions would need that sort, because discounts do not commute: ten percent off followed by a flat five dollars off is not the same total as the reverse.</p>
          <h3>Splitting A Cart Discount Across Tax Categories</h3>
          <p>Tax cannot be charged on the pre-discount price, but a cart-wide coupon does not belong to any single item. The engine solves this by giving each item a share of the discounted subtotal proportional to its own contribution, then taxing that share at its category rate. This keeps a tax-free grocery item untaxed even when it shares a cart with a fully taxed electronic, which naive flat-rate tax would get wrong.</p>
          <h3>Deadlock-Free Multi-Item Inventory</h3>
          <p>Buying several products means locking several inventory rows. If two shoppers lock the same rows in opposite orders they deadlock forever. The fix is a global ordering: sort the product ids and always acquire locks in that order, so a cycle of waits can never form. Stock is re-checked under the lock, then deducted atomically, so limited stock is never oversold under a concurrent rush.</p>
          <ol>
            <li>Freeze each item price at add-to-cart time.</li>
            <li>Apply the promotion that matches the entered code to the snapshot subtotal.</li>
            <li>Allocate the discount per item, then tax each by its category.</li>
            <li>Sort product ids, lock in that order, re-check and deduct atomically.</li>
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
          <h3>Checkout Pipeline & Cart Merging</h3>
          <ol>
            <li><strong>Two-Phase Checkout Stock Verification</strong>:
              <ol type="a">
                <li>Execute hard check comparing required line-item quantities with physical stock databases under thread safety.</li>
                <li>Deduct inventory numbers immediately upon positive match.</li>
                <li>Proceed with calculation steps: compute coupon percentage drops, calculate taxes, estimate shipping.</li>
                <li>Payment capture is out of scope, so the blueprint has no rollback step. A real checkout would add the deducted stock back if the payment failed.</li>
              </ol>
            </li>
            <li><strong>Anonymous Cart Merge</strong>:
              <ol type="a">
                <li>Extract cookie identifiers containing guest selection tables.</li>
                <li>Lookup registered user account profiles.</li>
                <li>Scan for product ID duplicates, aggregate quantities, and save back to user database.</li>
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
            Enforcing atomic consistency under concurrent multi-user inventory checks:
          </p>
          <ul>
            <li><strong>Deadlock Prevention via Sorted Acquisition</strong>: In the Java and Python blueprints, <code>placeOrder</code> sorts the cart&rsquo;s product ids, takes each product lock in that order and releases them in reverse, which is the global lock ordering described in <Link prefetch={false} href="/machine-coding/design-patterns/deadlockavoidance" className="content-internal-link">Deadlock Prevention and Lock Ordering</Link>. Two checkouts that share products therefore queue behind each other and never wait in a cycle. The TypeScript blueprint takes no locks because its checkout is one synchronous step.</li>
            <li><strong>Atomic Counter Operations</strong>: Safely manages multi-core inventory deductions without thundering herd lock conflicts.</li>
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
          <p>Production reference implementations demonstrating snapshot pricing, promotions, and atomic inventory checkout in Java, TypeScript, and Python.</p>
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
          <p>A cart and checkout is a pricing pipeline over contended inventory, so it connects to other transaction and rules designs.</p>
          <h3>Related Machine Coding Problems</h3>
          <ul>
            <li><Link prefetch={false} href="/machine-coding/problems/06-movie-booking-bms" className="content-internal-link">Movie Booking (BookMyShow)</Link> shares atomic reservation of limited inventory.</li>
            <li><Link prefetch={false} href="/machine-coding/problems/60-property-rental-airbnb" className="content-internal-link">Property Rental (Airbnb)</Link> shares striped locking and multi-step order placement.</li>
            <li><Link prefetch={false} href="/machine-coding/problems/49-fraud-detection-rules" className="content-internal-link">Fraud Detection Rules</Link> shares configurable rule evaluation over a transaction.</li>
          </ul>
          <h3>Design Patterns Used Here</h3>
          <ul>
            <li><Link prefetch={false} href="/machine-coding/design-patterns/strategy" className="content-internal-link">Strategy</Link> swaps the promotion that discounts the cart.</li>
            <li><Link prefetch={false} href="/machine-coding/design-patterns/singleresponsibility" className="content-internal-link">Single Responsibility</Link> keeps shipping math apart from tax rules.</li>
          </ul>
        </div>
      ),
    },
  ],
};
