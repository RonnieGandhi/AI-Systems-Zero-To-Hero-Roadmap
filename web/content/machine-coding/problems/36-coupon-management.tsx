import type { ProblemContent } from "@/content/content-types";
import { CodeTabs } from "@/content/components";
import React from "react";
import { AsciiDiagram } from "@/components/ascii-diagram";
import Link from "@/components/link";

export const title = "Coupon Management System";
export const summary = "Design a coupon management system supporting creation of percentage/flat/BOGO coupons, applicability rules (min order, category, user segment), stacking policies, and real-time redemption with usage caps.";
export const category = "Commerce";
export const difficulty = 3;
export const keyFocus = "Rule Engine, Stacking Logic";

const javaCode = `// ─── JAVA BLUEPRINT ──────────────────────────────────────────────────────────
import java.util.*;
import java.util.concurrent.*;
import java.util.concurrent.atomic.AtomicInteger;

enum DiscountType {
    FLAT,
    PERCENTAGE,
    BOGO
}

// Context containing order details
class OrderContext {
    private final String orderId;
    private final String userId;
    private final double totalAmount;
    private final String category;
    private final String userSegment;

    public OrderContext(String orderId, String userId, double totalAmount, String category, String userSegment) {
        this.orderId = orderId;
        this.userId = userId;
        this.totalAmount = totalAmount;
        this.category = category;
        this.userSegment = userSegment;
    }

    public String getOrderId() { return orderId; }
    public String getUserId() { return userId; }
    public double getTotalAmount() { return totalAmount; }
    public String getCategory() { return category; }
    public String getUserSegment() { return userSegment; }
}

// Specification Pattern for Applicability Rules
interface CouponSpecification {
    boolean isSatisfiedBy(OrderContext context);
}

class MinAmountSpecification implements CouponSpecification {
    private final double minAmount;
    public MinAmountSpecification(double minAmount) { this.minAmount = minAmount; }
    @Override
    public boolean isSatisfiedBy(OrderContext context) {
        return context.getTotalAmount() >= minAmount;
    }
}

class CategorySpecification implements CouponSpecification {
    private final String allowedCategory;
    public CategorySpecification(String allowedCategory) { this.allowedCategory = allowedCategory; }
    @Override
    public boolean isSatisfiedBy(OrderContext context) {
        return context.getCategory().equalsIgnoreCase(allowedCategory);
    }
}

class UserSegmentSpecification implements CouponSpecification {
    private final String requiredSegment;
    public UserSegmentSpecification(String requiredSegment) { this.requiredSegment = requiredSegment; }
    @Override
    public boolean isSatisfiedBy(OrderContext context) {
        return context.getUserSegment().equalsIgnoreCase(requiredSegment);
    }
}

class AndSpecification implements CouponSpecification {
    private final List<CouponSpecification> specs = new ArrayList<>();
    public AndSpecification(CouponSpecification... specifications) {
        specs.addAll(Arrays.asList(specifications));
    }
    @Override
    public boolean isSatisfiedBy(OrderContext context) {
        for (CouponSpecification spec : specs) {
            if (!spec.isSatisfiedBy(context)) return false;
        }
        return true;
    }
}

// Coupon Entity
class Coupon {
    private final String code;
    private final DiscountType discountType;
    private final double discountValue;
    private final CouponSpecification specification;
    private final AtomicInteger remainingUsage;
    private final int maxUsage;

    public Coupon(String code, DiscountType discountType, double discountValue, CouponSpecification specification, int maxUsage) {
        this.code = code;
        this.discountType = discountType;
        this.discountValue = discountValue;
        this.specification = specification;
        this.maxUsage = maxUsage;
        this.remainingUsage = new AtomicInteger(maxUsage);
    }

    public String getCode() { return code; }
    public DiscountType getDiscountType() { return discountType; }
    public double getDiscountValue() { return discountValue; }
    public CouponSpecification getSpecification() { return specification; }
    public int getRemainingUsage() { return remainingUsage.get(); }

    public boolean isApplicable(OrderContext context) {
        return specification.isSatisfiedBy(context);
    }

    public boolean tryRedeem() {
        while (true) {
            int current = remainingUsage.get();
            if (current <= 0) return false;
            if (remainingUsage.compareAndSet(current, current - 1)) {
                return true;
            }
        }
    }

    public void release() {
        while (true) {
            int current = remainingUsage.get();
            if (current >= maxUsage) return;
            if (remainingUsage.compareAndSet(current, current + 1)) {
                return;
            }
        }
    }

    public double calculateDiscount(double amount) {
        switch (discountType) {
            case FLAT:
                return Math.min(amount, discountValue);
            case PERCENTAGE:
                return amount * (discountValue / 100.0);
            case BOGO:
                // Buy One Get One style - represented as 50% discount for simplicity or custom calculation
                return amount * 0.5;
            default:
                return 0.0;
        }
    }
}

// Strategy Pattern for Coupon Stacking Rules
interface StackingStrategy {
    double calculateFinalDiscount(List<Coupon> coupons, OrderContext context);
}

class ExclusiveStackingStrategy implements StackingStrategy {
    @Override
    public double calculateFinalDiscount(List<Coupon> coupons, OrderContext context) {
        if (coupons.isEmpty()) return 0.0;
        if (coupons.size() > 1) {
            throw new IllegalArgumentException("Exclusive policy violated: multiple coupons not allowed.");
        }
        Coupon coupon = coupons.get(0);
        return coupon.isApplicable(context) ? coupon.calculateDiscount(context.getTotalAmount()) : 0.0;
    }
}

class AdditiveStackingStrategy implements StackingStrategy {
    @Override
    public double calculateFinalDiscount(List<Coupon> coupons, OrderContext context) {
        double currentTotal = context.getTotalAmount();
        double totalDiscount = 0.0;
        for (Coupon coupon : coupons) {
            if (coupon.isApplicable(context)) {
                double discount = coupon.calculateDiscount(currentTotal);
                totalDiscount += discount;
                currentTotal = Math.max(0, currentTotal - discount);
            }
        }
        return totalDiscount;
    }
}

class BestOnlyStackingStrategy implements StackingStrategy {
    @Override
    public double calculateFinalDiscount(List<Coupon> coupons, OrderContext context) {
        double bestDiscount = 0.0;
        for (Coupon coupon : coupons) {
            if (coupon.isApplicable(context)) {
                double discount = coupon.calculateDiscount(context.getTotalAmount());
                bestDiscount = Math.max(bestDiscount, discount);
            }
        }
        return bestDiscount;
    }
}

// Central Coupon Manager
class CouponManager {
    private final Map<String, Coupon> couponRegistry = new ConcurrentHashMap<>();

    public void addCoupon(Coupon coupon) {
        couponRegistry.put(coupon.getCode().toUpperCase(), coupon);
    }

    public Coupon getCoupon(String code) {
        return couponRegistry.get(code.toUpperCase());
    }

    public boolean redeemCoupons(List<String> codes, OrderContext context, StackingStrategy strategy) {
        List<Coupon> couponsToApply = new ArrayList<>();
        for (String code : codes) {
            Coupon coupon = getCoupon(code);
            if (coupon == null || !coupon.isApplicable(context)) {
                System.out.println("Coupon " + code + " is either invalid or not applicable for Order " + context.getOrderId());
                return false;
            }
            couponsToApply.add(coupon);
        }

        // Validate final discount computation succeeds under current strategy
        try {
            double finalDiscount = strategy.calculateFinalDiscount(couponsToApply, context);
            System.out.println("Computed final discount: $" + String.format("%.2f", finalDiscount) + " for Order " + context.getOrderId());
        } catch (IllegalArgumentException e) {
            System.out.println("Checkout failed coupon stacking check: " + e.getMessage());
            return false;
        }

        // Try atomic redemption
        List<Coupon> successfullyRedeemed = new ArrayList<>();
        boolean success = true;

        for (Coupon coupon : couponsToApply) {
            if (coupon.tryRedeem()) {
                successfullyRedeemed.add(coupon);
            } else {
                success = false;
                break;
            }
        }

        // Rollback if any redemption failed
        if (!success) {
            System.out.println("Checkout failed: One or more coupons exceeded usage limit. Rolling back.");
            for (Coupon coupon : successfullyRedeemed) {
                coupon.release();
            }
            return false;
        }

        System.out.println("Order " + context.getOrderId() + " successfully redeemed coupons: " + codes);
        return true;
    }

    public void releaseCoupons(List<String> codes) {
        for (String code : codes) {
            Coupon coupon = getCoupon(code);
            if (coupon != null) {
                coupon.release();
                System.out.println("Released usage lock for coupon: " + code);
            }
        }
    }
}

// Execution Test Driver
public class Main {
    public static void main(String[] args) throws InterruptedException {
        CouponManager manager = new CouponManager();

        // 1. Register diverse coupons with complex Specifications
        Coupon specCoupon1 = new Coupon("SAVE20", DiscountType.PERCENTAGE, 20.0,
            new AndSpecification(
                new MinAmountSpecification(100.0),
                new UserSegmentSpecification("VIP")
            ), 5); // Max usage 5

        Coupon specCoupon2 = new Coupon("FLAT15", DiscountType.FLAT, 15.0,
            new CategorySpecification("Electronics"), 10);

        Coupon specCoupon3 = new Coupon("EXCLUSIVE50", DiscountType.PERCENTAGE, 50.0,
            new MinAmountSpecification(200.0), 1); // Flash sale single coupon limit

        manager.addCoupon(specCoupon1);
        manager.addCoupon(specCoupon2);
        manager.addCoupon(specCoupon3);

        // 2. Validate Order Applicability
        OrderContext context1 = new OrderContext("O-100", "U-VIP", 150.0, "Electronics", "VIP");
        System.out.println("Is SAVE20 applicable for VIP purchasing Electronics ($150)? " + specCoupon1.isApplicable(context1));
        System.out.println("Is FLAT15 applicable for VIP purchasing Electronics ($150)? " + specCoupon2.isApplicable(context1));

        // 3. Stacking Policy Application
        List<Coupon> currentApplied = Arrays.asList(specCoupon1, specCoupon2);
        StackingStrategy additive = new AdditiveStackingStrategy();
        double discountVal = additive.calculateFinalDiscount(currentApplied, context1);
        System.out.println("Combined Additive discount (SAVE20 + FLAT15): $" + discountVal);

        // 4. Concurrent Redemption Test simulation
        ExecutorService executor = Executors.newFixedThreadPool(4);
        CountDownLatch latch = new CountDownLatch(4);

        System.out.println("\\n--- Simulating 4 concurrent checkouts for a single limit exclusive coupon (EXCLUSIVE50) ---");
        for (int i = 0; i < 4; i++) {
            final int id = i;
            executor.submit(() -> {
                OrderContext order = new OrderContext("O-CONC-" + id, "U-" + id, 300.0, "Electronics", "Regular");
                boolean status = manager.redeemCoupons(Collections.singletonList("EXCLUSIVE50"), order, new ExclusiveStackingStrategy());
                System.out.println("Checkout " + id + " success: " + status);
                latch.countDown();
            });
        }

        latch.await();
        executor.shutdown();

        System.out.println("Final EXCLUSIVE50 remaining usage count: " + specCoupon3.getRemainingUsage());
    }
}
`;

const typescriptCode = `// ─── TYPESCRIPT BLUEPRINT ───────────────────────────────────────────────────
export enum DiscountType {
  FLAT = "FLAT",
  PERCENTAGE = "PERCENTAGE",
  BOGO = "BOGO"
}

export class OrderContext {
  constructor(
    public readonly orderId: string,
    public readonly userId: string,
    public readonly totalAmount: number,
    public readonly category: string,
    public readonly userSegment: string
  ) {}
}

export interface CouponSpecification {
  isSatisfiedBy(context: OrderContext): boolean;
}

export class MinAmountSpecification implements CouponSpecification {
  constructor(private readonly minAmount: number) {}
  isSatisfiedBy(context: OrderContext): boolean {
    return context.totalAmount >= this.minAmount;
  }
}

export class CategorySpecification implements CouponSpecification {
  constructor(private readonly allowedCategory: string) {}
  isSatisfiedBy(context: OrderContext): boolean {
    return context.category.toLowerCase() === this.allowedCategory.toLowerCase();
  }
}

export class UserSegmentSpecification implements CouponSpecification {
  constructor(private readonly requiredSegment: string) {}
  isSatisfiedBy(context: OrderContext): boolean {
    return context.userSegment.toLowerCase() === this.requiredSegment.toLowerCase();
  }
}

export class AndSpecification implements CouponSpecification {
  private readonly specs: CouponSpecification[];
  constructor(...specifications: CouponSpecification[]) {
    this.specs = specifications;
  }
  isSatisfiedBy(context: OrderContext): boolean {
    return this.specs.every(spec => spec.isSatisfiedBy(context));
  }
}

export class Coupon {
  public remainingUsage: number;
  constructor(
    public readonly code: string,
    public readonly discountType: DiscountType,
    public readonly discountValue: number,
    public readonly specification: CouponSpecification,
    public readonly maxUsage: number
  ) {
    this.remainingUsage = maxUsage;
  }

  public isApplicable(context: OrderContext): boolean {
    return this.specification.isSatisfiedBy(context);
  }

  public tryRedeem(): boolean {
    if (this.remainingUsage > 0) {
      this.remainingUsage--;
      return true;
    }
    return false;
  }

  public release(): void {
    if (this.remainingUsage < this.maxUsage) {
      this.remainingUsage++;
    }
  }

  public calculateDiscount(amount: number): number {
    switch (this.discountType) {
      case DiscountType.FLAT:
        return Math.min(amount, this.discountValue);
      case DiscountType.PERCENTAGE:
        return amount * (this.discountValue / 100);
      case DiscountType.BOGO:
        return amount * 0.5;
      default:
        return 0;
    }
  }
}

export interface StackingStrategy {
  calculateFinalDiscount(coupons: Coupon[], context: OrderContext): number;
}

export class ExclusiveStackingStrategy implements StackingStrategy {
  calculateFinalDiscount(coupons: Coupon[], context: OrderContext): number {
    if (coupons.length === 0) return 0;
    if (coupons.length > 1) {
      throw new Error("Exclusive stacking violation: only one coupon is allowed!");
    }
    const coupon = coupons[0];
    return coupon.isApplicable(context) ? coupon.calculateDiscount(context.totalAmount) : 0;
  }
}

export class AdditiveStackingStrategy implements StackingStrategy {
  calculateFinalDiscount(coupons: Coupon[], context: OrderContext): number {
    let currentTotal = context.totalAmount;
    let totalDiscount = 0;
    for (const coupon of coupons) {
      if (coupon.isApplicable(context)) {
        const discount = coupon.calculateDiscount(currentTotal);
        totalDiscount += discount;
        currentTotal = Math.max(0, currentTotal - discount);
      }
    }
    return totalDiscount;
  }
}

export class BestOnlyStackingStrategy implements StackingStrategy {
  calculateFinalDiscount(coupons: Coupon[], context: OrderContext): number {
    let bestDiscount = 0;
    for (const coupon of coupons) {
      if (coupon.isApplicable(context)) {
        const discount = coupon.calculateDiscount(context.totalAmount);
        bestDiscount = Math.max(bestDiscount, discount);
      }
    }
    return bestDiscount;
  }
}

export class CouponManager {
  private readonly couponRegistry = new Map<string, Coupon>();

  public addCoupon(coupon: Coupon): void {
    this.couponRegistry.set(coupon.code.toUpperCase(), coupon);
  }

  public getCoupon(code: string): Coupon | undefined {
    return this.couponRegistry.get(code.toUpperCase());
  }

  public redeemCoupons(codes: string[], context: OrderContext, strategy: StackingStrategy): boolean {
    const couponsToApply: Coupon[] = [];
    for (const code of codes) {
      const coupon = this.getCoupon(code);
      if (!coupon || !coupon.isApplicable(context)) {
        console.log(\`Coupon \${code} not applicable for order \${context.orderId}\`);
        return false;
      }
      couponsToApply.push(coupon);
    }

    try {
      const finalDiscount = strategy.calculateFinalDiscount(couponsToApply, context);
      console.log(\`Computed final discount: \$\${finalDiscount.toFixed(2)} for Order \${context.orderId}\`);
    } catch (e: any) {
      console.log(\`Checkout failed coupon stacking check: \${e.message}\`);
      return false;
    }

    // Attempt lockless sequential redemptions since JS is single-threaded
    const successfullyRedeemed: Coupon[] = [];
    let success = true;

    for (const coupon of couponsToApply) {
      if (coupon.tryRedeem()) {
        successfullyRedeemed.push(coupon);
      } else {
        success = false;
        break;
      }
    }

    if (!success) {
      console.log("One or more coupon limits exceeded. Rolling back checkout.");
      for (const coupon of successfullyRedeemed) {
        coupon.release();
      }
      return false;
    }

    console.log(\`Order \${context.orderId} successfully redeemed: \${codes.join(", ")}\`);
    return true;
  }
}

// ─── DEMO DRIVER (directly executable) ───────────────────────────────────────
export function runDriver(): void {
  const manager = new CouponManager();

  const save20 = new Coupon(
    "SAVE20", DiscountType.PERCENTAGE, 20.0,
    new AndSpecification(new MinAmountSpecification(100.0), new UserSegmentSpecification("VIP")),
    5
  );
  const flat15 = new Coupon("FLAT15", DiscountType.FLAT, 15.0, new CategorySpecification("Electronics"), 10);
  const exclusive50 = new Coupon("EXCLUSIVE50", DiscountType.PERCENTAGE, 50.0, new MinAmountSpecification(200.0), 1);

  manager.addCoupon(save20);
  manager.addCoupon(flat15);
  manager.addCoupon(exclusive50);

  const context1 = new OrderContext("O-100", "U-VIP", 150.0, "Electronics", "VIP");
  console.log("Is SAVE20 applicable for VIP purchasing Electronics ($150)? " + save20.isApplicable(context1));
  console.log("Is FLAT15 applicable for VIP purchasing Electronics ($150)? " + flat15.isApplicable(context1));

  const additive = new AdditiveStackingStrategy();
  const discountVal = additive.calculateFinalDiscount([save20, flat15], context1);
  console.log("Combined Additive discount (SAVE20 + FLAT15): $" + discountVal.toFixed(2));

  console.log("\\n--- Simulating 4 sequential checkouts for a single-use exclusive coupon (EXCLUSIVE50) ---");
  for (let i = 0; i < 4; i++) {
    const order = new OrderContext("O-CONC-" + i, "U-" + i, 300.0, "Electronics", "Regular");
    const status = manager.redeemCoupons(["EXCLUSIVE50"], order, new ExclusiveStackingStrategy());
    console.log("Checkout " + i + " success: " + status);
  }

  console.log("Final EXCLUSIVE50 remaining usage count: " + exclusive50.remainingUsage);
}

runDriver();
`;

const pythonCode = `# ─── PYTHON BLUEPRINT ─────────────────────────────────────────────────────────
from enum import Enum
import threading
from typing import List, Callable, Dict

class DiscountType(Enum):
    FLAT = 1
    PERCENTAGE = 2
    BOGO = 3

class OrderContext:
    def __init__(self, order_id: str, user_id: str, total_amount: float, category: str, user_segment: str):
        self.order_id = order_id
        self.user_id = user_id
        self.total_amount = total_amount
        self.category = category
        self.user_segment = user_segment

# Specification Pattern
class CouponSpecification:
    def is_satisfied_by(self, context: OrderContext) -> bool:
        pass

class MinAmountSpecification(CouponSpecification):
    def __init__(self, min_amount: float):
        self.min_amount = min_amount
    def is_satisfied_by(self, context: OrderContext) -> bool:
        return context.total_amount >= self.min_amount

class CategorySpecification(CouponSpecification):
    def __init__(self, allowed_category: str):
        self.allowed_category = allowed_category
    def is_satisfied_by(self, context: OrderContext) -> bool:
        return context.category.lower() == self.allowed_category.lower()

class UserSegmentSpecification(CouponSpecification):
    def __init__(self, required_segment: str):
        self.required_segment = required_segment
    def is_satisfied_by(self, context: OrderContext) -> bool:
        return context.user_segment.lower() == self.required_segment.lower()

class AndSpecification(CouponSpecification):
    def __init__(self, *specifications: CouponSpecification):
        self.specs = specifications
    def is_satisfied_by(self, context: OrderContext) -> bool:
        return all(spec.is_satisfied_by(context) for spec in self.specs)

class Coupon:
    def __init__(self, code: str, discount_type: DiscountType, discount_value: float, specification: CouponSpecification, max_usage: int):
        self.code = code
        self.discount_type = discount_type
        self.discount_value = discount_value
        self.specification = specification
        self.max_usage = max_usage
        self.remaining_usage = max_usage
        self._lock = threading.Lock()

    def is_applicable(self, context: OrderContext) -> bool:
        return self.specification.is_satisfied_by(context)

    def try_redeem(self) -> bool:
        with self._lock:
            if self.remaining_usage > 0:
                self.remaining_usage -= 1
                return True
            return False

    def release(self):
        with self._lock:
            if self.remaining_usage < self.max_usage:
                self.remaining_usage += 1

    def calculate_discount(self, amount: float) -> float:
        if self.discount_type == DiscountType.FLAT:
            return min(amount, self.discount_value)
        elif self.discount_type == DiscountType.PERCENTAGE:
            return amount * (self.discount_value / 100.0)
        elif self.discount_type == DiscountType.BOGO:
            return amount * 0.5
        return 0.0

# Stacking Strategies
class StackingStrategy:
    def calculate_final_discount(self, coupons: List[Coupon], context: OrderContext) -> float:
        pass

class ExclusiveStackingStrategy(StackingStrategy):
    def calculate_final_discount(self, coupons: List[Coupon], context: OrderContext) -> float:
        if not coupons:
            return 0.0
        if len(coupons) > 1:
            raise ValueError("Exclusive stacking limit violated: only one coupon allowed.")
        coupon = coupons[0]
        return coupon.calculate_discount(context.total_amount) if coupon.is_applicable(context) else 0.0

class AdditiveStackingStrategy(StackingStrategy):
    def calculate_final_discount(self, coupons: List[Coupon], context: OrderContext) -> float:
        current_total = context.total_amount
        total_discount = 0.0
        for coupon in coupons:
            if coupon.is_applicable(context):
                discount = coupon.calculate_discount(current_total)
                total_discount += discount
                current_total = max(0.0, current_total - discount)
        return total_discount

class BestOnlyStackingStrategy(StackingStrategy):
    def calculate_final_discount(self, coupons: List[Coupon], context: OrderContext) -> float:
        best_discount = 0.0
        for coupon in coupons:
            if coupon.is_applicable(context):
                discount = coupon.calculate_discount(context.total_amount)
                best_discount = max(best_discount, discount)
        return best_discount

class CouponManager:
    def __init__(self):
        self.coupon_registry: Dict[str, Coupon] = {}

    def add_coupon(self, coupon: Coupon):
        self.coupon_registry[coupon.code.upper()] = coupon

    def get_coupon(self, code: str) -> Coupon:
        return self.coupon_registry.get(code.upper())

    def redeem_coupons(self, codes: List[str], context: OrderContext, strategy: StackingStrategy) -> bool:
        coupons_to_apply = []
        for code in codes:
            coupon = self.get_coupon(code)
            if not coupon or not coupon.is_applicable(context):
                print(f"Coupon {code} is invalid or not applicable for Order {context.order_id}")
                return False
            coupons_to_apply.append(coupon)

        try:
            final_discount = strategy.calculate_final_discount(coupons_to_apply, context)
            print(f"Computed final discount: \${final_discount:.2f} for Order {context.order_id}")
        except ValueError as e:
            print(f"Checkout rejected: {e}")
            return False

        successfully_redeemed = []
        success = True

        for coupon in coupons_to_apply:
            if coupon.try_redeem():
                successfully_redeemed.append(coupon)
            else:
                success = False
                break

        if not success:
            print("One or more coupon limits exceeded. Rolling back checkout.")
            for coupon in successfully_redeemed:
                coupon.release()
            return False

        print(f"Order {context.order_id} successfully applied: {codes}")
        return True
if __name__ == "__main__":
    import concurrent.futures
    manager = CouponManager()

    # 1. Register diverse coupons with complex Specifications
    spec_coupon1 = Coupon("SAVE20", DiscountType.PERCENTAGE, 20.0,
        AndSpecification(
            MinAmountSpecification(100.0),
            UserSegmentSpecification("VIP")
        ), 5) # Max usage 5

    spec_coupon2 = Coupon("FLAT15", DiscountType.FLAT, 15.0,
        CategorySpecification("Electronics"), 10)

    spec_coupon3 = Coupon("EXCLUSIVE50", DiscountType.PERCENTAGE, 50.0,
        MinAmountSpecification(200.0), 1)

    manager.add_coupon(spec_coupon1)
    manager.add_coupon(spec_coupon2)
    manager.add_coupon(spec_coupon3)

    # 2. Validate Order Applicability
    context1 = OrderContext("O-100", "U-VIP", 150.0, "Electronics", "VIP")
    print(f"Is SAVE20 applicable for VIP purchasing Electronics ($150)? {spec_coupon1.is_applicable(context1)}")
    print(f"Is FLAT15 applicable for VIP purchasing Electronics ($150)? {spec_coupon2.is_applicable(context1)}")

    # 3. Stacking Policy Application
    current_applied = [spec_coupon1, spec_coupon2]
    additive = AdditiveStackingStrategy()
    discount_val = additive.calculate_final_discount(current_applied, context1)
    print(f"Combined Additive discount (SAVE20 + FLAT15): \${discount_val}")

    # 4. Concurrent Redemption Test simulation
    print("\\n--- Simulating 4 concurrent checkouts for a single limit exclusive coupon (EXCLUSIVE50) ---")
    
    def run_checkout(user_idx):
        order = OrderContext(f"O-CONC-{user_idx}", f"U-{user_idx}", 300.0, "Electronics", "Regular")
        status = manager.redeem_coupons(["EXCLUSIVE50"], order, ExclusiveStackingStrategy())
        print(f"Checkout {user_idx} success: {status}")

    with concurrent.futures.ThreadPoolExecutor(max_workers=4) as executor:
        futures = [executor.submit(run_checkout, i) for i in range(4)]
        concurrent.futures.wait(futures)

    print(f"Final EXCLUSIVE50 remaining usage count: {spec_coupon3.remaining_usage}")
`;

export const content: ProblemContent = {
  slug: "36-coupon-management",
  quickCard: {
    kind: "lld",
    entities: [
      "CouponManager",
      "Coupon",
      "CouponSpecification",
      "AndSpecification",
      "StackingStrategy",
      "OrderContext",
      "DiscountType",
    ],
    patterns: [
      { pattern: "Specification", where: "Min amount, category and user segment leaf rules combine through `AndSpecification`, so a new rule is a new small class." },
      { pattern: "Strategy", where: "`StackingStrategy` swaps `ExclusiveStackingStrategy`, `AdditiveStackingStrategy` and `BestOnlyStackingStrategy` at checkout." },
    ],
    keyIdea: "Redemption is a tiny transaction. Validate each code against its specification, compute the discount through the stacking strategy, then `tryRedeem()` every coupon. If any one fails, `release()` the ones already taken.",
    hazard: "A flash-sale coupon oversells or a basket half redeems. `remainingUsage` is an `AtomicInteger` decremented in a CAS loop that fails at zero, and `redeemCoupons()` releases already-taken coupons when a later one fails.",
    extensions: [
      "Idempotent redemption: key each redeem by `orderId` so a retried checkout cannot burn a second use.",
      "Expiry date as one more `CouponSpecification` leaf inside the `AndSpecification`.",
      "Real BOGO pricing in `calculateDiscount` in place of the flat 50 percent stand-in.",
    ],
  },
  title: "Coupon Management System",
  order: 36,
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
              <li><strong>Dynamic Coupon Rules Engine</strong>: Evaluate discount coupons (Percentage, Flat, BOGO) using composite boolean checks (AND predicates).</li>
              <li><strong>Contextual Applicability Predicates</strong>: Validate conditions such as minimum order value limits, eligible categories, and user segmentation profiles using the <em>Specification Pattern</em>.</li>
              <li><strong>Stacking Policy Managers</strong>: Restrict cart items to exclusive coupons or apply stacking guidelines (Additive vs Best Only).</li>
              <li><strong>Atomic Usage Decrements</strong>: Protect coupon pools with atomic, thread-safe counter decrements during concurrent checkout processes.</li>
            </ul>
          </section>
          <section>
            <h3>Explicit Boundaries (Out-of-Scope)</h3>
            <ul>
              <li><strong>No Third-Party Banking Ledger Settlements</strong>: Excludes live payment processor balance checks or external credit card settlements.</li>
              <li><strong>No Automatic AI Fraud Detection Models</strong>: Bypasses complex pattern matching (ML models) to identify checkout bots or duplicate account usage.</li>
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
          <p>The manager holds a registry of coupons. Each coupon owns an applicability specification and an atomic usage counter, and the final discount for a basket of coupons is delegated to a stacking strategy. Applicability rules compose through a specification tree. Field and method names mirror the code blueprint.</p>
          <AsciiDiagram diagram={`
Coupon Management System  ·  UML Class Diagram
========================================================================================================

  ┌───────────────────────────────────────────────────────────────────────┐
  │                             CouponManager                             │
  ├───────────────────────────────────────────────────────────────────────┤
  │ - couponRegistry: Map<String, Coupon>                                 │
  ├───────────────────────────────────────────────────────────────────────┤
  │ + addCoupon(c): void                                                  │
  │ + redeemCoupons(codes, ctx, strategy): boolean  «AHA all-or-nothing»  │
  └───────────────────────────────────┬─────────────────────────────────┬─┘
                                      │ registers                       │ stacked-by
                                      ▼                                 ▼
  ┌───────────────────────────────────────┐                           ┌─────────────────────────────────────────────────┐
  │                Coupon                 │                           │                   «interface»                   │
  ├───────────────────────────────────────┤                           │                StackingStrategy                 │
  │ - code: String                        │                           ├─────────────────────────────────────────────────┤
  │ - discountType: DiscountType          │                           │ + calculateFinalDiscount(coupons, ctx): double  │
  │ - discountValue: double               │                           └────────────────────────△────────────────────────┘
  │ - specification: CouponSpecification  │                                                    ┊
  │ - remainingUsage: AtomicInteger       │                                         implements ┊
  ├───────────────────────────────────────┤                                                    ┊
  │ + isApplicable(ctx): boolean          │                                    ┌───────────────┴───────────────┐
  │ + tryRedeem(): boolean  «CAS»         │                                    │         «strategies»          │
  │ + release(): void                     │                                    │          Exclusive /          │
  │ + calculateDiscount(amt): double      │                                    ├───────────────────────────────┤
  └───────────────────────────────────┬───┘                                    │ Additive / BestOnly           │
                                      │                                        │ StackingStrategy              │
                   ┌──────────────────┴─────────────────┐                      ├───────────────────────────────┤
                   │ tests                              │ gated-by             │ + calculateFinalDiscount(..)  │
                   ▼                                    ▼                      └───────────────────────────────┘
  ┌──────────────────────────────────┐  ┌────────────────────────────────┐
  │           OrderContext           │  │          «interface»           │
  ├──────────────────────────────────┤  │      CouponSpecification       │
  │ - orderId, userId: String        │  ├────────────────────────────────┤
  │ - totalAmount: double            │  │ + isSatisfiedBy(ctx): boolean  │
  │ - category, userSegment: String  │  └───────────────△────────────────┘
  └──────────────────────────────────┘                  ┊
                                             implements ┊
                                   ┌────────────────────┴────────────────────┐
                                   ┊                                         ┊
                ┌──────────────────┴──────────────────┐        ┌─────────────┴──────────────┐
                │             «composite»             │        │        «leaf specs»        │
                │          AndSpecification           │        │   MinAmount / Category /   │
                ├─────────────────────────────────────┤        ├────────────────────────────┤
                │ - specs: List<CouponSpecification>  │        │ UserSegment Specification  │
                ├─────────────────────────────────────┤        ├────────────────────────────┤
                │ + isSatisfiedBy(ctx)                │        │ + isSatisfiedBy(ctx)       │
                └─────────────────────────────────────┘        └────────────────────────────┘

  AHA: redeemCoupons() is a mini transaction: tryRedeem() each via CAS; if ANY fails,
  release() all already-taken coupons so no flash-sale coupon is ever double-spent.

  Legend:   ◆── owns    ──▶ tests/gated/stacked    △── implements interface
`} />
          <ul>
            <li><strong>Composable rules</strong>: <code>CouponSpecification</code> lets min-amount, category, and segment checks combine through <code>AndSpecification</code> into one predicate.</li>
            <li><strong>Atomic usage cap</strong>: <code>Coupon</code> guards <code>remainingUsage</code> with compare-and-set so a flash-sale coupon never oversells.</li>
            <li><strong>Swappable stacking</strong>: <code>StackingStrategy</code> isolates exclusive, additive, and best-only policies from the redemption flow.</li>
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
            <li><strong>Specification Pattern (Applicability Predicates)</strong>:
              Encapsulating conditional business rules (e.g., minimum cart value, target category) within clean logic checks keeps rule sets isolated and easy to unit test, satisfying SRP.
            </li>
            <li><strong>Strategy Pattern (Stacking Policies)</strong>:
              Decoupling code stacking calculations (Exclusive vs Additive) into distinct strategies allows discount calculations to be adjusted dynamically at checkout, satisfying OCP.
            </li>
          </ul>
        </div>
      ),
    },
    {
      type: "algorithm",
      title: "Algorithm: Specification Rules, Stacking & Atomic Redemption",
      icon: "∑",
      content: (
        <div className="stack-md">
          <p>Three independent problems hide inside coupon checkout: deciding if a coupon applies, deciding how multiple coupons combine, and decrementing a shared usage counter without overselling. Each gets its own clean mechanism.</p>
          <h3>Applicability As A Specification Tree</h3>
          <p>Rather than a tangle of if-statements, each eligibility rule is a specification with a single boolean method. Minimum amount, category, and user segment are leaf specifications, and an AndSpecification composes them into a tree that is satisfied only when all children are. This is the Specification pattern, and its payoff is that a new rule is a new small class, not an edit to the checkout logic.</p>
          <h3>Stacking As A Strategy</h3>
          <p>How coupons combine is a policy, not a fact. The exclusive strategy rejects more than one coupon, the additive strategy applies each discount to the shrinking running total, and the best-only strategy keeps just the single largest discount. The subtle point in the additive case is that each coupon discounts the already-reduced amount, not the original, which prevents a stack of percentages from exceeding the order value.</p>
          <h3>Oversell-Safe Redemption With Rollback</h3>
          <p>The aha moment is treating a multi-coupon redemption like a tiny transaction. Each coupon&rsquo;s usage counter is decremented with a compare-and-set loop that fails cleanly when the counter hits zero. If any coupon in the basket cannot be redeemed, every coupon already redeemed in that attempt is released, restoring all counters. This all-or-nothing rollback is what keeps a flash-sale coupon from being double-spent across concurrent checkouts.</p>
          <ol>
            <li>Validate every code resolves to a coupon whose specification is satisfied.</li>
            <li>Compute the combined discount through the chosen stacking strategy.</li>
            <li>Atomically decrement each coupon&rsquo;s remaining usage.</li>
            <li>If any decrement fails, release the ones already taken and abort.</li>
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
          <h3>Coupon Application Lifecycle</h3>
          <ol>
            <li>Renter enters promo code: <code>applyCoupon(orderId, couponCode, context)</code>.</li>
            <li>Fetch <code>Coupon</code> details and evaluate rules:
              <ol type="a">
                <li>If minimum order limit is not met, return WA (invalid rule parameters).</li>
                <li>Verify expiration dates and user segment profile matches.</li>
              </ol>
            </li>
            <li>Evaluate stacking logic against other applied coupons.</li>
            <li>Execute atomic checkout decrement:
              <ol type="a">
                <li>If remaining uses {">"} 0, decrement counter atomicly (CAS).</li>
                <li>Otherwise, fail the application and inform the buyer.</li>
              </ol>
            </li>
            <li>If the order is subsequently cancelled, trigger rollback logic: <code>release()</code> (increment usage counter back).</li>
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
            When thousands of users apply the same high-value coupon simultaneously during a flash sale:
          </p>
          <ul>
            <li><strong>Atomic CAS Decrements</strong>: Protect coupon usage counters using non-blocking atomic variables (e.g., Java's <code>AtomicInteger</code>) to prevent overselling.</li>
            <li><strong>Idempotent Operations</strong>: Tie coupon redemptions to unique order IDs to prevent duplicate discount application bugs.</li>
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
          <p>Clean reference designs demonstrating specification rules, stacking strategies, and atomic redemption in Java, TypeScript, and Python.</p>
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
          <p>Coupon management is a rule-engine over a commerce basket with atomic usage caps, so it connects to other commerce and policy-driven designs.</p>
          <h3>Related Machine Coding Problems</h3>
          <ul>
            <li><Link prefetch={false} href="/machine-coding/problems/05-splitwise" className="content-internal-link">Splitwise</Link> is another commerce-math domain with pluggable split policies.</li>
            <li><Link prefetch={false} href="/machine-coding/problems/24-inventory-management" className="content-internal-link">Inventory Management</Link> shares the atomic reserve-and-release counter mechanics.</li>
            <li><Link prefetch={false} href="/machine-coding/problems/08-api-rate-limiter" className="content-internal-link">API Rate Limiter</Link> also enforces a capped counter under concurrency.</li>
          </ul>
          <h3>Design Patterns Used Here</h3>
          <ul>
            <li><Link prefetch={false} href="/machine-coding/design-patterns/strategy" className="content-internal-link">Strategy</Link> swaps the coupon stacking policy at checkout.</li>
            <li><Link prefetch={false} href="/machine-coding/design-patterns/composite" className="content-internal-link">Composite</Link> builds applicability rules as a specification tree.</li>
          </ul>
        </div>
      ),
    },
  ],
};
