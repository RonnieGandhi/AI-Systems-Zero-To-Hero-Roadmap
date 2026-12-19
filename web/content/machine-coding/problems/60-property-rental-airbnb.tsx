import type { ProblemContent } from "@/content/content-types";
import { CodeTabs } from "@/content/components";
import React from "react";
import { AsciiDiagram } from "@/components/ascii-diagram";
import Link from "@/components/link";

export const title = "Property Rental (Airbnb)";
export const summary = "Design a property rental platform supporting listing management, availability calendar, search by location/dates/guests, booking with payment hold, and host/guest review exchange.";
export const category = "Marketplace";
export const difficulty = 3;
export const keyFocus = "Search, Booking Consistency";

const javaCode = `// ─── JAVA BLUEPRINT ──────────────────────────────────────────────────────────
import java.time.LocalDate;
import java.time.temporal.ChronoUnit;
import java.util.*;
import java.util.concurrent.*;
import java.util.concurrent.atomic.AtomicInteger;
import java.util.concurrent.atomic.AtomicLong;
import java.util.concurrent.locks.ReentrantLock;
import java.util.function.LongSupplier;

enum BookingStatus {
    PENDING_HOLD, CONFIRMED, COMPLETED, CANCELLED
}

class DateRange {
    private final LocalDate checkIn;
    private final LocalDate checkOut;

    public DateRange(LocalDate checkIn, LocalDate checkOut) {
        if (checkIn == null || checkOut == null || !checkIn.isBefore(checkOut)) {
            throw new IllegalArgumentException("Invalid dates: checkIn must be before checkOut.");
        }
        this.checkIn = checkIn;
        this.checkOut = checkOut;
    }

    public LocalDate getCheckIn() { return checkIn; }
    public LocalDate getCheckOut() { return checkOut; }

    public boolean overlaps(DateRange other) {
        return this.checkIn.isBefore(other.checkOut) && other.checkIn.isBefore(this.checkOut);
    }

    public long durationDays() {
        return ChronoUnit.DAYS.between(checkIn, checkOut);
    }
}

class Listing {
    private final String id;
    private final String hostId;
    private final String title;
    private final double latitude;
    private final double longitude;
    private final double basePricePerNight;
    private final int capacity;

    public Listing(String id, String hostId, String title, double latitude, double longitude, double basePricePerNight, int capacity) {
        this.id = id;
        this.hostId = hostId;
        this.title = title;
        this.latitude = latitude;
        this.longitude = longitude;
        this.basePricePerNight = basePricePerNight;
        this.capacity = capacity;
    }

    public String getId() { return id; }
    public String getHostId() { return hostId; }
    public String getTitle() { return title; }
    public double getLatitude() { return latitude; }
    public double getLongitude() { return longitude; }
    public double getBasePricePerNight() { return basePricePerNight; }
    public int getCapacity() { return capacity; }
}

class Booking {
    private final String id;
    private final String listingId;
    private final String guestId;
    private final DateRange dateRange;
    private final double totalAmount;
    private final long expiresAt;
    private BookingStatus status;
    private String paymentHoldId;

    public Booking(String id, String listingId, String guestId, DateRange dateRange, double totalAmount, long expiresAt) {
        this.id = id;
        this.expiresAt = expiresAt;
        this.listingId = listingId;
        this.guestId = guestId;
        this.dateRange = dateRange;
        this.totalAmount = totalAmount;
        this.status = BookingStatus.PENDING_HOLD;
    }

    public String getId() { return id; }
    public String getListingId() { return listingId; }
    public String getGuestId() { return guestId; }
    public DateRange getDateRange() { return dateRange; }
    public double getTotalAmount() { return totalAmount; }
    public long getExpiresAt() { return expiresAt; }

    // A live hold or a confirmed or completed stay blocks its dates. Cancelled and lapsed holds do not.
    public synchronized boolean blocksDates(long now) {
        return status == BookingStatus.CONFIRMED
                || status == BookingStatus.COMPLETED
                || (status == BookingStatus.PENDING_HOLD && now < expiresAt);
    }

    public synchronized BookingStatus getStatus() { return status; }
    public synchronized void setStatus(BookingStatus status) { this.status = status; }
    public synchronized String getPaymentHoldId() { return paymentHoldId; }
    public synchronized void setPaymentHoldId(String paymentHoldId) { this.paymentHoldId = paymentHoldId; }
}

class Review {
    private final String authorId;
    private final String targetId;
    private final int rating;
    private final String comment;

    public Review(String authorId, String targetId, int rating, String comment) {
        this.authorId = authorId;
        this.targetId = targetId;
        this.rating = rating;
        this.comment = comment;
    }

    public String getAuthorId() { return authorId; }
    public String getTargetId() { return targetId; }
    public int getRating() { return rating; }
    public String getComment() { return comment; }
}

class DynamicPricingEngine {
    public static double calculatePrice(Listing listing, DateRange range) {
        double total = 0.0;
        LocalDate current = range.getCheckIn();
        while (current.isBefore(range.getCheckOut())) {
            double price = listing.getBasePricePerNight();
            // Weekend surcharge (+20% for Friday/Saturday)
            if (current.getDayOfWeek() == java.time.DayOfWeek.FRIDAY || current.getDayOfWeek() == java.time.DayOfWeek.SATURDAY) {
                price *= 1.2;
            }
            // Seasonal surcharge (+15% during peak months June/December)
            int month = current.getMonthValue();
            if (month == 6 || month == 12) {
                price *= 1.15;
            }
            total += price;
            current = current.plusDays(1);
        }
        // Multi-night discount: 7+ nights gets 10% off
        long nights = range.durationDays();
        if (nights >= 7) {
            total *= 0.9;
        }
        return Math.round(total * 100.0) / 100.0;
    }
}

class PropertyRentalService {
    private static final long HOLD_MILLIS = 15L * 60 * 1000;
    private final LongSupplier clock;
    private final ConcurrentHashMap<String, Listing> listings = new ConcurrentHashMap<>();
    private final ConcurrentHashMap<String, List<Booking>> listingBookings = new ConcurrentHashMap<>();
    private final ConcurrentHashMap<String, ReentrantLock> listingLocks = new ConcurrentHashMap<>();
    private final ConcurrentHashMap<String, Booking> bookingsById = new ConcurrentHashMap<>();
    
    // Mutual blind review repository: BookingID -> Map(AuthorID -> Review)
    private final ConcurrentHashMap<String, ConcurrentHashMap<String, Review>> blindReviews = new ConcurrentHashMap<>();
    private final ConcurrentHashMap<String, CopyOnWriteArrayList<Review>> activeReviews = new ConcurrentHashMap<>();

    public PropertyRentalService() { this(System::currentTimeMillis); }
    public PropertyRentalService(LongSupplier clock) { this.clock = clock; }

    private ReentrantLock getListingLock(String listingId) {
        return listingLocks.computeIfAbsent(listingId, k -> new ReentrantLock());
    }

    public void addListing(Listing listing) {
        listings.put(listing.getId(), listing);
    }

    // Atomic date-range reservation utilizing per-listing lock striping
    public Booking createBookingRequest(String bookingId, String listingId, String guestId, LocalDate checkIn, LocalDate checkOut) {
        Listing listing = listings.get(listingId);
        if (listing == null) throw new IllegalArgumentException("Listing not found.");

        DateRange requestedRange = new DateRange(checkIn, checkOut);
        ReentrantLock lock = getListingLock(listingId);
        lock.lock();
        try {
            List<Booking> bookings = listingBookings.computeIfAbsent(listingId, k -> new ArrayList<>());
            long now = clock.getAsLong();

            // Check for date range overlap. Lapsed holds no longer block.
            for (Booking existing : bookings) {
                if (existing.blocksDates(now)) {
                    if (existing.getDateRange().overlaps(requestedRange)) {
                        throw new IllegalStateException("Requested dates overlap with existing booking.");
                    }
                }
            }

            double totalAmount = DynamicPricingEngine.calculatePrice(listing, requestedRange);
            Booking newBooking = new Booking(bookingId, listingId, guestId, requestedRange, totalAmount, now + HOLD_MILLIS);
            bookings.add(newBooking);
            bookingsById.put(bookingId, newBooking);
            return newBooking;
        } finally {
            lock.unlock();
        }
    }

    public void confirmBooking(String bookingId, String paymentHoldId) {
        Booking booking = findBooking(bookingId);
        if (booking == null) throw new IllegalArgumentException("Booking not found");

        ReentrantLock lock = getListingLock(booking.getListingId());
        lock.lock();
        try {
            if (booking.getStatus() != BookingStatus.PENDING_HOLD) {
                throw new IllegalStateException("Booking is not in PENDING_HOLD state.");
            }
            if (clock.getAsLong() >= booking.getExpiresAt()) {
                booking.setStatus(BookingStatus.CANCELLED); // expired hold frees its dates
                throw new IllegalStateException("Payment hold expired.");
            }
            booking.setPaymentHoldId(paymentHoldId);
            booking.setStatus(BookingStatus.CONFIRMED);
        } finally {
            lock.unlock();
        }
    }

    // Called when the stay ends. Only a CONFIRMED booking can complete, and only then do reviews open.
    public void completeBooking(String bookingId) {
        Booking booking = findBooking(bookingId);
        if (booking == null) throw new IllegalArgumentException("Booking not found");

        ReentrantLock lock = getListingLock(booking.getListingId());
        lock.lock();
        try {
            if (booking.getStatus() != BookingStatus.CONFIRMED) {
                throw new IllegalStateException("Only a CONFIRMED booking can be completed.");
            }
            booking.setStatus(BookingStatus.COMPLETED);
        } finally {
            lock.unlock();
        }
    }

    public void cancelBooking(String bookingId) {
        Booking booking = findBooking(bookingId);
        if (booking == null) throw new IllegalArgumentException("Booking not found");

        ReentrantLock lock = getListingLock(booking.getListingId());
        lock.lock();
        try {
            booking.setStatus(BookingStatus.CANCELLED);
        } finally {
            lock.unlock();
        }
    }

    private Booking findBooking(String bookingId) {
        return bookingsById.get(bookingId);
    }

    // Double-blind review submission logic
    public synchronized void submitReview(String bookingId, String authorId, String targetId, int rating, String comment) {
        Booking booking = findBooking(bookingId);
        if (booking == null) throw new IllegalArgumentException("Booking not found");
        if (booking.getStatus() != BookingStatus.COMPLETED) {
            throw new IllegalStateException("Reviews open only after the stay is completed.");
        }
        String hostId = listings.get(booking.getListingId()).getHostId();
        String guestId = booking.getGuestId();
        boolean guestReviewsHost = authorId.equals(guestId) && targetId.equals(hostId);
        boolean hostReviewsGuest = authorId.equals(hostId) && targetId.equals(guestId);
        if (!guestReviewsHost && !hostReviewsGuest) {
            throw new IllegalArgumentException("Author must be the guest or host of this booking and review the other party.");
        }

        Review review = new Review(authorId, targetId, rating, comment);
        
        ConcurrentHashMap<String, Review> bookingMap = blindReviews.computeIfAbsent(bookingId, k -> new ConcurrentHashMap<>());
        bookingMap.put(authorId, review);

        // When both guest and host reviews are posted, make both public simultaneously
        if (bookingMap.size() == 2) {
            for (Review r : bookingMap.values()) {
                activeReviews.computeIfAbsent(r.getTargetId(), k -> new CopyOnWriteArrayList<>()).add(r);
            }
            blindReviews.remove(bookingId);
        }
    }

    public List<Review> getPublicReviews(String targetId) {
        return activeReviews.getOrDefault(targetId, new CopyOnWriteArrayList<>());
    }

    public List<Listing> searchProperties(double userLat, double userLon, double maxDistanceKm, LocalDate checkIn, LocalDate checkOut, int guestsCount) {
        List<Listing> matched = new ArrayList<>();
        DateRange requestedRange = new DateRange(checkIn, checkOut);

        for (Listing listing : listings.values()) {
            if (listing.getCapacity() < guestsCount) continue;

            double dist = haversineDistance(userLat, userLon, listing.getLatitude(), listing.getLongitude());
            if (dist > maxDistanceKm) continue;

            boolean isAvailable = true;
            ReentrantLock lock = getListingLock(listing.getId());
            lock.lock();
            try {
                long now = clock.getAsLong();
                List<Booking> bookings = listingBookings.get(listing.getId());
                if (bookings != null) {
                    for (Booking b : bookings) {
                        if (b.blocksDates(now)) {
                            if (b.getDateRange().overlaps(requestedRange)) {
                                isAvailable = false;
                                break;
                            }
                        }
                    }
                }
            } finally {
                lock.unlock();
            }

            if (isAvailable) {
                matched.add(listing);
            }
        }
        return matched;
    }

    private double haversineDistance(double lat1, double lon1, double lat2, double lon2) {
        final int R = 6371; // Radius of Earth in km
        double latDistance = Math.toRadians(lat2 - lat1);
        double lonDistance = Math.toRadians(lon2 - lon1);
        double a = Math.sin(latDistance / 2) * Math.sin(latDistance / 2)
                + Math.cos(Math.toRadians(lat1)) * Math.cos(Math.toRadians(lat2))
                * Math.sin(lonDistance / 2) * Math.sin(lonDistance / 2);
        double c = 2 * Math.atan2(Math.sqrt(a), Math.sqrt(1 - a));
        return R * c;
    }
}

public class Main {
    public static void main(String[] args) throws InterruptedException {
        System.out.println("=== STARTING AIRBNB PROPERTY RENTAL SYSTEM SIMULATION ===");
        PropertyRentalService service = new PropertyRentalService();

        Listing cozyCabin = new Listing("listing-1", "host-123", "Cozy Lakeside Cabin", 45.4215, -75.6972, 120.00, 4);
        Listing urbanLoft = new Listing("listing-2", "host-456", "Modern Downtown Loft", 45.4230, -75.6990, 200.00, 2);

        service.addListing(cozyCabin);
        service.addListing(urbanLoft);

        // 1. Search Properties Test
        System.out.println("--- Search Properties within 2km of center ---");
        List<Listing> searchResults = service.searchProperties(
            45.4210, -75.6960, 2.0, 
            LocalDate.of(2026, 6, 1), LocalDate.of(2026, 6, 8), 2
        );
        for (Listing l : searchResults) {
            System.out.println("  Found: " + l.getTitle() + " at Base Price: $" + l.getBasePricePerNight());
        }

        // 2. Concurrency Booking Race Test (Overlapping dates on same listing)
        System.out.println("\\n--- Concurrent Booking Race Test ---");
        ExecutorService executor = Executors.newFixedThreadPool(3);
        CountDownLatch latch = new CountDownLatch(1);

        AtomicInteger successes = new AtomicInteger();
        AtomicInteger conflicts = new AtomicInteger();

        Runnable guestAttempt1 = () -> {
            try {
                latch.await();
                Booking b = service.createBookingRequest("book-100", "listing-1", "guest-abc",
                    LocalDate.of(2026, 6, 1), LocalDate.of(2026, 6, 5));
                service.confirmBooking(b.getId(), "hold-token-xyz");
                successes.incrementAndGet();
            } catch (Exception e) {
                conflicts.incrementAndGet();
            }
        };

        Runnable guestAttempt2 = () -> {
            try {
                latch.await();
                service.createBookingRequest("book-101", "listing-1", "guest-def",
                    LocalDate.of(2026, 6, 3), LocalDate.of(2026, 6, 8)); // Overlapping!
                successes.incrementAndGet();
            } catch (Exception e) {
                conflicts.incrementAndGet();
            }
        };

        executor.submit(guestAttempt1);
        executor.submit(guestAttempt2);

        latch.countDown();
        executor.shutdown();
        executor.awaitTermination(2, TimeUnit.SECONDS);
        System.out.println("  Overlapping attempts: successes=" + successes.get() + ", conflicts=" + conflicts.get());

        // 3. Double-blind review release test
        System.out.println("\\n--- Double-Blind Review Release Test ---");
        service.createBookingRequest("book-200", "listing-1", "guest-abc", LocalDate.of(2026, 7, 1), LocalDate.of(2026, 7, 4));
        service.confirmBooking("book-200", "hold-token-200");
        try {
            service.submitReview("book-200", "guest-abc", "host-123", 5, "Too early");
        } catch (IllegalStateException e) {
            System.out.println("Review before completion rejected: " + e.getMessage());
        }
        service.completeBooking("book-200");
        try {
            service.submitReview("book-200", "stranger-1", "host-123", 1, "Never stayed here");
        } catch (IllegalArgumentException e) {
            System.out.println("Review from a stranger rejected: " + e.getMessage());
        }
        System.out.println("Submitting Guest Review for stay book-200...");
        service.submitReview("book-200", "guest-abc", "host-123", 5, "Amazing host and beautiful view!");
        System.out.println("Checking public reviews for host-123: " + service.getPublicReviews("host-123").size() + " reviews.");

        System.out.println("Submitting Host Review for stay book-200...");
        service.submitReview("book-200", "host-123", "guest-abc", 5, "Very polite guest, left place clean.");
        System.out.println("Both submitted! Public reviews for host-123: " + service.getPublicReviews("host-123").size());
        for (Review r : service.getPublicReviews("host-123")) {
            System.out.println("  - Review: Rating " + r.getRating() + ", " + r.getComment());
        }

        System.out.println("\\n--- Hold Expiry Test ---");
        AtomicLong fakeNow = new AtomicLong(1_000_000L);
        PropertyRentalService held = new PropertyRentalService(fakeNow::get);
        held.addListing(cozyCabin);
        held.createBookingRequest("hold-1", "listing-1", "guest-abc", LocalDate.of(2026, 6, 1), LocalDate.of(2026, 6, 5));
        fakeNow.addAndGet(16 * 60 * 1000L); // the unpaid hold lapses
        Booking second = held.createBookingRequest("hold-2", "listing-1", "guest-def", LocalDate.of(2026, 6, 3), LocalDate.of(2026, 6, 8));
        System.out.println("Expired hold released the dates: " + second.getId());

        System.out.println("=== AIRBNB PROPERTY RENTAL SYSTEM SIMULATION COMPLETE ===");
    }
}
`;

const typescriptCode = `// ─── TYPESCRIPT BLUEPRINT ────────────────────────────────────────────────────
export enum BookingStatus {
  PENDING_HOLD = "PENDING_HOLD",
  CONFIRMED = "CONFIRMED",
  COMPLETED = "COMPLETED",
  CANCELLED = "CANCELLED"
}

export class DateRange {
  constructor(public readonly checkIn: Date, public readonly checkOut: Date) {
    if (checkIn >= checkOut) {
      throw new Error("Invalid dates: checkIn must be before checkOut.");
    }
  }

  public overlaps(other: DateRange): boolean {
    return this.checkIn < other.checkOut && other.checkIn < this.checkOut;
  }

  public durationDays(): number {
    return Math.ceil((this.checkOut.getTime() - this.checkIn.getTime()) / (1000 * 60 * 60 * 24));
  }
}

export interface Listing {
  id: string;
  hostId: string;
  title: string;
  latitude: number;
  longitude: number;
  basePricePerNight: number;
  capacity: number;
}

export interface Booking {
  id: string;
  listingId: string;
  guestId: string;
  dateRange: DateRange;
  totalAmount: number;
  status: BookingStatus;
  expiresAt: number;
  paymentHoldId?: string;
}

// A live hold or a confirmed or completed stay blocks its dates. Cancelled and lapsed holds do not.
function blocksDates(b: Booking, now: number): boolean {
  return b.status === BookingStatus.CONFIRMED
    || b.status === BookingStatus.COMPLETED
    || (b.status === BookingStatus.PENDING_HOLD && now < b.expiresAt);
}

export interface Review {
  authorId: string;
  targetId: string;
  rating: number;
  comment: string;
}

export class DynamicPricingEngine {
  public static calculatePrice(listing: Listing, range: DateRange): number {
    let total = 0;
    const current = new Date(range.checkIn);
    
    while (current < range.checkOut) {
      let price = listing.basePricePerNight;
      const day = current.getUTCDay();
      
      // Friday & Saturday night surcharge (+20%)
      if (day === 5 || day === 6) {
        price *= 1.2;
      }
      
      // June (5) and December (11) peaks (+15%), read in UTC so the result never depends on the machine timezone
      const month = current.getUTCMonth();
      if (month === 5 || month === 11) {
        price *= 1.15;
      }
      
      total += price;
      current.setUTCDate(current.getUTCDate() + 1);
    }
    
    // Multi-night discount (7+ nights gets 10% off)
    if (range.durationDays() >= 7) {
      total *= 0.9;
    }
    
    return Math.round(total * 100) / 100;
  }
}

export class PropertyRentalService {
  private static readonly HOLD_MILLIS = 15 * 60 * 1000;
  private listings = new Map<string, Listing>();
  private listingBookings = new Map<string, Booking[]>();
  private bookingsById = new Map<string, Booking>();
  private blindReviews = new Map<string, Map<string, Review>>();
  private activeReviews = new Map<string, Review[]>();

  constructor(private readonly clock: () => number = () => Date.now()) {}

  public addListing(listing: Listing): void {
    this.listings.set(listing.id, listing);
  }

  public createBookingRequest(
    bookingId: string,
    listingId: string,
    guestId: string,
    checkInStr: string,
    checkOutStr: string
  ): Booking {
    const listing = this.listings.get(listingId);
    if (!listing) throw new Error("Listing not found.");

    const requestedRange = new DateRange(new Date(checkInStr), new Date(checkOutStr));
    const bookings = this.listingBookings.get(listingId) || [];
    const now = this.clock();

    // Overlap checks. Lapsed holds no longer block.
    for (const existing of bookings) {
      if (blocksDates(existing, now)) {
        if (existing.dateRange.overlaps(requestedRange)) {
          throw new Error("Requested dates overlap with existing booking.");
        }
      }
    }

    const totalAmount = DynamicPricingEngine.calculatePrice(listing, requestedRange);
    const newBooking: Booking = {
      id: bookingId,
      listingId,
      guestId,
      dateRange: requestedRange,
      totalAmount,
      status: BookingStatus.PENDING_HOLD,
      expiresAt: now + PropertyRentalService.HOLD_MILLIS
    };

    bookings.push(newBooking);
    this.listingBookings.set(listingId, bookings);
    this.bookingsById.set(bookingId, newBooking);
    return newBooking;
  }

  public confirmBooking(bookingId: string, paymentHoldId: string): void {
    const booking = this.findBooking(bookingId);
    if (!booking) throw new Error("Booking not found.");
    if (booking.status !== BookingStatus.PENDING_HOLD) {
      throw new Error("Booking is not in PENDING_HOLD state.");
    }
    if (this.clock() >= booking.expiresAt) {
      booking.status = BookingStatus.CANCELLED; // expired hold frees its dates
      throw new Error("Payment hold expired.");
    }
    booking.paymentHoldId = paymentHoldId;
    booking.status = BookingStatus.CONFIRMED;
  }

  // Called when the stay ends. Only a CONFIRMED booking can complete, and only then do reviews open.
  public completeBooking(bookingId: string): void {
    const booking = this.findBooking(bookingId);
    if (!booking) throw new Error("Booking not found.");
    if (booking.status !== BookingStatus.CONFIRMED) {
      throw new Error("Only a CONFIRMED booking can be completed.");
    }
    booking.status = BookingStatus.COMPLETED;
  }

  public cancelBooking(bookingId: string): void {
    const booking = this.findBooking(bookingId);
    if (!booking) throw new Error("Booking not found.");
    booking.status = BookingStatus.CANCELLED;
  }

  private findBooking(bookingId: string): Booking | undefined {
    return this.bookingsById.get(bookingId);
  }

  public submitReview(bookingId: string, authorId: string, targetId: string, rating: number, comment: string): void {
    const booking = this.findBooking(bookingId);
    if (!booking) throw new Error("Booking not found.");
    if (booking.status !== BookingStatus.COMPLETED) {
      throw new Error("Reviews open only after the stay is completed.");
    }
    const hostId = this.listings.get(booking.listingId)!.hostId;
    const guestReviewsHost = authorId === booking.guestId && targetId === hostId;
    const hostReviewsGuest = authorId === hostId && targetId === booking.guestId;
    if (!guestReviewsHost && !hostReviewsGuest) {
      throw new Error("Author must be the guest or host of this booking and review the other party.");
    }

    const review: Review = { authorId, targetId, rating, comment };
    
    if (!this.blindReviews.has(bookingId)) {
      this.blindReviews.set(bookingId, new Map());
    }
    
    const bookingMap = this.blindReviews.get(bookingId)!;
    bookingMap.set(authorId, review);

    if (bookingMap.size === 2) {
      for (const r of Array.from(bookingMap.values())) {
        const list = this.activeReviews.get(r.targetId) || [];
        list.push(r);
        this.activeReviews.set(r.targetId, list);
      }
      this.blindReviews.delete(bookingId);
    }
  }

  public getPublicReviews(targetId: string): Review[] {
    return this.activeReviews.get(targetId) || [];
  }

  public searchProperties(
    userLat: number,
    userLon: number,
    maxDistanceKm: number,
    checkInStr: string,
    checkOutStr: string,
    guestsCount: number
  ): Listing[] {
    const matched: Listing[] = [];
    const requestedRange = new DateRange(new Date(checkInStr), new Date(checkOutStr));
    const now = this.clock();

    for (const listing of Array.from(this.listings.values())) {
      if (listing.capacity < guestsCount) continue;

      const dist = this.haversineDistance(userLat, userLon, listing.latitude, listing.longitude);
      if (dist > maxDistanceKm) continue;

      let isAvailable = true;
      const bookings = this.listingBookings.get(listing.id) || [];
      for (const b of bookings) {
        if (blocksDates(b, now)) {
          if (b.dateRange.overlaps(requestedRange)) {
            isAvailable = false;
            break;
          }
        }
      }

      if (isAvailable) {
        matched.push(listing);
      }
    }
    return matched;
  }

  private haversineDistance(lat1: number, lon1: number, lat2: number, lon2: number): number {
    const R = 6371;
    const dLat = (lat2 - lat1) * Math.PI / 180;
    const dLon = (lon2 - lon1) * Math.PI / 180;
    const a = Math.sin(dLat / 2) * Math.sin(dLat / 2) +
              Math.cos(lat1 * Math.PI / 180) * Math.cos(lat2 * Math.PI / 180) *
              Math.sin(dLon / 2) * Math.sin(dLon / 2);
    const c = 2 * Math.atan2(Math.sqrt(a), Math.sqrt(1 - a));
    return R * c;
  }
}

export function runDemoSimulation(): void {
  console.log("=== RUNNING TS AIRBNB SIMULATION ===");
  const service = new PropertyRentalService();

  service.addListing({
    id: "l-1",
    hostId: "host-1",
    title: "Eco-Friendly Treehouse",
    latitude: 34.0522,
    longitude: -118.2437,
    basePricePerNight: 150,
    capacity: 2
  });

  const b = service.createBookingRequest("b-200", "l-1", "guest-1", "2026-07-10", "2026-07-12");
  console.log("Created booking " + b.id + " with total: $" + b.totalAmount);
  service.confirmBooking(b.id, "payment-hold-999");
  console.log("Booking state is confirmed.");

  try {
    service.createBookingRequest("b-201", "l-1", "guest-2", "2026-07-11", "2026-07-15");
  } catch (e: any) {
    console.log("Collision correctly caught: " + e.message);
  }

  try {
    service.submitReview("b-200", "guest-1", "host-1", 5, "Too early");
  } catch (e: any) {
    console.log("Review before completion rejected: " + e.message);
  }
  service.completeBooking("b-200");
  try {
    service.submitReview("b-200", "stranger-1", "host-1", 1, "Never stayed here");
  } catch (e: any) {
    console.log("Review from a stranger rejected: " + e.message);
  }
  service.submitReview("b-200", "guest-1", "host-1", 5, "Great treehouse");
  service.submitReview("b-200", "host-1", "guest-1", 5, "Polite guest");
  console.log("Public reviews for host-1: " + service.getPublicReviews("host-1").length);

  let fakeNow = 1_000_000;
  const held = new PropertyRentalService(() => fakeNow);
  held.addListing({ id: "l-2", hostId: "host-2", title: "City Loft", latitude: 34.05, longitude: -118.24, basePricePerNight: 100, capacity: 2 });
  held.createBookingRequest("h-1", "l-2", "guest-1", "2026-08-01", "2026-08-05");
  fakeNow += 16 * 60 * 1000; // the unpaid hold lapses
  const second = held.createBookingRequest("h-2", "l-2", "guest-2", "2026-08-03", "2026-08-08");
  console.log("Expired hold released the dates: " + second.id);

  console.log("=== TS AIRBNB SIMULATION COMPLETE ===");
}


// Run the demo (directly executable).
runDemoSimulation();
`;

const pythonCode = `# ─── PYTHON BLUEPRINT ────────────────────────────────────────────────────────
import math
import time
from datetime import datetime, date, timedelta
from enum import Enum
from typing import Callable, List, Dict, Set, Optional
import threading

class BookingStatus(Enum):
    PENDING_HOLD = "PENDING_HOLD"
    CONFIRMED = "CONFIRMED"
    COMPLETED = "COMPLETED"
    CANCELLED = "CANCELLED"

class DateRange:
    def __init__(self, check_in: date, check_out: date):
        if check_in >= check_out:
            raise ValueError("check_in date must be before check_out date.")
        self.check_in = check_in
        self.check_out = check_out

    def overlaps(self, other: 'DateRange') -> bool:
        return self.check_in < other.check_out and other.check_in < self.check_out

    def duration_days(self) -> int:
        return (self.check_out - self.check_in).days

class Listing:
    def __init__(self, listing_id: str, host_id: str, title: str, latitude: float, longitude: float, base_price: float, capacity: int):
        self.id = listing_id
        self.host_id = host_id
        self.title = title
        self.latitude = latitude
        self.longitude = longitude
        self.base_price_per_night = base_price
        self.capacity = capacity

class Booking:
    def __init__(self, booking_id: str, listing_id: str, guest_id: str, date_range: DateRange, total_amount: float, expires_at: int):
        self.id = booking_id
        self.expires_at = expires_at
        self.listing_id = listing_id
        self.guest_id = guest_id
        self.date_range = date_range
        self.total_amount = total_amount
        self.status = BookingStatus.PENDING_HOLD
        self.payment_hold_id: Optional[str] = None

    def blocks_dates(self, now: int) -> bool:
        # A live hold or a confirmed or completed stay blocks its dates. Cancelled and lapsed holds do not.
        return (self.status in (BookingStatus.CONFIRMED, BookingStatus.COMPLETED)
                or (self.status == BookingStatus.PENDING_HOLD and now < self.expires_at))

class Review:
    def __init__(self, author_id: str, target_id: str, rating: int, comment: str):
        self.author_id = author_id
        self.target_id = target_id
        self.rating = rating
        self.comment = comment

class DynamicPricingEngine:
    @staticmethod
    def calculate_price(listing: Listing, date_range: DateRange) -> float:
        total = 0.0
        curr = date_range.check_in
        while curr < date_range.check_out:
            price = listing.base_price_per_night
            # Weekend surcharge (+20% for Friday/Saturday)
            if curr.weekday() in (4, 5):  # 4 is Friday, 5 is Saturday
                price *= 1.2
            # Seasonal surcharge (+15% for June and December)
            if curr.month in (6, 12):
                price *= 1.15
            total += price
            curr += timedelta(days=1)
        
        # 7+ nights discount (-10%)
        if date_range.duration_days() >= 7:
            total *= 0.9
        
        return round(total, 2)

class PropertyRentalService:
    HOLD_MILLIS = 15 * 60 * 1000

    def __init__(self, clock: Callable[[], int] = lambda: int(time.time() * 1000)):
        self.clock = clock
        self.listings: Dict[str, Listing] = {}
        self.listing_bookings: Dict[str, List[Booking]] = {}
        self.listing_locks: Dict[str, threading.Lock] = {}
        self.bookings_by_id: Dict[str, Booking] = {}
        self.blind_reviews: Dict[str, Dict[str, Review]] = {}
        self.active_reviews: Dict[str, List[Review]] = {}
        self._global_lock = threading.Lock()

    def _get_listing_lock(self, listing_id: str) -> threading.Lock:
        with self._global_lock:
            if listing_id not in self.listing_locks:
                self.listing_locks[listing_id] = threading.Lock()
            return self.listing_locks[listing_id]

    def add_listing(self, listing: Listing) -> None:
        self.listings[listing.id] = listing

    def create_booking_request(self, booking_id: str, listing_id: str, guest_id: str, check_in: date, check_out: date) -> Booking:
        listing = self.listings.get(listing_id)
        if not listing:
            raise ValueError("Listing not found.")

        requested_range = DateRange(check_in, check_out)
        lock = self._get_listing_lock(listing_id)

        with lock:
            bookings = self.listing_bookings.setdefault(listing_id, [])
            now = self.clock()
            # Lapsed holds no longer block.
            for existing in bookings:
                if existing.blocks_dates(now):
                    if existing.date_range.overlaps(requested_range):
                        raise ValueError("Dates overlap with an existing booking.")

            total_amount = DynamicPricingEngine.calculate_price(listing, requested_range)
            new_booking = Booking(booking_id, listing_id, guest_id, requested_range, total_amount, now + self.HOLD_MILLIS)
            bookings.append(new_booking)
            self.bookings_by_id[booking_id] = new_booking
            return new_booking

    def confirm_booking(self, booking_id: str, payment_hold_id: str) -> None:
        booking = self._find_booking(booking_id)
        if not booking:
            raise ValueError("Booking not found.")

        lock = self._get_listing_lock(booking.listing_id)
        with lock:
            if booking.status != BookingStatus.PENDING_HOLD:
                raise ValueError("Booking not in PENDING_HOLD state.")
            if self.clock() >= booking.expires_at:
                booking.status = BookingStatus.CANCELLED  # expired hold frees its dates
                raise ValueError("Payment hold expired.")
            booking.payment_hold_id = payment_hold_id
            booking.status = BookingStatus.CONFIRMED

    def complete_booking(self, booking_id: str) -> None:
        # Called when the stay ends. Only a CONFIRMED booking can complete, and only then do reviews open.
        booking = self._find_booking(booking_id)
        if not booking:
            raise ValueError("Booking not found.")

        lock = self._get_listing_lock(booking.listing_id)
        with lock:
            if booking.status != BookingStatus.CONFIRMED:
                raise ValueError("Only a CONFIRMED booking can be completed.")
            booking.status = BookingStatus.COMPLETED

    def cancel_booking(self, booking_id: str) -> None:
        booking = self._find_booking(booking_id)
        if not booking:
            raise ValueError("Booking not found.")

        lock = self._get_listing_lock(booking.listing_id)
        with lock:
            booking.status = BookingStatus.CANCELLED

    def _find_booking(self, booking_id: str) -> Optional[Booking]:
        return self.bookings_by_id.get(booking_id)

    def submit_review(self, booking_id: str, author_id: str, target_id: str, rating: int, comment: str) -> None:
        booking = self._find_booking(booking_id)
        if not booking:
            raise ValueError("Booking not found.")
        if booking.status != BookingStatus.COMPLETED:
            raise ValueError("Reviews open only after the stay is completed.")
        host_id = self.listings[booking.listing_id].host_id
        guest_reviews_host = author_id == booking.guest_id and target_id == host_id
        host_reviews_guest = author_id == host_id and target_id == booking.guest_id
        if not guest_reviews_host and not host_reviews_guest:
            raise ValueError("Author must be the guest or host of this booking and review the other party.")

        review = Review(author_id, target_id, rating, comment)
        
        with self._global_lock:
            booking_map = self.blind_reviews.setdefault(booking_id, {})
            booking_map[author_id] = review

            if len(booking_map) == 2:
                for r in booking_map.values():
                    self.active_reviews.setdefault(r.target_id, []).append(r)
                del self.blind_reviews[booking_id]

    def get_public_reviews(self, target_id: str) -> List[Review]:
        with self._global_lock:
            return self.active_reviews.get(target_id, [])

    def search_properties(self, user_lat: float, user_lon: float, max_dist_km: float, check_in: date, check_out: date, guests: int) -> List[Listing]:
        matched: List[Listing] = []
        requested_range = DateRange(check_in, check_out)

        for listing in self.listings.values():
            if listing.capacity < guests:
                continue

            dist = self._haversine_distance(user_lat, user_lon, listing.latitude, listing.longitude)
            if dist > max_dist_km:
                continue

            is_available = True
            lock = self._get_listing_lock(listing.id)
            with lock:
                now = self.clock()
                bookings = self.listing_bookings.get(listing.id, [])
                for b in bookings:
                    if b.blocks_dates(now):
                        if b.date_range.overlaps(requested_range):
                            is_available = False
                            break

            if is_available:
                matched.append(listing)

        return matched

    def _haversine_distance(self, lat1: float, lon1: float, lat2: float, lon2: float) -> float:
        r = 6371
        d_lat = math.radians(lat2 - lat1)
        d_lon = math.radians(lon2 - lon1)
        a = math.sin(d_lat / 2) ** 2 + math.cos(math.radians(lat1)) * math.cos(math.radians(lat2)) * math.sin(d_lon / 2) ** 2
        c = 2 * math.atan2(math.sqrt(a), math.sqrt(1 - a))
        return r * c

if __name__ == "__main__":
    print("=== STARTING PYTHON AIRBNB SIMULATION ===")
    service = PropertyRentalService()

    cabin = Listing("l-10", "host-9", "Chic Mountain A-Frame", 45.4215, -75.6972, 180.00, 6)
    service.add_listing(cabin)

    b1 = service.create_booking_request("b-100", "l-10", "guest-7", date(2026, 6, 10), date(2026, 6, 15))
    print(f"Successfully created reservation {b1.id} for \${b1.total_amount}")
    
    try:
        service.create_booking_request("b-101", "l-10", "guest-8", date(2026, 6, 12), date(2026, 6, 18))
    except ValueError as e:
        print(f"Correctly failed collision attempt: {e}")

    service.confirm_booking("b-100", "hold-token-100")
    try:
        service.submit_review("b-100", "guest-7", "host-9", 5, "Too early")
    except ValueError as e:
        print(f"Review before completion rejected: {e}")
    service.complete_booking("b-100")
    try:
        service.submit_review("b-100", "stranger-1", "host-9", 1, "Never stayed here")
    except ValueError as e:
        print(f"Review from a stranger rejected: {e}")
    service.submit_review("b-100", "guest-7", "host-9", 5, "Lovely A-frame")
    service.submit_review("b-100", "host-9", "guest-7", 5, "Polite guest")
    print(f"Public reviews for host-9: {len(service.get_public_reviews('host-9'))}")

    fake_now = [1_000_000]
    held = PropertyRentalService(clock=lambda: fake_now[0])
    held.add_listing(cabin)
    held.create_booking_request("h-1", "l-10", "guest-7", date(2026, 8, 1), date(2026, 8, 5))
    fake_now[0] += 16 * 60 * 1000  # the unpaid hold lapses
    second = held.create_booking_request("h-2", "l-10", "guest-8", date(2026, 8, 3), date(2026, 8, 8))
    print(f"Expired hold released the dates: {second.id}")

    print("=== PYTHON AIRBNB SIMULATION COMPLETE ===")
`;

export const content: ProblemContent = {
  slug: "60-property-rental-airbnb",
  quickCard: {
    kind: "lld",
    entities: [
      "PropertyRentalService",
      "Listing",
      "Booking",
      "DateRange",
      "Review",
      "DynamicPricingEngine",
      "BookingStatus",
    ],
    patterns: [
      { pattern: "Per-listing locking", where: "One `ReentrantLock` per listing id in `listingLocks` serializes only guests fighting for the same property." },
      { pattern: "Immutable Value Object", where: "`DateRange` is final, validated on construction, and owns the half-open `overlaps()` test." },
      { pattern: "Guarded state transition", where: "`confirmBooking()` moves a `Booking` from `PENDING_HOLD` to `CONFIRMED` only, under the listing lock." },
    ],
    keyIdea: "Two ranges conflict when `checkIn < other.checkOut` and `other.checkIn < checkOut`, one half-open test. Search pre-filters by capacity and haversine distance before touching any lock. Reviews stay in `blindReviews` until both parties submit, then publish together.",
    hazard: "Double booking under a thundering herd. `createBookingRequest()` runs the overlap check and the insert as one atomic step under the listing's `ReentrantLock`, so other properties still book in parallel.",
    extensions: [
      "Run a sweeper that cancels lapsed `PENDING_HOLD` bookings so the booking list stays small.",
      "Publish whatever reviews exist when the review window closes.",
      "Replace the full listing scan with a geohash grid so radius search touches only nearby cells.",
    ],
  },
  lldDepth: {
    probes: [
      {
        question: "A guest creates a booking request and never pays. What happens to those dates?",
        answer: "The hold lasts 15 minutes. createBookingRequest stamps expiresAt from the injected clock, and Booking.blocksDates stops counting a PENDING_HOLD once now reaches it, so the overlap check and search both ignore a lapsed hold. confirmBooking rechecks expiry under the same listing lock and cancels the booking if the hold has lapsed, which closes the race at the boundary. What remains is that lapsed bookings stay in the list until a sweeper removes them.",
        level: "senior",
      },
      {
        question: "Why does one guest checking out on June 5 not block another checking in on June 5?",
        answer: "DateRange.overlaps is half open, so it returns checkIn before other.checkOut and other.checkIn before checkOut. A stay June 1 to 5 and a stay June 5 to 8 do not overlap, while June 3 to 8 does. To test it I create bookings in sequence on one listing and assert the first two succeed and the third throws IllegalStateException. No threads are needed because the rule is pure date logic.",
        level: "senior",
      },
      {
        question: "Two guests race for overlapping dates. Walk me through why only one wins.",
        answer: "Both call createBookingRequest and need getListingLock for the same listing id. The first thread holds the ReentrantLock while it scans listingBookings, sees no overlap, and adds its Booking. The second then scans, finds the new non cancelled booking, and throws. Check and insert are one critical section, so there is no gap to slip through. Other listings use different locks and proceed in parallel. Cancel and confirm take the same lock, so they cannot interleave.",
        level: "senior",
      },
      {
        question: "Add a group trip that books two listings together or neither. What do you change?",
        answer: "A single listing lock is not enough, because two threads taking listing A then B and B then A can deadlock. I would add a method that sorts the listing ids and locks each ReentrantLock in that order, checks overlap on all, then inserts all bookings, and unlocks in reverse. The failure mode is partial success if one check throws after another insert, so check everything first and insert only after all pass.",
        level: "staff",
      },
      {
        question: "Bookings per listing grow to thousands and search runs constantly. What breaks and how do you fix it?",
        answer: "Both createBookingRequest and searchProperties walk the whole booking list for a listing under its lock, so cost grows with history and search holds locks while scanning. I would keep only active bookings in a TreeMap by checkIn and test just the floor and ceiling neighbours, which is logarithmic. For many processes the in memory lock is useless, so the database needs a unique or exclusion constraint on listing and date range, with a retry when the insert conflicts.",
        level: "staff",
      },
      {
        question: "What does submitReview check now, and what can still go wrong?",
        answer: "It requires the Booking to be COMPLETED, which completeBooking sets from CONFIRMED. It then requires the author to be the guest or the listing host and the target to be the other party, so a stranger cannot fill the second slot. What remains is that the method is synchronized on the whole service, so all bookings serialize on one monitor, and the same author submitting twice still overwrites in bookingMap. Use compute on blindReviews for a per booking lock, and add a publish timer for one sided reviews.",
        level: "senior",
      },
      {
        question: "Pricing rules keep growing, such as cleaning fees and city taxes. Why is DynamicPricingEngine a weak seam now?",
        answer: "calculatePrice is a static method with weekend, season and long stay rules hardcoded in one loop, so adding a rule means editing it and tests cannot swap rules. I would define a PricingRule interface, inject an ordered list into PropertyRentalService, and let each rule adjust a nightly price or the total. The cost is order sensitivity, since the seven night discount applies to the total after nightly surcharges. Money also is a double, so use minor units.",
        level: "staff",
      },
    ],
  },
  title: "Property Rental (Airbnb)",
  order: 60,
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
              <li><strong>Dynamic Calendar & Overlap Logic</strong>: Atomic reservation window check with a 10% discount for 7 or more nights, a 20% Friday and Saturday surcharge, and a 15% surcharge in June and December.</li>
              <li><strong>Striped Lock Concurrency Isolation</strong>: Each listing has its own lock, so bookings for different properties never block each other and bookings for the same property cannot race.</li>
              <li><strong>Geo-Spatial Radius Haversine Searching</strong>: Fast spherical math filtering to find listings inside maximum kilometer bounds.</li>
              <li><strong>Double-Blind Review Release</strong>: Keeps guest and host feedback hidden until both have submitted, then publishes both together.</li>
            </ul>
          </section>
          <section>
            <h3>Explicit Boundaries (Out-of-Scope)</h3>
            <ul>
              <li><strong>Physical Payment Terminals</strong>: Stubbed with hold token captures without bank routing or merchant reconciliation systems.</li>
              <li><strong>Active WebSocket Chatting</strong>: Skips live typing signals and websocket channel setups between host and guest.</li>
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
          <p>The service is the coordinator: it owns listings, the bookings per listing, a per-listing lock stripe for safe reservations, and the double-blind review store. Pricing is delegated to a stateless engine, and date overlap logic lives in a small value object. Field and method names mirror the code blueprint.</p>
          <AsciiDiagram diagram={`
Property Rental (Airbnb)  ·  UML Class Diagram
================================================================================================================

                                 ┌──────────────────────────────────────────────────────────┐
                                 │                  PropertyRentalService                   │
                                 ├──────────────────────────────────────────────────────────┤
                                 │ - listings: Map<String, Listing>                         │
                                 │ - listingBookings: Map<String, List<Booking>>            │
                                 │ - listingLocks: Map<String, ReentrantLock>               │
                                 │ - bookingsById: Map<String, Booking>                     │
                                 │ - blindReviews / activeReviews: Map<...>                 │
                                 ├──────────────────────────────────────────────────────────┤
                                 │ + createBookingRequest(..)  «AHA overlap + stripe lock»  │
                                 │ + searchProperties(lat, lon, km, in, out, guests)        │
                                 │ + confirmBooking(..) + completeBooking(..)               │
                                 │ + submitReview(..)  «AHA blind release»                  │
                                 │ - haversineDistance(..)                                  │
                                 └─────────────────────────────┬────────────────────────────┘
                                                               │
               ┌───────────────────────────────┬───────────────┴───────────────┬───────────────────────────────────┐
               │ owns & searches               │ reserves                      │ gates                             │ prices via
               ▼                               ▼                               ▼                                   ▼
  ┌────────────────────────┐     ┌───────────────────────────┐     ┌───────────────────────┐     ┌───────────────────────────────────┐
  │        Listing         │     │          Booking          │     │        Review         │     │             «static»              │
  ├────────────────────────┤     ├───────────────────────────┤     ├───────────────────────┤     │       DynamicPricingEngine        │
  │ - id, hostId, title    │     │ - id, listingId, guestId  │     │ - authorId, targetId  │     ├───────────────────────────────────┤
  │ - latitude, longitude  │     │ - dateRange: DateRange    │     │ - rating: int         │     │ + calculatePrice(listing, range)  │
  │ - basePricePerNight    │     │ - totalAmount             │     │ - comment             │     └───────────────────────────────────┘
  │ - capacity: int        │     │ - status, expiresAt       │     └───────────────────────┘
  └────────────────────────┘     │ - paymentHoldId           │
                                 └─────────────┬─────────────┘
                                               │
                                               │ has
                                               ▼
                              ┌─────────────────────────────────┐
                              │            DateRange            │
                              ├─────────────────────────────────┤
                              │ - checkIn, checkOut: LocalDate  │
                              ├─────────────────────────────────┤
                              │ + overlaps(other)  «half-open»  │
                              │ + durationDays()                │
                              └─────────────────────────────────┘

  Booking ── has ──▶ DateRange.overlaps(other) = (checkIn < other.checkOut) && (other.checkIn < checkOut)

  AHA: overlap is one half-open interval test, run + inserted ATOMICALLY under a PER-LISTING lock so
  different properties book in parallel. Search pre-filters by capacity + haversine BEFORE touching locks.
  Reviews stay private until BOTH parties submit, then reveal together -> no retaliatory rating games.

  Legend:   ──▶ owns/reserves/gates/prices    ▼── has DateRange    «static» stateless pricing
`} />
          <ul>
            <li><strong>Listing</strong>: Stores coordinates, overnight pricing, and head-count capacity.</li>
            <li><strong>Lock striping</strong>: One <code>ReentrantLock</code> per listing lets different properties book in parallel while serializing conflicting dates on the same one.</li>
            <li><strong>Blind review gate</strong>: <code>blindReviews</code> holds feedback privately until both parties submit, then promotes both into <code>activeReviews</code>.</li>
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
            <li><strong>Immutable Value Object</strong>: <code>DateRange</code> validates its dates once in the constructor and exposes only the overlap test and the duration.</li>
            <li><strong>Guarded state transition</strong>: <code>BookingStatus</code> is a plain enum, and <code>confirmBooking()</code> checks the booking is still <code>PENDING_HOLD</code> and unexpired under the listing lock, and <code>completeBooking()</code> moves only <code>CONFIRMED</code> to <code>COMPLETED</code>. Cancellation is allowed from any state. This is a status guard and not a full State pattern.</li>
            <li><strong>Single Responsibility Principle (SRP)</strong>: <code>DynamicPricingEngine</code> holds only pricing rules, <code>DateRange</code> holds only interval logic, and the service coordinates them. The pricing rules are fixed in code and are not a swappable Strategy.</li>
          </ul>
        </div>
      ),
    },
    {
      type: "algorithm",
      title: "Algorithm: Overlap-Safe Booking, Geo Search & Blind Reviews",
      icon: "∑",
      content: (
        <div className="stack-md">
          <p>A rental platform lives or dies on three correctness properties: never double-book a date, search nearby listings quickly, and release reviews without bias. Each has a clean algorithmic core.</p>
          <h3>Interval Overlap Under A Striped Lock</h3>
          <p>Two date ranges conflict exactly when each starts before the other ends. This single half-open interval test replaces clumsy day-by-day comparisons. The aha moment is where the check runs: inside a lock keyed by listing id. Because contention only matters between guests fighting for the same property, striping the lock per listing lets the rest of the marketplace book fully in parallel while still making the overlap check and the insert one atomic step, which is what actually prevents a double booking under a thundering herd.</p>
          <h3>Haversine For Radius Search</h3>
          <p>Search filters candidates by great-circle distance using the haversine formula, which accounts for the curvature of the earth rather than treating latitude and longitude as a flat plane. Cheap pre-filters run first, capacity and distance, before the more expensive per-listing availability scan, so most listings are discarded before any lock is touched.</p>
          <h3>Fairness Through Blind Release</h3>
          <p>If reviews were visible immediately, each party would wait to see the other&rsquo;s rating before retaliating. The engine stores each review privately keyed by booking and author, and only when both the guest and host have submitted does it promote both at once into the public store. This simultaneous reveal removes the incentive to game the system, and a production system would add a closing deadline that publishes whatever exists so an unresponsive party cannot suppress honest feedback forever.</p>
          <ol>
            <li>Detect conflict with the half-open interval overlap test.</li>
            <li>Run the overlap check and insert atomically under a per-listing lock.</li>
            <li>Pre-filter search by capacity and haversine distance before availability.</li>
            <li>Hold reviews privately and reveal both only once both are submitted.</li>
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
          <h3>Booking Lifecycle & Review Release Pipelines</h3>
          <ol>
            <li><strong>Two-Phase Booking Protocol</strong>:
              <ol type="a">
                <li>Validate the date range and check it against every active booking of the listing, under that listing's lock.</li>
                <li>Insert the booking as <code>PENDING_HOLD</code> with its computed price, which reserves the dates.</li>
                <li>Call <code>confirmBooking()</code> with a payment hold token to switch to <code>CONFIRMED</code>, or call <code>cancelBooking()</code> to free the dates. A hold carries a 15 minute <code>expiresAt</code>, and once it lapses it no longer blocks the dates, and <code>confirmBooking()</code> rejects it.</li>
                <li>When the stay ends, <code>completeBooking()</code> moves <code>CONFIRMED</code> to <code>COMPLETED</code>. Only then does <code>submitReview()</code> accept reviews, and only from the guest or the host about each other.</li>
              </ol>
            </li>
            <li><strong>Double-Blind Review Release</strong>:
              <ol type="a">
                <li>Check the booking is <code>COMPLETED</code> and the author and target are its guest and host, then register each review in the non-public <code>blindReviews</code> map, keyed by booking and author.</li>
                <li>Hold visibility until both parties have submitted.</li>
                <li>Move both reviews into <code>activeReviews</code> under their targets in one step.</li>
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
            Preventing simultaneous double bookings under thundering herd holiday requests:
          </p>
          <ul>
            <li><strong>Per-listing locks</strong>: In Java and Python the overlap check and insert, <code>confirmBooking()</code>, <code>cancelBooking()</code> and the availability scan in search all take the same lock for that listing. A booking index (<code>bookingsById</code>) gives lock-free lookup by id, so no code iterates a list another thread is appending to.</li>
            <li><strong>Concurrent repositories</strong>: The Java maps are <code>ConcurrentHashMap</code> instances, and <code>submitReview()</code> is synchronized so the two-party check and the publish happen once. Python guards reviews with one global lock.</li>
            <li><strong>Injected clock</strong>: The service takes a clock, so hold expiry is tested with a fake time. <code>confirmBooking()</code> rechecks expiry under the listing lock, so a confirm at the boundary cannot beat the expiry.</li>
            <li><strong>Documented limitation</strong>: The TypeScript blueprint has no locks and relies on the single-threaded event loop, which is safe because its booking path has no await points.</li>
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
          <p>Production reference implementations demonstrating double-blind reviews, geo-radius checks, and atomic date reservations in Java, TypeScript, and Python.</p>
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
          <p>A rental platform is a concurrent booking marketplace with geo search, so it connects to other reservation and matching designs.</p>
          <h3>Related Machine Coding Problems</h3>
          <ul>
            <li><Link prefetch={false} href="/machine-coding/problems/06-movie-booking-bms" className="content-internal-link">Movie Booking (BookMyShow)</Link> shares atomic seat and date reservation under contention.</li>
            <li><Link prefetch={false} href="/machine-coding/problems/53-airport-management" className="content-internal-link">Airport Management</Link> shares interval conflict detection over a shared resource.</li>
            <li><Link prefetch={false} href="/machine-coding/problems/45-tinder-swipe-engine" className="content-internal-link">Tinder Swipe Engine</Link> shares geo-distance filtering and candidate ranking.</li>
          </ul>
          <h3>Design Patterns Used Here</h3>
          <ul>
            <li><Link prefetch={false} href="/machine-coding/design-patterns/singleresponsibility" className="content-internal-link">Single Responsibility</Link> separates pricing, interval logic and coordination.</li>
          </ul>
        </div>
      ),
    },
  ],
};
