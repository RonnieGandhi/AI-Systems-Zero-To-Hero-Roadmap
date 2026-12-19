import type { ProblemContent } from "@/content/content-types";
import { CodeTabs } from "@/content/components";
import React from "react";
import { AsciiDiagram } from "@/components/ascii-diagram";
import Link from "@/components/link";

export const title = "Ad-Serving Engine";
export const summary = "Design a real-time ad serving engine supporting advertiser bid management, second-price auction for slot allocation, targeting filters (geo, device, audience), and impression/click tracking.";
export const category = "Ads";
export const difficulty = 4;
export const keyFocus = "Bid Selection, Auction Logic";

const javaCode = `// ─── JAVA BLUEPRINT ──────────────────────────────────────────────────────────
import java.util.*;
import java.util.concurrent.*;
import java.util.concurrent.atomic.AtomicLong;
import java.util.concurrent.locks.*;

enum DeviceType { MOBILE, DESKTOP, TABLET }

class UserContext {
    private final String userId;
    private final String geo;
    private final DeviceType deviceType;
    private final Set<String> interests = new HashSet<>();

    public UserContext(String userId, String geo, DeviceType deviceType, List<String> interests) {
        this.userId = userId;
        this.geo = geo;
        this.deviceType = deviceType;
        this.interests.addAll(interests);
    }

    public String getUserId() { return userId; }
    public String getGeo() { return geo; }
    public DeviceType getDeviceType() { return deviceType; }
    public Set<String> getInterests() { return interests; }
}

// Specification Pattern for Targeting Filter
interface TargetingSpecification {
    boolean isSatisfiedBy(UserContext context);
}

class GeoTargetingSpecification implements TargetingSpecification {
    private final Set<String> allowedGeos;
    public GeoTargetingSpecification(String... geos) {
        this.allowedGeos = new HashSet<>(Arrays.asList(geos));
    }
    @Override
    public boolean isSatisfiedBy(UserContext context) {
        return allowedGeos.isEmpty() || allowedGeos.contains(context.getGeo());
    }
}

class DeviceTargetingSpecification implements TargetingSpecification {
    private final Set<DeviceType> allowedDevices;
    public DeviceTargetingSpecification(DeviceType... devices) {
        this.allowedDevices = new HashSet<>(Arrays.asList(devices));
    }
    @Override
    public boolean isSatisfiedBy(UserContext context) {
        return allowedDevices.isEmpty() || allowedDevices.contains(context.getDeviceType());
    }
}

class AdCampaign {
    private final String id;
    private final double bidAmount; // in dollars
    private final AtomicLong budgetMicroCents;
    private final List<TargetingSpecification> targetSpecs = new ArrayList<>();
    private final String creativeUrl;

    public AdCampaign(String id, double bidAmount, double budget, String creativeUrl) {
        this.id = id;
        this.bidAmount = bidAmount;
        this.budgetMicroCents = new AtomicLong(Math.round(budget * 1_000_000.0));
        this.creativeUrl = creativeUrl;
    }

    public String getId() { return id; }
    public double getBidAmount() { return bidAmount; }
    public String getCreativeUrl() { return creativeUrl; }

    public void addSpecification(TargetingSpecification spec) {
        targetSpecs.add(spec);
    }

    public boolean matchesTarget(UserContext context) {
        for (TargetingSpecification spec : targetSpecs) {
            if (!spec.isSatisfiedBy(context)) return false;
        }
        return true;
    }

    public boolean tryDeductBudget(double cost) {
        long microCost = Math.round(cost * 1_000_000.0);
        while (true) {
            long current = budgetMicroCents.get();
            if (current < microCost) return false;
            if (budgetMicroCents.compareAndSet(current, current - microCost)) {
                return true;
            }
        }
    }

    public double getRemainingBudget() {
        return budgetMicroCents.get() / 1_000_000.0;
    }
}

class FrequencyCapper {
    // Map of UserID -> (CampaignID -> ImpressionCount)
    private final Map<String, Map<String, Integer>> userImpressions = new ConcurrentHashMap<>();

    public boolean isCapReached(String userId, String campaignId, int maxImpressions) {
        Map<String, Integer> campaignCounts = userImpressions.get(userId);
        if (campaignCounts == null) return false;
        return campaignCounts.getOrDefault(campaignId, 0) >= maxImpressions;
    }

    public void recordImpression(String userId, String campaignId) {
        userImpressions.computeIfAbsent(userId, k -> new ConcurrentHashMap<>())
                       .merge(campaignId, 1, Integer::sum);
    }

    // Start a new day: every user and campaign pair is eligible again.
    public void resetDailyCounts() {
        userImpressions.clear();
    }
}

// Strategy Pattern for Auction type
interface AuctionStrategy {
    AuctionResult runAuction(List<AdCampaign> campaigns);
}

class AuctionResult {
    private final AdCampaign winner;
    private final double cost;

    public AuctionResult(AdCampaign winner, double cost) {
        this.winner = winner;
        this.cost = cost;
    }

    public AdCampaign getWinner() { return winner; }
    public double getCost() { return cost; }
}

class SecondPriceVickreyAuction implements AuctionStrategy {
    @Override
    public AuctionResult runAuction(List<AdCampaign> campaigns) {
        if (campaigns.isEmpty()) return null;
        if (campaigns.size() == 1) {
            // Pay a reserve floor price of $0.01 or custom value
            return new AuctionResult(campaigns.get(0), Math.min(0.01, campaigns.get(0).getBidAmount()));
        }

        // Sort campaign list descending by bid amount
        campaigns.sort((a, b) -> Double.compare(b.getBidAmount(), a.getBidAmount()));
        AdCampaign winner = campaigns.get(0);
        double secondBid = campaigns.get(1).getBidAmount();
        // Vickrey model: second price + 1 penny, capped so the winner never pays more than its own bid
        double finalCost = Math.min(secondBid + 0.01, winner.getBidAmount());

        return new AuctionResult(winner, finalCost);
    }
}

class AdServingEngine {
    private final List<AdCampaign> campaigns = new CopyOnWriteArrayList<>();
    private final FrequencyCapper frequencyCapper = new FrequencyCapper();
    private final AuctionStrategy auctionStrategy;
    private final int dailyCapLimit;

    public AdServingEngine(AuctionStrategy auctionStrategy, int dailyCapLimit) {
        this.auctionStrategy = auctionStrategy;
        this.dailyCapLimit = dailyCapLimit;
    }

    public void registerCampaign(AdCampaign campaign) {
        campaigns.add(campaign);
    }

    public void resetDailyCaps() {
        frequencyCapper.resetDailyCounts();
    }

    public String serveAd(UserContext context) {
        List<AdCampaign> eligibleCampaigns = new ArrayList<>();
        
        for (AdCampaign campaign : campaigns) {
            // 1. Evaluate targeting specifications
            if (!campaign.matchesTarget(context)) continue;

            // 2. Enforce frequency capping guard
            if (frequencyCapper.isCapReached(context.getUserId(), campaign.getId(), dailyCapLimit)) {
                System.out.println("Frequency limit reached for Campaign " + campaign.getId() + " and User " + context.getUserId());
                continue;
            }

            // 3. Verify budget exists
            if (campaign.getRemainingBudget() <= 0.0) continue;

            eligibleCampaigns.add(campaign);
        }

        // 4 & 5. Run the second-price Vickrey auction, then try an atomic budget deduction.
        // If the winner lost its budget to a concurrent checkout, exclude it and re-run the
        // auction among the remaining campaigns. This loop terminates (unlike naive recursion).
        while (!eligibleCampaigns.isEmpty()) {
            AuctionResult result = auctionStrategy.runAuction(eligibleCampaigns);
            if (result == null) return "creative_fallback.jpg";

            AdCampaign winner = result.getWinner();
            double cost = result.getCost();

            if (winner.tryDeductBudget(cost)) {
                frequencyCapper.recordImpression(context.getUserId(), winner.getId());
                System.out.println("Served Ad: " + winner.getId() + " to " + context.getUserId() 
                                   + ". Winner bid: $" + winner.getBidAmount() + ". Final Price Paid: $" + String.format("%.2f", cost));
                return winner.getCreativeUrl();
            }

            // Winner ran out of budget in a race condition: drop it and retry the auction.
            System.out.println("Winner " + winner.getId() + " failed budget check due to concurrent checkout. Retrying...");
            eligibleCampaigns.remove(winner);
        }
        return "creative_fallback.jpg";
    }
}

// Complete Simulation
public class Main {
    public static void main(String[] args) {
        AdServingEngine engine = new AdServingEngine(new SecondPriceVickreyAuction(), 2);

        // Define campaigns with different bid sizes
        AdCampaign c1 = new AdCampaign("C-NIKE", 2.50, 10.00, "nike_shoes.jpg");
        c1.addSpecification(new GeoTargetingSpecification("US", "CA"));
        c1.addSpecification(new DeviceTargetingSpecification(DeviceType.MOBILE));

        AdCampaign c2 = new AdCampaign("C-ADIDAS", 1.80, 15.00, "adidas_boost.jpg");
        c2.addSpecification(new GeoTargetingSpecification("US"));

        AdCampaign c3 = new AdCampaign("C-PUMA", 3.00, 3.00, "puma_wild.jpg"); // puma high bid but tight budget
        c3.addSpecification(new GeoTargetingSpecification("US"));

        engine.registerCampaign(c1);
        engine.registerCampaign(c2);
        engine.registerCampaign(c3);

        UserContext user = new UserContext("U-Mark", "US", DeviceType.MOBILE, Arrays.asList("sports", "running"));

        // 1. Serving first ad - expect Puma to win but pay second price ($2.51)
        System.out.println("--- Ad Request 1 ---");
        engine.serveAd(user);

        // 2. Puma budget is now $3.00 - $2.51 = $0.49, so its next $2.51 charge fails
        // Next request - expect Puma to lose the budget check, then Nike wins and pays $1.81
        System.out.println("\\n--- Ad Request 2 ---");
        engine.serveAd(user);

        // 3. Nike wins again, pays Adidas ($1.81)
        System.out.println("\\n--- Ad Request 3 ---");
        engine.serveAd(user);

        // 4. Frequency cap check (Nike has been shown 2 times, limit is 2)
        // Nike should be blocked. Puma fails its charge again, so Adidas wins alone and pays the reserve ($0.01)
        System.out.println("\\n--- Ad Request 4 (Capping verification) ---");
        engine.serveAd(user);

        // 5. A daily reset clears the counts, so Nike is eligible again and wins at $1.81
        System.out.println("\\n--- Ad Request 5 (After daily cap reset) ---");
        engine.resetDailyCaps();
        engine.serveAd(user);

        // 6. Equal bids: the price is capped at the winner's own bid, not bid plus a penny
        List<AdCampaign> tied = new ArrayList<>(Arrays.asList(
            new AdCampaign("C-A", 2.00, 5.00, "a.jpg"), new AdCampaign("C-B", 2.00, 5.00, "b.jpg")));
        System.out.println("Equal bids price: $" + String.format("%.2f", new SecondPriceVickreyAuction().runAuction(tied).getCost()));
    }
}
`;

const typescriptCode = `// ─── TYPESCRIPT BLUEPRINT ───────────────────────────────────────────────────
export enum DeviceType {
  MOBILE = "MOBILE",
  DESKTOP = "DESKTOP",
  TABLET = "TABLET"
}

export class UserContext {
  constructor(
    public readonly userId: string,
    public readonly geo: string,
    public readonly deviceType: DeviceType,
    public readonly interests: Set<string>
  ) {}
}

export interface TargetingSpecification {
  isSatisfiedBy(context: UserContext): boolean;
}

export class GeoTargetingSpecification implements TargetingSpecification {
  private readonly allowedGeos: Set<string>;
  constructor(...geos: string[]) {
    this.allowedGeos = new Set(geos);
  }
  isSatisfiedBy(context: UserContext): boolean {
    return this.allowedGeos.size === 0 || this.allowedGeos.has(context.geo);
  }
}

export class DeviceTargetingSpecification implements TargetingSpecification {
  private readonly allowedDevices: Set<DeviceType>;
  constructor(...devices: DeviceType[]) {
    this.allowedDevices = new Set(devices);
  }
  isSatisfiedBy(context: UserContext): boolean {
    return this.allowedDevices.size === 0 || this.allowedDevices.has(context.deviceType);
  }
}

export class AdCampaign {
  private budgetMicroCents: number;
  private readonly targetSpecs: TargetingSpecification[] = [];

  constructor(
    public readonly id: string,
    public readonly bidAmount: number,
    budget: number,
    public readonly creativeUrl: string
  ) {
    this.budgetMicroCents = Math.round(budget * 1000000);
  }

  public addSpecification(spec: TargetingSpecification): void {
    this.targetSpecs.push(spec);
  }

  public matchesTarget(context: UserContext): boolean {
    return this.targetSpecs.every(spec => spec.isSatisfiedBy(context));
  }

  public tryDeductBudget(cost: number): boolean {
    const microCost = Math.round(cost * 1000000);
    if (this.budgetMicroCents >= microCost) {
      this.budgetMicroCents -= microCost;
      return true;
    }
    return false;
  }

  public getRemainingBudget(): number {
    return this.budgetMicroCents / 1000000;
  }
}

export class FrequencyCapper {
  private readonly userImpressions = new Map<string, Map<string, number>>();

  public isCapReached(userId: string, campaignId: string, maxImpressions: number): boolean {
    const campaignCounts = this.userImpressions.get(userId);
    if (!campaignCounts) return false;
    return (campaignCounts.get(campaignId) || 0) >= maxImpressions;
  }

  public recordImpression(userId: string, campaignId: string): void {
    if (!this.userImpressions.has(userId)) {
      this.userImpressions.set(userId, new Map());
    }
    const counts = this.userImpressions.get(userId)!;
    counts.set(campaignId, (counts.get(campaignId) || 0) + 1);
  }

  // Start a new day: every user and campaign pair is eligible again.
  public resetDailyCounts(): void {
    this.userImpressions.clear();
  }
}

export interface AuctionStrategy {
  runAuction(campaigns: AdCampaign[]): AuctionResult | null;
}

export class AuctionResult {
  constructor(
    public readonly winner: AdCampaign,
    public readonly cost: number
  ) {}
}

export class SecondPriceVickreyAuction implements AuctionStrategy {
  runAuction(campaigns: AdCampaign[]): AuctionResult | null {
    if (campaigns.length === 0) return null;
    if (campaigns.length === 1) {
      return new AuctionResult(campaigns[0], Math.min(0.01, campaigns[0].bidAmount));
    }

    campaigns.sort((a, b) => b.bidAmount - a.bidAmount);
    const winner = campaigns[0];
    const secondBid = campaigns[1].bidAmount;
    // Second price + 1 penny, capped so the winner never pays more than its own bid
    const finalCost = Math.min(secondBid + 0.01, winner.bidAmount);

    return new AuctionResult(winner, finalCost);
  }
}

export class AdServingEngine {
  private readonly campaigns: AdCampaign[] = [];
  private readonly frequencyCapper = new FrequencyCapper();

  constructor(
    private readonly auctionStrategy: AuctionStrategy,
    private readonly dailyCapLimit: number
  ) {}

  public registerCampaign(campaign: AdCampaign): void {
    this.campaigns.push(campaign);
  }

  public resetDailyCaps(): void {
    this.frequencyCapper.resetDailyCounts();
  }

  public serveAd(context: UserContext): string {
    const eligibleCampaigns = this.campaigns.filter(campaign => {
      if (!campaign.matchesTarget(context)) return false;
      if (this.frequencyCapper.isCapReached(context.userId, campaign.id, this.dailyCapLimit)) return false;
      if (campaign.getRemainingBudget() <= 0.0) return false;
      return true;
    });

    // Run the auction, then try an atomic budget deduction. If the winner lost its budget to a
    // concurrent checkout, exclude it and re-run the auction among the rest (this loop terminates).
    while (eligibleCampaigns.length > 0) {
      const result = this.auctionStrategy.runAuction(eligibleCampaigns);
      if (!result) return "creative_fallback.jpg";

      const { winner, cost } = result;

      if (winner.tryDeductBudget(cost)) {
        this.frequencyCapper.recordImpression(context.userId, winner.id);
        console.log(\`Served Ad: \${winner.id} to \${context.userId}. Bid: \$\${winner.bidAmount}. Price Paid: \$\${cost.toFixed(2)}\`);
        return winner.creativeUrl;
      }

      const idx = eligibleCampaigns.indexOf(winner);
      if (idx >= 0) eligibleCampaigns.splice(idx, 1);
    }
    return "creative_fallback.jpg";
  }
}

// ─── DEMO DRIVER (directly executable) ───────────────────────────────────────
export function runDriver(): void {
  console.log("=== Real-Time Ad Serving Engine Simulation ===");

  const engine = new AdServingEngine(new SecondPriceVickreyAuction(), 2);

  const nike = new AdCampaign("C-NIKE", 2.5, 10.0, "nike_shoes.jpg");
  nike.addSpecification(new GeoTargetingSpecification("US", "CA"));
  nike.addSpecification(new DeviceTargetingSpecification(DeviceType.MOBILE));

  const adidas = new AdCampaign("C-ADIDAS", 1.8, 15.0, "adidas_boost.jpg");
  adidas.addSpecification(new GeoTargetingSpecification("US"));

  const puma = new AdCampaign("C-PUMA", 3.0, 3.0, "puma_wild.jpg"); // high bid, tight budget
  puma.addSpecification(new GeoTargetingSpecification("US"));

  engine.registerCampaign(nike);
  engine.registerCampaign(adidas);
  engine.registerCampaign(puma);

  const user = new UserContext("U-Mark", "US", DeviceType.MOBILE, new Set(["sports", "running"]));

  const budgetSnapshot = (): void =>
    console.log(
      "  Budgets -> PUMA $" + puma.getRemainingBudget().toFixed(2) +
      ", NIKE $" + nike.getRemainingBudget().toFixed(2) +
      ", ADIDAS $" + adidas.getRemainingBudget().toFixed(2)
    );

  for (let req = 1; req <= 4; req++) {
    console.log("\\n--- Ad Request " + req + " ---");
    engine.serveAd(user);
    budgetSnapshot();
  }

  // A daily reset clears the counts, so Nike is eligible again and wins at $1.81
  console.log("\\n--- Ad Request 5 (After daily cap reset) ---");
  engine.resetDailyCaps();
  engine.serveAd(user);

  // Equal bids: the price is capped at the winner's own bid, not bid plus a penny
  const tied = [new AdCampaign("C-A", 2.0, 5.0, "a.jpg"), new AdCampaign("C-B", 2.0, 5.0, "b.jpg")];
  console.log("Equal bids price: $" + new SecondPriceVickreyAuction().runAuction(tied)!.cost.toFixed(2));

  console.log("\\n[Simulation Completed Successfully]");
}

runDriver();
`;

const pythonCode = `# ─── PYTHON BLUEPRINT ─────────────────────────────────────────────────────────
import threading
from enum import Enum
from typing import List, Dict, Set, Optional

class DeviceType(Enum):
    MOBILE = 1
    DESKTOP = 2
    TABLET = 3

class UserContext:
    def __init__(self, user_id: str, geo: str, device_type: DeviceType, interests: List[str]):
        self.user_id = user_id
        self.geo = geo
        self.device_type = device_type
        self.interests = set(interests)

class TargetingSpecification:
    def is_satisfied_by(self, context: UserContext) -> bool:
        pass

class GeoTargetingSpecification(TargetingSpecification):
    def __init__(self, *geos: str):
        self.allowed_geos = set(geos)
    def is_satisfied_by(self, context: UserContext) -> bool:
        return not self.allowed_geos or context.geo in self.allowed_geos

class DeviceTargetingSpecification(TargetingSpecification):
    def __init__(self, *devices: DeviceType):
        self.allowed_devices = set(devices)
    def is_satisfied_by(self, context: UserContext) -> bool:
        return not self.allowed_devices or context.device_type in self.allowed_devices

class AdCampaign:
    def __init__(self, campaign_id: str, bid_amount: float, budget: float, creative_url: str):
        self.id = campaign_id
        self.bid_amount = bid_amount
        self.budget_micro_cents = round(budget * 1000000.0)
        self.creative_url = creative_url
        self.target_specs: List[TargetingSpecification] = []
        self._lock = threading.Lock()

    def add_specification(self, spec: TargetingSpecification):
        self.target_specs.append(spec)

    def matches_target(self, context: UserContext) -> bool:
        return all(spec.is_satisfied_by(context) for spec in self.target_specs)

    def try_deduct_budget(self, cost: float) -> bool:
        micro_cost = round(cost * 1000000.0)
        with self._lock:
            if self.budget_micro_cents >= micro_cost:
                self.budget_micro_cents -= micro_cost
                return True
            return False

    def get_remaining_budget(self) -> float:
        with self._lock:
            return self.budget_micro_cents / 1000000.0

class FrequencyCapper:
    def __init__(self):
        self.user_impressions: Dict[str, Dict[str, int]] = {}
        self._lock = threading.Lock()

    def is_cap_reached(self, user_id: str, campaign_id: str, max_impressions: int) -> bool:
        with self._lock:
            campaign_counts = self.user_impressions.get(user_id)
            if not campaign_counts:
                return False
            return campaign_counts.get(campaign_id, 0) >= max_impressions

    def record_impression(self, user_id: str, campaign_id: str):
        with self._lock:
            if user_id not in self.user_impressions:
                self.user_impressions[user_id] = {}
            counts = self.user_impressions[user_id]
            counts[campaign_id] = counts.get(campaign_id, 0) + 1

    def reset_daily_counts(self):
        # Start a new day: every user and campaign pair is eligible again.
        with self._lock:
            self.user_impressions.clear()

class AuctionResult:
    def __init__(self, winner: AdCampaign, cost: float):
        self.winner = winner
        self.cost = cost

class AuctionStrategy:
    def run_auction(self, campaigns: List[AdCampaign]) -> Optional[AuctionResult]:
        pass

class SecondPriceVickreyAuction(AuctionStrategy):
    def run_auction(self, campaigns: List[AdCampaign]) -> Optional[AuctionResult]:
        if not campaigns:
            return None
        if len(campaigns) == 1:
            return AuctionResult(campaigns[0], min(0.01, campaigns[0].bid_amount))

        sorted_campaigns = sorted(campaigns, key=lambda c: c.bid_amount, reverse=True)
        winner = sorted_campaigns[0]
        second_bid = sorted_campaigns[1].bid_amount
        # Second price + 1 penny, capped so the winner never pays more than its own bid
        final_cost = min(second_bid + 0.01, winner.bid_amount)

        return AuctionResult(winner, final_cost)

class AdServingEngine:
    def __init__(self, auction_strategy: AuctionStrategy, daily_cap_limit: int):
        self.campaigns: List[AdCampaign] = []
        self.frequency_capper = FrequencyCapper()
        self.auction_strategy = auction_strategy
        self.daily_cap_limit = daily_cap_limit
        self._lock = threading.Lock()

    def register_campaign(self, campaign: AdCampaign):
        with self._lock:
            self.campaigns.append(campaign)

    def reset_daily_caps(self):
        self.frequency_capper.reset_daily_counts()

    def serve_ad(self, context: UserContext) -> str:
        with self._lock:
            current_campaigns = list(self.campaigns)

        eligible_campaigns = []
        for campaign in current_campaigns:
            if not campaign.matches_target(context):
                continue
            if self.frequency_capper.is_cap_reached(context.user_id, campaign.id, self.daily_cap_limit):
                continue
            if campaign.get_remaining_budget() <= 0.0:
                continue
            eligible_campaigns.append(campaign)

        while eligible_campaigns:
            result = self.auction_strategy.run_auction(eligible_campaigns)
            if not result:
                break

            winner = result.winner
            cost = result.cost

            if winner.try_deduct_budget(cost):
                self.frequency_capper.record_impression(context.user_id, winner.id)
                print(f"Served Ad: {winner.id} to {context.user_id}. Bid: \${winner.bid_amount:.2f}. Price Paid: \${cost:.2f}")
                return winner.creative_url
            else:
                print(f"Winner {winner.id} failed budget check due to concurrent checkout. Retrying...")
                eligible_campaigns.remove(winner)

        return "creative_fallback.jpg"
if __name__ == "__main__":
    print("=" * 80)
    print("               REAL-TIME AD SERVING ENGINE SIMULATION")
    print("=" * 80)

    print("\\n[Boot] Initializing Ad Serving Engine...")
    engine = AdServingEngine(
        SecondPriceVickreyAuction(),
        daily_cap_limit=2
    )

    print("[Boot] Auction Strategy Loaded -> Second Price Vickrey Auction")
    print("[Boot] Daily Frequency Cap -> 2 impressions/user/campaign")

    print("\\n" + "-" * 80)
    print("                    REGISTERING CAMPAIGNS")
    print("-" * 80)

    # NIKE
    c1 = AdCampaign("C-NIKE", 2.50, 10.00, "nike_shoes.jpg")
    c1.add_specification(GeoTargetingSpecification("US", "CA"))
    c1.add_specification(DeviceTargetingSpecification(DeviceType.MOBILE))

    print(f"[Campaign Registered] {c1.id}")
    print(f"  Bid Amount       : \${c1.bid_amount}")
    print(f"  Remaining Budget : \${c1.get_remaining_budget():.2f}")
    print(f"  Targeting        : GEO(US, CA), DEVICE(MOBILE)")

    # ADIDAS
    c2 = AdCampaign("C-ADIDAS", 1.80, 15.00, "adidas_boost.jpg")
    c2.add_specification(GeoTargetingSpecification("US"))

    print(f"\\n[Campaign Registered] {c2.id}")
    print(f"  Bid Amount       : \${c2.bid_amount}")
    print(f"  Remaining Budget : \${c2.get_remaining_budget():.2f}")
    print(f"  Targeting        : GEO(US)")

    # PUMA
    c3 = AdCampaign("C-PUMA", 3.00, 3.00, "puma_wild.jpg")
    c3.add_specification(GeoTargetingSpecification("US"))

    print(f"\\n[Campaign Registered] {c3.id}")
    print(f"  Bid Amount       : \${c3.bid_amount}")
    print(f"  Remaining Budget : \${c3.get_remaining_budget():.2f}")
    print(f"  Targeting        : GEO(US)")
    print(f"  Note             : High bidder with tight budget")

    engine.register_campaign(c1)
    engine.register_campaign(c2)
    engine.register_campaign(c3)

    print("\\n" + "-" * 80)
    print("                         USER CONTEXT")
    print("-" * 80)

    user = UserContext(
        "U-Mark",
        "US",
        DeviceType.MOBILE,
        ["sports", "running"]
    )

    print(f"User ID     : {user.user_id}")
    print(f"Geo         : {user.geo}")
    print(f"Device      : {user.device_type.name}")
    print(f"Interests   : {sorted(user.interests)}")

    print("\\n" + "=" * 80)
    print("                      LIVE AUCTION TRAFFIC")
    print("=" * 80)

    # Request 1
    print("\\n--- Ad Request 1 ---")
    print("[Auction] Eligible Campaigns:")
    print("  - C-PUMA   ($3.00)")
    print("  - C-NIKE   ($2.50)")
    print("  - C-ADIDAS ($1.80)")
    print("[Expected] PUMA should win and pay second-price: $2.51")

    engine.serve_ad(user)

    print("\\n[Budget Snapshot]")
    print(f"  C-PUMA   -> \${c3.get_remaining_budget():.2f}")
    print(f"  C-NIKE   -> \${c1.get_remaining_budget():.2f}")
    print(f"  C-ADIDAS -> \${c2.get_remaining_budget():.2f}")

    # Request 2
    print("\\n--- Ad Request 2 ---")
    print("[Expected] PUMA should now fail budget check.")
    print("[Expected] NIKE should win and pay ADIDAS bid + 0.01")

    engine.serve_ad(user)

    print("\\n[Budget Snapshot]")
    print(f"  C-PUMA   -> \${c3.get_remaining_budget():.2f}")
    print(f"  C-NIKE   -> \${c1.get_remaining_budget():.2f}")
    print(f"  C-ADIDAS -> \${c2.get_remaining_budget():.2f}")

    # Request 3
    print("\\n--- Ad Request 3 ---")
    print("[Expected] NIKE should serve again.")
    print("[Expected] Frequency count for NIKE becomes 2.")

    engine.serve_ad(user)

    # Request 4
    print("\\n--- Ad Request 4 (Frequency Cap Verification) ---")
    print("[Expected] NIKE should now be blocked by frequency cap.")
    print("[Expected] PUMA fails its charge again, so ADIDAS should serve alone.")

    engine.serve_ad(user)

    # Request 5
    print("\\n--- Ad Request 5 (After daily cap reset) ---")
    engine.reset_daily_caps()
    engine.serve_ad(user)

    # Equal bids: the price is capped at the winner's own bid, not bid plus a penny
    tied = [AdCampaign("C-A", 2.00, 5.00, "a.jpg"), AdCampaign("C-B", 2.00, 5.00, "b.jpg")]
    print(f"Equal bids price: \${SecondPriceVickreyAuction().run_auction(tied).cost:.2f}")

    print("\\n" + "=" * 80)
    print("                        FINAL SYSTEM STATE")
    print("=" * 80)

    print("\\n[Final Campaign Budgets]")
    print(f"  C-PUMA   -> \${c3.get_remaining_budget():.2f}")
    print(f"  C-NIKE   -> \${c1.get_remaining_budget():.2f}")
    print(f"  C-ADIDAS -> \${c2.get_remaining_budget():.2f}")

    print("\\n[Frequency Cap State]")
    print(engine.frequency_capper.user_impressions)

    print("\\n[Simulation Completed Successfully]")
    print("=" * 80)
`;

export const content: ProblemContent = {
  slug: "42-ad-serving-engine",
  quickCard: {
    kind: "lld",
    entities: [
      "AdServingEngine",
      "AdCampaign",
      "UserContext",
      "TargetingSpecification",
      "FrequencyCapper",
      "AuctionStrategy",
      "SecondPriceVickreyAuction",
    ],
    patterns: [
      { pattern: "Specification", where: "Geo and device `TargetingSpecification` classes stack on an `AdCampaign` and every one must pass." },
      { pattern: "Strategy", where: "`AuctionStrategy` isolates `SecondPriceVickreyAuction`, so a first-price model can replace it." },
    ],
    keyIdea: "Filter campaigns cheapest-first by targeting, frequency cap and remaining budget, then run a second-price auction. The winner pays the runner-up bid plus $0.01, never more than its own bid, or a reserve floor when only one bidder is left.",
    hazard: "A parallel request drains the winner's budget between selection and charge. `AdCampaign.tryDeductBudget()` does compare-and-set on an `AtomicLong` of micro-cents, and on failure the engine drops that winner and re-auctions.",
    extensions: [
      "Reset impression counts on a schedule by keying `FrequencyCapper` on user and date, instead of calling `resetDailyCaps()` by hand.",
      "Add a first-price `AuctionStrategy` and compare revenue against second price.",
      "Pace each campaign's daily budget evenly across the day instead of spending it early.",
    ],
  },
  lldDepth: {
    probes: [
      {
        question: "Why does getRemainingBudget check exist if tryDeductBudget already guards the money?",
        answer: "The check in serveAd is only an optimistic filter that removes dead campaigns before the auction, so they do not become the price setting second bidder. It can be stale by the time the auction ends. The real guard is the compareAndSet loop in tryDeductBudget on the AtomicLong of micro cents, which fails when current is below the cost. Storing money as a long avoids floating point drift, and the cost is rounding every price with Math.round.",
        level: "senior",
      },
      {
        question: "The auction winner loses the budget race. Why is the retry loop safe and what changes in the price?",
        answer: "serveAd removes the failed winner from eligibleCampaigns and runs the auction again, so each pass has strictly fewer campaigns and the loop must end. The price can change, because the old runner up becomes the winner and the new second bid is lower, or a single bidder pays only the 0.01 reserve. That can look cheap to the advertiser. Naive recursion would work too but risks deep stacks. A campaign with budget below the winning price is dropped for this request only.",
        level: "senior",
      },
      {
        question: "Frequency capping uses check then record. How can a user see more ads than the cap, and how do you fix it?",
        answer: "isCapReached and recordImpression are separate steps, so two parallel requests from one user can both pass the check and both be served. FrequencyCapper only guards each map update. I would add one method that increments with merge and compares the new count to the limit, and undoes the count if the budget charge then fails. The other option is a per user lock. The counts are cleared only when something calls resetDailyCaps, which empties the capper map, so a scheduler must trigger it at day rollover or the key needs a date.",
        level: "staff",
      },
      {
        question: "How do you add a first price auction and what does it change for the tests?",
        answer: "Implement AuctionStrategy as FirstPriceAuction, where the winner pays its own bid, and pass it into the AdServingEngine constructor. serveAd stays unchanged, which is the point of the strategy seam. Tests build campaigns with fixed bids and compare AuctionResult cost for both strategies. Compare against the second price rule, which adds 0.01 to the runner up but takes the smaller of that and the winner's own bid. With equal bids the price therefore equals the bid, never above it.",
        level: "staff",
      },
      {
        question: "Targeting grows to include interests, time of day and combinations like geo and not mobile. Where does it go?",
        answer: "Each rule is a new TargetingSpecification and AdCampaign.matchesTarget already requires all of them to pass. UserContext already holds interests, so an InterestSpecification needs no engine change. For OR and NOT, add AnySpecification, AllSpecification and NotSpecification classes that wrap other specifications, so a campaign still holds a flat list. The cost is that matching is a linear scan of every campaign per request, which needs an index by geo for large inventories.",
        level: "senior",
      },
      {
        question: "Traffic is 10x and campaigns number in the hundreds of thousands. What breaks first?",
        answer: "serveAd loops over every campaign in the CopyOnWriteArrayList for each request, and every registerCampaign copies the whole array. I would index campaigns by geo and device and pre filter, keep a top N by bid, and register through a periodic snapshot. The budget CAS per campaign becomes a hot spot for a popular campaign, so budget is leased to servers in small chunks and reconciled later. The price is that spend can briefly overshoot.",
        level: "staff",
      },
      {
        question: "How do you test the budget race deterministically?",
        answer: "Create two campaigns where the high bidder has budget for exactly one charge, then start many threads behind a CountDownLatch calling serveAd with different users. Assert the winner's getRemainingBudget never goes negative, that total spend equals the sum of the costs actually served, and that the rest got the second campaign or the fallback. For a single threaded version, call tryDeductBudget directly to drain the budget between filtering and charging.",
        level: "senior",
      },
    ],
  },
  title: "Ad-Serving Engine",
  order: 42,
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
              <li><strong>Targeted Ad Matching</strong>: Filter eligible ad campaigns based on user context details (geo, device type, audience segments) using the <em>Specification Pattern</em>. The user context also carries interests, but the shipped specifications only test geo and device.</li>
              <li><strong>Second-Price Vickrey Auctions</strong>: Run real-time auctions where the winning advertiser pays the second-highest bid plus a $0.01 increment, capped at its own bid.</li>
              <li><strong>Atomic Budget Deductions</strong>: Manage campaign budgets as whole micro-cents, rounded on entry, so concurrent deductions are compared and subtracted as integers.</li>
              <li><strong>Frequency Capping Guards</strong>: Limit a campaign to N impressions per user. The counter is cumulative until <code>resetDailyCaps()</code> is called, and the blueprint has no scheduler that calls it.</li>
            </ul>
          </section>
          <section>
            <h3>Explicit Boundaries (Out-of-Scope)</h3>
            <ul>
              <li><strong>No Complex RTB OpenRTB Bid Protocols</strong>: Bypasses live external DSP/SSP bidding round-trips over open web networks.</li>
              <li><strong>No ML-Based Click-Through Rate (CTR) Predictors</strong>: Excludes predicting click probabilities using neural networks.</li>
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
          <p>The engine holds campaigns, a frequency capper, and a pluggable auction strategy. Each campaign carries its bid, an atomic budget, and a list of targeting specifications. A request builds a user context, filters eligible campaigns, runs the auction, and charges the winner. Field and method names mirror the Java blueprint.</p>
          <AsciiDiagram diagram={`
Ad-Serving Engine  ·  UML Class Diagram
========================================================================================================

                                                         ┌─────────────────────────────────────────────────────┐
                                                         │                   AdServingEngine                   │
                                                         ├─────────────────────────────────────────────────────┤
                                                         │ - campaigns: List<AdCampaign>                       │
                                                         │ - frequencyCapper: FrequencyCapper                  │
                                                         │ - auctionStrategy: AuctionStrategy                  │
                                                         │ - dailyCapLimit: int                                │
                                                         ├─────────────────────────────────────────────────────┤
                                                         │ + registerCampaign(c): void                         │
                                                         │ + serveAd(context): String  «AHA filter + auction»  │
                                                         └──────────────────────────┬──────────────────────────┘
                                                                                    │
                          ┌─────────────────────────────────────────────────────────┼───────────────────────────────────────────────────────┐
                          │ auctions                                                │ caps-via                                              │ prices-via
                          ▼                                                         ▼                                                       ▼
  ┌──────────────────────────────────────────────┐      ┌───────────────────────────────────────────────────────┐      ┌─────────────────────────────────────────┐
  │                  AdCampaign                  │      │                    FrequencyCapper                    │      │               «interface»               │
  ├──────────────────────────────────────────────┤      ├───────────────────────────────────────────────────────┤      │             AuctionStrategy             │
  │ - id, creativeUrl: String                    │      │ - userImpressions: Map<String, Map<String, Integer>>  │      ├─────────────────────────────────────────┤
  │ - bidAmount: double                          │      ├───────────────────────────────────────────────────────┤      │ + runAuction(campaigns): AuctionResult  │
  │ - budgetMicroCents: AtomicLong               │      │ + isCapReached(..)                                    │      └────────────────────△────────────────────┘
  │ - targetSpecs: List<TargetingSpecification>  │      │ + recordImpression(..)                                │                           ┊
  ├──────────────────────────────────────────────┤      └───────────────────────────────────────────────────────┘             implements    ┊
  │ + matchesTarget(ctx): boolean                │                                                                                          ┊
  │ + tryDeductBudget(cost): boolean  «CAS»      │                                                                     ┌────────────────────┴───────────────────┐
  └───────────────────────┬──────────────────────┘                                                                     │       SecondPriceVickreyAuction        │
                          │                                                                                            ├────────────────────────────────────────┤
                          │ targeted-by                                                                                │ + runAuction(..)  «2nd price + $0.01»  │
                                                                                                                       └────────────────────────────────────────┘
         ┌────────────────┬───────────────┐
         │          «interface»           │
         │     TargetingSpecification     │
         ├────────────────────────────────┤
         │ + isSatisfiedBy(ctx): boolean  │
         └────────────────△───────────────┘
                          ┊
               implements ┊
                          ┊
             ┌────────────┴────────────┐
             │         «specs»         │
             │      Geo / Device       │
             ├─────────────────────────┤
             │ TargetingSpecification  │
             ├─────────────────────────┤
             │ + isSatisfiedBy(ctx)    │
             └─────────────────────────┘

  ·· serveAd builds a UserContext (geo/device/interests) that TargetingSpecifications test

  AHA: winner pays the SECOND-highest bid + $0.01 (Vickrey), making honest bidding optimal;
  price is capped at the winner's own bid; budgets in micro-cents + CAS deduction mean an
  ad is only served after its charge succeeded.

  Legend:   ◆── owns    ──▶ auctions/caps/prices    △── implements interface
`} />
          <ul>
            <li><strong>Composable targeting</strong>: <code>TargetingSpecification</code> lets geo, device, and future filters combine so a campaign matches only the right user.</li>
            <li><strong>Atomic budgets</strong>: <code>AdCampaign</code> holds its budget in micro-cents and deducts via compare-and-set, so a campaign cannot be charged more than its remaining budget.</li>
            <li><strong>Swappable auction</strong>: <code>AuctionStrategy</code> isolates the second-price rule, so first-price or other models drop in cleanly.</li>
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
            <li><strong>Specification Pattern (Audience Targeting)</strong>:
              Decoupling targeting logic (Geo requirements, Device rules) into clean specification classes allows engineers to expand targeting criteria without changing core auction engines, satisfying SRP.
            </li>
            <li><strong>Strategy Pattern (Auction Strategies)</strong>:
              Encapsulating bid models (First-price vs Second-price auctions) makes it easy to switch or compare different auction systems, satisfying Open-Closed Principle.
            </li>
          </ul>
        </div>
      ),
    },
    {
      type: "algorithm",
      title: "Algorithm: Eligibility Filtering & Second-Price Auction",
      icon: "∑",
      content: (
        <div className="stack-md">
          <p>Serving an ad in milliseconds is a two-stage algorithm: narrow thousands of campaigns down to the few that are eligible, then run an auction whose pricing rule is deliberately counterintuitive.</p>
          <h3>Eligibility Is A Gauntlet Of Cheap Filters</h3>
          <p>Each campaign must clear three gates before it can bid. Its targeting specifications must all be satisfied by the user context, it must not have hit the per-user frequency cap, and it must have budget remaining. These checks are ordered cheapest-first so most campaigns fall out early, leaving only a small eligible set for the auction.</p>
          <h3>Why Second Price Is The Smart Rule</h3>
          <p>The winner is the highest bidder, but it pays only the second-highest bid plus a penny, capped at its own bid, which matters when bids tie. The aha moment is that this Vickrey rule makes honest bidding the optimal strategy: because you never pay your own number, there is no incentive to shade your bid downward to avoid overpaying. Advertisers can bid their true value, which makes the whole marketplace more efficient and stable.</p>
          <ol>
            <li>Filter campaigns by targeting, frequency cap, and remaining budget.</li>
            <li>Sort the survivors by bid and take the top as the winner.</li>
            <li>Charge the second-highest bid plus one cent, capped at the winner's own bid, or a reserve floor if only one bidder remains.</li>
            <li>Deduct the price atomically. If a concurrent charge emptied the budget, drop that winner and re-run the auction.</li>
          </ol>
          <h3>Correctness Under Concurrency</h3>
          <p>Budgets live in whole micro-cents, rounded from the dollar amount, and deductions use compare-and-set. If the winner&rsquo;s budget was drained by a parallel request between selection and charging, the deduction fails and the engine removes that campaign and re-auctions among the rest. An ad is therefore returned only after its charge succeeded.</p>
        </div>
      ),
    },
    {
      type: "execution-workflows",
      title: "Core Execution Workflows",
      icon: "{ }",
      content: (
        <div className="stack-md">
          <h3>Ad Request & Auction Loop</h3>
          <ol>
            <li>Client triggers an ad load request: <code>serveAd(userContext)</code>.</li>
            <li>Filter campaigns by every targeting specification (geo, device), the frequency cap and remaining budget.</li>
            <li>If no campaigns match target specifications, return a default fallback ad.</li>
            <li>Run a second-price auction on the matching campaigns:
              <ol type="a">
                <li>Identify the highest bidder (the winner) and the second-highest bid.</li>
                <li>Calculate the price: <code>price = min(secondBid + 0.01, winnerBid)</code>.</li>
              </ol>
            </li>
            <li>Deduct the calculated price from the winning campaign's budget atomically (CAS in micro-cents). On failure, drop the winner and re-run the auction.</li>
            <li>Record the impression in the user's frequency cap count and return the winning creative. If every candidate fails its charge, return the fallback.</li>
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
            The Java blueprint lets many request threads call <code>serveAd</code> at once without a global lock. Each piece of shared state has its own protection, and a few gaps are accepted on purpose.
          </p>
          <ul>
            <li><strong>Budget deduction</strong>: <code>AdCampaign</code> keeps its budget in an <code>AtomicLong</code> of micro-cents and <code>tryDeductBudget</code> loops on compare-and-set, so two requests can never both spend the same money. The earlier <code>getRemainingBudget() &gt; 0</code> check is only an optimistic filter, and the CAS is the real guard.</li>
            <li><strong>Campaign list</strong>: <code>CopyOnWriteArrayList</code> gives each request a stable snapshot to iterate while campaigns are registered.</li>
            <li><strong>Frequency counts</strong>: <code>ConcurrentHashMap</code> with <code>computeIfAbsent</code> and <code>merge</code> keeps the counters uncorrupted. Checking the cap and recording the impression are separate steps, so parallel requests from one user can slightly exceed the cap. A per-user lock or an atomic check-and-increment would close that gap.</li>
            <li><strong>Other languages</strong>: Python guards budgets, counts and the campaign list with <code>threading.Lock</code>. TypeScript runs on a single thread, so its code has no locking.</li>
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
          <p>Clean reference designs demonstrating eligibility filtering and second-price auctions in Java, TypeScript, and Python.</p>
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
          <p>An ad server is an auction engine with specification-based targeting and atomic budgets, so it connects to other auction, rule-engine, and capped-counter designs.</p>
          <h3>Related Machine Coding Problems</h3>
          <ul>
            <li><Link prefetch={false} href="/machine-coding/problems/29-stock-brokerage" className="content-internal-link">Stock Brokerage System</Link> is another real-time bid-matching engine.</li>
            <li><Link prefetch={false} href="/machine-coding/problems/36-coupon-management" className="content-internal-link">Coupon Management</Link> shares the specification-based rule engine with atomic caps.</li>
            <li><Link prefetch={false} href="/machine-coding/problems/08-api-rate-limiter" className="content-internal-link">API Rate Limiter</Link> shares the per-user capped-counter pattern behind frequency capping.</li>
          </ul>
          <h3>Design Patterns Used Here</h3>
          <ul>
            <li><Link prefetch={false} href="/machine-coding/design-patterns/strategy" className="content-internal-link">Strategy</Link> swaps the auction pricing model.</li>
          </ul>
        </div>
      ),
    },
  ],
};
