import type { ProblemContent } from "@/content/content-types";
import { CodeTabs } from "@/content/components";
import React from "react";
import { AsciiDiagram } from "@/components/ascii-diagram";
import Link from "@/components/link";

export const title = "Stock Brokerage System";
export const summary = "Design a concurrent Stock Brokerage System featuring a price-time priority matching engine, dynamic Command-based trading transactions, and Observer trade event notification pipelines.";
export const category = "Fintech";
export const difficulty = 4;
export const keyFocus = "Command Pattern, Order Matching Engine, Priority Queues, Observer Pattern, Thread-Safe Order Books";

const javaCode = `// ─── JAVA BLUEPRINT ──────────────────────────────────────────────────────────
import java.util.*;
import java.util.concurrent.*;
import java.util.concurrent.atomic.AtomicLong;
import java.util.concurrent.locks.*;

enum OrderType { MARKET, LIMIT }
enum OrderSide { BUY, SELL }

class Order {
    // Arrival sequence gives strict time priority even when two orders land in the same instant.
    private static final AtomicLong SEQUENCE = new AtomicLong();
    private final String id;
    private final String userId;
    private final String symbol;
    private final OrderType type;
    private final OrderSide side;
    private int quantity;
    private final double limitPrice;
    private final long timestamp;

    public Order(String id, String userId, String symbol, OrderType type, OrderSide side, int quantity, double limitPrice) {
        this.id = id;
        this.userId = userId;
        this.symbol = symbol;
        this.type = type;
        this.side = side;
        this.quantity = quantity;
        this.limitPrice = limitPrice;
        this.timestamp = SEQUENCE.incrementAndGet();
    }

    public String getId() { return id; }
    public String getUserId() { return userId; }
    public String getSymbol() { return symbol; }
    public OrderType getType() { return type; }
    public OrderSide getSide() { return side; }
    public int getQuantity() { return quantity; }
    public double getLimitPrice() { return limitPrice; }
    public long getTimestamp() { return timestamp; }

    public void deductQuantity(int qty) { this.quantity -= qty; }
    public boolean isFilled() { return quantity == 0; }
}

interface TradeObserver {
    void onTradeExecuted(Order buyOrder, Order sellOrder, int quantity, double price);
}

class TransactionLogger implements TradeObserver {
    @Override
    public void onTradeExecuted(Order buyOrder, Order sellOrder, int quantity, double price) {
        System.out.println(String.format("[Trade Executed] %d shares of %s matched between User %s and User %s at $%.2f", 
                quantity, buyOrder.getSymbol(), buyOrder.getUserId(), sellOrder.getUserId(), price));
    }
}

// ─── COMMAND PATTERN (TRADING TRANSACTION) ──────────────────────────────────
interface OrderCommand {
    boolean execute();
    void undo();
}

class PlaceOrderCommand implements OrderCommand {
    private final BrokerageSystem system;
    private final Order order;

    public PlaceOrderCommand(BrokerageSystem system, Order order) {
        this.system = system;
        this.order = order;
    }

    @Override
    public boolean execute() {
        system.placeOrder(order);
        return true;
    }

    @Override
    public void undo() {
        system.cancelOrder(order.getSymbol(), order.getId());
    }
}

class OrderBook {
    private final String symbol;
    // Bids sorted descending by limit price. For matching timestamps, earlier order has priority.
    private final PriorityQueue<Order> bids = new PriorityQueue<>((o1, o2) -> {
        int priceCompare = Double.compare(o2.getLimitPrice(), o1.getLimitPrice());
        if (priceCompare != 0) return priceCompare;
        return Long.compare(o1.getTimestamp(), o2.getTimestamp());
    });
    // Asks sorted ascending by limit price. For matching timestamps, earlier order has priority.
    private final PriorityQueue<Order> asks = new PriorityQueue<>((o1, o2) -> {
        int priceCompare = Double.compare(o1.getLimitPrice(), o2.getLimitPrice());
        if (priceCompare != 0) return priceCompare;
        return Long.compare(o1.getTimestamp(), o2.getTimestamp());
    });

    private final ReentrantLock bookLock = new ReentrantLock();
    private final List<TradeObserver> observers = new CopyOnWriteArrayList<>();

    public OrderBook(String symbol) {
        this.symbol = symbol;
    }

    public void addObserver(TradeObserver obs) { observers.add(obs); }

    public void addOrder(Order order) {
        bookLock.lock();
        try {
            if (order.getSide() == OrderSide.BUY) {
                bids.add(order);
            } else {
                asks.add(order);
            }
            matchOrders();
        } finally {
            bookLock.unlock();
        }
    }

    public void cancelOrder(String orderId) {
        bookLock.lock();
        try {
            bids.removeIf(o -> o.getId().equals(orderId));
            asks.removeIf(o -> o.getId().equals(orderId));
        } finally {
            bookLock.unlock();
        }
    }

    private void matchOrders() {
        while (!bids.isEmpty() && !asks.isEmpty()) {
            Order bid = bids.peek();
            Order ask = asks.peek();

            // Match limit overlapping pricing
            if (bid.getLimitPrice() >= ask.getLimitPrice()) {
                int matchQty = Math.min(bid.getQuantity(), ask.getQuantity());
                // The earlier (resting) order sets the price, so the incoming order gets any price improvement.
                double executionPrice = bid.getTimestamp() < ask.getTimestamp() ? bid.getLimitPrice() : ask.getLimitPrice();

                bid.deductQuantity(matchQty);
                ask.deductQuantity(matchQty);

                for (TradeObserver obs : observers) {
                    obs.onTradeExecuted(bid, ask, matchQty, executionPrice);
                }

                if (bid.isFilled()) bids.poll();
                if (ask.isFilled()) asks.poll();
            } else {
                break;
            }
        }
    }
}

class BrokerageSystem {
    private final Map<String, OrderBook> orderBooks = new ConcurrentHashMap<>();
    private final TransactionLogger logger = new TransactionLogger();

    public void placeOrder(Order order) {
        OrderBook book = orderBooks.computeIfAbsent(order.getSymbol(), k -> {
            OrderBook newBook = new OrderBook(k);
            newBook.addObserver(logger);
            return newBook;
        });
        book.addOrder(order);
    }

    public void cancelOrder(String symbol, String orderId) {
        OrderBook book = orderBooks.get(symbol);
        if (book != null) {
            book.cancelOrder(orderId);
            System.out.println("[Service] Order Canceled: " + orderId);
        }
    }
}

public class Main {
    public static void main(String[] args) {
        System.out.println("=== Stock Brokerage Matching Engine ===");
        BrokerageSystem system = new BrokerageSystem();

        // Placing matching limit orders
        System.out.println("\\n--- Client places Limit Bid ---");
        Order buyOrder = new Order("ORD-1", "User-A", "AAPL", OrderType.LIMIT, OrderSide.BUY, 50, 150.00);
        OrderCommand cmd1 = new PlaceOrderCommand(system, buyOrder);
        cmd1.execute();

        System.out.println("\\n--- Client places overlapping Limit Ask (Causes Match) ---");
        Order sellOrder = new Order("ORD-2", "User-B", "AAPL", OrderType.LIMIT, OrderSide.SELL, 30, 149.50);
        OrderCommand cmd2 = new PlaceOrderCommand(system, sellOrder);
        cmd2.execute();
    }
}
`;

const typescriptCode = `// ─── TYPESCRIPT BLUEPRINT ───────────────────────────────────────────────────
export enum OrderType { MARKET, LIMIT }
export enum OrderSide { BUY, SELL }

export class Order {
  private static sequence = 0;
  // Arrival sequence gives strict time priority even within the same millisecond.
  public readonly timestamp = ++Order.sequence;
  constructor(
    public readonly id: string,
    public readonly userId: string,
    public readonly symbol: string,
    public readonly type: OrderType,
    public readonly side: OrderSide,
    public quantity: number,
    public readonly limitPrice: number
  ) {}

  public deductQuantity(qty: number): void { this.quantity -= qty; }
  public isFilled(): boolean { return this.quantity === 0; }
}

export interface TradeObserver {
  onTradeExecuted(buyOrder: Order, sellOrder: Order, quantity: number, price: number): void;
}

export class TransactionLogger implements TradeObserver {
  public onTradeExecuted(buyOrder: Order, sellOrder: Order, quantity: number, price: number): void {
    console.log(\`[Trade Execution] \${quantity} shares of \${buyOrder.symbol} matched (Price: $\${price})\`);
  }
}

export interface OrderCommand {
  execute(): boolean;
  undo(): void;
}

export class PlaceOrderCommand implements OrderCommand {
  constructor(private system: BrokerageSystem, private order: Order) {}
  public execute(): boolean {
    this.system.placeOrder(this.order);
    return true;
  }
  public undo(): void {
    this.system.cancelOrder(this.order.symbol, this.order.id);
  }
}

export class OrderBook {
  private bids: Order[] = [];
  private asks: Order[] = [];
  private observers: TradeObserver[] = [];

  constructor(public readonly symbol: string) {}

  public addObserver(obs: TradeObserver): void { this.observers.push(obs); }

  public addOrder(order: Order): void {
    if (order.side === OrderSide.BUY) {
      this.bids.push(order);
      this.bids.sort((a, b) => b.limitPrice - a.limitPrice || a.timestamp - b.timestamp);
    } else {
      this.asks.push(order);
      this.asks.sort((a, b) => a.limitPrice - b.limitPrice || a.timestamp - b.timestamp);
    }
    this.matchOrders();
  }

  public cancelOrder(orderId: string): void {
    this.bids = this.bids.filter((o) => o.id !== orderId);
    this.asks = this.asks.filter((o) => o.id !== orderId);
  }

  private matchOrders(): void {
    while (this.bids.length > 0 && this.asks.length > 0) {
      const bid = this.bids[0];
      const ask = this.asks[0];

      if (bid.limitPrice >= ask.limitPrice) {
        const matchQty = Math.min(bid.quantity, ask.quantity);
        // The earlier (resting) order sets the price, so the incoming order gets any price improvement.
        const price = bid.timestamp < ask.timestamp ? bid.limitPrice : ask.limitPrice;

        bid.deductQuantity(matchQty);
        ask.deductQuantity(matchQty);

        this.observers.forEach((obs) => obs.onTradeExecuted(bid, ask, matchQty, price));

        if (bid.isFilled()) this.bids.shift();
        if (ask.isFilled()) this.asks.shift();
      } else {
        break;
      }
    }
  }
}

export class BrokerageSystem {
  private orderBooks = new Map<string, OrderBook>();
  private logger = new TransactionLogger();

  public placeOrder(order: Order): void {
    let book = this.orderBooks.get(order.symbol);
    if (!book) {
      book = new OrderBook(order.symbol);
      book.addObserver(this.logger);
      this.orderBooks.set(order.symbol, book);
    }
    book.addOrder(order);
  }

  public cancelOrder(symbol: string, orderId: string): void {
    const book = this.orderBooks.get(symbol);
    if (book) book.cancelOrder(orderId);
  }
}

export function runDriver(): void {
  const system = new BrokerageSystem();
  const buy = new Order("O-1", "User-TS", "MSFT", OrderType.LIMIT, OrderSide.BUY, 20, 310);
  const sell = new Order("O-2", "Counter", "MSFT", OrderType.LIMIT, OrderSide.SELL, 20, 305);

  const cmd1 = new PlaceOrderCommand(system, buy);
  const cmd2 = new PlaceOrderCommand(system, sell);

  cmd1.execute();
  cmd2.execute();
}


// Run the demo (directly executable).
runDriver();
`;

const pythonCode = `# ─── PYTHON BLUEPRINT ─────────────────────────────────────────────────────────
import itertools
import threading
from enum import Enum

class OrderType(Enum):
    MARKET = 1
    LIMIT = 2

class OrderSide(Enum):
    BUY = 1
    SELL = 2

class Order:
    # Arrival sequence gives strict time priority even when two orders land in the same instant.
    _sequence = itertools.count(1)

    def __init__(self, order_id: str, user_id: str, symbol: str, order_type: OrderType, side: OrderSide, quantity: int, limit_price: float):
        self.id = order_id
        self.user_id = user_id
        self.symbol = symbol
        self.type = order_type
        self.side = side
        self.quantity = quantity
        self.limit_price = limit_price
        self.timestamp = next(Order._sequence)

    def deduct_quantity(self, qty: int):
        self.quantity -= qty

    def is_filled(self) -> bool:
        return self.quantity == 0

class TradeObserver:
    def on_trade_executed(self, buy_order: Order, sell_order: Order, quantity: int, price: float): pass

class TransactionLogger(TradeObserver):
    def on_trade_executed(self, buy_order: Order, sell_order: Order, quantity: int, price: float):
        print(f"[Execution] {quantity} shares of {buy_order.symbol} filled at \${price:.2f}")

class OrderCommand:
    def execute(self) -> bool: pass
    def undo(self): pass

class PlaceOrderCommand(OrderCommand):
    def __init__(self, system, order: Order):
        self.system = system
        self.order = order

    def execute(self) -> bool:
        self.system.place_order(self.order)
        return True

    def undo(self):
        self.system.cancel_order(self.order.symbol, self.order.id)

class OrderBook:
    def __init__(self, symbol: str):
        self.symbol = symbol
        self.bids = []
        self.asks = []
        self.observers = []
        self._lock = threading.Lock()

    def add_observer(self, obs: TradeObserver):
        self.observers.append(obs)

    def add_order(self, order: Order):
        with self._lock:
            if order.side == OrderSide.BUY:
                self.bids.append(order)
                self.bids.sort(key=lambda o: (-o.limit_price, o.timestamp))
            else:
                self.asks.append(order)
                self.asks.sort(key=lambda o: (o.limit_price, o.timestamp))
            self._match_orders()

    def cancel_order(self, order_id: str):
        with self._lock:
            self.bids = [o for o in self.bids if o.id != order_id]
            self.asks = [o for o in self.asks if o.id != order_id]

    def _match_orders(self):
        while self.bids and self.asks:
            bid = self.bids[0]
            ask = self.asks[0]

            if bid.limit_price >= ask.limit_price:
                match_qty = min(bid.quantity, ask.quantity)
                # The earlier (resting) order sets the price, so the incoming order gets any price improvement.
                price = bid.limit_price if bid.timestamp < ask.timestamp else ask.limit_price

                bid.deduct_quantity(match_qty)
                ask.deduct_quantity(match_qty)

                for obs in self.observers:
                    obs.on_trade_executed(bid, ask, match_qty, price)

                if bid.is_filled(): self.bids.pop(0)
                if ask.is_filled(): self.asks.pop(0)
            else:
                break

class BrokerageSystem:
    def __init__(self):
        self.order_books = {}
        self.logger = TransactionLogger()
        self._lock = threading.Lock()

    def place_order(self, order: Order):
        with self._lock:
            if order.symbol not in self.order_books:
                book = OrderBook(order.symbol)
                book.add_observer(self.logger)
                self.order_books[order.symbol] = book
            book = self.order_books[order.symbol]
        book.add_order(order)

    def cancel_order(self, symbol: str, order_id: str):
        book = self.order_books.get(symbol)
        if book:
            book.cancel_order(order_id)
if __name__ == "__main__":
    print("=== Stock Brokerage Matching Engine ===")
    system = BrokerageSystem()

    # Placing matching limit orders
    print("\\n--- Client places Limit Bid ---")
    buy_order = Order("ORD-1", "User-A", "AAPL", OrderType.LIMIT, OrderSide.BUY, 50, 150.00)
    cmd1 = PlaceOrderCommand(system, buy_order)
    cmd1.execute()

    print("\\n--- Client places overlapping Limit Ask (Causes Match) ---")
    sell_order = Order("ORD-2", "User-B", "AAPL", OrderType.LIMIT, OrderSide.SELL, 30, 149.50)
    cmd2 = PlaceOrderCommand(system, sell_order)
    cmd2.execute()
`;

export const content: ProblemContent = {
  slug: "29-stock-brokerage",
  quickCard: {
    kind: "lld",
    entities: [
      "BrokerageSystem",
      "OrderBook",
      "Order",
      "TradeObserver",
      "TransactionLogger",
      "OrderCommand",
      "PlaceOrderCommand",
    ],
    patterns: [
      { pattern: "Command", where: "`PlaceOrderCommand` wraps order placement behind `execute()` and `undo()`, where undo cancels the order through the same system entry point." },
      { pattern: "Observer", where: "`TransactionLogger` implements `TradeObserver`, so `onTradeExecuted` fires without logging code inside the matcher." },
    ],
    keyIdea: "Each ticker owns an `OrderBook` with a max-priority queue of bids and a min-priority queue of asks, ties broken by timestamp. The sweep matches while best bid meets best ask and fills at the resting order's price, so the incoming order can only get price improvement.",
    hazard: "Threads placing, crossing and cancelling on one ticker corrupting the heaps. `OrderBook` holds `bookLock` across `addOrder`, `cancelOrder` and `matchOrders`, and the lock is per symbol so a busy ticker never blocks others.",
    extensions: [
      "Support market orders by matching against the best opposite price until filled.",
      "Add a `ModifyOrderCommand` that reuses the same audit trail as place and cancel.",
      "Add a `Portfolio` updated by a `TradeObserver` on each fill.",
    ],
  },
  lldDepth: {
    probes: [
      {
        question: "Add real market order support. What do you touch and what is the trap?",
        answer: "OrderType already has MARKET, but OrderBook.matchOrders ignores it and compares limitPrice only. Give a market order an infinite price for a buy and zero for a sell inside addOrder, or skip the price test for it. It then sweeps the best opposite price until filled. The trap is leftover quantity, since a market order must not rest in bids or asks, so after matching remove it from the queue. Otherwise it stays as a resting order at a fake price.",
        level: "senior",
      },
      {
        question: "A buy and a sell arrive at the same moment on the same ticker. How is price and priority decided?",
        answer: "OrderBook.addOrder takes bookLock, so the two calls run one after the other. Each Order gets a timestamp from the static AtomicLong SEQUENCE in its constructor, so the order that was created first has strict priority even in the same millisecond. In matchOrders the execution price is the limit price of the order with the smaller timestamp, the resting one. One catch is that the sequence is taken at construction, not at lock acquisition, so creation order can differ from book arrival order.",
        level: "staff",
      },
      {
        question: "A client cancels while their order is being matched. What can they observe?",
        answer: "PlaceOrderCommand.undo calls BrokerageSystem.cancelOrder, which calls OrderBook.cancelOrder under the same bookLock as matching. So the cancel waits for the sweep to finish. If the order was fully filled, it is already polled and removeIf finds nothing, but the system still prints Order Canceled. A partly filled order loses only its remainder. Return a boolean from OrderBook.cancelOrder so the caller can tell cancelled from already filled.",
        level: "senior",
      },
      {
        question: "Observers run inside matchOrders. What does that cost?",
        answer: "onTradeExecuted is called while bookLock is held, so a slow TransactionLogger or a Portfolio updater blocks every other add and cancel on that ticker, and the observer sees mutable Order objects whose quantity is already reduced. Collect Trade records into a list inside the loop, then notify after unlock, and pass immutable values. The price is losing the tight link between match and notification, so the order of notifications needs a sequence number.",
        level: "staff",
      },
      {
        question: "Why is the lock per symbol, and what breaks when one ticker is hot?",
        answer: "BrokerageSystem keeps one OrderBook per symbol in a ConcurrentHashMap, each with its own bookLock, so AAPL and MSFT never contend. A hot ticker serializes everything on one lock, which is correct for price time priority but caps throughput. The usual answer is a single threaded matching loop per symbol fed by a queue, which removes lock cost and gives a replayable event log. Do not split one book across locks, since that breaks priority.",
        level: "staff",
      },
      {
        question: "How does cancel scale as the book gets deep?",
        answer: "OrderBook.cancelOrder uses removeIf on both PriorityQueues, which scans every resting order and rebuilds heap order, so it is O(n) per cancel under the lock. At 10x depth cancels dominate. Add a Map from orderId to Order, mark the order cancelled, and have matchOrders skip cancelled heads lazily when it peeks. That makes cancel O(1) at the cost of dead entries sitting in the heaps until they surface.",
        level: "senior",
      },
      {
        question: "How do you test price time priority and partial fills deterministically?",
        answer: "Build Order objects directly and add them to one OrderBook with a recording TradeObserver, no threads needed. Place two bids at the same price, then a sell that is larger than the first, and assert the earlier bid fills first, execution uses the resting price, and the remainder rests in asks. The SEQUENCE counter makes the order explicit, so tests are repeatable. Add a threaded test only for cancel against match and assert no negative quantities.",
        level: "senior",
      },
    ],
  },
  title: "Stock Brokerage System",
  order: 29,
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
              <li><strong>Sorted Bid/Ask Order Books</strong>: Manage isolated order books per ticker symbol using double sorted priority queues (Price-time priority matching).</li>
              <li><strong>Price-Time Execution Engine</strong>: Match orders deterministically when Bid limit price {">="} Ask limit price.</li>
              <li><strong>Command Transactions (Command Pattern)</strong>: Encapsulate order placement as a command with <code>execute()</code> and <code>undo()</code>, where undo cancels the order. Modify commands are an extension.</li>
              <li><strong>Observer Notifications</strong>: Enable observers to listen to matched trade executions and notify users dynamically.</li>
            </ul>
          </section>
          <section>
            <h3>Explicit Boundaries (Out-of-Scope)</h3>
            <ul>
              <li><strong>No Real Exchange Connectivity (FIX Protocol)</strong>: Bypasses direct network socket links to NASDAQ, NYSE, or external clearing firms.</li>
              <li><strong>No Advanced Margin Lending Algorithms</strong>: Bypasses complex margin interest rates or automatic collateral liquidation sweeps.</li>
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
          <p>The brokerage maps each ticker to its own order book, which holds the bid and ask priority queues under a lock and notifies trade observers on every fill. Orders enter through a place command whose undo cancels the order. Field and method names mirror the code blueprint.</p>
          <AsciiDiagram diagram={`
Stock Brokerage  ·  UML Class Diagram
========================================================================================================

                      ┌───────────────────────────────────────┐
                      │            BrokerageSystem            │
                      ├───────────────────────────────────────┤
                      │ - orderBooks: Map<String, OrderBook>  │
                      │ - logger: TransactionLogger           │
                      ├───────────────────────────────────────┤
                      │ + placeOrder(order): void             │
                      │ + cancelOrder(symbol, orderId): void  │
                      └───────────────────┬───────────────────┘
                                          │ owns per symbol
                                          ▼
                 ┌────────────────────────────────────────────────┐
                 │                   OrderBook                    │
                 ├────────────────────────────────────────────────┤
                 │ - symbol: String                               │
                 │ - bids: PriorityQueue<Order>  «max by price»   │
                 │ - asks: PriorityQueue<Order>  «min by price»   │
                 │ - bookLock: ReentrantLock                      │
                 │ - observers: List<TradeObserver>               │
                 ├────────────────────────────────────────────────┤
                 │ + addOrder(order): void  «sync»                │
                 │ + cancelOrder(orderId): void                   │
                 │ - matchOrders(): void  «AHA price-time cross»  │
                 └────────────────────────┬───────────────────────┘
                                          │
                  ┌───────────────────────┴────────────────────────┐
                  │ matches (fills)                                │ notifies
                  ▼                                                ▼
  ┌───────────────────────────────┐          ┌───────────────────────────────────────────┐
  │             Order             │          │                «interface»                │
  ├───────────────────────────────┤          │               TradeObserver               │
  │ - id, userId, symbol: String  │          ├───────────────────────────────────────────┤
  │ - type: OrderType             │          │ + onTradeExecuted(buy, sell, qty, price)  │
  │ - side: OrderSide             │          └─────────────────────△─────────────────────┘
  │ - quantity: int               │                                ┊
  │ - limitPrice: double          │                                ┊
  │ - timestamp: long             │                                ┊
  ├───────────────────────────────┤                                ┊
  │ + deductQuantity(qty): void   │                                ┊
  │ + isFilled(): boolean         │                     implements ┊
  └───────────────────────────────┘                                ┊
                                                                   ┊
                                                                   ┊
                                                                   ┊
                                                   ┌───────────────┴──────────────┐
                                                   │      TransactionLogger       │
                                                   ├──────────────────────────────┤
                                                   │ + onTradeExecuted(..): void  │
                                                   └──────────────────────────────┘

  ┌───────────────────────┐
  │      «interface»      │
  │     OrderCommand      │
  ├───────────────────────┤
  │ + execute(): boolean  │
  │ + undo(): void        │
  └───────────△───────────┘
              ┊
   implements ┊
  ┌───────────┴────────────────┐
  │     PlaceOrderCommand      │
  ├────────────────────────────┤
  │ - system: BrokerageSystem  │
  │ - order: Order             │
  ├────────────────────────────┤
  │ + execute(): boolean       │
  │ + undo(): void             │
  └────────────────────────────┘

  ·· PlaceOrderCommand: execute() calls placeOrder, undo() calls cancelOrder

  AHA: a crossing trade executes at the RESTING order's price, so the incoming
  order can only get price improvement, never a worse fill.

  Legend:   ◆── owns    ──▶ matches/notifies    △── implements interface
`} />
          <ul>
            <li><strong>Per-symbol order books</strong>: <code>BrokerageSystem</code> isolates matching per ticker, so a busy symbol never blocks an idle one.</li>
            <li><strong>Price-time priority queues</strong>: <code>OrderBook</code> keeps bids descending and asks ascending, breaking ties by timestamp so earlier orders fill first.</li>
            <li><strong>Command and observer seams</strong>: <code>PlaceOrderCommand</code> wraps placement with an undo that cancels, and <code>TradeObserver</code> broadcasts fills without coupling the matcher to logging.</li>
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
            <li><strong>Command Design Pattern (Trading Actions)</strong>:
              <code>PlaceOrderCommand</code> turns an order placement into an object with <code>execute()</code> and <code>undo()</code>, so callers can place and later reverse an order without knowing about books. The command does not add thread safety, which comes from the book lock.
            </li>
            <li><strong>Observer Design Pattern (Trade Executions)</strong>:
              <code>OrderBook</code> broadcasts each matched trade to its <code>TradeObserver</code> list, so <code>TransactionLogger</code> can report fills without logging code inside the matcher.
            </li>
            <li><strong>Single Responsibility Principle (SRP)</strong>:
              <code>OrderBook</code> owns the queues and the crossing logic, <code>BrokerageSystem</code> routes orders to the right book, and <code>TransactionLogger</code> only reports trades.
            </li>
          </ul>
        </div>
      ),
    },
    {
      type: "algorithm",
      title: "Algorithm: Price-Time Priority Matching",
      icon: "∑",
      content: (
        <div className="stack-md">
          <p>The heart of the system is the matching engine. It must pair buyers with sellers fairly and deterministically, which the exchange world formalises as price-time priority: the best price wins, and among equal prices the order that arrived first wins.</p>
          <h3>Two Ordered Books</h3>
          <p>Bids are held in a max-priority queue keyed by limit price, so the highest buyer sits on top. Asks are held in a min-priority queue, so the cheapest seller sits on top. Both break ties on an arrival sequence number, which is what gives earlier orders their time priority.</p>
          <h3>The Matching Sweep</h3>
          <ol>
            <li>After inserting a new order, peek the top bid and the top ask.</li>
            <li>If the top bid price is at least the top ask price, the two cross and a trade happens.</li>
            <li>The fill quantity is the minimum of the two remaining quantities, and the execution price is the resting order&rsquo;s price (the one with the earlier sequence number), which rewards whoever posted liquidity first.</li>
            <li>Deduct the filled quantity from both, broadcast the trade to observers, and poll any order that reached zero.</li>
            <li>Repeat while the books still cross, and stop the instant the best bid falls below the best ask.</li>
          </ol>
          <p>The aha moment is executing at the resting order&rsquo;s price rather than the incoming order&rsquo;s. An aggressive buyer willing to pay 150 that matches an ask resting at 149.50 fills at 149.50, and an incoming seller asking 149.50 against a bid resting at 150 fills at 150. Either way the incoming order never gets a worse price than it asked for.</p>
        </div>
      ),
    },
    {
      type: "execution-workflows",
      title: "Core Execution Workflows",
      icon: "{ }",
      content: (
        <div className="stack-md">
          <h3>Limit Order Matching Sequence</h3>
          <ol>
            <li>The client executes a place command for a limit bid, which calls <code>placeOrder</code> and then <code>addOrder</code> on the AAPL book.</li>
            <li>Insert order into <code>bids</code> priority queue (sorted descending by price).</li>
            <li>Trigger matching sweep: <code>matchOrders()</code>.</li>
            <li>Compare the top bid (150.00) with the top ask (for example 149.50):
              <ol type="a">
                <li>Since bid {">="} ask, execute the match at the resting order&rsquo;s price. If the bid was resting that is 150.00, and if the ask was resting it is 149.50.</li>
                <li>Deduct filled quantities from both orders.</li>
                <li>Broadcast trade executions to observers.</li>
                <li>If either order is completely filled, remove it from queue.</li>
              </ol>
            </li>
            <li>Repeat scan until prices no longer overlap.</li>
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
            Many threads may place, cross and cancel orders on the same ticker at once, so the design isolates state per symbol and guards each book with its own lock.
          </p>
          <ul>
            <li><strong>Per-symbol book lock</strong>: In Java, <code>OrderBook</code> holds a <code>ReentrantLock</code> across <code>addOrder</code>, <code>cancelOrder</code> and the whole <code>matchOrders</code> sweep, so the heaps are never mutated mid-match and a busy ticker never blocks others. The Python blueprint uses a <code>threading.Lock</code> in the same places.</li>
            <li><strong>Safe book creation</strong>: Java creates books with <code>ConcurrentHashMap.computeIfAbsent</code> and Python guards creation with a lock on <code>BrokerageSystem</code>. Observers sit in a <code>CopyOnWriteArrayList</code> in Java.</li>
            <li><strong>TypeScript</strong>: The TypeScript blueprint is single-threaded, so it needs no lock.</li>
            <li><strong>Known limitation</strong>: Observers run while the book lock is held, so a slow observer delays that symbol. A production engine would hand trades to a queue.</li>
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
          <p>Clean reference designs demonstrating price-time priority order-matching engines in Java, TypeScript, and Python.</p>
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
          <p>A brokerage is a concurrent transaction engine built from priority queues, commands, and event broadcasts, so it shares its backbone with other fintech and queueing designs.</p>
          <h3>Related Machine Coding Problems</h3>
          <ul>
            <li><Link prefetch={false} href="/machine-coding/problems/19-digital-wallet" className="content-internal-link">Digital Wallet</Link> is the balance-and-settlement side of the same fintech story.</li>
            <li><Link prefetch={false} href="/machine-coding/problems/32-job-scheduler" className="content-internal-link">Job Scheduler</Link> is another priority-queue-driven engine that orders work deterministically.</li>
            <li><Link prefetch={false} href="/machine-coding/problems/18-notification-service" className="content-internal-link">Notification Service</Link> generalises the trade-execution notifications into a full pipeline.</li>
          </ul>
          <h3>Design Patterns Used Here</h3>
          <ul>
            <li><Link prefetch={false} href="/machine-coding/design-patterns/command" className="content-internal-link">Command</Link> encapsulates each trading action for auditing and undo.</li>
            <li><Link prefetch={false} href="/machine-coding/design-patterns/observer" className="content-internal-link">Observer</Link> broadcasts executed trades to loggers and downstream systems.</li>
          </ul>
        </div>
      ),
    },
  ],
};
