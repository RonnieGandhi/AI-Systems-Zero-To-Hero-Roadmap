import type { ProblemContent } from "@/content/content-types";
import { CodeTabs } from "@/content/components";
import React from "react";
import { AsciiDiagram } from "@/components/ascii-diagram";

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
        this.budgetMicroCents = new AtomicLong((long)(budget * 1_000_000.0));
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
        long microCost = (long)(cost * 1_000_000.0);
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
            return new AuctionResult(campaigns.get(0), 0.01);
        }

        // Sort campaign list descending by bid amount
        campaigns.sort((a, b) -> Double.compare(b.getBidAmount(), a.getBidAmount()));
        AdCampaign winner = campaigns.get(0);
        double secondBid = campaigns.get(1).getBidAmount();
        double finalCost = secondBid + 0.01; // Vickrey model: Second price + 1 penny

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

        if (eligibleCampaigns.isEmpty()) {
            return "creative_fallback.jpg"; // Default fallback creative
        }

        // 4. Run second-price Vickrey auction
        AuctionResult result = auctionStrategy.runAuction(eligibleCampaigns);
        if (result == null) return "creative_fallback.jpg";

        AdCampaign winner = result.getWinner();
        double cost = result.getCost();

        // 5. Try atomic budget deduction
        if (winner.tryDeductBudget(cost)) {
            frequencyCapper.recordImpression(context.getUserId(), winner.getId());
            System.out.println("Served Ad: " + winner.getId() + " to " + context.getUserId() 
                               + ". Winner bid: $" + winner.getBidAmount() + ". Final Price Paid: $" + String.format("%.2f", cost));
            return winner.getCreativeUrl();
        } else {
            // Recurse / fallback if winner ran out of budget in a race condition
            System.out.println("Winner " + winner.getId() + " failed budget check due to concurrent checkout. Retrying...");
            return serveAd(context);
        }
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

        AdCampaign c3 = new AdCampaign("C-PUMA", 3.00, 0.50, "puma_wild.jpg"); // puma high bid but very low budget
        c3.addSpecification(new GeoTargetingSpecification("US"));

        engine.registerCampaign(c1);
        engine.registerCampaign(c2);
        engine.registerCampaign(c3);

        UserContext user = new UserContext("U-Mark", "US", DeviceType.MOBILE, Arrays.asList("sports", "running"));

        // 1. Serving first ad - expect Puma to win but pay second price ($2.51)
        System.out.println("--- Ad Request 1 ---");
        engine.serveAd(user);

        // 2. Puma budget is now $0.50 - $2.51 = failed (insufficient budget)
        // Next request - expect Nike to win and pay Adidas's price ($1.81)
        System.out.println("\\n--- Ad Request 2 ---");
        engine.serveAd(user);

        // 3. Nike wins again, pays Adidas ($1.81)
        System.out.println("\\n--- Ad Request 3 ---");
        engine.serveAd(user);

        // 4. Frequency cap check (Nike has been shown 2 times, limit is 2)
        // Nike should be blocked. Expect Adidas to win and pay reserve limit ($0.01)
        System.out.println("\\n--- Ad Request 4 (Capping verification) ---");
        engine.serveAd(user);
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
    this.budgetMicroCents = budget * 1000000;
  }

  public addSpecification(spec: TargetingSpecification): void {
    this.targetSpecs.push(spec);
  }

  public matchesTarget(context: UserContext): boolean {
    return this.targetSpecs.every(spec => spec.isSatisfiedBy(context));
  }

  public tryDeductBudget(cost: number): boolean {
    const microCost = cost * 1000000;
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
      return new AuctionResult(campaigns[0], 0.01);
    }

    campaigns.sort((a, b) => b.bidAmount - a.bidAmount);
    const winner = campaigns[0];
    const secondBid = campaigns[1].bidAmount;
    const finalCost = secondBid + 0.01;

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

  public serveAd(context: UserContext): string {
    const eligibleCampaigns = this.campaigns.filter(campaign => {
      if (!campaign.matchesTarget(context)) return false;
      if (this.frequencyCapper.isCapReached(context.userId, campaign.id, this.dailyCapLimit)) return false;
      if (campaign.getRemainingBudget() <= 0.0) return false;
      return true;
    });

    if (eligibleCampaigns.length === 0) {
      return "creative_fallback.jpg";
    }

    const result = this.auctionStrategy.runAuction(eligibleCampaigns);
    if (!result) return "creative_fallback.jpg";

    const { winner, cost } = result;

    if (winner.tryDeductBudget(cost)) {
      this.frequencyCapper.recordImpression(context.userId, winner.id);
      console.log(\`Served Ad: \${winner.id} to \${context.userId}. Bid: \$\${winner.bidAmount}. Price Paid: \$\${cost.toFixed(2)}\`);
      return winner.creativeUrl;
    } else {
      return this.serveAd(context);
    }
  }
}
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
        self.budget_micro_cents = int(budget * 1000000.0)
        self.creative_url = creative_url
        self.target_specs: List[TargetingSpecification] = []
        self._lock = threading.Lock()

    def add_specification(self, spec: TargetingSpecification):
        self.target_specs.append(spec)

    def matches_target(self, context: UserContext) -> bool:
        return all(spec.is_satisfied_by(context) for spec in self.target_specs)

    def try_deduct_budget(self, cost: float) -> bool:
        micro_cost = int(cost * 1000000.0)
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
            return AuctionResult(campaigns[0], 0.01)

        sorted_campaigns = sorted(campaigns, key=lambda c: c.bid_amount, reverse=True)
        winner = sorted_campaigns[0]
        second_bid = sorted_campaigns[1].bid_amount
        final_cost = second_bid + 0.01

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

    print(f"\n[Campaign Registered] {c2.id}")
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
    print(f"Interests   : {list(user.interests)}")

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
    print("[Expected] ADIDAS should serve.")

    engine.serve_ad(user)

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
              <li><strong>Targeted Ad Matching</strong>: Filter eligible ad campaigns based on user context details (geo, device type, audience segments) using the <em>Specification Pattern</em>.</li>
              <li><strong>Second-Price Vickrey Auctions</strong>: Run real-time auctions where the winning advertiser pays the second-highest bid plus a $0.01 increment.</li>
              <li><strong>Atomic Budget Deductions</strong>: Manage campaign budgets in micro-cents to handle high-concurrency deductions accurately without rounding errors.</li>
              <li><strong>Frequency Capping Guards</strong>: Limit identical ad displays to a maximum of N impressions per user per day.</li>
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
          <p>Structural layout showing relationships between targeting engines, auctions, and campaign budgets:</p>
          <AsciiDiagram diagram={
            `
Domain Class Diagram & Entity Relationships:
======================================================

  ┌──────────────────────────────────────────────────────┐
  │                   AdServingEngine                    │
  ├──────────────────────────────────────────────────────┤
  │ - campaigns: List<AdCampaign>                        │
  │ - frequencyCapper: FrequencyCapper                   │
  │ - auctionStrategy: AuctionStrategy                   │
  │ - dailyCapLimit: int                                 │
  └──────────────────────────────────────────────────────┘
   │
   ├──► [has-a] 1 ── retains ──► (Many) AdCampaign
   ├──► [has-a] 1 ── uses ──► (1) FrequencyCapper
   └──► [has-a] 1 ── delegates ──► (1) AuctionStrategy

  ┌──────────────────────────────────────────────────────┐
  │                      AdCampaign                      │
  ├──────────────────────────────────────────────────────┤
  │ - id: String                                         │
  │ - bidAmount: double                                  │
  │ - budgetMicroCents: AtomicLong                       │
  │ - targetSpecs: List<TargetingSpecification>          │
  │ - creativeUrl: String                                │
  └──────────────────────────────────────────────────────┘
   │
   └──► [has-a] 1 ── uses ──► (Many) TargetingSpecification

  ┌──────────────────────────────────────────────────────┐
  │                     UserContext                      │
  ├──────────────────────────────────────────────────────┤
  │ - userId: String                                     │
  │ - geo: String                                        │
  │ - deviceType: DeviceType                             │
  │ - interests: Set<String>                             │
  └──────────────────────────────────────────────────────┘

  ┌──────────────────────────────────────────────────────┐
  │                    AuctionResult                     │
  ├──────────────────────────────────────────────────────┤
  │ - winner: AdCampaign                                 │
  │ - cost: double                                       │
  └──────────────────────────────────────────────────────┘

  ┌──────────────────────────────────────────────────────┐
  │             DeviceTargetingSpecification             │
  ├──────────────────────────────────────────────────────┤
  │ - allowedDevices: Set<DeviceType>                    │
  └──────────────────────────────────────────────────────┘
   │
   └──► [is-a] implements TargetingSpecification

  ┌──────────────────────────────────────────────────────┐
  │                   FrequencyCapper                    │
  ├──────────────────────────────────────────────────────┤
  │ - userImpressions: Map<String, Map<String, Integ...  │
  └──────────────────────────────────────────────────────┘

  ┌──────────────────────────────────────────────────────┐
  │              GeoTargetingSpecification               │
  ├──────────────────────────────────────────────────────┤
  │ - allowedGeos: Set<String>                           │
  └──────────────────────────────────────────────────────┘
   │
   └──► [is-a] implements TargetingSpecification

  ┌──────────────────────────────────────────────────────┐
  │                   AuctionStrategy                    │
  ├──────────────────────────────────────────────────────┤
  │                                                      │
  └──────────────────────────────────────────────────────┘
   │
   └──► [is-a] inherited by: SecondPriceVickreyAuction

  ┌──────────────────────────────────────────────────────┐
  │                TargetingSpecification                │
  ├──────────────────────────────────────────────────────┤
  │                                                      │
  └──────────────────────────────────────────────────────┘
   │
   └──► [is-a] inherited by: GeoTargetingSpecification, DeviceTargetingSpecification

`
          } />
          <ul>
            <li><strong>Targeting Filters</strong>: <code>TargetingSpecification</code> filters campaigns using composite boolean predicates.</li>
            <li><strong>Auction Solvers</strong>: <code>AuctionStrategy</code> runs second-price auction mechanics over candidate bids.</li>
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
      type: "execution-workflows",
      title: "Core Execution Workflows",
      icon: "{ }",
      content: (
        <div className="stack-md">
          <h3>Ad Request & Auction Loop</h3>
          <ol>
            <li>Client triggers an ad load request: <code>serveAd(userContext)</code>.</li>
            <li>Filter active campaigns against geo-targeting parameters and active frequency caps.</li>
            <li>If no campaigns match target specifications, return a default fallback ad.</li>
            <li>Run a second-price auction on the matching campaigns:
              <ol type="a">
                <li>Identify the highest bidder (the winner) and the second-highest bid.</li>
                <li>Calculate the price: <code>price = secondBid + 0.01</code>.</li>
              </ol>
            </li>
            <li>Deduct the calculated price from the winning campaign's budget atomically (CAS in micro-cents).</li>
            <li>Render the winning creative and increment the user's frequency cap count.</li>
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
            When thousands of concurrent users trigger page views and ad auctions simultaneously:
          </p>
          <ul>
            <li><strong>Atomic Budget Deductions</strong>: Manage budgets using atomic variables (e.g., Java's <code>AtomicLong</code>) in micro-cents to prevent race conditions during parallel checkout events.</li>
            <li><strong>Thread-Safe Impressions Store</strong>: Use `ConcurrentHashMap` structures to avoid corruption when tracking overlapping click telemetry.</li>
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
          <p>Clean reference designs demonstrating second-price auctions in java and Python:</p>
          <CodeTabs
            java={javaCode}
            python={pythonCode}
          />
        </div>
      ),
    },
  ],
};
