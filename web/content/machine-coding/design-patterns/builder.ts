export const title = "Builder Pattern";
export const summary = "| | |";
export const content = `# Builder Pattern

| | |
|---|---|
| **Study time** | 10 min |
| **Interview weight** | Medium — essential for objects with many optional parameters |
| **Appears in** | Hotel Booking (HotelSearch filters), House/Room builder, SQL query builder, Email builder, Config builder |

## What Problem It Solves

When an object has 8+ parameters (many optional), constructors become unreadable and error-prone. \`new House(4, 2, true, false, true, null, null, "tile")\` — is that 4 bedrooms or 4 bathrooms? Builder solves this with named, chainable setters.

## The Pattern

<!-- @tabs -->
// @java
// --- Product ---
class HotelBooking {
    private final String city;
    private final String checkIn;
    private final String checkOut;
    private final int guests;
    private final boolean breakfast;
    private final boolean parking;
    private final boolean poolAccess;
    private final String roomType;

    // Private constructor — only called by Builder
    private HotelBooking(String city, String checkIn, String checkOut, int guests,
                         boolean breakfast, boolean parking, boolean poolAccess, String roomType) {
        this.city = city; this.checkIn = checkIn; this.checkOut = checkOut;
        this.guests = guests; this.breakfast = breakfast;
        this.parking = parking; this.poolAccess = poolAccess; this.roomType = roomType;
    }

    public static class Builder {
        // Required params
        private final String city;
        private final String checkIn;
        private final String checkOut;

        // Optional params with defaults
        private int guests = 1;
        private boolean breakfast = false;
        private boolean parking = false;
        private boolean poolAccess = false;
        private String roomType = "STANDARD";

        public Builder(String city, String checkIn, String checkOut) {
            this.city = city;
            this.checkIn = checkIn;
            this.checkOut = checkOut;
        }

        public Builder guests(int guests) { this.guests = guests; return this; }
        public Builder breakfast(boolean v) { this.breakfast = v; return this; }
        public Builder parking(boolean v) { this.parking = v; return this; }
        public Builder poolAccess(boolean v) { this.poolAccess = v; return this; }
        public Builder roomType(String type) { this.roomType = type; return this; }

        public HotelBooking build() {
            if (checkIn.compareTo(checkOut) >= 0) throw new IllegalArgumentException("check-out must be after check-in");
            return new HotelBooking(city, checkIn, checkOut, guests, breakfast, parking, poolAccess, roomType);
        }
    }

    @Override
    public String toString() {
        return "HotelBooking{city=" + city + ", dates=" + checkIn + " to " + checkOut +
               ", guests=" + guests + ", room=" + roomType +
               ", breakfast=" + breakfast + ", parking=" + parking + "}";
    }
}

public class Main {
    public static void main(String[] args) {
        // Readable, intentional, no wrong-order bugs
        HotelBooking booking = new HotelBooking.Builder("Mumbai", "2025-06-01", "2025-06-05")
            .guests(2)
            .breakfast(true)
            .parking(true)
            .roomType("DELUXE")
            .build();

        System.out.println(booking);
    }
}
// @python
from dataclasses import dataclass
from typing import Optional

@dataclass
class HotelBooking:
    city: str
    check_in: str
    check_out: str
    guests: int = 1
    breakfast: bool = False
    parking: bool = False
    pool_access: bool = False
    room_type: str = "STANDARD"

    def __post_init__(self):
        if self.check_in >= self.check_out:
            raise ValueError("check-out must be after check-in")

class HotelBookingBuilder:
    def __init__(self, city: str, check_in: str, check_out: str):
        self._city = city
        self._check_in = check_in
        self._check_out = check_out
        self._guests = 1
        self._breakfast = False
        self._parking = False
        self._pool_access = False
        self._room_type = "STANDARD"

    def guests(self, n: int): self._guests = n; return self
    def breakfast(self, v: bool): self._breakfast = v; return self
    def parking(self, v: bool): self._parking = v; return self
    def pool_access(self, v: bool): self._pool_access = v; return self
    def room_type(self, t: str): self._room_type = t; return self

    def build(self) -> HotelBooking:
        return HotelBooking(self._city, self._check_in, self._check_out,
                            self._guests, self._breakfast, self._parking,
                            self._pool_access, self._room_type)

if __name__ == "__main__":
    booking = (HotelBookingBuilder("Mumbai", "2025-06-01", "2025-06-05")
               .guests(2).breakfast(True).parking(True).room_type("DELUXE")
               .build())
    print(booking)
// @c++
#include <iostream>
#include <string>

class HotelBooking {
    std::string city, checkIn, checkOut, roomType;
    int guests;
    bool breakfast, parking, poolAccess;

    HotelBooking(std::string city, std::string checkIn, std::string checkOut,
                 int guests, bool breakfast, bool parking, bool poolAccess, std::string roomType)
        : city(city), checkIn(checkIn), checkOut(checkOut), roomType(roomType),
          guests(guests), breakfast(breakfast), parking(parking), poolAccess(poolAccess) {}
public:
    class Builder {
        std::string city, checkIn, checkOut, roomType = "STANDARD";
        int guests = 1;
        bool breakfast = false, parking = false, poolAccess = false;
    public:
        Builder(std::string city, std::string checkIn, std::string checkOut)
            : city(city), checkIn(checkIn), checkOut(checkOut) {}

        Builder& setGuests(int g) { guests = g; return *this; }
        Builder& setBreakfast(bool v) { breakfast = v; return *this; }
        Builder& setParking(bool v) { parking = v; return *this; }
        Builder& setRoomType(const std::string& t) { roomType = t; return *this; }

        HotelBooking build() {
            return HotelBooking(city, checkIn, checkOut, guests, breakfast, parking, poolAccess, roomType);
        }
    };

    friend std::ostream& operator<<(std::ostream& os, const HotelBooking& hb) {
        return os << "Booking: " << hb.city << " " << hb.checkIn << "->" << hb.checkOut;
    }
};

int main() {
    auto booking = HotelBooking::Builder("Mumbai", "2025-06-01", "2025-06-05")
        .setGuests(2).setBreakfast(true).setRoomType("DELUXE").build();
    std::cout << booking << "\n";
    return 0;
}
<!-- @endtabs -->

## Builder vs Constructor

| | Constructor / Telescoping | Builder |
|---|---|---|
| **Readability** | Positional — easy to misorder params | Named methods — self-documenting |
| **Optional params** | Many overloads (explosive) | Only set what you need |
| **Immutability** | Yes (final fields) | Yes (build() creates immutable object) |
| **Validation** | At construction | In \`build()\` method |

## Where Builder Appears in LLD

- **Hotel Booking** (#16): Search filters (city, dates, guests, amenities, price range)
- **Email** (#57): \`new EmailBuilder().to("x").subject("y").body("z").attach("f").build()\`
- **Logger Config** (#15): \`LoggerConfig.builder().level("INFO").format("JSON").output("stdout").build()\`
- **Search** (#25): Query builder with filters, sorting, pagination

## 3-Minute Revision Card

- Builder = readable construction of objects with many optional params
- Required params in Builder constructor, optional params as chainable setters
- \`build()\` validates and creates the immutable product
- In LLD: any object with more than 4-5 optional fields should use Builder
- Alternative in Python: \`dataclass\` with default values often replaces Builder`;
