import type { ProblemContent } from "@/content/content-types";
import { CodeTabs } from "@/content/components";
import React from "react";
import { AsciiDiagram } from "@/components/ascii-diagram";
import Link from "@/components/link";

export const title = "Library Management System";
export const summary = "Design a library management system supporting book search, member checkout/return, reservation queue, and overdue penalty calculations under multiple strategies.";
export const category = "Utility";
export const difficulty = 2;
export const keyFocus = "Search & Strategy Penalty Logic";

const javaCode = `// ─── JAVA BLUEPRINT ──────────────────────────────────────────────────────────
import java.util.*;
import java.util.concurrent.*;

enum BookStatus { AVAILABLE, LOANED, RESERVED }

interface PenaltyStrategy {
    double calculateFine(long daysOverdue);
}

class StandardPenaltyStrategy implements PenaltyStrategy {
    private final double dailyRate;
    public StandardPenaltyStrategy(double dailyRate) { this.dailyRate = dailyRate; }
    @Override
    public double calculateFine(long daysOverdue) {
        return daysOverdue * dailyRate;
    }
}

class PremiumPenaltyStrategy implements PenaltyStrategy {
    private final double dailyRate;
    public PremiumPenaltyStrategy(double dailyRate) { this.dailyRate = dailyRate; }
    @Override
    public double calculateFine(long daysOverdue) {
        if (daysOverdue <= 5) {
            return daysOverdue * dailyRate;
        }
        return (5 * dailyRate) + ((daysOverdue - 5) * dailyRate * 2.0); // Double fine after 5 days
    }
}

class Book {
    private final String isbn;
    private final String title;
    private final String author;
    private BookStatus status = BookStatus.AVAILABLE;
    private final Queue<String> reservationQueue = new LinkedList<>();

    public Book(String isbn, String title, String author) {
        this.isbn = isbn;
        this.title = title;
        this.author = author;
    }

    public String getIsbn() { return isbn; }
    public String getTitle() { return title; }
    public String getAuthor() { return author; }
    public synchronized BookStatus getStatus() { return status; }
    public synchronized void setStatus(BookStatus status) { this.status = status; }

    public synchronized void reserveMember(String memberId) {
        reservationQueue.add(memberId);
        if (status == BookStatus.AVAILABLE) {
            status = BookStatus.RESERVED;
        }
    }

    public synchronized String pollReservation() {
        return reservationQueue.poll();
    }

    public synchronized boolean hasReservations() {
        return !reservationQueue.isEmpty();
    }
}

class Loan {
    private final String bookIsbn;
    private final String memberId;
    private final long issueDate;
    private final long dueDate;
    private long returnDate = 0;

    public Loan(String bookIsbn, String memberId, long issueDate, long dueDate) {
        this.bookIsbn = bookIsbn;
        this.memberId = memberId;
        this.issueDate = issueDate;
        this.dueDate = dueDate;
    }

    public String getBookIsbn() { return bookIsbn; }
    public String getMemberId() { return memberId; }
    public long getDueDate() { return dueDate; }
    public void setReturnDate(long returnDate) { this.returnDate = returnDate; }

    public double calculateFine(long now, PenaltyStrategy strategy) {
        long effectiveEnd = (returnDate > 0) ? returnDate : now;
        if (effectiveEnd > dueDate) {
            long daysOverdue = (effectiveEnd - dueDate) / (1000 * 60 * 60 * 24);
            return strategy.calculateFine(daysOverdue);
        }
        return 0.0;
    }
}

class Member {
    private final String id;
    private final String name;
    private final List<Loan> activeLoans = new ArrayList<>();
    private double unpaidFines = 0.0;

    public Member(String id, String name) {
        this.id = id;
        this.name = name;
    }

    public String getId() { return id; }
    public synchronized List<Loan> getActiveLoans() { return new ArrayList<>(activeLoans); }
    public synchronized void addLoan(Loan loan) { activeLoans.add(loan); }
    public synchronized void removeLoan(Loan loan) { activeLoans.remove(loan); }
    public synchronized double getUnpaidFines() { return unpaidFines; }
    public synchronized void addFine(double amount) { unpaidFines += amount; }
}

class LibraryService {
    private final Map<String, Book> books = new ConcurrentHashMap<>();
    private final Map<String, Member> members = new ConcurrentHashMap<>();
    private final PenaltyStrategy penaltyStrategy;

    public LibraryService(PenaltyStrategy penaltyStrategy) {
        this.penaltyStrategy = penaltyStrategy;
    }

    public void addBook(Book book) { books.put(book.getIsbn(), book); }
    public void addMember(Member member) { members.put(member.getId(), member); }

    public boolean checkoutBook(String memberId, String isbn) {
        Book book = books.get(isbn);
        Member member = members.get(memberId);
        if (book == null || member == null) return false;

        if (member.getUnpaidFines() > 50.0) {
            System.out.println("Checkout rejected: Member " + member.getId() + " has excess fines of $" + member.getUnpaidFines());
            return false;
        }

        synchronized (book) {
            if (book.getStatus() == BookStatus.AVAILABLE) {
                book.setStatus(BookStatus.LOANED);
            } else if (book.getStatus() == BookStatus.RESERVED) {
                String nextInLine = book.pollReservation();
                if (memberId.equals(nextInLine)) {
                    book.setStatus(BookStatus.LOANED);
                } else {
                    return false;
                }
            } else {
                return false;
            }

            long now = System.currentTimeMillis();
            long dueDate = now + (14L * 24 * 60 * 60 * 1000);
            Loan loan = new Loan(isbn, memberId, now, dueDate);
            member.addLoan(loan);
            System.out.println("Checkout successful: " + book.getTitle() + " lent to Member " + member.getId());
            return true;
        }
    }

    public void reserveBook(String memberId, String isbn) {
        Book book = books.get(isbn);
        Member member = members.get(memberId);
        if (book == null || member == null) return;

        book.reserveMember(memberId);
        System.out.println("Reservation successful: " + book.getTitle() + " reserved by Member " + member.getId());
    }

    public void returnBook(String memberId, String isbn, long returnTimeOverride) {
        Book book = books.get(isbn);
        Member member = members.get(memberId);
        if (book == null || member == null) return;

        Loan targetLoan = null;
        for (Loan l : member.getActiveLoans()) {
            if (l.getBookIsbn().equals(isbn)) {
                targetLoan = l;
                break;
            }
        }

        if (targetLoan == null) return;

        targetLoan.setReturnDate(returnTimeOverride);
        double fine = targetLoan.calculateFine(returnTimeOverride, penaltyStrategy);
        if (fine > 0) {
            member.addFine(fine);
            System.out.println("Overdue Book returned! Fine calculated: $" + fine);
        } else {
            System.out.println("Book returned in time. No fine.");
        }

        member.removeLoan(targetLoan);

        synchronized (book) {
            if (book.hasReservations()) {
                book.setStatus(BookStatus.RESERVED);
            } else {
                book.setStatus(BookStatus.AVAILABLE);
            }
        }
    }
}

public class LibraryDriver {
    public static void main(String[] args) {
        System.out.println("=== LIBRARY MANAGEMENT SYSTEM SIMULATION ===");
        PenaltyStrategy strategy = new PremiumPenaltyStrategy(2.0); // $2.0 per day, double after 5 days
        LibraryService library = new LibraryService(strategy);

        Book b1 = new Book("ISBN-11", "Clean Architecture", "Robert C. Martin");
        library.addBook(b1);

        Member m1 = new Member("MEM-1", "Alice");
        Member m2 = new Member("MEM-2", "Bob");
        library.addMember(m1);
        library.addMember(m2);

        // Checkout success
        library.checkoutBook("MEM-1", "ISBN-11");

        // Bob reserves the book while Alice has it
        library.reserveBook("MEM-2", "ISBN-11");

        // Alice returns it overdue by 8 days
        long now = System.currentTimeMillis();
        long eightDaysLater = now + (22L * 24 * 60 * 60 * 1000); // 14 days due + 8 days late
        library.returnBook("MEM-1", "ISBN-11", eightDaysLater);
        System.out.println("Alice unpaid fines: $" + m1.getUnpaidFines()); // 5 * 2 + 3 * 4 = $22.0
    }
}`;

const typescriptCode = `// ─── TYPESCRIPT BLUEPRINT ───────────────────────────────────────────────────
export enum BookStatus { AVAILABLE, LOANED, RESERVED }

export interface PenaltyStrategy {
  calculateFine(daysOverdue: number): number;
}

export class PremiumPenaltyStrategy implements PenaltyStrategy {
  constructor(private readonly dailyRate: number) {}
  public calculateFine(daysOverdue: number): number {
    if (daysOverdue <= 5) {
      return daysOverdue * this.dailyRate;
    }
    return (5 * this.dailyRate) + ((daysOverdue - 5) * this.dailyRate * 2.0);
  }
}

export class Book {
  public status = BookStatus.AVAILABLE;
  private reservationQueue: string[] = [];

  constructor(
    public readonly isbn: string,
    public readonly title: string,
    public readonly author: string
  ) {}

  public reserveMember(memberId: string): void {
    this.reservationQueue.push(memberId);
    if (this.status === BookStatus.AVAILABLE) {
      this.status = BookStatus.RESERVED;
    }
  }

  public pollReservation(): string | undefined {
    return this.reservationQueue.shift();
  }

  public hasReservations(): boolean {
    return this.reservationQueue.length > 0;
  }
}

export class Loan {
  public returnDate = 0;
  constructor(
    public readonly bookIsbn: string,
    public readonly memberId: string,
    public readonly issueDate: number,
    public readonly dueDate: number
  ) {}

  public calculateFine(now: number, strategy: PenaltyStrategy): number {
    const effectiveEnd = this.returnDate > 0 ? this.returnDate : now;
    if (effectiveEnd > this.dueDate) {
      const daysOverdue = Math.floor((effectiveEnd - this.dueDate) / (1000 * 60 * 60 * 24));
      return strategy.calculateFine(daysOverdue);
    }
    return 0;
  }
}

export class Member {
  public activeLoans: Loan[] = [];
  public unpaidFines = 0;

  constructor(public readonly id: string, public readonly name: string) {}

  public addLoan(loan: Loan): void { this.activeLoans.push(loan); }
  public removeLoan(loan: Loan): void {
    this.activeLoans = this.activeLoans.filter((l) => l.bookIsbn !== loan.bookIsbn);
  }
}

export class LibraryService {
  private books: Map<string, Book> = new Map();
  private members: Map<string, Member> = new Map();

  constructor(private readonly penaltyStrategy: PenaltyStrategy) {}

  public addBook(book: Book): void { this.books.set(book.isbn, book); }
  public addMember(member: Member): void { this.members.set(member.id, member); }

  public checkoutBook(memberId: string, isbn: string): boolean {
    const book = this.books.get(isbn);
    const member = this.members.get(memberId);
    if (!book || !member) return false;

    if (member.unpaidFines > 50) {
      console.log("Rejected: Fines exceed limit.");
      return false;
    }

    if (book.status === BookStatus.AVAILABLE) {
      book.status = BookStatus.LOANED;
    } else if (book.status === BookStatus.RESERVED) {
      const next = book.pollReservation();
      if (next === memberId) {
        book.status = BookStatus.LOANED;
      } else {
        return false;
      }
    } else {
      return false;
    }

    const now = Date.now();
    const dueDate = now + 14 * 24 * 60 * 60 * 1000;
    const loan = new Loan(isbn, memberId, now, dueDate);
    member.addLoan(loan);
    console.log("Book checked out successfully to Member " + memberId);
    return true;
  }

  public reserveBook(memberId: string, isbn: string): void {
    const book = this.books.get(isbn);
    const member = this.members.get(memberId);
    if (!book || !member) return;

    book.reserveMember(memberId);
    console.log("Reservation successful: Book reserved by Member " + memberId);
  }

  public returnBook(memberId: string, isbn: string, returnTimeOverride: number): void {
    const book = this.books.get(isbn);
    const member = this.members.get(memberId);
    if (!book || !member) return;

    const loan = member.activeLoans.find((l) => l.bookIsbn === isbn);
    if (!loan) return;

    loan.returnDate = returnTimeOverride;
    const fine = loan.calculateFine(returnTimeOverride, this.penaltyStrategy);
    member.unpaidFines += fine;

    member.removeLoan(loan);

    if (book.hasReservations()) {
      book.status = BookStatus.RESERVED;
    } else {
      book.status = BookStatus.AVAILABLE;
    }
    console.log("Book returned by " + memberId + ". Current unpaid fines: $" + member.unpaidFines);
  }
}

// ─── DRIVER EXECUTION ───────────────────────────────────────────────────────
export function runDriver(): void {
  console.log("=== RUNNING LIBRARY MANAGEMENT DRIVER ===");
  const penalty = new PremiumPenaltyStrategy(2);
  const service = new LibraryService(penalty);

  const book = new Book("978-0134494166", "Clean Architecture", "Robert C. Martin");
  service.addBook(book);

  const member = new Member("M-101", "Alice");
  service.addMember(member);

  service.checkoutBook("M-101", "978-0134494166");

  const member2 = new Member("M-102", "Bob");
  service.addMember(member2);
  service.reserveBook("M-102", "978-0134494166");

  const overdueTime = Date.now() + 22 * 24 * 60 * 60 * 1000; // 8 days overdue
  service.returnBook("M-101", "978-0134494166", overdueTime);
}


// Run the demo (directly executable).
runDriver();
`;

const pythonCode = `# ─── PYTHON BLUEPRINT ─────────────────────────────────────────────────────────
import time
from enum import Enum
from threading import Lock, RLock

class BookStatus(Enum):
    AVAILABLE = 1
    LOANED = 2
    RESERVED = 3

class PenaltyStrategy:
    def calculate_fine(self, days_overdue: int) -> float:
        pass

class PremiumPenaltyStrategy(PenaltyStrategy):
    def __init__(self, daily_rate: float):
        self.daily_rate = daily_rate

    def calculate_fine(self, days_overdue: int) -> float:
        if days_overdue <= 5:
            return days_overdue * self.daily_rate
        return (5 * self.daily_rate) + ((days_overdue - 5) * self.daily_rate * 2.0)

class Book:
    def __init__(self, isbn: str, title: str, author: str):
        self.isbn = isbn
        self.title = title
        self.author = author
        self.status = BookStatus.AVAILABLE
        self.reservation_queue = []
        # Reentrant: checkout_book / return_book hold this lock, then call
        # poll_reservation() / has_reservations() which re-acquire it. Java intrinsic
        # locks are reentrant; Python's Lock is not, so use RLock to match.
        self._lock = RLock()

    def reserve_member(self, member_id: str):
        with self._lock:
            self.reservation_queue.append(member_id)
            if self.status == BookStatus.AVAILABLE:
                self.status = BookStatus.RESERVED

    def poll_reservation(self) -> str | None:
        with self._lock:
            if self.reservation_queue:
                return self.reservation_queue.pop(0)
            return None

    def has_reservations(self) -> bool:
        with self._lock:
            return len(self.reservation_queue) > 0

class Loan:
    def __init__(self, book_isbn: str, member_id: str, issue_date: int, due_date: int):
        self.book_isbn = book_isbn
        self.member_id = member_id
        self.issue_date = issue_date
        self.due_date = due_date
        self.return_date = 0

    def calculate_fine(self, now: int, strategy: PenaltyStrategy) -> float:
        effective_end = self.return_date if self.return_date > 0 else now
        if effective_end > self.due_date:
            days_overdue = int((effective_end - self.due_date) / (1000 * 60 * 60 * 24))
            return strategy.calculate_fine(days_overdue)
        return 0.0

class Member:
    def __init__(self, member_id: str, name: str):
        self.id = member_id
        self.name = name
        self.active_loans = []
        self.unpaid_fines = 0.0
        self._lock = Lock()

    def add_loan(self, loan: Loan):
        with self._lock:
            self.active_loans.append(loan)

    def remove_loan(self, loan: Loan):
        with self._lock:
            self.active_loans = [l for l in self.active_loans if l.book_isbn != loan.book_isbn]

class LibraryService:
    def __init__(self, penalty_strategy: PenaltyStrategy):
        self.books = {}
        self.members = {}
        self.penalty_strategy = penalty_strategy
        self._lock = Lock()

    def add_book(self, book: Book):
        self.books[book.isbn] = book

    def add_member(self, member: Member):
        self.members[member.id] = member

    def checkout_book(self, member_id: str, isbn: str) -> bool:
        book = self.books.get(isbn)
        member = self.members.get(member_id)
        if not book or not member:
            return False

        if member.unpaid_fines > 50.0:
            return False

        with book._lock:
            if book.status == BookStatus.AVAILABLE:
                book.status = BookStatus.LOANED
            elif book.status == BookStatus.RESERVED:
                next_member = book.poll_reservation()
                if next_member == member_id:
                    book.status = BookStatus.LOANED
                else:
                    return False
            else:
                return False

            now = int(time.time() * 1000)
            due_date = now + (14 * 24 * 60 * 60 * 1000)
            loan = Loan(isbn, member_id, now, due_date)
            member.add_loan(loan)
            return True

    def reserve_book(self, member_id: str, isbn: str):
        book = self.books.get(isbn)
        member = self.members.get(member_id)
        if not book or not member:
            return

        book.reserve_member(member_id)
        print(f"Reservation successful: Book reserved by Member {member_id}")

    def return_book(self, member_id: str, isbn: str, return_time_override: int):
        book = self.books.get(isbn)
        member = self.members.get(member_id)
        if not book or not member:
            return

        target_loan = None
        for l in member.active_loans:
            if l.book_isbn == isbn:
                target_loan = l
                break

        if not target_loan:
            return

        target_loan.return_date = return_time_override
        fine = target_loan.calculate_fine(return_time_override, self.penalty_strategy)
        member.unpaid_fines += fine
        member.remove_loan(target_loan)

        with book._lock:
            if book.has_reservations():
                book.status = BookStatus.RESERVED
            else:
                book.status = BookStatus.AVAILABLE

if __name__ == "__main__":
    print("=== RUNNING LIBRARY PYTHON DRIVER ===")
    strategy = PremiumPenaltyStrategy(2.0)
    library = LibraryService(strategy)

    b1 = Book("ISBN-11", "Clean Architecture", "Robert C. Martin")
    library.add_book(b1)

    m1 = Member("MEM-1", "Alice")
    library.add_member(m1)

    library.checkout_book("MEM-1", "ISBN-11")

    m2 = Member("MEM-2", "Bob")
    library.add_member(m2)
    library.reserve_book("MEM-2", "ISBN-11")

    now_ms = int(time.time() * 1000)
    eight_days_late = now_ms + (22 * 24 * 60 * 60 * 1000)

    library.return_book("MEM-1", "ISBN-11", eight_days_late)
    print(f"Alice fine outstanding: \${m1.unpaid_fines}")
`;

export const content: ProblemContent = {
  slug: "12-library-management",
  quickCard: {
    kind: "lld",
    entities: [
      "LibraryService",
      "Book",
      "Member",
      "Loan",
      "BookStatus",
      "PenaltyStrategy",
      "StandardPenaltyStrategy",
      "PremiumPenaltyStrategy",
    ],
    patterns: [
      { pattern: "Strategy", where: "`PenaltyStrategy` swaps flat `StandardPenaltyStrategy` and tiered `PremiumPenaltyStrategy` without touching the return flow." },
      { pattern: "Lazy penalty calculation", where: "`Loan.calculateFine` runs only on return, so no nightly job bumps fines on untouched books." },
      { pattern: "FIFO reservation queue", where: "`Book.reservationQueue` holds waiting members, and a return marks the book RESERVED for the head." },
    ],
    keyIdea: "Compute fines lazily on return. `Loan.calculateFine` converts the overdue gap to whole days and hands it to the `PenaltyStrategy`. A returned book with waiters becomes RESERVED for the queue head instead of AVAILABLE.",
    hazard: "Two members checking out the last copy. The status check, the flip to LOANED and the reservation poll all run inside `synchronized (book)`, so locking is per book and other titles proceed in parallel.",
    extensions: [
      "Support several copies per ISBN with a copy entity, so status and loans are tracked per copy.",
      "Notify the reserved head on return and expire the hold after a deadline so the queue keeps moving.",
      "Add a grace period or per-loan fine cap as a new `PenaltyStrategy`.",
    ],
  },
  title: "Library Management System",
  order: 12,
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
              <li><strong>Dynamic Book Search</strong>: Filter books by Title, Author, or ISBN index configurations.</li>
              <li><strong>Checkout and Return</strong>: Support checkout and return pipelines including automatic penalty fine audits.</li>
              <li><strong>FIFO Book Reservations</strong>: Per-book reservation queues holding copies for waiting list members in FIFO order.</li>
              <li><strong>Outstanding Fine Blocks</strong>: Block member book checkouts if total unpaid fines exceed configurable limits (e.g. $50).</li>
            </ul>
          </section>
          <section>
            <h3>Explicit Boundaries (Out-of-Scope)</h3>
            <ul>
              <li><strong>No Real Physical Locker Interfacing</strong>: Hardware scanners, shelf location tags, or physical locker triggers are mocked behind clean API classes.</li>
              <li><strong>No External Payment Gateway</strong>: Overdue fine payments are resolved internally on account sheets rather than integrating with card processors.</li>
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
          <p>The service owns the book and member registries and delegates fine maths to a pluggable penalty strategy. A member holds active loans and a running fine balance, a book carries its status and a FIFO reservation queue, and each loan knows how to compute its own overdue fine. Every field and method mirrors the code blueprint.</p>
          <AsciiDiagram diagram={`
Library Management System  ·  UML Class Diagram
================================================================================================

                                               ┌──────────────────────────────────────┐
                                               │            LibraryService            │
                                               ├──────────────────────────────────────┤
                                               │ - books: Map<String, Book>           │
                                               │ - members: Map<String, Member>       │
                                               │ - penaltyStrategy: PenaltyStrategy   │
                                               ├──────────────────────────────────────┤
                                               │ + checkoutBook(member, isbn): bool   │
                                               │ + reserveBook(member, isbn): void    │
                                               │ + returnBook(member, isbn, t): void  │
                                               └───────────────────┬──────────────────┘
                                                                   │
                      ┌────────────────────────────────────────────┼────────────────────────────────────────────┐
                      │                                            │                                            │
                      ▼                                            ▼                                            ▼
  ┌──────────────────────────────────────┐          ┌────────────────────────────┐          ┌───────────────────────────────────────┐
  │                 Book                 │          │           Member           │          │              «interface»              │
  ├──────────────────────────────────────┤          ├────────────────────────────┤          │            PenaltyStrategy            │
  │ - isbn: String                       │          │ - id: String               │          ├───────────────────────────────────────┤
  │ - title: String                      │          │ - name: String             │          │ + calculateFine(daysOverdue): double  │
  │ - author: String                     │          │ - activeLoans: List<Loan>  │          └─────────────────△─────────────────────┘
  │ - status: BookStatus                 │          │ - unpaidFines: double      │                            ┊
  │ - reservationQueue: Queue<String>    │          ├────────────────────────────┤                            ┊
  ├──────────────────────────────────────┤          │ + addLoan(l): void         │                            ┊
  │ + reserveMember(id): void  «sync»    │          │ + addFine(amt): void       │                            ┊
  │ + pollReservation(): String  «sync»  │          └──────────────┬─────────────┘                            ┊
  └──────────────────────────────────────┘                         │                                          ┊
                                                                   │                                          ┊
                                                                   │                                          ┊
                                                                   │                                          ┊ implements  (Strategy pattern)
                                                                   │                                          ┊
                                                                   │                    ┌─────────────────────┴───────────────────────┐
                                                                   │                    ┊                                             ┊
                                                                   │          ┌─────────────────────────────┐      ┌─────────────────────────────┐
                                                                   │          │   StandardPenaltyStrategy   │      │   PremiumPenaltyStrategy    │
                                                                   │          ├─────────────────────────────┤      ├─────────────────────────────┤
                                                                   │          │ - dailyRate: double         │      │ - dailyRate: double         │
                                                                   │          ├─────────────────────────────┤      ├─────────────────────────────┤
                                                                   │          │ + calculateFine(d): double  │      │ + calculateFine(d): double  │
                                                                   │          └─────────────────────────────┘      └─────────────────────────────┘
                                                                   │
                                                                   │ has many
                                                                   ▼
                                               ┌──────────────────────────────────────┐
                                               │                 Loan                 │
                                               ├──────────────────────────────────────┤
                                               │ - bookIsbn: String                   │
                                               │ - memberId: String                   │
                                               │ - dueDate: long                      │
                                               │ - returnDate: long                   │
                                               ├──────────────────────────────────────┤
                                               │ + calculateFine(now, strat): double  │
                                               └──────────────────────────────────────┘

               ┌────────────┐
               │   «enum»   │
               │ BookStatus │
               ├────────────┤
               │ AVAILABLE  │
               │ LOANED     │
               │ RESERVED   │
               └────────────┘

  AHA: fines are computed lazily on return (daysOverdue -> strategy), not by a nightly
  job. Returns hand the book to the FIFO reservation head (RESERVED) before AVAILABLE;
  members over the fine limit are blocked from new checkouts.

  Legend:   ◆── owns / maps    ┄▶ delegates    △── implements interface    ·· uses enum
`} />
          <ul>
            <li><strong>Book status and reservation queue</strong>: each <code>Book</code> tracks AVAILABLE, LOANED, or RESERVED plus a FIFO queue, so the next waiting member is served in order on return.</li>
            <li><strong>Self-contained loans</strong>: a <code>Loan</code> holds its own issue, due, and return dates and computes its fine through the strategy, so penalty logic never leaks into the member.</li>
            <li><strong>Pluggable penalties</strong>: <code>StandardPenaltyStrategy</code> and <code>PremiumPenaltyStrategy</code> share one interface, so tiered or flat fines swap without touching checkout.</li>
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
            <li><strong>Strategy Pattern (Fine Policy)</strong>:
              Decouples dynamic penalty calculators (standard flat rate vs. premium tiered multipliers) from checkout logs, satisfying the Open-Closed Principle (OCP).
            </li>
            <li><strong>Lazy Penalty Calculator Pattern</strong>:
              Instead of running background cron schedulers to increment fines daily, overdue penalties are resolved lazily on book return actions, preventing redundant CPU cycles.
            </li>
            <li><strong>Single Responsibility Principle (SRP)</strong>:
              <code>Book</code> tracks individual cell parameters. <code>Loan</code> computes overdue date penalties. <code>LibraryService</code> controls checkout operations.
            </li>
          </ul>
        </div>
      ),
    },
    {
      type: "algorithm",
      title: "Algorithm: Lazy Overdue Fines & FIFO Reservations",
      icon: "∑",
      content: (
        <div className="stack-md">
          <h3>Computing fines lazily instead of nightly</h3>
          <p>
            A naive library would run a nightly job that bumps every overdue fine by a day. That wastes work on books nobody touches and spreads fine logic across a scheduler. The cleaner approach computes the fine only when it matters, on return. The loan subtracts the due date from the effective end date, converts the gap to whole days overdue, and feeds that into the penalty strategy. One book that is years overdue costs exactly one calculation when it finally comes back.
          </p>
          <p>
            The tiered premium strategy shows why this lives behind an interface. It charges the base rate for the first five days and double after that, so the fine is the base rate times the capped early days plus double the rate times the remaining days. A flat strategy is just the rate times days. Swapping policies never touches the return flow.
          </p>
          <h3>Fair hand-off through a FIFO reservation queue</h3>
          <p>
            When a loaned book is wanted by others, each requester joins a first-in-first-out queue on that book. On return, if anyone is waiting, the book moves to RESERVED and the head of the queue gets the right to check it out next, which prevents a popular title from being grabbed by whoever happens to poll first. Only when the queue is empty does the book fall back to AVAILABLE.
          </p>
          <ol>
            <li>On return, set the loan&rsquo;s return date and ask its strategy for the fine, then add it to the member&rsquo;s balance.</li>
            <li>If the book has reservations, mark it RESERVED and hold it for the queue head, otherwise mark it AVAILABLE.</li>
            <li>Block a member&rsquo;s new checkouts while unpaid fines exceed the configured limit.</li>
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
          <h3>Checkout Pipeline</h3>
          <ol>
            <li>Member triggers <code>checkoutBook(memberId, isbn)</code>.</li>
            <li>Check member fine standing (block if &gt; $50).</li>
            <li>Acquire exclusive book lock:
              <ol type="a">
                <li>If book is AVAILABLE, set status to LOANED.</li>
                <li>If book is RESERVED, poll reservation queue. If next member matches requesting member, set status to LOANED; else return false.</li>
              </ol>
            </li>
            <li>Build new <code>Loan</code>, add to member record list, release lock, and return true.</li>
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
            When multiple members attempt to check out the final available copy of a popular book simultaneously, race conditions can cause double lending:
          </p>
          <ul>
            <li><strong>Fine-Grained Monitor Locks</strong>: Wrap status validations and reservation queue polling in synchronized blocks or thread Mutexes per-book, allowing operations on different books to run in parallel.</li>
            <li><strong>Concurrent Collections</strong>: House system directories in thread-safe <code>ConcurrentHashMap</code> to prevent state leaks.</li>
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
          <p>Highly robust reference designs showing lazy fine calculation, FIFO reservations, and per-book locking in Java, TypeScript, and Python.</p>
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
          <p>The library is a lending-and-inventory problem: track availability, queue demand fairly, and price overdue use with a swappable policy. The same shape appears across rental and booking systems.</p>
          <h3>Related Machine Coding Problems</h3>
          <ul>
            <li><Link prefetch={false} href="/machine-coding/problems/34-car-rental-system" className="content-internal-link">Car Rental System</Link> is the close cousin: reserve a unit, return it, and bill for the period.</li>
            <li><Link prefetch={false} href="/machine-coding/problems/16-hotel-booking" className="content-internal-link">Hotel Booking System</Link> manages availability and reservations over date ranges.</li>
            <li><Link prefetch={false} href="/machine-coding/problems/01-parking-lot" className="content-internal-link">Parking Lot</Link> shares the strategy-based pricing and resource allocation model.</li>
          </ul>
          <h3>Design Patterns Used Here</h3>
          <ul>
            <li><Link prefetch={false} href="/machine-coding/design-patterns/strategy" className="content-internal-link">Strategy</Link> makes the overdue penalty policy swappable.</li>
          </ul>
          <h3>Core Concepts</h3>
          <ul>
            <li><Link prefetch={false} href="/system-design/core-concepts/34-idempotency-and-exactly-once-effects" className="content-internal-link">Idempotency and Exactly-Once Effects</Link> helps keep a retried return from charging a fine twice.</li>
          </ul>
        </div>
      ),
    },
  ],
};
