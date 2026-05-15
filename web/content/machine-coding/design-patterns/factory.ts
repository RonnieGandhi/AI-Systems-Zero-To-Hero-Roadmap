export const title = "Factory Pattern";
export const summary = "| | |";
export const content = `# Factory Pattern

| | |
|---|---|
| **Study time** | 15 min |
| **Interview weight** | Very High — the single most frequently used pattern in LLD |
| **Appears in** | Parking Lot (create vehicle/spot), Vending Machine (create product), Chess (create piece), Elevator (create command), Logger (create handler), Cache (create eviction policy) |

## What Problem It Solves

Object creation logic scattered across client code means every new type requires editing multiple call sites. Factory centralizes creation, giving you one place to change when types change.

## Why It Matters in Interviews

Every LLD problem has a "create these objects" step. The naive approach uses \`new\` with conditionals scattered everywhere. The factory approach puts creation in one place. Interviewers notice the difference. When they ask "add a new vehicle type," you say: "One new class + one new line in the factory."

## Naive (Without Factory) — DON'T

\`\`\`java
if (type.equals("CAR")) spot = new CarSpot();
else if (type.equals("BIKE")) spot = new BikeSpot();
else if (type.equals("TRUCK")) spot = new TruckSpot();
\`\`\`

Every \`if-else\` chain repeated wherever spots are needed.

## With Factory — DO

<!-- @tabs -->
// @java
// --- Products ---
interface ParkingSpot {
    String getId();
    double getHourlyRate();
}

class CarSpot implements ParkingSpot {
    private final String id;
    public CarSpot(String id) { this.id = id; }
    public String getId() { return id; }
    public double getHourlyRate() { return 20.0; }
}

class BikeSpot implements ParkingSpot {
    private final String id;
    public BikeSpot(String id) { this.id = id; }
    public String getId() { return id; }
    public double getHourlyRate() { return 10.0; }
}

class TruckSpot implements ParkingSpot {
    private final String id;
    public TruckSpot(String id) { this.id = id; }
    public String getId() { return id; }
    public double getHourlyRate() { return 40.0; }
}

// --- Factory (centralized creation) ---
enum SpotType { CAR, BIKE, TRUCK }

class ParkingSpotFactory {
    public static ParkingSpot createSpot(SpotType type, String id) {
        return switch (type) {
            case CAR -> new CarSpot(id);
            case BIKE -> new BikeSpot(id);
            case TRUCK -> new TruckSpot(id);
        };
    }
}

// --- Client code ---
public class Main {
    public static void main(String[] args) {
        ParkingSpot carSpot = ParkingSpotFactory.createSpot(SpotType.CAR, "A1");
        ParkingSpot bikeSpot = ParkingSpotFactory.createSpot(SpotType.BIKE, "B2");

        System.out.println("Car spot: " + carSpot.getId() + " Rate: " + carSpot.getHourlyRate());
        System.out.println("Bike spot: " + bikeSpot.getId() + " Rate: " + bikeSpot.getHourlyRate());
    }
}
// @python
from abc import ABC, abstractmethod
from enum import Enum

# --- Products ---
class ParkingSpot(ABC):
    @abstractmethod
    def get_id(self) -> str: pass
    @abstractmethod
    def get_hourly_rate(self) -> float: pass

class CarSpot(ParkingSpot):
    def __init__(self, spot_id: str): self._id = spot_id
    def get_id(self) -> str: return self._id
    def get_hourly_rate(self) -> float: return 20.0

class BikeSpot(ParkingSpot):
    def __init__(self, spot_id: str): self._id = spot_id
    def get_id(self) -> str: return self._id
    def get_hourly_rate(self) -> float: return 10.0

class TruckSpot(ParkingSpot):
    def __init__(self, spot_id: str): self._id = spot_id
    def get_id(self) -> str: return self._id
    def get_hourly_rate(self) -> float: return 40.0

# --- Factory ---
class SpotType(Enum):
    CAR = "CAR"; BIKE = "BIKE"; TRUCK = "TRUCK"

class ParkingSpotFactory:
    _registry = {
        SpotType.CAR: lambda id: CarSpot(id),
        SpotType.BIKE: lambda id: BikeSpot(id),
        SpotType.TRUCK: lambda id: TruckSpot(id),
    }

    @classmethod
    def create_spot(cls, spot_type: SpotType, spot_id: str) -> ParkingSpot:
        creator = cls._registry.get(spot_type)
        if not creator: raise ValueError(f"Unknown type: {spot_type}")
        return creator(spot_id)

if __name__ == "__main__":
    car = ParkingSpotFactory.create_spot(SpotType.CAR, "A1")
    bike = ParkingSpotFactory.create_spot(SpotType.BIKE, "B2")
    print(f"Car spot: {car.get_id()} Rate: {car.get_hourly_rate()}")
    print(f"Bike spot: {bike.get_id()} Rate: {bike.get_hourly_rate()}")
// @c++
#include <iostream>
#include <memory>
#include <unordered_map>
#include <functional>

// --- Products ---
class ParkingSpot {
public:
    virtual std::string getId() const = 0;
    virtual double getHourlyRate() const = 0;
    virtual ~ParkingSpot() = default;
};

class CarSpot : public ParkingSpot {
    std::string id;
public:
    CarSpot(std::string id) : id(id) {}
    std::string getId() const override { return id; }
    double getHourlyRate() const override { return 20.0; }
};

class BikeSpot : public ParkingSpot {
    std::string id;
public:
    BikeSpot(std::string id) : id(id) {}
    std::string getId() const override { return id; }
    double getHourlyRate() const override { return 10.0; }
};

// --- Factory with registry ---
class ParkingSpotFactory {
    using Creator = std::function<std::unique_ptr<ParkingSpot>(const std::string&)>;
    static std::unordered_map<std::string, Creator>& registry() {
        static std::unordered_map<std::string, Creator> reg;
        return reg;
    }
public:
    static void registerType(const std::string& type, Creator creator) {
        registry()[type] = creator;
    }

    static std::unique_ptr<ParkingSpot> create(const std::string& type, const std::string& id) {
        auto it = registry().find(type);
        if (it == registry().end()) throw std::invalid_argument("Unknown type");
        return it->second(id);
    }

    // Register built-in types (could be done in a static init block)
    static void init() {
        registerType("CAR", [](const std::string& id) { return std::make_unique<CarSpot>(id); });
        registerType("BIKE", [](const std::string& id) { return std::make_unique<BikeSpot>(id); });
    }
};

int main() {
    ParkingSpotFactory::init();
    auto car = ParkingSpotFactory::create("CAR", "A1");
    auto bike = ParkingSpotFactory::create("BIKE", "B2");
    std::cout << "Car: " << car->getId() << " Rate: " << car->getHourlyRate() << "\n";
    std::cout << "Bike: " << bike->getId() << " Rate: " << bike->getHourlyRate() << "\n";
    return 0;
}
<!-- @endtabs -->

## Simple Factory vs Factory Method

| | Simple Factory | Factory Method |
|---|---|---|
| **Structure** | One factory class with a switch/registry | Abstract creator with subclass per product |
| **When to use** | Few product types, stable creation | Creation varies per product type |
| **Extension** | Add to the switch/registry | Add a new Creator subclass |
| **Interview fit** | 90% of LLD problems | Use when different types need different setup |

## Where Factory Appears in LLD Problems

| Problem | Product | Factory |
|---|---|---|
| **Parking Lot** (#1) | ParkingSpot | \`ParkingSpotFactory.createSpot(type, id)\` |
| **Chess** (#9) | ChessPiece | \`ChessPieceFactory.createPiece(type, color)\` |
| **Vending Machine** (#7) | Product / Payment | \`ProductFactory\`, \`PaymentHandlerFactory\` |
| **Elevator** (#3) | Command | \`CommandFactory.create(type, params)\` |
| **Splitwise** (#5) | Split Strategy | \`SplitStrategyFactory.create(type, amounts)\` |
| **Notification** (#18) | Channel | \`NotificationChannelFactory.create(channelType)\` |

## Common Interview Traps

| Trap | Why | Fix |
|---|---|---|
| Factory returns \`null\` on unknown type | Client forgets null check → NPE | Throw explicit exception or return Optional |
| Factory depends on concrete types | Violates DIP — factory knows all types | Registry-based factory avoids switch |
| Factory does too much | Mixes validation, creation, and caching | Factory should only create. Keep it thin. |

## 3-Minute Revision Card

- Factory = centralize object creation. One place to change when types change.
- Simple Factory: one method with switch/registry. Factory Method: subclass per creator.
- Use registry map to avoid switch violations of OCP
- Factory returns interface, client never sees concrete class
- Interview signal: "Adding new vehicle = one new class + one line in factory registry"`;
