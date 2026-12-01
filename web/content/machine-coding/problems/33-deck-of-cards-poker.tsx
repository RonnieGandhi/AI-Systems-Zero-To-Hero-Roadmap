import type { ProblemContent } from "@/content/content-types";
import { CodeTabs } from "@/content/components";
import React from "react";
import { AsciiDiagram } from "@/components/ascii-diagram";
import Link from "@/components/link";

export const title = "Deck of Cards / Poker";
export const summary = "Model a standard 52-card deck with Fisher-Yates shuffling, card dealing, and a rule-engine Poker hand evaluator that classifies hand tiers (Royal Flush down to High Card) and implements kicker-based tie breaking.";
export const category = "Games";
export const difficulty = 3;
export const keyFocus = "Rule Engine, Hand Evaluation, Sorting, Kickers Tie-breaking";

const javaCode = `// ─── JAVA BLUEPRINT ──────────────────────────────────────────────────────────
import java.util.*;
import java.util.stream.Collectors;

enum Suit { SPADES, HEARTS, DIAMONDS, CLUBS }

enum Rank {
    TWO(2), THREE(3), FOUR(4), FIVE(5), SIX(6), SEVEN(7), EIGHT(8), NINE(9), TEN(10),
    JACK(11), QUEEN(12), KING(13), ACE(14);

    private final int value;
    Rank(int val) { this.value = val; }
    public int getValue() { return value; }
}

enum HandRank {
    HIGH_CARD(1), ONE_PAIR(2), TWO_PAIR(3), THREE_OF_A_KIND(4), STRAIGHT(5),
    FLUSH(6), FULL_HOUSE(7), FOUR_OF_A_KIND(8), STRAIGHT_FLUSH(9), ROYAL_FLUSH(10);

    private final int score;
    HandRank(int score) { this.score = score; }
    public int getScore() { return score; }
}

class Card implements Comparable<Card> {
    private final Rank rank;
    private final Suit suit;

    public Card(Rank rank, Suit suit) {
        this.rank = rank;
        this.suit = suit;
    }

    public Rank getRank() { return rank; }
    public Suit getSuit() { return suit; }

    @Override
    public int compareTo(Card other) {
        return Integer.compare(this.rank.getValue(), other.rank.getValue());
    }

    @Override
    public String toString() { return rank + " of " + suit; }
}

class Deck {
    private final List<Card> cards = new ArrayList<>();

    public Deck() { reset(); }

    public synchronized void reset() {
        cards.clear();
        for (Suit s : Suit.values()) {
            for (Rank r : Rank.values()) {
                cards.add(new Card(r, s));
            }
        }
    }

    public synchronized void shuffle() {
        Random rand = new Random();
        for (int i = cards.size() - 1; i > 0; i--) {
            int j = rand.nextInt(i + 1);
            Card temp = cards.get(i);
            cards.set(i, cards.get(j));
            cards.set(j, temp);
        }
    }

    public synchronized List<Card> deal(int count) {
        List<Card> hand = new ArrayList<>();
        for (int i = 0; i < count; i++) {
            if (!cards.isEmpty()) {
                hand.add(cards.remove(cards.size() - 1));
            }
        }
        return hand;
    }
}

class PokerHand implements Comparable<PokerHand> {
    private final List<Card> cards;
    private HandRank handRank;
    private List<Integer> tieBreakers; // Sorted representation for kicker checks

    public PokerHand(List<Card> cards) {
        if (cards.size() != 5) throw new IllegalArgumentException("Must have exactly 5 cards.");
        this.cards = new ArrayList<>(cards);
        Collections.sort(this.cards);
        evaluate();
    }

    public HandRank getHandRank() { return handRank; }
    public List<Card> getCards() { return cards; }

    private void evaluate() {
        boolean isFlush = cards.stream().map(Card::getSuit).distinct().count() == 1;
        boolean isStraight = checkStraight();

        Map<Integer, Long> freq = cards.stream()
                .collect(Collectors.groupingBy(c -> c.getRank().getValue(), Collectors.counting()));

        List<Map.Entry<Integer, Long>> sortedFreq = freq.entrySet().stream()
                .sorted((e1, e2) -> {
                    int c = Long.compare(e2.getValue(), e1.getValue());
                    if (c != 0) return c;
                    return Integer.compare(e2.getKey(), e1.getKey());
                }).collect(Collectors.toList());

        tieBreakers = sortedFreq.stream().map(Map.Entry::getKey).collect(Collectors.toList());

        // Straight Adjustment for Ace-low (A, 2, 3, 4, 5)
        if (isStraight && cards.get(4).getRank() == Rank.ACE && cards.get(0).getRank() == Rank.TWO) {
            tieBreakers = Arrays.asList(5, 4, 3, 2, 1); // Rank the 5 high straight
        }

        if (isFlush && isStraight) {
            if (cards.get(0).getRank() == Rank.TEN) {
                handRank = HandRank.ROYAL_FLUSH;
            } else {
                handRank = HandRank.STRAIGHT_FLUSH;
            }
        } else if (sortedFreq.get(0).getValue() == 4) {
            handRank = HandRank.FOUR_OF_A_KIND;
        } else if (sortedFreq.get(0).getValue() == 3 && sortedFreq.get(1).getValue() == 2) {
            handRank = HandRank.FULL_HOUSE;
        } else if (isFlush) {
            handRank = HandRank.FLUSH;
            // Overwrite tieBreakers to sort card ranks descending
            tieBreakers = cards.stream().map(c -> c.getRank().getValue())
                    .sorted(Comparator.reverseOrder()).collect(Collectors.toList());
        } else if (isStraight) {
            handRank = HandRank.STRAIGHT;
        } else if (sortedFreq.get(0).getValue() == 3) {
            handRank = HandRank.THREE_OF_A_KIND;
        } else if (sortedFreq.get(0).getValue() == 2 && sortedFreq.get(1).getValue() == 2) {
            handRank = HandRank.TWO_PAIR;
        } else if (sortedFreq.get(0).getValue() == 2) {
            handRank = HandRank.ONE_PAIR;
        } else {
            handRank = HandRank.HIGH_CARD;
            tieBreakers = cards.stream().map(c -> c.getRank().getValue())
                    .sorted(Comparator.reverseOrder()).collect(Collectors.toList());
        }
    }

    private boolean checkStraight() {
        // Ace-low straight edge case
        if (cards.get(0).getRank() == Rank.TWO && cards.get(1).getRank() == Rank.THREE &&
            cards.get(2).getRank() == Rank.FOUR && cards.get(3).getRank() == Rank.FIVE &&
            cards.get(4).getRank() == Rank.ACE) {
            return true;
        }
        for (int i = 0; i < 4; i++) {
            if (cards.get(i).getRank().getValue() + 1 != cards.get(i + 1).getRank().getValue()) {
                return false;
            }
        }
        return true;
    }

    @Override
    public int compareTo(PokerHand other) {
        int rankCompare = Integer.compare(this.handRank.getScore(), other.handRank.getScore());
        if (rankCompare != 0) return rankCompare;

        // Kickers check
        for (int i = 0; i < this.tieBreakers.size(); i++) {
            int comp = Integer.compare(this.tieBreakers.get(i), other.tieBreakers.get(i));
            if (comp != 0) return comp;
        }
        return 0;
    }

    @Override
    public String toString() {
        return handRank + " [" + cards.stream().map(Card::toString).collect(Collectors.joining(", ")) + "]";
    }
}

public class Main {
    public static void main(String[] args) {
        Deck deck = new Deck();
        deck.shuffle();

        List<Card> player1Cards = Arrays.asList(
                new Card(Rank.ACE, Suit.HEARTS), new Card(Rank.KING, Suit.HEARTS),
                new Card(Rank.QUEEN, Suit.HEARTS), new Card(Rank.JACK, Suit.HEARTS),
                new Card(Rank.TEN, Suit.HEARTS)
        );

        List<Card> player2Cards = Arrays.asList(
                new Card(Rank.ACE, Suit.SPADES), new Card(Rank.ACE, Suit.CLUBS),
                new Card(Rank.KING, Suit.DIAMONDS), new Card(Rank.KING, Suit.SPADES),
                new Card(Rank.TEN, Suit.CLUBS)
        );

        PokerHand hand1 = new PokerHand(player1Cards);
        PokerHand hand2 = new PokerHand(player2Cards);

        System.out.println("Player 1 Hand: " + hand1);
        System.out.println("Player 2 Hand: " + hand2);

        int comparison = hand1.compareTo(hand2);
        if (comparison > 0) {
            System.out.println("Player 1 Wins!");
        } else if (comparison < 0) {
            System.out.println("Player 2 Wins!");
        } else {
            System.out.println("Split Pot (Tie)!");
        }
    }
}
`;

const typescriptCode = `// ─── TYPESCRIPT BLUEPRINT ───────────────────────────────────────────────────
export enum Suit { SPADES, HEARTS, DIAMONDS, CLUBS }

export enum Rank {
  TWO = 2, THREE = 3, FOUR = 4, FIVE = 5, SIX = 6, SEVEN = 7, EIGHT = 8, NINE = 9, TEN = 10,
  JACK = 11, QUEEN = 12, KING = 13, ACE = 14
}

export enum HandRank {
  HIGH_CARD = 1, ONE_PAIR = 2, TWO_PAIR = 3, THREE_OF_A_KIND = 4, STRAIGHT = 5,
  FLUSH = 6, FULL_HOUSE = 7, FOUR_OF_A_KIND = 8, STRAIGHT_FLUSH = 9, ROYAL_FLUSH = 10
}

export class Card {
  constructor(public readonly rank: Rank, public readonly suit: Suit) {}
  public toString(): string {
    return Rank[this.rank] + " of " + Suit[this.suit];
  }
}

export class Deck {
  private cards: Card[] = [];

  constructor() { this.reset(); }

  public reset(): void {
    this.cards = [];
    for (const suit of [Suit.SPADES, Suit.HEARTS, Suit.DIAMONDS, Suit.CLUBS]) {
      for (let r = Rank.TWO; r <= Rank.ACE; r++) {
        this.cards.push(new Card(r, suit));
      }
    }
  }

  public shuffle(): void {
    for (let i = this.cards.length - 1; i > 0; i--) {
      const j = Math.floor(Math.random() * (i + 1));
      [this.cards[i], this.cards[j]] = [this.cards[j], this.cards[i]];
    }
  }

  public deal(count: number): Card[] {
    const hand: Card[] = [];
    for (let i = 0; i < count; i++) {
      if (this.cards.length > 0) {
        hand.push(this.cards.pop()!);
      }
    }
    return hand;
  }
}

export class PokerHand {
  public cards: Card[];
  public handRank!: HandRank;
  public tieBreakers!: number[];

  constructor(cards: Card[]) {
    if (cards.length !== 5) throw new Error("Must contain 5 cards.");
    this.cards = [...cards].sort((a, b) => a.rank - b.rank);
    this.evaluate();
  }

  private evaluate(): void {
    const isFlush = new Set(this.cards.map((c) => c.suit)).size === 1;
    const isStraight = this.checkStraight();

    const freq = new Map<number, number>();
    this.cards.forEach((c) => freq.set(c.rank, (freq.get(c.rank) || 0) + 1));

    const sortedFreq = Array.from(freq.entries()).sort((a, b) => b[1] - a[1] || b[0] - a[0]);
    this.tieBreakers = sortedFreq.map((e) => e[0]);

    if (isStraight && this.cards[4].rank === Rank.ACE && this.cards[0].rank === Rank.TWO) {
      this.tieBreakers = [5, 4, 3, 2, 1];
    }

    if (isFlush && isStraight) {
      this.handRank = this.cards[0].rank === Rank.TEN ? HandRank.ROYAL_FLUSH : HandRank.STRAIGHT_FLUSH;
    } else if (sortedFreq[0][1] === 4) {
      this.handRank = HandRank.FOUR_OF_A_KIND;
    } else if (sortedFreq[0][1] === 3 && sortedFreq[1][1] === 2) {
      this.handRank = HandRank.FULL_HOUSE;
    } else if (isFlush) {
      this.handRank = HandRank.FLUSH;
      this.tieBreakers = this.cards.map((c) => c.rank).sort((a, b) => b - a);
    } else if (isStraight) {
      this.handRank = HandRank.STRAIGHT;
    } else if (sortedFreq[0][1] === 3) {
      this.handRank = HandRank.THREE_OF_A_KIND;
    } else if (sortedFreq[0][1] === 2 && sortedFreq[1][1] === 2) {
      this.handRank = HandRank.TWO_PAIR;
    } else if (sortedFreq[0][1] === 2) {
      this.handRank = HandRank.ONE_PAIR;
    } else {
      this.handRank = HandRank.HIGH_CARD;
      this.tieBreakers = this.cards.map((c) => c.rank).sort((a, b) => b - a);
    }
  }

  private checkStraight(): boolean {
    if (
      this.cards[0].rank === Rank.TWO &&
      this.cards[1].rank === Rank.THREE &&
      this.cards[2].rank === Rank.FOUR &&
      this.cards[3].rank === Rank.FIVE &&
      this.cards[4].rank === Rank.ACE
    ) {
      return true;
    }
    for (let i = 0; i < 4; i++) {
      if (this.cards[i].rank + 1 !== this.cards[i + 1].rank) return false;
    }
    return true;
  }

  public compareTo(other: PokerHand): number {
    if (this.handRank !== other.handRank) return this.handRank - other.handRank;
    for (let i = 0; i < this.tieBreakers.length; i++) {
      if (this.tieBreakers[i] !== other.tieBreakers[i]) {
        return this.tieBreakers[i] - other.tieBreakers[i];
      }
    }
    return 0;
  }

  public toString(): string {
    return HandRank[this.handRank] + " [" + this.cards.map((c) => c.toString()).join(", ") + "]";
  }
}

export function runDriver(): void {
  console.log("=== Poker Hand Evaluation Simulation ===");
  const p1 = new PokerHand([
    new Card(Rank.JACK, Suit.CLUBS), new Card(Rank.JACK, Suit.DIAMONDS),
    new Card(Rank.TEN, Suit.HEARTS), new Card(Rank.TEN, Suit.SPADES),
    new Card(Rank.TWO, Suit.CLUBS)
  ]);
  const p2 = new PokerHand([
    new Card(Rank.ACE, Suit.HEARTS), new Card(Rank.KING, Suit.HEARTS),
    new Card(Rank.QUEEN, Suit.HEARTS), new Card(Rank.NINE, Suit.HEARTS),
    new Card(Rank.TWO, Suit.HEARTS)
  ]);

  console.log("Player 1: " + p1.toString());
  console.log("Player 2: " + p2.toString());

  const outcome = p1.compareTo(p2);
  if (outcome > 0) console.log("Player 1 Wins!");
  else if (outcome < 0) console.log("Player 2 Wins!");
  else console.log("Split Pot!");
}


// Run the demo (directly executable).
runDriver();
`;

const pythonCode = `# ─── PYTHON BLUEPRINT ─────────────────────────────────────────────────────────
import random
from enum import IntEnum
from threading import Lock

class Suit(IntEnum):
    SPADES = 1
    HEARTS = 2
    DIAMONDS = 3
    CLUBS = 4

class Rank(IntEnum):
    TWO = 2
    THREE = 3
    FOUR = 4
    FIVE = 5
    SIX = 6
    SEVEN = 7
    EIGHT = 8
    NINE = 9
    TEN = 10
    JACK = 11
    QUEEN = 12
    KING = 13
    ACE = 14

class HandRank(IntEnum):
    HIGH_CARD = 1
    ONE_PAIR = 2
    TWO_PAIR = 3
    THREE_OF_A_KIND = 4
    STRAIGHT = 5
    FLUSH = 6
    FULL_HOUSE = 7
    FOUR_OF_A_KIND = 8
    STRAIGHT_FLUSH = 9
    ROYAL_FLUSH = 10

class Card:
    def __init__(self, rank: Rank, suit: Suit):
        self.rank = rank
        self.suit = suit

    def __lt__(self, other):
        return self.rank < other.rank

    def __repr__(self):
        return f"{self.rank.name} of {self.suit.name}"

class Deck:
    def __init__(self):
        self.cards = []
        self._lock = Lock()
        self.reset()

    def reset(self):
        with self._lock:
            self.cards = [Card(r, s) for s in Suit for r in Rank]

    def shuffle(self):
        with self._lock:
            n = len(self.cards)
            for i in range(n - 1, 0, -1):
                j = random.randint(0, i)
                self.cards[i], self.cards[j] = self.cards[j], self.cards[i]

    def deal(self, count: int) -> list:
        with self._lock:
            hand = []
            for _ in range(count):
                if self.cards:
                    hand.append(self.cards.pop())
            return hand

class PokerHand:
    def __init__(self, cards: list):
        if len(cards) != 5:
            raise ValueError("Must contain exactly 5 cards.")
        self.cards = sorted(cards)
        self.hand_rank = None
        self.tie_breakers = []
        self._evaluate()

    def _evaluate(self):
        is_flush = len(set(c.suit for c in self.cards)) == 1
        is_straight = self._check_straight()

        freq = {}
        for c in self.cards:
            freq[c.rank.value] = freq.get(c.rank.value, 0) + 1

        sorted_freq = sorted(freq.items(), key=lambda x: (-x[1], -x[0]))
        self.tie_breakers = [x[0] for x in sorted_freq]

        if is_straight and self.cards[4].rank == Rank.ACE and self.cards[0].rank == Rank.TWO:
            self.tie_breakers = [5, 4, 3, 2, 1]

        if is_flush and is_straight:
            if self.cards[0].rank == Rank.TEN:
                self.hand_rank = HandRank.ROYAL_FLUSH
            else:
                self.hand_rank = HandRank.STRAIGHT_FLUSH
        elif sorted_freq[0][1] == 4:
            self.hand_rank = HandRank.FOUR_OF_A_KIND
        elif sorted_freq[0][1] == 3 and sorted_freq[1][1] == 2:
            self.hand_rank = HandRank.FULL_HOUSE
        elif is_flush:
            self.hand_rank = HandRank.FLUSH
            self.tie_breakers = sorted([c.rank.value for c in self.cards], reverse=True)
        elif is_straight:
            self.hand_rank = HandRank.STRAIGHT
        elif sorted_freq[0][1] == 3:
            self.hand_rank = HandRank.THREE_OF_A_KIND
        elif sorted_freq[0][1] == 2 and sorted_freq[1][1] == 2:
            self.hand_rank = HandRank.TWO_PAIR
        elif sorted_freq[0][1] == 2:
            self.hand_rank = HandRank.ONE_PAIR
        else:
            self.hand_rank = HandRank.HIGH_CARD
            self.tie_breakers = sorted([c.rank.value for c in self.cards], reverse=True)

    def _check_straight(self) -> bool:
        if [c.rank for c in self.cards] == [Rank.TWO, Rank.THREE, Rank.FOUR, Rank.FIVE, Rank.ACE]:
            return True
        for i in range(4):
            if self.cards[i].rank + 1 != self.cards[i+1].rank:
                return False
        return True

    def __lt__(self, other):
        if self.hand_rank != other.hand_rank:
            return self.hand_rank < other.hand_rank
        for s, o in zip(self.tie_breakers, other.tie_breakers):
            if s != o:
                return s < o
        return False

    def __repr__(self):
        return f"{self.hand_rank.name} [{', '.join(repr(c) for c in self.cards)}]"
if __name__ == "__main__":
    deck = Deck()
    deck.shuffle()

    player1_cards = [
        Card(Rank.ACE, Suit.HEARTS), Card(Rank.KING, Suit.HEARTS),
        Card(Rank.QUEEN, Suit.HEARTS), Card(Rank.JACK, Suit.HEARTS),
        Card(Rank.TEN, Suit.HEARTS)
    ]

    player2_cards = [
        Card(Rank.ACE, Suit.SPADES), Card(Rank.ACE, Suit.CLUBS),
        Card(Rank.KING, Suit.DIAMONDS), Card(Rank.KING, Suit.SPADES),
        Card(Rank.TEN, Suit.CLUBS)
    ]

    hand1 = PokerHand(player1_cards)
    hand2 = PokerHand(player2_cards)

    print(f"Player 1 Hand: {hand1}")
    print(f"Player 2 Hand: {hand2}")

    if hand2 < hand1:
        print("Player 1 Wins!")
    elif hand1 < hand2:
        print("Player 2 Wins!")
    else:
        print("Split Pot (Tie)!")
`;

export const content: ProblemContent = {
  slug: "33-deck-of-cards-poker",
  quickCard: {
    kind: "lld",
    entities: [
      "Deck",
      "Card",
      "Rank",
      "Suit",
      "PokerHand",
      "HandRank",
    ],
    patterns: [
      { pattern: "Value Object", where: "`Card` holds an immutable `Rank` and `Suit`, so it is safe to share across hands and threads." },
      { pattern: "Strategy (rule engine)", where: "Flush, straight and rank-frequency checks are isolated rules inside `PokerHand.evaluate()`, avoiding one giant conditional chain." },
    ],
    keyIdea: "Reduce a hand to a flush flag and a rank-frequency table sorted by count, then rank. Every hand becomes a tier plus a tie-breaker vector, so comparing same-tier hands element by element resolves kickers with no special cases.",
    hazard: "The ace-low straight `A,2,3,4,5` would otherwise rank ace-high. `checkStraight` special-cases it and `evaluate` overrides the tie-breakers to `5,4,3,2,1`. `Deck` methods are `synchronized` so two deals never draw one card.",
    extensions: [
      "Texas Hold'em: pick the best five of seven cards by building a `PokerHand` per combination.",
      "Rank many players by sorting their `PokerHand` values with `compareTo` and report equal hands as a split.",
      "Inject a seeded `Random` into `Deck.shuffle()` for reproducible tests.",
    ],
  },
  title: "Deck of Cards / Poker",
  order: 33,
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
              <li><strong>Complete Playing structures</strong>: Encapsulate Rank, Suit, and immutable Card representations cleanly.</li>
              <li><strong>Fisher-Yates Shuffling</strong>: Distribute and randomize card array indexes uniformly.</li>
              <li><strong>Poker Hand Classification</strong>: Evaluate 5-card combinations into ranked bands (Royal Flush, Straight Flush, Four of a Kind, etc.).</li>
              <li><strong>Tie-Breaking Kickers logic</strong>: Resolve matching hands by evaluating outstanding high card kickers.</li>
            </ul>
          </section>
          <section>
            <h3>Explicit Boundaries (Out-of-Scope)</h3>
            <ul>
              <li><strong>No Pot betting loops</strong>: Excludes tracking chips balances or dealer bets calculations.</li>
              <li><strong>No Multi-player Lobby</strong>: Bypasses live networks connections or server lobbies.</li>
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
          <p>The deck holds the 52 cards and deals them out, while a poker hand takes five cards and evaluates itself into a tier plus an ordered list of tie-breakers. Card and the two enums are immutable value objects. Field and method names mirror the code blueprint.</p>
          <AsciiDiagram diagram={`
Deck of Cards / Poker  ·  UML Class Diagram
========================================================================================================

  ┌────────────────────────────────────┐          ┌────────────────────────────────────────────────┐
  │                Deck                │          │                  «Comparable»                  │
  ├────────────────────────────────────┤          │                   PokerHand                    │
  │ - cards: List<Card>                │          ├────────────────────────────────────────────────┤
  ├────────────────────────────────────┤          │ - cards: List<Card>                            │
  │ + reset(): void  «sync»            │          │ - handRank: HandRank                           │
  │ + shuffle(): void  «Fisher-Yates»  │          │ - tieBreakers: List<Integer>                   │
  │ + deal(count): List<Card>          │          ├────────────────────────────────────────────────┤
  └─────────────────────────────────┬──┘          │ - evaluate(): void  «AHA freq-table classify»  │
                                    │             │ - checkStraight(): boolean                     │
                                    │             │ + compareTo(other): int  «kickers»             │
                                    │             └─────┬─────────────────────────┬────────────────┘
                                    │ deals Cards       │ evaluates 5 Cards       │ classifies
                                    ▼                   ▼                         ▼
                                  ┌──────────────────────────┐   ┌─────────────────────────────────┐
                                  │   «value, Comparable»    │   │             «enum»              │
                                  │           Card           │   │            HandRank             │
                                  ├──────────────────────────┤   ├─────────────────────────────────┤
                                  │ - rank: Rank             │   │ HIGH_CARD..ROYAL_FLUSH (score)  │
                                  │ - suit: Suit             │   └─────────────────────────────────┘
                                  ├──────────────────────────┤
                                  │ + compareTo(other): int  │
                                  └────┬─────────────────────┘
                                       │
                        ┌──────────────┴──────────────┐
                        │ rank                        │ suit
                        ▼                             ▼
              ┌───────────────────┐         ┌──────────────────┐
              │      «enum»       │         │      «enum»      │
              │       Rank        │         │       Suit       │
              ├───────────────────┤         ├──────────────────┤
              │ TWO..ACE (value)  │         │ SPADES, HEARTS,  │
              └───────────────────┘         │ DIAMONDS, CLUBS  │
                                            └──────────────────┘

  ·· Card uses Rank + Suit; PokerHand classifies into HandRank

  AHA: every hand = (tier, sorted tie-breaker vector). Same-tier hands compare those
  vectors element-by-element, which is exactly how kickers resolve a tie at the table.

  Legend:   ◆── owns    ──▶ deals/evaluates    «enum»/«value» immutable types
`} />
          <ul>
            <li><strong>Immutable cards</strong>: <code>Card</code> is a value object of rank and suit, safe to share across hands and threads.</li>
            <li><strong>Self-evaluating hands</strong>: <code>PokerHand</code> computes its <code>handRank</code> and <code>tieBreakers</code> once at construction, so comparison is pure.</li>
            <li><strong>Deck owns the cards</strong>: <code>Deck</code> builds, shuffles, and deals, keeping randomness and dealing isolated from evaluation.</li>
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
            <li><strong>Strategy/Rule Engine Pattern</strong>:
              Delegates complex combination rules (Flush, Straight, Frequencies) to isolated checking loops, preventing colossal conditional chains.
            </li>
            <li><strong>Value Object Pattern</strong>:
              Defining <code>Card</code> as immutable prevents reference manipulation and safeguards structural rules of the card deck.
            </li>
          </ul>
        </div>
      ),
    },
    {
      type: "algorithm",
      title: "Algorithm: Hand Classification & Kicker Tie-Breaking",
      icon: "∑",
      content: (
        <div className="stack-md">
          <p>Evaluating a five-card poker hand is a classic rule-engine problem. The elegant trick is to reduce the hand to two cheap signals, a flush flag and a rank-frequency table, and let those drive every classification with no sprawling special cases.</p>
          <h3>Two Signals Decide Everything</h3>
          <p>First sort the hand by rank. A flush is true when all five suits are equal. A straight is true when the five ranks are consecutive, with one edge case for the wheel where Ace plays low below the two. Then build a frequency map of how many times each rank appears and sort its entries by count, breaking ties by rank. That single sorted frequency list distinguishes four-of-a-kind, full house, three-of-a-kind, two pair, and one pair just by reading the top counts.</p>
          <h3>Classifying By Precedence</h3>
          <ol>
            <li>Flush and straight together give a straight flush, or a royal flush when it tops out at the ace.</li>
            <li>A top frequency of four is four-of-a-kind; a three paired with a two is a full house.</li>
            <li>A flush or a straight alone slots in next.</li>
            <li>Otherwise the top counts resolve to trips, two pair, one pair, or high card.</li>
          </ol>
          <h3>Kickers Are Just A Sorted Vector</h3>
          <p>The aha moment is representing every hand as a tier plus an ordered list of tie-breaker ranks. When two hands share a tier, comparing those vectors element by element settles the winner exactly the way kickers work at the table. Because the frequency entries are already sorted by count then rank, the quad rank comes before its kicker, the trips rank before the pair, and so on automatically. The ace-low wheel is the one place the tie-breaker vector is overridden to rank the five as the high card.</p>
        </div>
      ),
    },
    {
      type: "execution-workflows",
      title: "Core Execution Workflows",
      icon: "{ }",
      content: (
        <div className="stack-md">
          <h3>Deck & Hand Evaluation Sequence</h3>
          <ol>
            <li>Initialize 52-card deck and invoke Fisher-Yates: <code>deck.shuffle()</code>.</li>
            <li>Deal cards to players: <code>deck.deal(5)</code>.</li>
            <li>Classify combinations by evaluating:
              <ol type="a">
                <li>Flush predicates (all suits uniform).</li>
                <li>Straight predicates (cards sorted sequentially, allowing the Ace-low straight <code>A, 2, 3, 4, 5</code>).</li>
                <li>Group occurrences of card ranks to detect pairs, double-pairs, triplets, full houses, and quads.</li>
              </ol>
            </li>
            <li>Apply high kickers to ties to identify ultimate winners.</li>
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
            When multiple matches process hand updates concurrently:
          </p>
          <ul>
            <li><strong>Immutable Hand Evaluation State</strong>: Keeps evaluation structures strictly read-only after construction, enabling concurrent thread comparisons.</li>
            <li><strong>Stateless Deck Shuffling Actions</strong>: Protects deck pools with standard lock controls at deal stages.</li>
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
          <p>Clean reference designs demonstrating Fisher-Yates shuffling and frequency-driven hand evaluation in Java, TypeScript, and Python.</p>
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
          <p>Modelling cards and evaluating hands is a rule-engine design over immutable value objects, so it connects to other game and classification problems.</p>
          <h3>Related Machine Coding Problems</h3>
          <ul>
            <li><Link prefetch={false} href="/machine-coding/problems/09-tic-tac-toe" className="content-internal-link">Tic Tac Toe</Link> is another game-modelling problem with win-detection rules.</li>
            <li><Link prefetch={false} href="/machine-coding/problems/02-snake-and-ladder" className="content-internal-link">Snake and Ladder</Link> shares the dice-and-board game domain with randomized state.</li>
            <li><Link prefetch={false} href="/machine-coding/problems/14-chess-game" className="content-internal-link">Chess Game</Link> is a deeper rule-engine over a board of immutable pieces.</li>
          </ul>
          <h3>Design Patterns Used Here</h3>
          <ul>
            <li><Link prefetch={false} href="/machine-coding/design-patterns/strategy" className="content-internal-link">Strategy</Link> frames hand classification as a swappable rule engine.</li>
            <li><Link prefetch={false} href="/machine-coding/design-patterns/prototype" className="content-internal-link">Prototype</Link> fits cloning immutable card value objects.</li>
          </ul>
        </div>
      ),
    },
  ],
};
