"use client";

import type { ProblemContent } from "@/content/content-types";
import { CodeTabs } from "@/content/components";
import React, { useState, useEffect } from "react";
import { AsciiDiagram } from "@/components/ascii-diagram";
import Link from "@/components/link";

export const title = "Order Manager";
export const summary = "Design an order management system tracking orders through their lifecycle with state transitions, compensation on failure, and event emission for downstream services.";
export const category = "Commerce";
export const difficulty = 2;
export const keyFocus = "State Machine, Event-driven";

const javaCode = `// ─── JAVA BLUEPRINT ──────────────────────────────────────────────────────────
import java.util.*;
import java.util.concurrent.*;

enum OrderStatus {
    PLACED,
    CONFIRMED,
    PACKED,
    SHIPPED,
    DELIVERED,
    CANCELLED,
    REFUNDED
}

class OrderItem {
    private final String productId;
    private final int quantity;
    private final double unitPrice;

    public OrderItem(String productId, int quantity, double unitPrice) {
        this.productId = productId;
        this.quantity = quantity;
        this.unitPrice = unitPrice;
    }

    public String getProductId() { return productId; }
    public int getQuantity() { return quantity; }
    public double getUnitPrice() { return unitPrice; }
}

class Order {
    private final String orderId;
    private final List<OrderItem> items;
    private volatile OrderStatus status;
    private final double totalAmount;

    public Order(String orderId, List<OrderItem> items) {
        this.orderId = orderId;
        this.items = items;
        this.status = OrderStatus.PLACED;
        this.totalAmount = items.stream().mapToDouble(i -> i.getQuantity() * i.getUnitPrice()).sum();
    }

    public String getOrderId() { return orderId; }
    public List<OrderItem> getItems() { return items; }
    public OrderStatus getStatus() { return status; }
    public double getTotalAmount() { return totalAmount; }

    public void setStatus(OrderStatus status) {
        this.status = status;
    }
}

class InvalidTransitionException extends RuntimeException {
    public InvalidTransitionException(String message) {
        super(message);
    }
}

class OrderEvent {
    private final String eventId;
    private final String orderId;
    private final OrderStatus fromStatus;
    private final OrderStatus toStatus;
    private final long timestamp;

    public OrderEvent(String orderId, OrderStatus fromStatus, OrderStatus toStatus) {
        this.eventId = UUID.randomUUID().toString();
        this.orderId = orderId;
        this.fromStatus = fromStatus;
        this.toStatus = toStatus;
        this.timestamp = System.currentTimeMillis();
    }

    public String getEventId() { return eventId; }
    public String getOrderId() { return orderId; }
    public OrderStatus getFromStatus() { return fromStatus; }
    public OrderStatus getToStatus() { return toStatus; }
    public long getTimestamp() { return timestamp; }
}

interface OrderEventPublisher {
    void publish(OrderEvent event);
}

class AuditLogEntry {
    private final String orderId;
    private final OrderStatus fromStatus;
    private final OrderStatus toStatus;
    private final String actor;
    private final long timestamp;

    public AuditLogEntry(String orderId, OrderStatus fromStatus, OrderStatus toStatus, String actor) {
        this.orderId = orderId;
        this.fromStatus = fromStatus;
        this.toStatus = toStatus;
        this.actor = actor;
        this.timestamp = System.currentTimeMillis();
    }

    public String getOrderId() { return orderId; }
    public OrderStatus getFromStatus() { return fromStatus; }
    public OrderStatus getToStatus() { return toStatus; }
    public String getActor() { return actor; }
    public long getTimestamp() { return timestamp; }
}

class AuditService {
    private final List<AuditLogEntry> logs = new CopyOnWriteArrayList<>();

    public void logTransition(String orderId, OrderStatus from, OrderStatus to, String actor) {
        logs.add(new AuditLogEntry(orderId, from, to, actor));
    }

    public List<AuditLogEntry> getLogsForOrder(String orderId) {
        List<AuditLogEntry> result = new ArrayList<>();
        for (AuditLogEntry entry : logs) {
            if (entry.getOrderId().equals(orderId)) {
                result.add(entry);
            }
        }
        return result;
    }
}

class CompensationService {
    public boolean triggerPaymentRefund(String orderId, double amount) {
        System.out.println("SAGA COMPENSATOR: Refunding $" + amount + " to customer card for Order ID: " + orderId);
        return true;
    }

    public boolean triggerInventoryRestoration(String orderId, List<OrderItem> items) {
        for (OrderItem item : items) {
            System.out.println("SAGA COMPENSATOR: Restoring Qty " + item.getQuantity() + " for Product ID: " + item.getProductId());
        }
        return true;
    }
}

class OrderStateMachine {
    private final Map<OrderStatus, Set<OrderStatus>> validTransitions = new ConcurrentHashMap<>();

    public OrderStateMachine() {
        validTransitions.put(OrderStatus.PLACED, Set.of(OrderStatus.CONFIRMED, OrderStatus.CANCELLED));
        validTransitions.put(OrderStatus.CONFIRMED, Set.of(OrderStatus.PACKED, OrderStatus.CANCELLED));
        validTransitions.put(OrderStatus.PACKED, Set.of(OrderStatus.SHIPPED, OrderStatus.CANCELLED));
        validTransitions.put(OrderStatus.SHIPPED, Set.of(OrderStatus.DELIVERED, OrderStatus.CANCELLED));
        validTransitions.put(OrderStatus.DELIVERED, Set.of(OrderStatus.REFUNDED));
        validTransitions.put(OrderStatus.CANCELLED, Set.of());
        validTransitions.put(OrderStatus.REFUNDED, Set.of());
    }

    public boolean isValidTransition(OrderStatus from, OrderStatus to) {
        Set<OrderStatus> allowed = validTransitions.get(from);
        return allowed != null && allowed.contains(to);
    }
}

class OrderManager {
    private final Map<String, Order> orderRepository = new ConcurrentHashMap<>();
    private final OrderStateMachine stateMachine;
    private final OrderEventPublisher eventPublisher;
    private final AuditService auditService;
    private final CompensationService compensationService;
    private final List<String> pendingCompensations = new CopyOnWriteArrayList<>();

    public OrderManager(
        OrderStateMachine stateMachine,
        OrderEventPublisher eventPublisher,
        AuditService auditService,
        CompensationService compensationService
    ) {
        this.stateMachine = stateMachine;
        this.eventPublisher = eventPublisher;
        this.auditService = auditService;
        this.compensationService = compensationService;
    }

    public void registerOrder(Order order) {
        orderRepository.put(order.getOrderId(), order);
        auditService.logTransition(order.getOrderId(), null, OrderStatus.PLACED, "Customer");
    }

    public synchronized void transitionTo(String orderId, OrderStatus nextStatus, String actor) {
        Order order = orderRepository.get(orderId);
        if (order == null) {
            throw new IllegalArgumentException("Order not found: " + orderId);
        }

        OrderStatus currentStatus = order.getStatus();
        if (currentStatus == nextStatus) {
            return;
        }

        if (!stateMachine.isValidTransition(currentStatus, nextStatus)) {
            throw new InvalidTransitionException("Illegal state transition from " + currentStatus + " to " + nextStatus);
        }

        order.setStatus(nextStatus);
        auditService.logTransition(orderId, currentStatus, nextStatus, actor);

        OrderEvent event = new OrderEvent(orderId, currentStatus, nextStatus);
        eventPublisher.publish(event);

        if (nextStatus == OrderStatus.CANCELLED || nextStatus == OrderStatus.REFUNDED) {
            // Stock that already left the warehouse is not restocked: the money goes back, the goods come back later.
            boolean stockShipped = currentStatus == OrderStatus.SHIPPED || currentStatus == OrderStatus.DELIVERED;
            if (!compensationService.triggerPaymentRefund(orderId, order.getTotalAmount())) {
                pendingCompensations.add("REFUND:" + orderId);
            }
            if (!stockShipped && !compensationService.triggerInventoryRestoration(orderId, order.getItems())) {
                pendingCompensations.add("RESTOCK:" + orderId);
            }
        }
    }

    // Compensation steps that returned false, kept so a retry job can resume them.
    public List<String> getPendingCompensations() {
        return pendingCompensations;
    }

    public Order getOrder(String orderId) {
        return orderRepository.get(orderId);
    }
}

public class Main {
    public static void main(String[] args) {
        System.out.println("=== JAVA ORDER MANAGEMENT SYSTEM SIMULATION ===");
        OrderStateMachine stateMachine = new OrderStateMachine();
        AuditService auditService = new AuditService();
        CompensationService compensationService = new CompensationService();
        
        OrderEventPublisher publisher = event -> {
            System.out.println("🔊 EVENT EMITTED: Order ID " + event.getOrderId() + 
                               " transitioned from " + event.getFromStatus() + 
                               " to " + event.getToStatus());
        };

        OrderManager manager = new OrderManager(stateMachine, publisher, auditService, compensationService);

        List<OrderItem> items = new ArrayList<>();
        items.add(new OrderItem("laptop", 1, 1200.0));
        items.add(new OrderItem("mouse", 2, 50.0));

        Order order = new Order("ORD-12345", items);
        manager.registerOrder(order);

        System.out.println("Initial Order Status: " + order.getStatus());
        System.out.println("Total Amount: $" + order.getTotalAmount());

        // Confirmed order
        manager.transitionTo("ORD-12345", OrderStatus.CONFIRMED, "Operator");
        System.out.println("Current Order Status: " + order.getStatus());

        // Attempt invalid transition
        try {
            System.out.println("\\nAttempting illegal transition from CONFIRMED to DELIVERED...");
            manager.transitionTo("ORD-12345", OrderStatus.DELIVERED, "Operator");
        } catch (InvalidTransitionException e) {
            System.out.println("Caught Expected Error: " + e.getMessage());
        }

        // Cancel order to trigger compensating Saga transactions
        System.out.println("\\nCancelling order to test compensating transaction...");
        manager.transitionTo("ORD-12345", OrderStatus.CANCELLED, "Customer");
        System.out.println("Final Order Status: " + order.getStatus());

        System.out.println("\\nAudit Log History:");
        for (AuditLogEntry log : auditService.getLogsForOrder("ORD-12345")) {
            System.out.println(" - Status changed from " + log.getFromStatus() + 
                               " to " + log.getToStatus() + " by " + log.getActor());
        }

        System.out.println("\\nCancelling an order that already shipped...");
        Order shipped = new Order("ORD-777", new ArrayList<>(items));
        manager.registerOrder(shipped);
        manager.transitionTo("ORD-777", OrderStatus.CONFIRMED, "Operator");
        manager.transitionTo("ORD-777", OrderStatus.PACKED, "Operator");
        manager.transitionTo("ORD-777", OrderStatus.SHIPPED, "Operator");
        manager.transitionTo("ORD-777", OrderStatus.CANCELLED, "Customer");
        System.out.println("Pending compensations: " + manager.getPendingCompensations().size());

        System.out.println("=== END OF JAVA SIMULATION ===");
    }
}
`;

const typescriptCode = `// ─── TYPESCRIPT BLUEPRINT ────────────────────────────────────────────────────
export enum OrderStatus {
  PLACED = "PLACED",
  CONFIRMED = "CONFIRMED",
  PACKED = "PACKED",
  SHIPPED = "SHIPPED",
  DELIVERED = "DELIVERED",
  CANCELLED = "CANCELLED",
  REFUNDED = "REFUNDED"
}

export interface OrderItem {
  productId: string;
  quantity: number;
  unitPrice: number;
}

export class Order {
  public status: OrderStatus = OrderStatus.PLACED;
  public totalAmount: number;

  constructor(public orderId: string, public items: OrderItem[]) {
    this.totalAmount = items.reduce((acc, item) => acc + (item.quantity * item.unitPrice), 0);
  }
}

export class InvalidTransitionError extends Error {
  constructor(message: string) {
    super(message);
    this.name = "InvalidTransitionError";
  }
}

export interface OrderEvent {
  eventId: string;
  orderId: string;
  fromStatus: OrderStatus | null;
  toStatus: OrderStatus;
  timestamp: number;
}

export type EventPublisherCallback = (event: OrderEvent) => void;

export interface AuditLogEntry {
  orderId: string;
  fromStatus: OrderStatus | null;
  toStatus: OrderStatus;
  actor: string;
  timestamp: number;
}

export class AuditService {
  private logs: AuditLogEntry[] = [];

  public logTransition(orderId: string, from: OrderStatus | null, to: OrderStatus, actor: string): void {
    this.logs.push({
      orderId,
      fromStatus: from,
      toStatus: to,
      actor,
      timestamp: Date.now()
    });
  }

  public getLogsForOrder(orderId: string): AuditLogEntry[] {
    return this.logs.filter(entry => entry.orderId === orderId);
  }
}

export class CompensationService {
  public triggerPaymentRefund(orderId: string, amount: number): boolean {
    console.log(\`SAGA COMPENSATOR: Refunding \\\$\${amount} to customer card for Order ID: \${orderId}\`);
    return true;
  }

  public triggerInventoryRestoration(orderId: string, items: OrderItem[]): boolean {
    items.forEach(item => {
      console.log(\`SAGA COMPENSATOR: Restoring Qty \${item.quantity} for Product: \${item.productId}\`);
    });
    return true;
  }
}

export class OrderStateMachine {
  private validTransitions = new Map<OrderStatus, Set<OrderStatus>>([
    [OrderStatus.PLACED, new Set([OrderStatus.CONFIRMED, OrderStatus.CANCELLED])],
    [OrderStatus.CONFIRMED, new Set([OrderStatus.PACKED, OrderStatus.CANCELLED])],
    [OrderStatus.PACKED, new Set([OrderStatus.SHIPPED, OrderStatus.CANCELLED])],
    [OrderStatus.SHIPPED, new Set([OrderStatus.DELIVERED, OrderStatus.CANCELLED])],
    [OrderStatus.DELIVERED, new Set([OrderStatus.REFUNDED])],
    [OrderStatus.CANCELLED, new Set()],
    [OrderStatus.REFUNDED, new Set()]
  ]);

  public isValidTransition(from: OrderStatus, to: OrderStatus): boolean {
    const allowed = this.validTransitions.get(from);
    return allowed?.has(to) ?? false;
  }
}

export class OrderManager {
  private orderRepository = new Map<string, Order>();
  private pendingCompensations: string[] = [];

  constructor(
    private stateMachine: OrderStateMachine,
    private eventPublisher: EventPublisherCallback,
    private auditService: AuditService,
    private compensationService: CompensationService
  ) {}

  public registerOrder(order: Order): void {
    this.orderRepository.set(order.orderId, order);
    this.auditService.logTransition(order.orderId, null, OrderStatus.PLACED, "Customer");
  }

  public transitionTo(orderId: string, nextStatus: OrderStatus, actor: string): void {
    const order = this.orderRepository.get(orderId);
    if (!order) {
      throw new Error(\`Order not found: \${orderId}\`);
    }

    const currentStatus = order.status;
    if (currentStatus === nextStatus) {
      return;
    }

    if (!this.stateMachine.isValidTransition(currentStatus, nextStatus)) {
      throw new InvalidTransitionError(\`Illegal state transition from \${currentStatus} to \${nextStatus}\`);
    }

    order.status = nextStatus;
    this.auditService.logTransition(orderId, currentStatus, nextStatus, actor);

    this.eventPublisher({
      eventId: Math.random().toString(36).substring(2, 9),
      orderId,
      fromStatus: currentStatus,
      toStatus: nextStatus,
      timestamp: Date.now()
    });

    if (nextStatus === OrderStatus.CANCELLED || nextStatus === OrderStatus.REFUNDED) {
      // Stock that already left the warehouse is not restocked: the money goes back, the goods come back later.
      const stockShipped = currentStatus === OrderStatus.SHIPPED || currentStatus === OrderStatus.DELIVERED;
      if (!this.compensationService.triggerPaymentRefund(orderId, order.totalAmount)) {
        this.pendingCompensations.push(\`REFUND:\${orderId}\`);
      }
      if (!stockShipped && !this.compensationService.triggerInventoryRestoration(orderId, order.items)) {
        this.pendingCompensations.push(\`RESTOCK:\${orderId}\`);
      }
    }
  }

  // Compensation steps that returned false, kept so a retry job can resume them.
  public getPendingCompensations(): string[] {
    return this.pendingCompensations;
  }

  public getOrder(orderId: string): Order | undefined {
    return this.orderRepository.get(orderId);
  }
}

// ─── TYPESCRIPT RUNNER / TEST DRIVER ─────────────────────────────────────────
async function runDemo() {
  console.log("=== TS ORDER MANAGEMENT SYSTEM DEMO ===");
  const stateMachine = new OrderStateMachine();
  const auditService = new AuditService();
  const compensationService = new CompensationService();

  const publisher = (event: OrderEvent) => {
    console.log("🔊 EVENT EMITTED: Order ID " + event.orderId + 
                " transitioned from " + event.fromStatus + 
                " to " + event.toStatus);
  };

  const manager = new OrderManager(stateMachine, publisher, auditService, compensationService);

  const order = new Order("ORD-12345", [
    { productId: "laptop", quantity: 1, unitPrice: 1200.0 },
    { productId: "mouse", quantity: 2, unitPrice: 50.0 }
  ]);
  manager.registerOrder(order);

  console.log("Initial Order Status: " + order.status);
  console.log("Total Amount: $" + order.totalAmount);

  manager.transitionTo("ORD-12345", OrderStatus.CONFIRMED, "Operator");
  console.log("Current Order Status: " + order.status);

  try {
    console.log("\\nAttempting illegal transition from CONFIRMED to DELIVERED...");
    manager.transitionTo("ORD-12345", OrderStatus.DELIVERED, "Operator");
  } catch (e: any) {
    console.log("Caught Expected Error: " + e.message);
  }

  console.log("\\nCancelling order to test compensating transaction...");
  manager.transitionTo("ORD-12345", OrderStatus.CANCELLED, "Customer");
  console.log("Final Order Status: " + order.status);

  console.log("\\nAudit Log History:");
  auditService.getLogsForOrder("ORD-12345").forEach(log => {
    console.log(" - Status changed from " + log.fromStatus + 
                " to " + log.toStatus + " by " + log.actor);
  });

  console.log("\\nCancelling an order that already shipped...");
  const shipped = new Order("ORD-777", [...order.items]);
  manager.registerOrder(shipped);
  manager.transitionTo("ORD-777", OrderStatus.CONFIRMED, "Operator");
  manager.transitionTo("ORD-777", OrderStatus.PACKED, "Operator");
  manager.transitionTo("ORD-777", OrderStatus.SHIPPED, "Operator");
  manager.transitionTo("ORD-777", OrderStatus.CANCELLED, "Customer");
  console.log("Pending compensations: " + manager.getPendingCompensations().length);

  console.log("=== END OF TS DEMO ===");
}
runDemo();
`;

const pythonCode = `# ─── PYTHON BLUEPRINT ────────────────────────────────────────────────────────
import uuid
import time
import threading
from enum import Enum
from typing import Dict, List, Set, Optional, Callable

class OrderStatus(Enum):
    PLACED = "PLACED"
    CONFIRMED = "CONFIRMED"
    PACKED = "PACKED"
    SHIPPED = "SHIPPED"
    DELIVERED = "DELIVERED"
    CANCELLED = "CANCELLED"
    REFUNDED = "REFUNDED"


class OrderItem:
    def __init__(self, product_id: str, quantity: int, unit_price: float):
        self.product_id = product_id
        self.quantity = quantity
        self.unit_price = unit_price


class Order:
    def __init__(self, order_id: str, items: List[OrderItem]):
        self._lock = threading.RLock()
        self.order_id = order_id
        self.items = items
        self.status = OrderStatus.PLACED
        self.total_amount = sum(item.quantity * item.unit_price for item in items)


class InvalidTransitionException(Exception):
    pass


class OrderEvent:
    def __init__(self, order_id: str, from_status: Optional[OrderStatus], to_status: OrderStatus):
        self.event_id = str(uuid.uuid4())
        self.order_id = order_id
        self.from_status = from_status
        self.to_status = to_status
        self.timestamp = int(time.time() * 1000)


class AuditLogEntry:
    def __init__(self, order_id: str, from_status: Optional[OrderStatus], to_status: OrderStatus, actor: str):
        self.order_id = order_id
        self.from_status = from_status
        self.to_status = to_status
        self.actor = actor
        self.timestamp = int(time.time() * 1000)


class AuditService:
    def __init__(self):
        self._lock = threading.RLock()
        self.logs: List[AuditLogEntry] = []

    def log_transition(self, order_id: str, from_status: Optional[OrderStatus], to_status: OrderStatus, actor: str) -> None:
        with self._lock:
            self.logs.append(AuditLogEntry(order_id, from_status, to_status, actor))

    def get_logs_for_order(self, order_id: str) -> List[AuditLogEntry]:
        with self._lock:
            return [entry for entry in self.logs if entry.order_id == order_id]


class CompensationService:
    def trigger_payment_refund(self, order_id: str, amount: float) -> bool:
        print(f"SAGA COMPENSATOR: Refunding \${amount} to customer card for Order ID: {order_id}")
        return True

    def trigger_inventory_restoration(self, order_id: str, items: List[OrderItem]) -> bool:
        for item in items:
            print(f"SAGA COMPENSATOR: Restoring Qty {item.quantity} for Product ID: {item.product_id}")
        return True


class OrderStateMachine:
    def __init__(self):
        self.valid_transitions: Dict[OrderStatus, Set[OrderStatus]] = {
            OrderStatus.PLACED: {OrderStatus.CONFIRMED, OrderStatus.CANCELLED},
            OrderStatus.CONFIRMED: {OrderStatus.PACKED, OrderStatus.CANCELLED},
            OrderStatus.PACKED: {OrderStatus.SHIPPED, OrderStatus.CANCELLED},
            OrderStatus.SHIPPED: {OrderStatus.DELIVERED, OrderStatus.CANCELLED},
            OrderStatus.DELIVERED: {OrderStatus.REFUNDED},
            OrderStatus.CANCELLED: set(),
            OrderStatus.REFUNDED: set()
        }

    def is_valid_transition(self, from_status: OrderStatus, to_status: OrderStatus) -> bool:
        allowed = self.valid_transitions.get(from_status, set())
        return to_status in allowed


class OrderManager:
    def __init__(
        self,
        state_machine: OrderStateMachine,
        event_publisher: Callable[[OrderEvent], None],
        audit_service: AuditService,
        compensation_service: CompensationService
    ):
        self._lock = threading.RLock()
        self.order_repository: Dict[str, Order] = {}
        self.state_machine = state_machine
        self.event_publisher = event_publisher
        self.audit_service = audit_service
        self.compensation_service = compensation_service
        self.pending_compensations: List[str] = []

    def register_order(self, order: Order) -> None:
        with self._lock:
            self.order_repository[order.order_id] = order
            self.audit_service.log_transition(order.order_id, None, OrderStatus.PLACED, "Customer")

    def transition_to(self, order_id: str, next_status: OrderStatus, actor: str) -> None:
        with self._lock:
            order = self.order_repository.get(order_id)
            if not order:
                raise ValueError(f"Order not found: {order_id}")

            with order._lock:
                current_status = order.status
                if current_status == next_status:
                    return

                if not self.state_machine.is_valid_transition(current_status, next_status):
                    raise InvalidTransitionException(f"Illegal state transition from {current_status} to {next_status}")

                order.status = next_status
                self.audit_service.log_transition(order_id, current_status, next_status, actor)

                event = OrderEvent(order_id, current_status, next_status)
                self.event_publisher(event)

                if next_status in (OrderStatus.CANCELLED, OrderStatus.REFUNDED):
                    # Stock that already left the warehouse is not restocked: the money goes back, the goods come back later.
                    stock_shipped = current_status in (OrderStatus.SHIPPED, OrderStatus.DELIVERED)
                    if not self.compensation_service.trigger_payment_refund(order_id, order.total_amount):
                        self.pending_compensations.append("REFUND:" + order_id)
                    if not stock_shipped and not self.compensation_service.trigger_inventory_restoration(order_id, order.items):
                        self.pending_compensations.append("RESTOCK:" + order_id)

    def get_pending_compensations(self) -> List[str]:
        # Compensation steps that returned False, kept so a retry job can resume them.
        return self.pending_compensations


if __name__ == "__main__":
    print("=== PYTHON ORDER MANAGEMENT SYSTEM SIMULATION ===")
    state_machine = OrderStateMachine()
    audit_service = AuditService()
    compensation_service = CompensationService()

    def publisher(event: OrderEvent):
        from_str = event.from_status.name if event.from_status else "None"
        to_str = event.to_status.name
        print("🔊 EVENT EMITTED: Order ID " + event.order_id + " transitioned from " + from_str + " to " + to_str)

    manager = OrderManager(state_machine, publisher, audit_service, compensation_service)

    items = [
        OrderItem("laptop", 1, 1200.0),
        OrderItem("mouse", 2, 50.0)
    ]
    order = Order("ORD-12345", items)
    manager.register_order(order)

    print("Initial Order Status: " + order.status.name)
    print("Total Amount: $" + str(order.total_amount))

    # Confirmed order
    manager.transition_to("ORD-12345", OrderStatus.CONFIRMED, "Operator")
    print("Current Order Status: " + order.status.name)

    # Attempt invalid transition
    try:
        print("\\nAttempting illegal transition from CONFIRMED to DELIVERED...")
        manager.transition_to("ORD-12345", OrderStatus.DELIVERED, "Operator")
    except Exception as e:
        print("Caught Expected Error: " + str(e))

    # Cancel order to trigger compensating Saga transactions
    print("\\nCancelling order to test compensating transaction...")
    manager.transition_to("ORD-12345", OrderStatus.CANCELLED, "Customer")
    print("Final Order Status: " + order.status.name)

    print("\\nAudit Log History:")
    for log in audit_service.get_logs_for_order("ORD-12345"):
        from_str = log.from_status.name if log.from_status else "None"
        to_str = log.to_status.name
        print(" - Status changed from " + from_str + " to " + to_str + " by " + log.actor)

    print("\\nCancelling an order that already shipped...")
    shipped = Order("ORD-777", list(items))
    manager.register_order(shipped)
    manager.transition_to("ORD-777", OrderStatus.CONFIRMED, "Operator")
    manager.transition_to("ORD-777", OrderStatus.PACKED, "Operator")
    manager.transition_to("ORD-777", OrderStatus.SHIPPED, "Operator")
    manager.transition_to("ORD-777", OrderStatus.CANCELLED, "Customer")
    print("Pending compensations: " + str(len(manager.get_pending_compensations())))

    print("=== END OF PYTHON SIMULATION ===")
`;

export const content: ProblemContent = {
  slug: "87-order-manager",
  quickCard: {
    kind: "lld",
    entities: [
      "OrderManager",
      "OrderStateMachine",
      "Order",
      "OrderStatus",
      "OrderEvent",
      "OrderEventPublisher",
      "AuditService",
      "CompensationService",
    ],
    patterns: [
      { pattern: "State", where: "`OrderStateMachine` holds a map from each `OrderStatus` to its legal next statuses, so illegal moves throw `InvalidTransitionException`." },
      { pattern: "Saga", where: "`CompensationService` refunds payment when an order reaches CANCELLED or REFUNDED and restores inventory only if it had not shipped." },
      { pattern: "Observer", where: "`OrderEventPublisher.publish()` emits an `OrderEvent` to downstream consumers after the status is committed." },
    ],
    keyIdea: "Correctness is data. A transition table maps each status to its allowed targets, and `transitionTo()` commits the status first, then appends the audit entry, then publishes the event, so observers never see a state that was not saved.",
    hazard: "Duplicate webhooks racing on one order. Serialize `transitionTo()` (one `synchronized` method in Java) and treat an identical status as a no-op. Production adds version-checked updates and a Redis lock on `orderId`.",
    extensions: [
      "Add a return flow by inserting one new status and its edges in `validTransitions`, with no orchestrator change.",
      "Persist each saga step so a crashed refund resumes, and key the refund by `orderId` so retries are safe.",
      "Write events to an outbox table that feeds Kafka, so a crash after commit cannot drop an event.",
    ],
  },
  lldDepth: {
    probes: [
      {
        question: "Product wants a return flow after delivery. What do you touch?",
        answer: "Add a RETURN_REQUESTED status to OrderStatus and wire its edges in the OrderStateMachine constructor, for example DELIVERED to RETURN_REQUESTED and RETURN_REQUESTED to REFUNDED. DELIVERED currently allows only REFUNDED, so that entry is edited too. OrderManager.transitionTo needs no change for the state check. It does change if the return needs its own compensation, because the compensation condition is a hard coded test for CANCELLED or REFUNDED and for a shipped from status inside transitionTo.",
        level: "senior",
      },
      {
        question: "The payment webhook retries and the customer also clicks cancel. Walk through what happens.",
        answer: "transitionTo is synchronized on the OrderManager, so the two calls run one after the other. The first moves the order to CANCELLED, writes the audit entry, publishes the event and runs the refund. The second reads the current status, sees it equals the target, and returns early, so no second refund. A different late request, such as DELIVERED after CANCELLED, throws InvalidTransitionException, and the caller must treat that as a stale message rather than a failure.",
        level: "senior",
      },
      {
        question: "The refund or the event publish fails after the status is already CANCELLED. What state are we in?",
        answer: "The order is committed as CANCELLED and the audit entry exists, but later steps did not finish. If OrderEventPublisher.publish throws, the exception leaves transitionTo before CompensationService runs, so no refund happens. If a compensation returns false, transitionTo records REFUND or RESTOCK with the orderId in pendingCompensations instead of dropping it. A retry of the transition is still a no-op because the status already equals the target, so a separate job must drain that list. Persist each saga step and drive retries from it, keyed by orderId, and write events through an outbox.",
        level: "staff",
      },
      {
        question: "What breaks when order traffic grows 10x on one server?",
        answer: "The synchronized keyword is on the whole manager, so a transition for one order blocks every other order. The lock is also held while OrderEventPublisher.publish and the compensation calls run, and those are network calls in production. One slow broker stalls all transitions. Lock per order, for example on the Order object or a striped lock keyed by orderId, and move publish and compensation after the lock using an outbox. The cost is that event order across different orders is no longer global.",
        level: "staff",
      },
      {
        question: "How do you test that a cancel refunds exactly once, with no real payment or broker?",
        answer: "The constructor takes the dependencies, so pass a recording OrderEventPublisher and a CompensationService subclass that counts calls. Register an Order, move it to CONFIRMED and then CANCELLED, and assert one refund, one restore, and audit entries in order. Add a second order that goes through SHIPPED and assert one refund and no restore. Call CANCELLED again and assert the counts stay at one. For races, release many threads from a latch into transitionTo for the same target and assert one audit entry and one event.",
        level: "senior",
      },
      {
        question: "Why a transition table in OrderStateMachine and not one class per state?",
        answer: "In this design every status behaves the same way and only the legal targets differ, so a map from OrderStatus to a set of targets is smaller and can be read in one place. A class per state pays off only when each state carries different behavior, for example PACKED printing a label. The cost of the table is that it cannot hold per state logic, so that logic ends up as ifs in transitionTo, like the compensation check, and that is where it would start to hurt.",
        level: "senior",
      },
      {
        question: "Cancelling a SHIPPED order or refunding a DELIVERED one still refunds the money. What about inventory?",
        answer: "transitionTo derives stockShipped from the current status, which is SHIPPED or DELIVERED. It always calls triggerPaymentRefund for CANCELLED or REFUNDED, but it skips triggerInventoryRestoration when stock has shipped, because the goods are in transit or with the customer. What remains is the return itself. A returned parcel needs its own step, for example a RETURN_RECEIVED status that inspects the goods and then restocks them. Key that compensation by the from and to pair held next to validTransitions.",
        level: "staff",
      },
    ],
  },
  title: "Order Manager",
  order: 87,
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
              <li><strong>Strict Finite State Machine</strong>: Defines valid transitions between states and throws errors on illegal moves.</li>
              <li><strong>Compensating Saga Transactions</strong>: Restores physical stock balances and triggers payment refunds if order flow fails.</li>
              <li><strong>Audit Log and Event Stream</strong>: Records transitions to build structural tracking logs and emit domain events.</li>
              <li><strong>Idempotency Guarantees</strong>: Avoids executing repeat actions for identical status inputs.</li>
            </ul>
          </section>
          <section>
            <h3>Out-of-Scope Boundaries</h3>
            <ul>
              <li><strong>Payment Gateway Handshakes</strong>: Excludes live Stripe/PayPal API endpoints, utilizing mock decorators.</li>
              <li><strong>Warehousing Carrier Routing</strong>: Excludes actual dynamic logistics matching or warehouse pickup slips.</li>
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
          <p>The order manager coordinates an order through a state machine, writing to an audit service, publishing events, and triggering compensations on terminal failures. Field and method names mirror the code blueprint.</p>
          <AsciiDiagram diagram={`
Order Manager  ·  UML Class Diagram
========================================================================================================================

                                                                    ┌──────────────────────────────────────────────────────────────┐
                                                                    │                         OrderManager                         │
                                                                    ├──────────────────────────────────────────────────────────────┤
                                                                    │ - orderRepository: Map<String, Order>                        │
                                                                    │ - stateMachine: OrderStateMachine                            │
                                                                    │ - eventPublisher: OrderEventPublisher                        │
                                                                    │ - auditService: AuditService                                 │
                                                                    │ - compensationService: CompensationService                   │
                                                                    │ - pendingCompensations: List<String>                         │
                                                                    ├──────────────────────────────────────────────────────────────┤
                                                                    │ + transitionTo(orderId, next, actor)  «AHA guard + fan-out»  │
                                                                    │ + registerOrder(order)  getOrder(id)                         │
                                                                    └───────────────────────────────┬──────────────────────────────┘
                                                                                                    │
                               ┌─────────────────────────────────────────────────────┬──────────────┴─────────────────────────┬───────────────────────────────────────────┐
                               │ guards with                                         │ audits                                 │ emits                                     │ compensates
                               ▼                                                     ▼                                        ▼                                           ▼
  ┌─────────────────────────────────────────────────────────┐    ┌───────────────────────────────────────┐    ┌──────────────────────────────┐    ┌──────────────────────────────────────────────┐
  │                    OrderStateMachine                    │    │             AuditService              │    │         «interface»          │    │             CompensationService              │
  ├─────────────────────────────────────────────────────────┤    ├───────────────────────────────────────┤    │     OrderEventPublisher      │    ├──────────────────────────────────────────────┤
  │ - validTransitions: Map<OrderStatus, Set<OrderStatus>>  │    │ - logs: List<AuditLogEntry>           │    ├──────────────────────────────┤    │ + triggerPaymentRefund(id, amt)  «AHA Saga»  │
  ├─────────────────────────────────────────────────────────┤    ├───────────────────────────────────────┤    │ + publish(event)  «fan-out»  │    │ + triggerInventoryRestoration(id, items)     │
  │ + isValidTransition(from, to)  «table lookup»           │    │ + logTransition(id, from, to, actor)  │    └──────────────────────────────┘    └──────────────────────────────────────────────┘
  └─────────────────────────────────────────────────────────┘    └───────────────────────────────────────┘
                                                                                                    manages orders · line items · events
                                                                 ┌────────────────────────────────┬─┴───────────────────────────────────┐
                                                                 │                                │                                     │
                                                                 ▼                                ▼                                     ▼
                                                   ┌───────────────────────────┐      ┌──────────────────────┐      ┌──────────────────────────────────────┐
                                                   │           Order           │      │      OrderItem       │      │              OrderEvent              │
                                                   ├───────────────────────────┤      ├──────────────────────┤      ├──────────────────────────────────────┤
                                                   │ - orderId: String         │      │ - productId: String  │      │ - eventId, orderId: String           │
                                                   │ - items: List<OrderItem>  │      │ - quantity: int      │      │ - fromStatus, toStatus: OrderStatus  │
                                                   │ - status: OrderStatus     │      │ - unitPrice: double  │      │ - timestamp: long                    │
                                                   │ - totalAmount: double     │      └──────────────────────┘      └──────────────────────────────────────┘
                                                   ├───────────────────────────┤
                                                   │ + setStatus(status)       │
                                                   └───────────────────────────┘

  AHA: correctness is DATA. transitionTo() looks up validTransitions[current] and rejects anything not in the set. The whole
  method is serialized, so status is COMMITTED first, then audit appended, then event published (observers never see a lie).
  Terminal states (CANCELLED/REFUNDED) fire a SAGA: each forward step has a matching compensating action (refund, plus restock only if not shipped).

  Legend:   ──▶ association    «interface» publisher    state table = Map<from, Set<to>>    Saga = forward + compensating step
`} />
          <ul>
            <li><strong>OrderStateMachine</strong>: Holds the allowed transition map so an illegal move is rejected before any side effect runs.</li>
            <li><strong>CompensationService</strong>: Executes Saga rollbacks (refund and inventory restore) when an order is cancelled or refunded.</li>
            <li><strong>AuditService and OrderEventPublisher</strong>: Record every transition as an append-only log and emit a domain event for downstream services.</li>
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
            <li><strong>State Design Pattern</strong>: Encapsulates state-specific validation rules inside an order state machine.</li>
            <li><strong>Saga Pattern (Choreography / Orchestration)</strong>: Executes local transaction steps and dispatches compensating actions if steps are cancelled or rejected.</li>
            <li><strong>Open/Closed Principle (OCP)</strong>: New order states or custom events can be added without modifying the core orchestrator.</li>
          </ul>
        </div>
      ),
    },
    {
      type: "algorithm",
      title: "Algorithm: Guarded State Transitions With Saga Compensation",
      icon: "∑",
      content: (
        <div className="stack-md">
          <p>An order is a long-lived workflow where every change must be legal, recorded, and reversible. The core is a guarded state transition that fans out into auditing, eventing, and conditional compensation.</p>
          <h3>State Machine As A Transition Table</h3>
          <p>Rather than scatter if-checks across the codebase, the allowed moves live in one map from each status to the set of statuses it may become. A transition first looks up the current status and asks whether the target is in that set, rejecting anything else with an explicit error. The aha moment is that correctness becomes data: adding or removing an edge is a one-line table change, and the same lookup guards every caller uniformly.</p>
          <h3>Atomic Commit, Then Fan-Out</h3>
          <p>A transition is ordered carefully so observers never see a lie. The status is validated and committed first, then the audit log is appended, then the domain event is published. Because the whole method is serialized, two concurrent requests cannot interleave and drive the order into an impossible state, and an identical repeat transition is a no-op for idempotency.</p>
          <h3>Compensating Saga On Terminal Failure</h3>
          <p>Some transitions are not just status flips, because cancelling or refunding must undo real-world effects. When the target is a failure state, the manager refunds payment and restores reserved inventory, but it skips the restock when the order had already shipped, since those goods have left the warehouse. A compensation that returns false is recorded in a pending list for a retry job. Modeling these as explicit compensating actions, rather than a single distributed transaction, is the Saga pattern: each forward step has a matching backward step that returns the system to a consistent state.</p>
          <ol>
            <li>Look up allowed targets for the current status in the transition table.</li>
            <li>Reject illegal moves and treat identical moves as idempotent no-ops.</li>
            <li>Commit the status, append the audit entry, then publish the event.</li>
            <li>Run compensating refund and restock actions on terminal failure states.</li>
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
          <h3>Order Lifecycle State Machine Transition Workflow</h3>
          <ol>
            <li><strong>Receive Event</strong>: Invoke <code>transitionTo(orderId, targetStatus)</code>.</li>
            <li><strong>Verify Path</strong>:
              <ol type="a">
                <li>Load active order entity.</li>
                <li>Compare target state with allowed target states under current state (e.g. <code>PLACED</code> may become <code>CONFIRMED</code> or <code>CANCELLED</code>).</li>
                <li>If invalid, throw <code>InvalidTransitionException</code>.</li>
              </ol>
            </li>
            <li><strong>Execute Status Commit</strong>: Update order status.</li>
            <li><strong>Audit and Dispatch</strong>:
              <ol type="a">
                <li>Write detailed audit log (actor, timestamp, delta).</li>
                <li>Publish the domain event through <code>OrderEventPublisher</code> (a Kafka or RabbitMQ producer in production).</li>
              </ol>
            </li>
            <li><strong>Execute Compensations</strong>: If target is <code>CANCELLED</code> or <code>REFUNDED</code>, run the refund, then the inventory restoration only if the order was not yet shipped. Record any step that returns false.</li>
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
            Two requests for the same order must never interleave, or the status, audit log and events could disagree.
          </p>
          <ul>
            <li><strong>Serialized Transitions</strong>: In Java, <code>transitionTo()</code> is <code>synchronized</code> on the manager and <code>Order.status</code> is volatile, so every transition is one critical section covering the check, commit, audit, event and compensation. This is coarser than per order locking and a per order lock is the natural refinement. The Python blueprint takes an <code>RLock</code> on the manager and another on the order.</li>
            <li><strong>Safe Collections</strong>: The order repository is a <code>ConcurrentHashMap</code> and the audit log is a <code>CopyOnWriteArrayList</code>.</li>
            <li><strong>Blueprint Limitation</strong>: The TypeScript blueprint is single-threaded and takes no lock.</li>
            <li><strong>Production Hardening</strong>: Across processes, version numbers on the order row reject out-of-order updates (optimistic concurrency), and a Redis lock on <code>orderId</code> blocks duplicate webhooks. Neither is implemented in the blueprints.</li>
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
          <p>Production reference implementations demonstrating order state validation, audit log capture, and Saga compensations in Java, TypeScript, and Python.</p>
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
          <p>The order manager is a finite state machine with compensating transactions and event emission, so it connects to other lifecycle and workflow designs.</p>
          <h3>Related Machine Coding Problems</h3>
          <ul>
            <li><Link prefetch={false} href="/machine-coding/problems/86-inventory-advanced" className="content-internal-link">Inventory Management (Advanced)</Link> supplies the allocations an order consumes.</li>
            <li><Link prefetch={false} href="/machine-coding/problems/85-shopping-cart-merge" className="content-internal-link">Shopping Cart (Guest Merge)</Link> produces the cart that becomes an order.</li>
            <li><Link prefetch={false} href="/machine-coding/problems/77-oncall-pager" className="content-internal-link">On-Call Pager</Link> shares state-driven escalation and event handling.</li>
          </ul>
          <h3>Design Patterns Used Here</h3>
          <ul>
            <li><Link prefetch={false} href="/machine-coding/design-patterns/state" className="content-internal-link">State</Link> encapsulates per-status transition rules.</li>
            <li><Link prefetch={false} href="/machine-coding/design-patterns/observer" className="content-internal-link">Observer</Link> publishes order events to downstream consumers.</li>
            <li><Link prefetch={false} href="/machine-coding/design-patterns/openclosed" className="content-internal-link">Open/Closed</Link> lets new states and events be added without touching the orchestrator.</li>
          </ul>
        </div>
      ),
    },
  ],
};

// Types for Simulator
interface SimAuditLog {
  from: string | null;
  to: string;
  actor: string;
  timestamp: string;
}

interface SimEvent {
  eventId: string;
  from: string | null;
  to: string;
  timestamp: string;
}

function Simulator() {
  const [orderState, setOrderState] = useState<string>("PLACED");
  const [allowInvalidTransitions, setAllowInvalidTransitions] = useState<boolean>(false);
  const [auditLogs, setAuditLogs] = useState<SimAuditLog[]>([
    { from: null, to: "PLACED", actor: "Customer", timestamp: new Date().toLocaleTimeString() }
  ]);
  const [emittedEvents, setEmittedEvents] = useState<SimEvent[]>([]);
  const [compensationLogs, setCompensationLogs] = useState<string[]>([]);
  const [errorMessage, setErrorMessage] = useState<string | null>(null);
  const [isReplaying, setIsReplaying] = useState<boolean>(false);

  const orderId = "ORD-488219";
  const orderAmount = 250.00;

  const validTransitions: Record<string, string[]> = {
    PLACED: ["CONFIRMED", "CANCELLED"],
    CONFIRMED: ["PACKED", "CANCELLED"],
    PACKED: ["SHIPPED", "CANCELLED"],
    SHIPPED: ["DELIVERED", "CANCELLED"],
    DELIVERED: ["REFUNDED"],
    CANCELLED: [],
    REFUNDED: []
  };

  const handleTransition = (target: string, actor: string = "System") => {
    setErrorMessage(null);

    const allowed = validTransitions[orderState] || [];
    const isIllegal = !allowed.includes(target);

    if (isIllegal && !allowInvalidTransitions) {
      setErrorMessage(`❌ InvalidTransitionException: Cannot transition Order from ${orderState} to ${target}!`);
      return;
    }

    // Apply state change
    setOrderState(target);

    // Emplace logs
    const now = new Date().toLocaleTimeString();
    setAuditLogs(prev => [...prev, { from: orderState, to: target, actor, timestamp: now }]);

    // Emit event
    const eventId = Math.random().toString(36).substring(2, 8).toUpperCase();
    setEmittedEvents(prev => [...prev, { eventId, from: orderState, to: target, timestamp: now }]);

    // Trigger compensations if failure/refund/cancelled
    if (target === "CANCELLED" || target === "REFUNDED") {
      const stockShipped = orderState === "SHIPPED" || orderState === "DELIVERED";
      const logs = [
        `🔄 SAGA INIT: Initiating compensation sequence for ${target} order...`,
        `💰 CARD REFUND: Reclaiming charges of $${orderAmount.toFixed(2)} -> Status: SUCCESS`,
        stockShipped
          ? `📦 INVENTORY: Skipped restock because the goods already shipped -> Status: SKIPPED`
          : `📦 INVENTORY: Restored reserved units to SEA warehouse -> Status: SUCCESS`,
        `✅ SAGA COMPLETE: Compensations committed successfully.`
      ];
      setCompensationLogs(logs);
    }
  };

  const handleReset = () => {
    setOrderState("PLACED");
    setAuditLogs([{ from: null, to: "PLACED", actor: "Customer", timestamp: new Date().toLocaleTimeString() }]);
    setEmittedEvents([]);
    setCompensationLogs([]);
    setErrorMessage(null);
    setIsReplaying(false);
  };

  const handleReplayAudit = () => {
    if (auditLogs.length <= 1) return;
    setIsReplaying(true);
    setOrderState("PLACED");

    let step = 0;
    const interval = setInterval(() => {
      step++;
      if (step < auditLogs.length) {
        const log = auditLogs[step];
        setOrderState(log.to);
      } else {
        clearInterval(interval);
        setIsReplaying(false);
      }
    }, 1000);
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
      <div style={{ display: "flex", justifyContent: "space-between", alignItems: "center", marginBottom: "20px" }}>
        <div>
          <h2 style={{ fontSize: "1.5rem", fontWeight: 700, color: "#fff", margin: 0, display: "flex", alignItems: "center", gap: "10px" }}>
            <span style={{ color: "#a855f7" }}>❖</span> Order Lifecycle and State Machine Simulator
          </h2>
          <p style={{ color: "#94a3b8", fontSize: "0.85rem", marginTop: "4px" }}>
            State transition controls, illegal path blockades, saga compensators, and event sourced audit logs.
          </p>
        </div>
        <button onClick={handleReset} style={{
          background: "rgba(255,255,255,0.08)",
          border: "none",
          color: "#fff",
          padding: "8px 14px",
          borderRadius: "8px",
          fontSize: "0.8rem",
          cursor: "pointer",
          transition: "background 0.2s"
        }} onMouseEnter={(e) => e.currentTarget.style.background = "rgba(255,255,255,0.15)"}
          onMouseLeave={(e) => e.currentTarget.style.background = "rgba(255,255,255,0.08)"}>
          🔄 Reset Order
        </button>
      </div>

      {/* State Machine Flow Visualizer */}
      <div style={{
        background: "rgba(0,0,0,0.25)",
        border: "1px solid rgba(255,255,255,0.05)",
        borderRadius: "12px",
        padding: "20px",
        marginBottom: "24px"
      }}>
        <h4 style={{ margin: "0 0 16px 0", fontSize: "0.9rem", color: "#a855f7" }}>📍 Order State Machine Visualization</h4>

        <div style={{
          display: "flex",
          justifyContent: "space-between",
          alignItems: "center",
          flexWrap: "wrap",
          gap: "10px"
        }}>
          {["PLACED", "CONFIRMED", "PACKED", "SHIPPED", "DELIVERED"].map((state, idx, arr) => {
            const isCurrent = orderState === state;
            const isTerminal = orderState === "CANCELLED" || orderState === "REFUNDED";
            const allowed = (validTransitions[orderState] || []);
            const isPassed = !isTerminal && arr.indexOf(orderState) > idx;

            let borderStyle = "1px solid rgba(255,255,255,0.1)";
            let colorVal = "#64748b";
            let backgroundVal = "transparent";

            if (isCurrent) {
              borderStyle = "2px solid #a855f7";
              colorVal = "#fff";
              backgroundVal = "rgba(168, 85, 247, 0.15)";
            } else if (isPassed) {
              borderStyle = "1px solid #10b981";
              colorVal = "#34d399";
              backgroundVal = "rgba(16, 185, 129, 0.05)";
            }

            return (
              <React.Fragment key={state}>
                <div style={{
                  padding: "10px 16px",
                  borderRadius: "8px",
                  border: borderStyle,
                  background: backgroundVal,
                  color: colorVal,
                  fontSize: "0.85rem",
                  fontWeight: isCurrent ? 700 : 550,
                  transition: "all 0.3s",
                  display: "flex",
                  alignItems: "center",
                  gap: "6px"
                }}>
                  {isPassed && <span>✓</span>}
                  {isCurrent && <span style={{ width: "8px", height: "8px", borderRadius: "50%", background: "#a855f7", display: "inline-block" }}></span>}
                  {state}
                </div>
                {idx < arr.length - 1 && (
                  <span style={{ color: "#334155", fontWeight: 700 }}>➔</span>
                )}
              </React.Fragment>
            );
          })}
        </div>

        {/* Cancelled/Refunded Visual Row */}
        {(orderState === "CANCELLED" || orderState === "REFUNDED") && (
          <div style={{
            marginTop: "16px",
            padding: "10px 16px",
            borderRadius: "8px",
            background: "rgba(239, 68, 68, 0.12)",
            border: "1px solid rgba(239, 68, 68, 0.3)",
            color: "#f87171",
            display: "inline-flex",
            alignItems: "center",
            gap: "8px",
            fontSize: "0.85rem",
            fontWeight: "bold"
          }}>
            <span>⚠️ Terminal Failure State Reacted: {orderState}</span>
          </div>
        )}
      </div>

      {/* Main Grid */}
      <div style={{ display: "grid", gridTemplateColumns: "1.2fr 1fr", gap: "24px" }}>

        {/* Left Side: Controllers */}
        <div style={{ display: "flex", flexDirection: "column", gap: "20px" }}>

          {/* Controls Panel */}
          <div style={{
            background: "rgba(255,255,255,0.02)",
            border: "1px solid rgba(255,255,255,0.08)",
            borderRadius: "12px",
            padding: "20px"
          }}>
            <h3 style={{ fontSize: "1.1rem", color: "#a855f7", margin: "0 0 12px 0" }}>⚡ Trigger Transitions</h3>

            <div style={{ display: "flex", flexWrap: "wrap", gap: "10px", marginBottom: "20px" }}>
              <button disabled={isReplaying} onClick={() => handleTransition("CONFIRMED", "Merchant")} style={{
                background: "rgba(56, 189, 248, 0.12)", border: "1px solid rgba(56, 189, 248, 0.3)", color: "#38bdf8",
                padding: "8px 14px", borderRadius: "8px", fontSize: "0.85rem", cursor: "pointer", fontWeight: "bold"
              }}>Confirm Order</button>

              <button disabled={isReplaying} onClick={() => handleTransition("PACKED", "Warehouse staff")} style={{
                background: "rgba(168, 85, 247, 0.12)", border: "1px solid rgba(168, 85, 247, 0.3)", color: "#c084fc",
                padding: "8px 14px", borderRadius: "8px", fontSize: "0.85rem", cursor: "pointer", fontWeight: "bold"
              }}>Pack Items</button>

              <button disabled={isReplaying} onClick={() => handleTransition("SHIPPED", "FedEx Partner")} style={{
                background: "rgba(251, 191, 36, 0.12)", border: "1px solid rgba(251, 191, 36, 0.3)", color: "#fbbf24",
                padding: "8px 14px", borderRadius: "8px", fontSize: "0.85rem", cursor: "pointer", fontWeight: "bold"
              }}>Ship Cargo</button>

              <button disabled={isReplaying} onClick={() => handleTransition("DELIVERED", "Courier")} style={{
                background: "rgba(52, 211, 153, 0.12)", border: "1px solid rgba(52, 211, 153, 0.3)", color: "#34d399",
                padding: "8px 14px", borderRadius: "8px", fontSize: "0.85rem", cursor: "pointer", fontWeight: "bold"
              }}>Deliver Package</button>

              <button disabled={isReplaying} onClick={() => handleTransition("CANCELLED", "Customer")} style={{
                background: "rgba(239, 68, 68, 0.12)", border: "1px solid rgba(239, 68, 68, 0.3)", color: "#f87171",
                padding: "8px 14px", borderRadius: "8px", fontSize: "0.85rem", cursor: "pointer", fontWeight: "bold"
              }}>Cancel Order</button>

              <button disabled={isReplaying} onClick={() => handleTransition("REFUNDED", "Finance Team")} style={{
                background: "rgba(244, 63, 94, 0.12)", border: "1px solid rgba(244, 63, 94, 0.3)", color: "#fb7185",
                padding: "8px 14px", borderRadius: "8px", fontSize: "0.85rem", cursor: "pointer", fontWeight: "bold"
              }}>Refund Order</button>
            </div>

            {/* Error messaging */}
            {errorMessage && (
              <div style={{
                background: "rgba(239, 68, 68, 0.15)",
                border: "1px solid rgba(239, 68, 68, 0.3)",
                color: "#fca5a5",
                padding: "10px 14px",
                borderRadius: "8px",
                fontSize: "0.8rem",
                marginBottom: "20px"
              }}>{errorMessage}</div>
            )}

            {/* Manual Slider to allow invalid transitions */}
            <div style={{
              display: "flex",
              justifyContent: "space-between",
              alignItems: "center",
              background: "rgba(0,0,0,0.2)",
              padding: "10px 14px",
              borderRadius: "8px"
            }}>
              <div>
                <span style={{ fontSize: "0.85rem", fontWeight: "bold", display: "block" }}>Disable Transition Gateways</span>
                <span style={{ fontSize: "0.7rem", color: "#64748b" }}>Simulates raw database modification bugs.</span>
              </div>
              <input type="checkbox" checked={allowInvalidTransitions} onChange={() => setAllowInvalidTransitions(!allowInvalidTransitions)} style={{
                width: "18px", height: "18px", accentColor: "#a855f7", cursor: "pointer"
              }} />
            </div>

          </div>

          {/* SAGA Compensation visual logs */}
          <div style={{
            background: "rgba(255,255,255,0.02)",
            border: "1px solid rgba(255,255,255,0.08)",
            borderRadius: "12px",
            padding: "20px"
          }}>
            <h3 style={{ fontSize: "1.1rem", color: "#34d399", margin: "0 0 12px 0", display: "flex", justifyItems: "center", gap: "8px" }}>
              <span>🔄 Saga Compensations Service</span>
            </h3>

            <div style={{
              height: "120px",
              overflowY: "auto",
              background: "rgba(0,0,0,0.25)",
              border: "1px solid rgba(255,255,255,0.05)",
              borderRadius: "8px",
              padding: "12px",
              fontSize: "0.75rem",
              fontFamily: "monospace",
              color: "#fbbf24",
              display: "flex",
              flexDirection: "column",
              gap: "4px"
            }}>
              {compensationLogs.length === 0 ? (
                <div style={{ color: "#64748b", textAlign: "center", paddingTop: "35px" }}>Compensating actions will display here on Order Failures.</div>
              ) : (
                compensationLogs.map((log, idx) => (
                  <div key={idx}>{log}</div>
                ))
              )}
            </div>
          </div>

        </div>

        {/* Right Side: Ledger & Events */}
        <div style={{ display: "flex", flexDirection: "column", gap: "20px" }}>

          {/* Audit Log (Event Sourced Ledger) */}
          <div style={{
            background: "rgba(255,255,255,0.02)",
            border: "1px solid rgba(255,255,255,0.08)",
            borderRadius: "12px",
            padding: "20px"
          }}>
            <div style={{ display: "flex", justifyContent: "space-between", alignItems: "center", marginBottom: "12px" }}>
              <h3 style={{ fontSize: "1.1rem", color: "#a855f7", margin: 0 }}>📜 State Transition Audit Log</h3>
              <button disabled={isReplaying || auditLogs.length <= 1} onClick={handleReplayAudit} style={{
                background: "none", border: "none", color: "#a855f7", cursor: "pointer", fontSize: "0.8rem", fontWeight: "bold"
              }}> Replay History </button>
            </div>

            <div style={{
              maxHeight: "180px",
              overflowY: "auto",
              display: "flex",
              flexDirection: "column",
              gap: "8px"
            }}>
              {auditLogs.map((log, index) => (
                <div key={index} style={{
                  background: "rgba(255,255,255,0.03)",
                  border: "1px solid rgba(255,255,255,0.05)",
                  borderRadius: "8px",
                  padding: "8px 12px",
                  fontSize: "0.75rem",
                  display: "flex",
                  justifyContent: "space-between",
                  alignItems: "center"
                }}>
                  <div>
                    <span style={{ color: "#38bdf8", fontWeight: 700 }}>{log.to}</span>
                    <span style={{ color: "#64748b", margin: "0 6px" }}>by</span>
                    <span style={{ color: "#f1f5f9" }}>{log.actor}</span>
                  </div>
                  <span style={{ color: "#64748b" }}>{log.timestamp}</span>
                </div>
              ))}
            </div>
          </div>

          {/* Emitted events telemetry */}
          <div style={{
            background: "rgba(255,255,255,0.02)",
            border: "1px solid rgba(255,255,255,0.08)",
            borderRadius: "12px",
            padding: "20px"
          }}>
            <h3 style={{ fontSize: "1.1rem", color: "#38bdf8", margin: "0 0 12px 0" }}>📡 Emitted Domain Events Stream</h3>

            <div style={{
              height: "140px",
              overflowY: "auto",
              background: "rgba(0,0,0,0.2)",
              borderRadius: "8px",
              padding: "10px",
              fontSize: "0.75rem",
              fontFamily: "monospace",
              color: "#a7f3d0",
              display: "flex",
              flexDirection: "column",
              gap: "6px"
            }}>
              {emittedEvents.length === 0 ? (
                <div style={{ color: "#64748b", textAlign: "center", paddingTop: "40px" }}>No event dispatches captured.</div>
              ) : (
                emittedEvents.map((evt, idx) => (
                  <div key={idx} style={{ borderBottom: "1px solid rgba(255,255,255,0.03)", paddingBottom: "4px" }}>
                    <span style={{ color: "#34d399" }}>[OrderStateChanged]</span> Event {evt.eventId}: transitioned {evt.from || "NULL"} → {evt.to} at {evt.timestamp}
                  </div>
                ))
              )}
            </div>
          </div>

        </div>

      </div>

    </div>
  );
}
