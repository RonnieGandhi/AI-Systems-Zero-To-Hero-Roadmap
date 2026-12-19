"use client";

import type { ProblemContent } from "@/content/content-types";
import { CodeTabs } from "@/content/components";
import React, { useState, useEffect, useMemo } from "react";
import { AsciiDiagram } from "@/components/ascii-diagram";
import Link from "@/components/link";

export const title = "Multi-Currency Wallet";
export const summary = "Design a multi-currency wallet supporting holdings in multiple currencies, FX conversion at current rates, cross-currency transfers, and precise decimal handling.";
export const category = "Fintech";
export const difficulty = 3;
export const keyFocus = "FX Rate Service, Rounding";

const javaCode = `// ─── JAVA BLUEPRINT ──────────────────────────────────────────────────────────
import java.math.BigDecimal;
import java.math.RoundingMode;
import java.util.*;
import java.util.concurrent.*;

enum CurrencyCode {
    USD, EUR, GBP, JPY
}

class CurrencyBalance {
    private final String walletId;
    private final Map<CurrencyCode, BigDecimal> balances = new ConcurrentHashMap<>();

    public CurrencyBalance(String walletId) {
        this.walletId = walletId;
        for (CurrencyCode code : CurrencyCode.values()) {
            balances.put(code, BigDecimal.ZERO.setScale(4, RoundingMode.HALF_EVEN));
        }
    }

    public String getWalletId() { return walletId; }

    public BigDecimal getBalance(CurrencyCode code) {
        return balances.getOrDefault(code, BigDecimal.ZERO);
    }

    public void credit(CurrencyCode code, BigDecimal amount) {
        balances.merge(code, amount.setScale(4, RoundingMode.HALF_EVEN), BigDecimal::add);
    }

    public void debit(CurrencyCode code, BigDecimal amount) {
        BigDecimal current = getBalance(code);
        if (current.compareTo(amount) < 0) {
            throw new IllegalArgumentException("Insufficient funds in " + code);
        }
        balances.put(code, current.subtract(amount).setScale(4, RoundingMode.HALF_EVEN));
    }

    public Map<CurrencyCode, BigDecimal> getAllBalances() {
        return Collections.unmodifiableMap(balances);
    }
}

class FXQuote {
    private final String quoteId;
    private final CurrencyCode from;
    private final CurrencyCode to;
    private final BigDecimal rate;
    private final BigDecimal fee;
    private final long expiresAt;

    public FXQuote(CurrencyCode from, CurrencyCode to, BigDecimal rate, BigDecimal fee, long ttlMs) {
        this.quoteId = UUID.randomUUID().toString();
        this.from = from;
        this.to = to;
        this.rate = rate;
        this.fee = fee;
        this.expiresAt = System.currentTimeMillis() + ttlMs;
    }

    public String getQuoteId() { return quoteId; }
    public CurrencyCode getFrom() { return from; }
    public CurrencyCode getTo() { return to; }
    public BigDecimal getRate() { return rate; }
    public BigDecimal getFee() { return fee; }
    public boolean isExpired() { return System.currentTimeMillis() > expiresAt; }
}

class FXRateService {
    // One stored rate per currency, in units of that currency per 1 USD. Every pair rate is derived from these,
    // so a reverse rate is always the exact inverse of the forward one, up to one rounding.
    private final Map<String, BigDecimal> unitsPerUsd = new ConcurrentHashMap<>();
    private final double spreadMarkup = 0.015; // 1.5% transaction spread fee

    public FXRateService() {
        unitsPerUsd.put("USD", BigDecimal.ONE);
        unitsPerUsd.put("EUR", new BigDecimal("0.9250"));
        unitsPerUsd.put("GBP", new BigDecimal("0.7880"));
        unitsPerUsd.put("JPY", new BigDecimal("155.60"));
    }

    public BigDecimal getMidMarketRate(CurrencyCode from, CurrencyCode to) {
        if (from == to) return BigDecimal.ONE;
        BigDecimal fromUnits = unitsPerUsd.get(from.name());
        BigDecimal toUnits = unitsPerUsd.get(to.name());
        if (fromUnits == null || toUnits == null) {
            throw new IllegalArgumentException("Unsupported currency pair: " + from + "_" + to);
        }
        return toUnits.divide(fromUnits, 6, RoundingMode.HALF_EVEN);
    }

    public FXQuote generateQuote(CurrencyCode from, CurrencyCode to, long ttlMs) {
        BigDecimal midRate = getMidMarketRate(from, to);
        BigDecimal feeRate = new BigDecimal(String.valueOf(spreadMarkup));
        return new FXQuote(from, to, midRate, feeRate, ttlMs);
    }
}

class ConversionService {
    public BigDecimal convert(BigDecimal sourceAmount, FXQuote quote) {
        if (quote.isExpired()) {
            throw new IllegalStateException("FX quote has expired");
        }
        
        BigDecimal grossTarget = sourceAmount.multiply(quote.getRate());
        BigDecimal feeDeduction = grossTarget.multiply(quote.getFee());
        BigDecimal netTarget = grossTarget.subtract(feeDeduction);

        return netTarget.setScale(4, RoundingMode.HALF_EVEN);
    }
}

class CrossCurrencyTransfer {
    private final FXRateService fxRateService;
    private final ConversionService conversionService;

    public CrossCurrencyTransfer(FXRateService fxRateService, ConversionService conversionService) {
        this.fxRateService = fxRateService;
        this.conversionService = conversionService;
    }

    public synchronized boolean executeTransfer(CurrencyBalance sender, CurrencyBalance receiver, 
                                                 CurrencyCode sendCurrency, CurrencyCode recvCurrency, 
                                                 BigDecimal sendAmount) {
        FXQuote quote = fxRateService.generateQuote(sendCurrency, recvCurrency, 10000);
        BigDecimal recvAmount = conversionService.convert(sendAmount, quote);

        try {
            sender.debit(sendCurrency, sendAmount);
            receiver.credit(recvCurrency, recvAmount);
            
            logTransfer(sender.getWalletId(), receiver.getWalletId(), sendAmount, sendCurrency, recvAmount, recvCurrency, quote);
            return true;
        } catch (Exception e) {
            return false;
        }
    }

    private void logTransfer(String from, String to, BigDecimal sAmt, CurrencyCode sCur, 
                             BigDecimal rAmt, CurrencyCode rCur, FXQuote quote) {
        System.out.printf("FX TRANSFER: Sent %s %s -> Recv %s %s [Rate: %s, Fee spread: %s]%n", 
                sAmt, sCur, rAmt, rCur, quote.getRate(), quote.getFee());
    }
}

public class Main {
    public static void main(String[] args) {
        System.out.println("=== MULTI-CURRENCY WALLET DEMO (JAVA) ===");

        FXRateService fxRateService = new FXRateService();
        ConversionService conversionService = new ConversionService();
        CrossCurrencyTransfer transferService = new CrossCurrencyTransfer(fxRateService, conversionService);

        CurrencyBalance alice = new CurrencyBalance("W_ALICE");
        CurrencyBalance bob = new CurrencyBalance("W_BOB");

        alice.credit(CurrencyCode.USD, new BigDecimal("500.0000"));
        bob.credit(CurrencyCode.EUR, new BigDecimal("100.0000"));

        System.out.println("Initial Alice USD: $" + alice.getBalance(CurrencyCode.USD));
        System.out.println("Initial Bob EUR: €" + bob.getBalance(CurrencyCode.EUR));

        System.out.println("\\n--- Performing cross-currency transfer of 100 USD to EUR ---");
        boolean success = transferService.executeTransfer(alice, bob, CurrencyCode.USD, CurrencyCode.EUR, new BigDecimal("100.0000"));
        System.out.println("Transfer Success: " + success);

        System.out.println("\\nAlice Balances after transfer:");
        alice.getAllBalances().forEach((k, v) -> {
            if (v.compareTo(BigDecimal.ZERO) > 0) {
                System.out.println(k + ": " + v);
            }
        });

        System.out.println("\\nBob Balances after transfer:");
        bob.getAllBalances().forEach((k, v) -> {
            if (v.compareTo(BigDecimal.ZERO) > 0) {
                System.out.println(k + ": " + v);
            }
        });

        // Rounding proof: 0.0100 * 1 * 0.985 is exactly 0.00985, a tie at four places, so half-even gives 0.0098.
        FXQuote tieQuote = fxRateService.generateQuote(CurrencyCode.USD, CurrencyCode.USD, 10000);
        System.out.println("Half-even tie check (0.0100 USD to USD): " + conversionService.convert(new BigDecimal("0.0100"), tieQuote));

        // Round trip proof: the reverse rate is derived from the same stored rate, so the product stays within rounding of 1.
        BigDecimal roundTrip = fxRateService.getMidMarketRate(CurrencyCode.USD, CurrencyCode.JPY)
                .multiply(fxRateService.getMidMarketRate(CurrencyCode.JPY, CurrencyCode.USD))
                .setScale(4, RoundingMode.HALF_EVEN);
        System.out.println("Round trip rate product (USD to JPY to USD): " + roundTrip);
    }
}
`;

const typescriptCode = `// ─── TYPESCRIPT BLUEPRINT ────────────────────────────────────────────────────
export enum CurrencyCode {
  USD = "USD",
  EUR = "EUR",
  GBP = "GBP",
  JPY = "JPY"
}

// Money is a bigint count of 1/10,000 units (4 decimal places). Rates and fees are bigint counts of 1/1,000,000.
// There is no floating point anywhere, so rounding matches Java BigDecimal and Python Decimal exactly.
export const MONEY_SCALE = 4;
export const RATE_SCALE = 6;

function pow10(n: number): bigint {
  return BigInt("1" + "0".repeat(n));
}

// Divide and round half to even, exact for any bigint (denominator must be positive).
export function divRoundHalfEven(num: bigint, den: bigint): bigint {
  const q = num / den;
  const r = num % den;
  const twice = (r < BigInt(0) ? -r : r) * BigInt(2);
  const away = r < BigInt(0) ? BigInt(-1) : BigInt(1);
  if (twice > den) return q + away;
  if (twice < den) return q;
  return q % BigInt(2) === BigInt(0) ? q : q + away;
}

// Parse a plain decimal string such as "100.0000" into a bigint with the given number of decimal places.
export function parseDecimal(text: string, scale: number): bigint {
  const negative = text.startsWith("-");
  const [whole, frac = ""] = (negative ? text.slice(1) : text).split(".");
  const padded = (frac + "0".repeat(scale)).slice(0, scale);
  const extra = frac.slice(scale);
  let value = BigInt(whole + padded);
  if (extra.length > 0) {
    value = divRoundHalfEven(BigInt(whole + frac), pow10(extra.length));
  }
  return negative ? -value : value;
}

export function formatDecimal(value: bigint, scale: number): string {
  const negative = value < BigInt(0);
  const digits = (negative ? -value : value).toString().padStart(scale + 1, "0");
  const text = digits.slice(0, digits.length - scale) + "." + digits.slice(digits.length - scale);
  return negative ? "-" + text : text;
}

export const money = (text: string): bigint => parseDecimal(text, MONEY_SCALE);
export const formatMoney = (value: bigint): string => formatDecimal(value, MONEY_SCALE);

export class CurrencyBalance {
  private balances = new Map<CurrencyCode, bigint>();

  constructor(public walletId: string) {
    Object.values(CurrencyCode).forEach(c => {
      this.balances.set(c, BigInt(0));
    });
  }

  public getBalance(code: CurrencyCode): bigint {
    return this.balances.get(code) ?? BigInt(0);
  }

  public credit(code: CurrencyCode, amount: bigint): void {
    this.balances.set(code, this.getBalance(code) + amount);
  }

  public debit(code: CurrencyCode, amount: bigint): void {
    const current = this.getBalance(code);
    if (current < amount) {
      throw new Error("Insufficient funds in " + code);
    }
    this.balances.set(code, current - amount);
  }

  public getAllBalances(): Map<CurrencyCode, bigint> {
    return new Map(this.balances);
  }
}

export class FXQuote {
  public quoteId: string;
  public expiresAt: number;

  // rate and fee are bigint counts of 1/1,000,000.
  constructor(
    public from: CurrencyCode,
    public to: CurrencyCode,
    public rate: bigint,
    public fee: bigint,
    ttlMs: number
  ) {
    this.quoteId = Math.random().toString(36).substring(2, 9);
    this.expiresAt = Date.now() + ttlMs;
  }

  public isExpired(): boolean {
    return Date.now() > this.expiresAt;
  }
}

export class FXRateService {
  // One stored rate per currency, in units of that currency per 1 USD (bigint counts of 1/1,000,000).
  // Every pair rate is derived from these, so a reverse rate is the exact inverse up to one rounding.
  private unitsPerUsd = new Map<string, bigint>();
  private spreadMarkup = parseDecimal("0.015", RATE_SCALE);

  constructor() {
    this.unitsPerUsd.set("USD", pow10(RATE_SCALE));
    this.unitsPerUsd.set("EUR", parseDecimal("0.9250", RATE_SCALE));
    this.unitsPerUsd.set("GBP", parseDecimal("0.7880", RATE_SCALE));
    this.unitsPerUsd.set("JPY", parseDecimal("155.60", RATE_SCALE));
  }

  public getMidMarketRate(from: CurrencyCode, to: CurrencyCode): bigint {
    if (from === to) return pow10(RATE_SCALE);
    const fromUnits = this.unitsPerUsd.get(from);
    const toUnits = this.unitsPerUsd.get(to);
    if (fromUnits === undefined || toUnits === undefined) {
      throw new Error("Unsupported currency pair: " + from + "_" + to);
    }
    return divRoundHalfEven(toUnits * pow10(RATE_SCALE), fromUnits);
  }

  public generateQuote(from: CurrencyCode, to: CurrencyCode, ttlMs: number): FXQuote {
    const midRate = this.getMidMarketRate(from, to);
    return new FXQuote(from, to, midRate, this.spreadMarkup, ttlMs);
  }
}

export class ConversionService {
  public convert(sourceAmount: bigint, quote: FXQuote): bigint {
    if (quote.isExpired()) {
      throw new Error("FX quote has expired");
    }

    // net = amount * rate * (1 - fee), computed exactly and rounded once, half to even.
    const one = pow10(RATE_SCALE);
    const exactNet = sourceAmount * quote.rate * (one - quote.fee);
    return divRoundHalfEven(exactNet, pow10(2 * RATE_SCALE));
  }
}

export class CrossCurrencyTransfer {
  constructor(
    private fxRateService: FXRateService,
    private conversionService: ConversionService
  ) {}

  public executeTransfer(
    sender: CurrencyBalance,
    receiver: CurrencyBalance,
    sendCurrency: CurrencyCode,
    recvCurrency: CurrencyCode,
    sendAmount: bigint
  ): boolean {
    const quote = this.fxRateService.generateQuote(sendCurrency, recvCurrency, 10000);
    const recvAmount = this.conversionService.convert(sendAmount, quote);

    try {
      sender.debit(sendCurrency, sendAmount);
      receiver.credit(recvCurrency, recvAmount);

      console.log("FX TRANSFER: Sent " + formatMoney(sendAmount) + " " + sendCurrency + " -> Recv " + formatMoney(recvAmount) + " " + recvCurrency);
      return true;
    } catch (e) {
      return false;
    }
  }
}

export function runDemo(): void {
  console.log("=== MULTI-CURRENCY WALLET DEMO (TS) ===");

  const fxRateService = new FXRateService();
  const conversionService = new ConversionService();
  const transferService = new CrossCurrencyTransfer(fxRateService, conversionService);

  const alice = new CurrencyBalance("W_ALICE");
  const bob = new CurrencyBalance("W_BOB");

  alice.credit(CurrencyCode.USD, money("500.0000"));
  bob.credit(CurrencyCode.EUR, money("100.0000"));

  console.log("Initial Alice USD: " + formatMoney(alice.getBalance(CurrencyCode.USD)));
  console.log("Initial Bob EUR: " + formatMoney(bob.getBalance(CurrencyCode.EUR)));

  console.log("\\nExecuting cross-currency transfer: Alice sends 100 USD to Bob in EUR");
  const success = transferService.executeTransfer(alice, bob, CurrencyCode.USD, CurrencyCode.EUR, money("100.0000"));
  console.log("Transfer Success: " + success);

  console.log("Alice USD Balance: " + formatMoney(alice.getBalance(CurrencyCode.USD)));
  console.log("Bob EUR Balance: " + formatMoney(bob.getBalance(CurrencyCode.EUR)));

  // Rounding proof: 0.0100 * 1.000000 * 0.985 is exactly 0.00985, a tie at four places, so half-to-even gives 0.0098 (half-up would give 0.0099).
  const tieQuote = fxRateService.generateQuote(CurrencyCode.USD, CurrencyCode.USD, 10000);
  console.log("Half-even tie check (0.0100 USD to USD): " + formatMoney(conversionService.convert(money("0.0100"), tieQuote)));

  // Round trip proof: the reverse rate is derived from the same stored rate, so the product stays within rounding of 1.
  const forward = fxRateService.getMidMarketRate(CurrencyCode.USD, CurrencyCode.JPY);
  const backward = fxRateService.getMidMarketRate(CurrencyCode.JPY, CurrencyCode.USD);
  const roundTrip = divRoundHalfEven(forward * backward, pow10(RATE_SCALE * 2 - MONEY_SCALE));
  console.log("Round trip rate product (USD to JPY to USD): " + formatDecimal(roundTrip, MONEY_SCALE));
}


// Run the demo (directly executable).
runDemo();
`;

const pythonCode = `# ─── PYTHON BLUEPRINT ────────────────────────────────────────────────────────
import time
import uuid
from decimal import Decimal, ROUND_HALF_EVEN
from typing import Dict, List

class CurrencyBalance:
    def __init__(self, wallet_id: str):
        self.wallet_id = wallet_id
        self.balances: Dict[str, Decimal] = {
            "USD": Decimal("0.0000"),
            "EUR": Decimal("0.0000"),
            "GBP": Decimal("0.0000"),
            "JPY": Decimal("0.0000")
        }

    def get_balance(self, code: str) -> Decimal:
        return self.balances.get(code, Decimal("0.0000"))

    def credit(self, code: str, amount: Decimal):
        rounded = amount.quantize(Decimal("0.0001"), rounding=ROUND_HALF_EVEN)
        self.balances[code] = (self.get_balance(code) + rounded).quantize(Decimal("0.0001"), rounding=ROUND_HALF_EVEN)

    def debit(self, code: str, amount: Decimal):
        rounded = amount.quantize(Decimal("0.0001"), rounding=ROUND_HALF_EVEN)
        current = self.get_balance(code)
        if current < rounded:
            raise ValueError("Insufficient funds in " + str(code))
        self.balances[code] = (current - rounded).quantize(Decimal("0.0001"), rounding=ROUND_HALF_EVEN)

class FXQuote:
    def __init__(self, from_cur: str, to_cur: str, rate: Decimal, fee: Decimal, ttl_ms: int):
        self.quote_id = str(uuid.uuid4())
        self.from_cur = from_cur
        self.to_cur = to_cur
        self.rate = rate
        self.fee = fee
        self.expires_at = int(time.time() * 1000) + ttl_ms

    def is_expired(self) -> bool:
        return int(time.time() * 1000) > self.expires_at

class FXRateService:
    def __init__(self):
        # One stored rate per currency, in units of that currency per 1 USD. Every pair rate is derived from these,
        # so a reverse rate is always the exact inverse of the forward one, up to one rounding.
        self.units_per_usd: Dict[str, Decimal] = {
            "USD": Decimal("1"),
            "EUR": Decimal("0.9250"),
            "GBP": Decimal("0.7880"),
            "JPY": Decimal("155.60")
        }
        self.spread_markup = Decimal("0.015")

    def get_mid_market_rate(self, from_cur: str, to_cur: str) -> Decimal:
        if from_cur == to_cur:
            return Decimal("1.0000")
        from_units = self.units_per_usd.get(from_cur)
        to_units = self.units_per_usd.get(to_cur)
        if from_units is None or to_units is None:
            raise ValueError("Unsupported currency pair: " + from_cur + "_" + to_cur)
        return (to_units / from_units).quantize(Decimal("0.000001"), rounding=ROUND_HALF_EVEN)

    def generate_quote(self, from_cur: str, to_cur: str, ttl_ms: int) -> FXQuote:
        mid_rate = self.get_mid_market_rate(from_cur, to_cur)
        return FXQuote(from_cur, to_cur, mid_rate, self.spread_markup, ttl_ms)

class ConversionService:
    def convert(self, source_amount: Decimal, quote: FXQuote) -> Decimal:
        if quote.is_expired():
            raise ValueError("FX quote has expired")

        gross_target = source_amount * quote.rate
        fee_deduction = gross_target * quote.fee
        net_target = gross_target - fee_deduction

        return net_target.quantize(Decimal("0.0001"), rounding=ROUND_HALF_EVEN)

class CrossCurrencyTransfer:
    def __init__(self, fx_rate_service: FXRateService, conversion_service: ConversionService):
        self.fx_rate_service = fx_rate_service
        self.conversion_service = conversion_service

    def execute_transfer(self, sender: CurrencyBalance, receiver: CurrencyBalance, 
                         send_currency: str, recv_currency: str, send_amount: Decimal) -> bool:
        quote = self.fx_rate_service.generate_quote(send_currency, recv_currency, 10000)
        recv_amount = self.conversion_service.convert(send_amount, quote)

        try:
            sender.debit(send_currency, send_amount)
            receiver.credit(recv_currency, recv_amount)
            print("FX TRANSFER: Sent " + str(send_amount) + " " + str(send_currency) + " -> Recv " + str(recv_amount) + " " + str(recv_currency))
            return True
        except Exception:
            return False

if __name__ == '__main__':
    print("=== MULTI-CURRENCY WALLET DEMO (PYTHON) ===")
    
    fx_service = FXRateService()
    conversion_service = ConversionService()
    transfer_service = CrossCurrencyTransfer(fx_service, conversion_service)

    alice = CurrencyBalance("W_ALICE")
    bob = CurrencyBalance("W_BOB")

    alice.credit("USD", Decimal("500.0000"))
    bob.credit("EUR", Decimal("100.0000"))

    print("Initial Alice USD: " + str(alice.get_balance("USD")))
    print("Initial Bob EUR: " + str(bob.get_balance("EUR")))

    print("\\nExecuting cross-currency transfer: Alice sends 100 USD to Bob in EUR")
    success = transfer_service.execute_transfer(alice, bob, "USD", "EUR", Decimal("100.0000"))
    print("Transfer Success: " + str(success))

    print("Alice USD Balance: " + str(alice.get_balance("USD")))
    print("Bob EUR Balance: " + str(bob.get_balance("EUR")))

    # Rounding proof: 0.0100 * 1 * 0.985 is exactly 0.00985, a tie at four places, so half-even gives 0.0098.
    tie_quote = fx_service.generate_quote("USD", "USD", 10000)
    print("Half-even tie check (0.0100 USD to USD): " + str(conversion_service.convert(Decimal("0.0100"), tie_quote)))

    # Round trip proof: the reverse rate is derived from the same stored rate, so the product stays within rounding of 1.
    round_trip = fx_service.get_mid_market_rate("USD", "JPY") * fx_service.get_mid_market_rate("JPY", "USD")
    print("Round trip rate product (USD to JPY to USD): " + str(round_trip.quantize(Decimal("0.0001"), rounding=ROUND_HALF_EVEN)))
`;

export const content: ProblemContent = {
  slug: "93-multi-currency",
  quickCard: {
    kind: "lld",
    entities: [
      "CrossCurrencyTransfer",
      "FXRateService",
      "ConversionService",
      "FXQuote",
      "CurrencyBalance",
      "CurrencyCode",
    ],
    patterns: [
      { pattern: "Factory", where: "`FXRateService.generateQuote()` builds a quote carrying the rate, spread fee and expiry timestamp." },
      { pattern: "Value object", where: "Java `BigDecimal` and Python `Decimal` hold money at four places. TypeScript holds a `bigint` count of 1/10,000 units." },
      { pattern: "Single responsibility", where: "Rate lookup, conversion and transfer are three separate classes." },
    ],
    keyIdea: "Store one rate per currency against USD. Any pair is derived as the target units divided by the source units, so a reverse rate is always the inverse of the forward one. A quote locks the rate plus spread for a TTL, and conversion rounds half-to-even so rounding bias cancels out.",
    hazard: "Confirming at a rate that already moved. `convert()` refuses an expired `FXQuote`. All three languages round half-to-even exactly, and a driver tie check prints 0.0098 in each.",
    extensions: [
      "Add CHF by adding one units per USD entry to the rate table. Every pair with CHF then works with no other change.",
      "Make debit and credit atomic, with a compensating reversal if the credit side fails.",
      "Apply a tiered spread so large transfers or premium users pay a lower fee.",
    ],
  },
  lldDepth: {
    probes: [
      {
        question: "The wallet needs transfers for many unrelated users in parallel. What do you do about the lock in executeTransfer?",
        answer: "The synchronized method on CrossCurrencyTransfer is the only thing that makes the read then write inside CurrencyBalance.debit safe, and it serializes every wallet. I would lock per wallet instead and always take the two locks in a fixed order by walletId, so a transfer from A to B and one from B to A cannot deadlock. Better still, make debit atomic with one compute call on the balances map, so a direct debit call is safe too. The cost is more code, and a transfer to yourself needs a single lock.",
        level: "staff",
      },
      {
        question: "In TypeScript the money is a bigint. Why not number, and what new risks does bigint bring?",
        answer: "A number cannot hold 0.1 exactly, so sums drift. The bigint counts 1/10,000 units for money and 1/1,000,000 for rates and fee. ConversionService.convert multiplies amount, rate and one minus fee as integers and calls divRoundHalfEven once, so it matches Java and Python digit for digit. The risks are that money and rate are both plain bigint, so mixing the scales compiles and is wrong by a factor, and JSON.stringify throws on bigint. I would wrap money in a small branded type and serialize it as a string.",
        level: "senior",
      },
      {
        question: "How do you prove the rounding and the quote expiry work, without sleeping in the test?",
        answer: "For rounding, convert 0.0100 with a USD to USD quote. The result is 0.00985 before rounding, a tie, so half even must give 0.0098 and half up would give 0.0099. For expiry, FXQuote reads System.currentTimeMillis, so pass a negative ttlMs or inject a clock, and assert convert throws IllegalStateException. Note that executeTransfer mints its own quote with a ten second life, so expiry can only be tested through ConversionService directly. Also assert that a short balance returns false instead of throwing.",
        level: "senior",
      },
      {
        question: "Japanese yen has no minor unit, but the blueprint keeps four decimals everywhere. What goes wrong and where do you fix it?",
        answer: "A transfer into JPY can credit 1.2345 yen, an amount nobody can pay out, because CurrencyBalance.credit and ConversionService.convert both round to four places for every code. I would give CurrencyCode a minorUnits field, round the converted amount to the target currency's scale in convert, and let each balance use its own scale. In TypeScript the single MONEY_SCALE constant has to become a lookup by currency code, since bigint values at different scales cannot be added by accident. The cost is that every formatting and parse call needs the code.",
        level: "staff",
      },
      {
        question: "A client times out and retries the same transfer, or reuses one quote for many conversions. What happens today?",
        answer: "Both succeed. executeTransfer has no idempotency key, so a retry debits again. FXQuote creates a quoteId but nothing stores or checks it, so one live quote can be converted until it expires. I would keep a quote store keyed by quoteId and remove the entry atomically when a transfer uses it, so only the first caller wins. A separate idempotency key per transfer returns the saved result on a retry. The cost is storage plus a sweeper that evicts expired quotes, and the retry key must be saved in the same step as the balance change.",
        level: "senior",
      },
      {
        question: "What if credit fails after debit already succeeded inside executeTransfer?",
        answer: "The sender's money disappears. The catch block only returns false, and there is no reversal. Today nothing in credit can throw, but a limit check or a frozen wallet would. The smallest fix is to validate the receiver first, and on a credit failure call sender.credit with the same sendAmount. That reversal can fail too, so a real system writes both legs as ledger entries in one database transaction. If the wallets live in different services, use a saga with an explicit reversal step and a retry that is safe to repeat.",
        level: "staff",
      },
      {
        question: "Rates will now refresh from a feed every second. What changes in FXRateService?",
        answer: "getMidMarketRate reads two keys separately for a cross rate, so a refresh between the reads can pair legs from different moments. I would hold the table as an immutable snapshot behind an AtomicReference, replace it whole, and store the snapshot version on FXQuote so an audit can reproduce the rate. The blueprint stores one units per USD rate for each currency and derives every pair with one division, so USD to JPY and JPY to USD are inverses and a round trip loses only rounding. The cost is that rounding rule at six places, and a quoted pair such as JPY to USD cannot carry its own feed price.",
        level: "staff",
      },
      {
        question: "Premium users and large transfers should pay a lower spread. Where does that go?",
        answer: "The spread is a private constant inside FXRateService, and generateQuote gets neither the user nor the amount. I would add a small FeePolicy interface that takes the pair, amount and customer tier and returns a fee, and pass the amount into generateQuote. The fee is already stored on FXQuote, so ConversionService stays unchanged, which is the point of that seam. The spread should also become a BigDecimal field instead of a double. The risk is that the quote must keep the fee it was priced with, so a later policy change never alters an open quote.",
        level: "senior",
      },
    ],
  },
  title: "Multi-Currency Wallet",
  order: 93,
  sections: [
    {
      type: "requirements-scope",
      title: "Requirements & Scope",
      icon: "✦",
      content: (
        <div className="stack-md">
          <section>
            <h3>Functional Requirements</h3>
            <ul>
              <li><strong>Multi-Holding Wallet Balance</strong>: Holds concurrent balance registers for USD, EUR, GBP, and JPY in a single customer entity.</li>
              <li><strong>Exchange Conversion Quote Locks</strong>: Offers dynamic lock-in pricing quotes with TTL protection bounds before conversion execution.</li>
              <li><strong>Precision Rounding Safeguards</strong>: Utilizes Banker's Rounding (Round-Half-To-Even) to prevent floating-point calculation drift. Java uses <code>BigDecimal</code> and Python uses <code>Decimal</code>, which are exact. TypeScript has no built-in decimal type, so its blueprint keeps money as a <code>bigint</code> count of 1/10,000 units and rates as a <code>bigint</code> count of 1/1,000,000, which is just as exact.</li>
              <li><strong>Cross-Currency Settlements</strong>: Debits sending wallets in sending assets, calculates conversion rates with fees, and credits targets in foreign denominations atomically.</li>
            </ul>
          </section>
        </div>
      ),
    },
    {
      type: "class-diagram",
      title: "Fintech FX Architecture",
      icon: "◫",
      content: (
        <div className="stack-md">
          <p>A cross-currency transfer composes a rate service and a conversion service: the rate service mints a time-boxed quote, the conversion service applies rate and spread with banker's rounding, and the result debits and credits per-currency balances. Field and method names mirror the code blueprint.</p>
          <AsciiDiagram diagram={`
Multi-Currency Wallet  ·  UML Class Diagram
========================================================================================================================

                                       ┌───────────────────────────────────────────────────────────────────────────────────────────┐
                                       │                                   CrossCurrencyTransfer                                   │
                                       ├───────────────────────────────────────────────────────────────────────────────────────────┤
                                       │ - fxRateService: FXRateService                                                            │
                                       │ - conversionService: ConversionService                                                    │
                                       ├───────────────────────────────────────────────────────────────────────────────────────────┤
                                       │ + executeTransfer(sender, receiver, sendCur, recvCur, amt)  «AHA quote->convert->settle»  │
                                       └─────────────────────────────────────────────┬─────────────────────────────────────────────┘
                                                                                     │
                           ┌─────────────────────────────────────────────────────────┼─────────────────────────────────────────────────────────┐
                           │ quotes rate                                             │ converts                                                │ debits/credits
                           ▼                                                         ▼                                                         ▼
  ┌────────────────────────────────────────────────┐      ┌─────────────────────────────────────────────────────┐      ┌──────────────────────────────────────────────┐
  │                 FXRateService                  │      │                  ConversionService                  │      │               CurrencyBalance                │
  ├────────────────────────────────────────────────┤      ├─────────────────────────────────────────────────────┤      ├──────────────────────────────────────────────┤
  │ - unitsPerUsd: Map<String, BigDecimal>         │      │ + convert(sourceAmount, quote)  «AHA banker round»  │      │ - walletId: String                           │
  │ - spreadMarkup: double                         │      └─────────────────────────────────────────────────────┘      │ - balances: Map<CurrencyCode, BigDecimal>    │
  ├────────────────────────────────────────────────┤                                                                   ├──────────────────────────────────────────────┤
  │ + getMidMarketRate(from, to)  «AHA USD anchor» │                                                                   │ + credit(code, amount)  debit(code, amount)  │
  │ + generateQuote(from, to, ttlMs)               │                                                                   └──────────────────────────────────────────────┘
  └────────────────────────────────────────────────┘
                                                                                     rate service mints quote, balances keyed by currency code
                                                               ┌─────────────────────┴─────────────────────┐
                                                               │                                           │
                                                               ▼                                           ▼
                                        ┌────────────────────────────────────────────┐          ┌─────────────────────┐
                                        │                  FXQuote                   │          │        enum         │
                                        ├────────────────────────────────────────────┤          │    CurrencyCode     │
                                        │ - quoteId: String  from, to: CurrencyCode  │          ├─────────────────────┤
                                        │ - rate, fee: BigDecimal  expiresAt: long   │          │ USD  EUR  GBP  JPY  │
                                        ├────────────────────────────────────────────┤          └─────────────────────┘
                                        │ + isExpired()  «TTL guard»                 │
                                        └────────────────────────────────────────────┘

  AHA: one units-per-USD rate per currency covers EVERY pair, and the reverse is the exact inverse: rate = unitsPerUsd(to) / unitsPerUsd(from).
  Quotes LOCK a rate + spread for a short TTL; convert() refuses an expired quote so users can't settle at a moved rate.
  BANKER'S ROUNDING (half-to-even) cancels bias across millions of txns. All balances quantized to 4 dp on every credit/debit.

  Legend:   ──▶ association    TTL = quote lifetime    spread = markup fee    «enum» = value set
`} />
          <ul>
            <li><strong>FXRateService and FXQuote</strong>: Resolve mid-market rates (derived from one USD anchored rate per currency) and seal them into an expiring quote with a spread fee.</li>
            <li><strong>ConversionService</strong>: Apply the quoted rate and fee, then round half-to-even to avoid floating-point drift.</li>
            <li><strong>CrossCurrencyTransfer and CurrencyBalance</strong>: Debit the sender in the source currency and credit the receiver in the target currency held in a per-code map.</li>
          </ul>
        </div>
      ),
    },
    {
      type: "algorithm",
      title: "Algorithm: Cross-Rate Derivation, Quote Locking & Banker's Rounding",
      icon: "∑",
      content: (
        <div className="stack-md">
          <p>Money math is unforgiving: a wrong rate path, a stale quote, or naive rounding all leak value over millions of transactions. This design pins down three things: how a rate is found, how long it is valid, and how the final amount is rounded.</p>
          <h3>Cross-Rate Derivation</h3>
          <p>The rate service stores a single number per currency, the units of that currency per one USD. Any pair rate is the target units divided by the source units, rounded half to even at six places. The aha moment is that one anchored rate per currency covers every pair, and a reverse rate is always the inverse of the forward one, so a round trip loses only rounding instead of the drift two independently typed rates would cause.</p>
          <h3>Quote Locking With TTL</h3>
          <p>Rates move continuously, so the price a user sees must be the price they get for a short window. The service mints a quote carrying the rate, the spread fee, and an expiry timestamp. Conversion refuses to execute against an expired quote, which eliminates the race where a user confirms at a rate that has already moved against the platform.</p>
          <h3>Banker's Rounding</h3>
          <p>Converting then truncating with ordinary rounding biases totals upward over time because exact halves always round up. Round-half-to-even sends exact halves to the nearest even digit, so rounding errors cancel across many transactions and the books stay balanced. All balances are held at four decimal places and every credit and debit is quantized the same way. Java does this with <code>BigDecimal</code> and Python with <code>Decimal</code>, so the stored values are exact decimals. TypeScript stores each balance as a <code>bigint</code> count of 1/10,000 units and each rate and fee as a <code>bigint</code> count of 1/1,000,000. The conversion multiplies amount, rate and one minus the fee as integers and calls <code>divRoundHalfEven()</code> once at the end, so it produces the same digits as Java and Python. The driver ends with a tie check where 0.0100 times 0.985 is exactly 0.00985, which all three languages round to 0.0098 where half-up rounding would give 0.0099.</p>
          <ol>
            <li>Divide the target units per USD by the source units per USD.</li>
            <li>Apply the spread fee and seal rate plus expiry into a quote.</li>
            <li>Reject conversion if the quote has expired.</li>
            <li>Convert and round half-to-even at four decimals before crediting.</li>
          </ol>
        </div>
      ),
    },
    {
      type: "design-patterns",
      title: "Design Principles",
      icon: "⬡",
      content: (
        <div className="stack-md">
          <ul>
            <li><strong>Factory Pattern (FX Quotes)</strong>: Encapsulates currency quote creation with randomized tokens, expiration timestamps, and markup configurations.</li>
            <li><strong>Value Object Pattern</strong>: Java and Python keep amounts in the immutable <code>BigDecimal</code> and <code>Decimal</code> types, and Java also makes <code>FXQuote</code> immutable with final fields. No class wraps them in a dedicated money type. TypeScript uses a plain <code>bigint</code> of minor units with small parse and format helpers, so it gets the same exact four place arithmetic.</li>
          </ul>
        </div>
      ),
    },
    {
      type: "execution-workflows",
      title: "Settlement Workflow",
      icon: "{ }",
      content: (
        <div className="stack-md">
          <h3>Conversion &amp; Settlement Sequence</h3>
          <ol>
            <li><strong>Quote Generation</strong>: Check raw mid-market prices. Apply spread fee (e.g. 1.5% markup) to produce final net rate and seal under 10-second lock.</li>
            <li><strong>User Validation</strong>: Confirm transfer amount does not exceed available sender balances.</li>
            <li><strong>Deduction &amp; Calculation</strong>: Deduct source wallet currency balance. Convert target values using the net rate: <code>Target = Source * Rate * (1 - Spread)</code>.</li>
            <li><strong>Bankers' Rounding</strong>: Apply banker's rounding rules (round half to nearest even digit) to 4 decimal places.</li>
            <li><strong>Credit Target</strong>: Credit target wallet's secondary holdings register.</li>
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
          <p>A wallet is a set of balances that many requests read and change at once, so the real question is which steps must happen as one unit. The blueprint guards the transfer path in Java, relies on the event loop in TypeScript, and has no guard in Python. This section names the races, the guard in each language, and the gaps that remain.</p>
          <h3>Shared Mutable State</h3>
          <p>The balances are the state that matters. Each <code>CurrencyBalance</code> holds a map from currency code to amount, <code>credit</code> and <code>debit</code> change it, and <code>getBalance</code> and <code>getAllBalances</code> read it. The rate table inside <code>FXRateService</code> is a concurrent map in Java, but the blueprint only fills it in the constructor, so it is read only today. <code>ConversionService</code> and <code>CrossCurrencyTransfer</code> hold no data of their own. In Java an <code>FXQuote</code> has only final fields, so a minted quote can never change. The TypeScript and Python versions never reassign a quote field but do not enforce that.</p>
          <h3>The Races</h3>
          <ul>
            <li><strong>Overdraw</strong>: Alice holds 100 USD and two transfers of 100 USD run together. Both read a balance of 100, both pass the funds check, and both write 0, so two receivers are credited for money that existed once.</li>
            <li><strong>Lost deposit</strong>: <code>debit</code> reads the balance and then writes it back, while a deposit through <code>credit</code> is one atomic merge in Java. If the deposit lands between the read and the write, the write replaces it. Alice holds 500, a debit of 100 reads 500, a deposit of 50 makes it 550, and the debit then stores 400 instead of 450.</li>
            <li><strong>Visible half transfer</strong>: a transfer debits the sender before it credits the receiver, and the read methods take no lock. A reader that sums both wallets in that gap sees money missing.</li>
            <li><strong>Stale rate</strong>: rates move while a user thinks. A quote held past its expiry must not settle, because the platform would honor a price it no longer offers.</li>
          </ul>
          <h3>The Guard in Each Language</h3>
          <ul>
            <li><strong>Java</strong>: <code>executeTransfer</code> is <code>synchronized</code> on the <code>CrossCurrencyTransfer</code> instance, so the quote, conversion, debit and credit of one transfer finish before the next transfer through that instance starts. That lock is what makes <code>debit</code> safe, because its read then write is not atomic on its own. The balance map is a <code>ConcurrentHashMap</code> and <code>credit</code> uses <code>merge</code>, so concurrent deposits never lose an increment. The cost is a single lock for every wallet, so unrelated transfers wait on each other. Because <code>generateQuote</code> runs inside the locked method, time spent waiting for the lock does not use up the quote's 10 second life.</li>
            <li><strong>TypeScript</strong>: there is no lock. <code>executeTransfer</code>, <code>debit</code> and <code>credit</code> contain no <code>await</code>, so the event loop runs each call to completion before another task starts. That is enough inside one process. It stops being enough once the code awaits between steps: an <code>await</code> between <code>debit</code> and <code>credit</code> would expose the half transfer, and one between <code>convert</code> and <code>debit</code> would let the quote age past its expiry unnoticed. A second Node process would also hold its own separate copy of every balance.</li>
            <li><strong>Python</strong>: there is no lock and no threading import. <code>credit</code> reads the balance and assigns the sum, and <code>debit</code> checks the balance and then assigns the difference. The GIL keeps each single dictionary operation intact but does not make those sequences atomic, so both the overdraw and the lost deposit are reachable with threads. The blueprint is safe only when one thread drives it, as its demo does. A <code>threading.Lock</code> per wallet, taken in a fixed order when two wallets are involved, is the smallest fix.</li>
          </ul>
          <h3>What the Blueprint Does Not Guard</h3>
          <ul>
            <li><strong>Calls that skip the transfer service</strong>: the Java lock lives in <code>executeTransfer</code>, so a direct <code>debit</code> or <code>credit</code> from another thread is unprotected. A second <code>CrossCurrencyTransfer</code> instance is unprotected too, because it has its own lock.</li>
            <li><strong>Debit then credit is not atomic</strong>: if the credit step failed after the debit, the sender's money would be gone and the catch block would only return false, with no compensating reversal. Nothing in the blueprint makes <code>credit</code> fail today, but the gap is real.</li>
            <li><strong>Expiry is one time check</strong>: <code>convert</code> tests <code>isExpired()</code> once, before the debit. Inside <code>executeTransfer</code> the quote is minted just before that call, so the check almost never fires there. It matters for a caller who keeps a quote and converts after a user confirms. An expired quote also fails differently from a short balance, because <code>convert</code> runs outside the <code>try</code> and throws to the caller while insufficient funds returns false. The clock is the wall clock, which can step, so a monotonic clock is safer for a TTL inside one process.</li>
            <li><strong>Quotes are reusable</strong>: <code>quoteId</code> is generated but never stored or checked, so one live quote can be converted repeatedly until it expires.</li>
            <li><strong>Rates read two keys</strong>: every rate looks up the source units and the target units separately. If a feed later updates the table, a refresh between the two reads could pair rates from different moments. A quote that was already minted is unaffected because it copied the rate.</li>
          </ul>
          <h3>Hardening for Production</h3>
          <p>A production wallet moves this logic into the database. The transfer becomes one transaction that debits with a conditional update such as <code>UPDATE balance SET amount = amount - :x WHERE amount &gt;= :x</code>, checks that exactly one row changed, and credits in the same commit, so a failure rolls back both sides. Rows are locked in a fixed order, for example by wallet id, so two opposite transfers cannot deadlock. A unique idempotency key on each transfer makes a client retry safe, as explained in <Link prefetch={false} href="/system-design/core-concepts/34-idempotency-and-exactly-once-effects" className="content-internal-link">Idempotency and Exactly-Once Effects</Link>. Quotes are stored with a status and marked consumed inside that same transaction, and their expiry is compared against the database clock so one trusted clock decides. When the two wallets live in different services, a saga with a compensating reversal replaces the single transaction, as framed in <Link prefetch={false} href="/system-design/core-concepts/11-distributed-transactions-2pc-vs-saga" className="content-internal-link">Distributed Transactions</Link>.</p>
          <h3>A Test That Exposes a Broken Guard</h3>
          <p>Fund Alice with 100 USD and release 50 threads together with a <code>CountDownLatch</code>, each calling <code>executeTransfer</code> for 10 USD on one shared service. Assert that exactly 10 calls return true, that Alice ends at 0 USD, and that Bob's EUR rose by 10 times the converted amount. Remove <code>synchronized</code> and the read then write inside <code>debit</code> lets more than 10 transfers pass. The same test with Python threads can fail intermittently because that version has no lock, and the TypeScript version passes only while it stays free of <code>await</code> between steps.</p>
        </div>
      ),
    },
    {
      type: "code-blueprint",
      title: "Clean Code Blueprint",
      icon: "›",
      content: (
        <div className="stack-md">
          <p>Production reference implementations demonstrating currency holdings maps, Banker's rounding calculations, and cross-currency FX flows in Java, TypeScript, and Python.</p>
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
          <p>A multi-currency wallet layers FX quoting, precise decimal math, and cross-currency settlement on top of basic balance holdings, so it connects to wallet, exchange, and ledger designs.</p>
          <h3>Related Machine Coding Problems</h3>
          <ul>
            <li><Link prefetch={false} href="/machine-coding/problems/92-digital-wallet-advanced" className="content-internal-link">Digital Wallet (Advanced)</Link> provides the single-currency balance and transfer core.</li>
            <li><Link prefetch={false} href="/machine-coding/problems/95-crypto-exchange" className="content-internal-link">Crypto Exchange</Link> shares quoting and order settlement across asset pairs.</li>
            <li><Link prefetch={false} href="/machine-coding/problems/103-banking-ledger" className="content-internal-link">Banking Ledger</Link> shares precise money arithmetic and auditability.</li>
          </ul>
          <h3>Design Patterns &amp; Concepts</h3>
          <ul>
            <li><Link prefetch={false} href="/machine-coding/design-patterns/factory" className="content-internal-link">Factory</Link> builds time-boxed FX quotes with rate, fee, and expiry.</li>
            <li><Link prefetch={false} href="/machine-coding/design-patterns/singleresponsibility" className="content-internal-link">Single Responsibility</Link> separates rate lookup, conversion, and transfer.</li>
          </ul>
        </div>
      ),
    },
  ],
};

// Stateful React Simulator
interface WalletBalances {
  USD: number;
  EUR: number;
  GBP: number;
  JPY: number;
}

interface FXRatePair {
  pair: string;
  from: keyof WalletBalances;
  to: keyof WalletBalances;
  midRate: number;
}

interface SimLog {
  time: string;
  message: string;
  type: "info" | "success" | "warn";
}

interface LockedQuote {
  from: keyof WalletBalances;
  to: keyof WalletBalances;
  rate: number;
  feeRate: number;
  netRate: number;
  sourceAmount: number;
  estimatedTarget: number;
  expires: number;
}

function Simulator() {
  const [walletA, setWalletA] = useState<WalletBalances>({
    USD: 500.0000,
    EUR: 120.0000,
    GBP: 0.0000,
    JPY: 15000.0000
  });

  const [walletB, setWalletB] = useState<WalletBalances>({
    USD: 200.0000,
    EUR: 350.5000,
    GBP: 80.0000,
    JPY: 0.0000
  });

  // Spread markup platform fee: 1.5%
  const [feeSpread, setFeeSpread] = useState<number>(0.015);

  // Exchange Rates Board
  const [fxRates, setFxRates] = useState<FXRatePair[]>([
    { pair: "USD/EUR", from: "USD", to: "EUR", midRate: 0.9250 },
    { pair: "USD/GBP", from: "USD", to: "GBP", midRate: 0.7880 },
    { pair: "USD/JPY", from: "USD", to: "JPY", midRate: 155.60 },
    { pair: "EUR/GBP", from: "EUR", to: "GBP", midRate: 0.8520 },
    { pair: "GBP/JPY", from: "GBP", to: "JPY", midRate: 197.40 }
  ]);

  // Quote states
  const [activeQuote, setActiveQuote] = useState<LockedQuote | null>(null);
  const [quoteTTL, setQuoteTTL] = useState<number>(0);

  const [convertWallet, setConvertWallet] = useState<"A" | "B">("A");
  const [convertFrom, setConvertFrom] = useState<keyof WalletBalances>("USD");
  const [convertTo, setConvertTo] = useState<keyof WalletBalances>("EUR");
  const [convertAmount, setConvertAmount] = useState<number>(100);

  // Transfer states
  const [transferFrom, setTransferFrom] = useState<keyof WalletBalances>("USD");
  const [transferTo, setTransferTo] = useState<keyof WalletBalances>("EUR");
  const [transferAmount, setTransferAmount] = useState<number>(50);

  const [logs, setLogs] = useState<SimLog[]>([
    { time: "13:50:00", message: "Precise Bankers' Rounding FX registers initialized.", type: "info" }
  ]);

  const addLog = (message: string, type: "info" | "success" | "warn" = "info") => {
    const time = new Date().toTimeString().split(" ")[0];
    setLogs(prev => [{ time, message, type }, ...prev]);
  };

  // Banker's Rounding (Round half to even) implementation
  const roundHalfEven = (num: number, decimals: number = 4): number => {
    const m = Math.pow(10, decimals);
    const n = +(num * m).toFixed(8); // fix rounding representation errors
    const i = Math.floor(n), f = n - i;
    const e = 1e-8; // precision tolerance
    const r = (f > 0.5 - e && f < 0.5 + e)
      ? ((i % 2 === 0) ? i : i + 1)
      : Math.round(n);
    return r / m;
  };

  // Dynamic Rate Board Updates (Fluctuations)
  useEffect(() => {
    const interval = setInterval(() => {
      setFxRates(prev =>
        prev.map(rate => {
          const delta = (Math.random() - 0.5) * 0.005 * rate.midRate;
          return { ...rate, midRate: Number((rate.midRate + delta).toFixed(4)) };
        })
      );
    }, 4000);

    return () => clearInterval(interval);
  }, []);

  // Quote Expiration Countdown Timer
  useEffect(() => {
    if (activeQuote) {
      const interval = setInterval(() => {
        const remaining = Math.max(0, Math.ceil((activeQuote.expires - Date.now()) / 1000));
        setQuoteTTL(remaining);
        if (remaining === 0) {
          setActiveQuote(null);
          addLog("FX Quote lock has expired. Re-generate quote to execute.", "warn");
        }
      }, 500);
      return () => clearInterval(interval);
    }
  }, [activeQuote]);

  // Request FX quote lock-in
  const handleRequestQuote = () => {
    if (convertFrom === convertTo) {
      addLog("Source asset and Target asset must be different currencies.", "warn");
      return;
    }

    const currentBal = convertWallet === "A" ? walletA[convertFrom] : walletB[convertFrom];
    if (currentBal < convertAmount) {
      addLog("Transaction aborted: Insufficient funds for exchange quote.", "warn");
      return;
    }

    // derive exchange rates
    let pairRate = 1.0;
    const direct = fxRates.find(r => r.from === convertFrom && r.to === convertTo);
    const inverse = fxRates.find(r => r.from === convertTo && r.to === convertFrom);

    if (direct) {
      pairRate = direct.midRate;
    } else if (inverse) {
      pairRate = 1 / inverse.midRate;
    } else {
      // derive via USD cross rate
      const usdToFrom = fxRates.find(r => r.from === "USD" && r.to === convertFrom)?.midRate ?? 1;
      const usdToTo = fxRates.find(r => r.from === "USD" && r.to === convertTo)?.midRate ?? 1;
      pairRate = usdToTo / usdToFrom;
    }

    const netRate = pairRate * (1 - feeSpread);
    const estTarget = convertAmount * netRate;

    const quote: LockedQuote = {
      from: convertFrom,
      to: convertTo,
      rate: Number(pairRate.toFixed(6)),
      feeRate: feeSpread,
      netRate: Number(netRate.toFixed(6)),
      sourceAmount: convertAmount,
      estimatedTarget: roundHalfEven(estTarget, 4),
      expires: Date.now() + 10000
    };

    setActiveQuote(quote);
    setQuoteTTL(10);
    addLog(`Locked conversion rate quote. Net Exchange Rate: ${quote.netRate.toFixed(6)} (spread fee: ${feeSpread * 100}%)`, "info");
  };

  // Convert funds on active quote
  const handleExecuteConvert = () => {
    if (!activeQuote) return;

    if (activeQuote.expires < Date.now()) {
      addLog("Quote lock has expired.", "warn");
      setActiveQuote(null);
      return;
    }

    const roundedDebit = roundHalfEven(activeQuote.sourceAmount, 4);
    const roundedCredit = roundHalfEven(activeQuote.estimatedTarget, 4);

    if (convertWallet === "A") {
      if (walletA[activeQuote.from] < roundedDebit) {
        addLog("Conversion failed: Insufficient funds in wallet A.", "warn");
        return;
      }
      setWalletA(prev => ({
        ...prev,
        [activeQuote.from]: roundHalfEven(prev[activeQuote.from] - roundedDebit, 4),
        [activeQuote.to]: roundHalfEven(prev[activeQuote.to] + roundedCredit, 4)
      }));
    } else {
      if (walletB[activeQuote.from] < roundedDebit) {
        addLog("Conversion failed: Insufficient funds in wallet B.", "warn");
        return;
      }
      setWalletB(prev => ({
        ...prev,
        [activeQuote.from]: roundHalfEven(prev[activeQuote.from] - roundedDebit, 4),
        [activeQuote.to]: roundHalfEven(prev[activeQuote.to] + roundedCredit, 4)
      }));
    }

    addLog(`Successfully converted ${roundedDebit.toFixed(4)} ${activeQuote.from} to ${roundedCredit.toFixed(4)} ${activeQuote.to} (Rounded Half-Even)`, "success");
    setActiveQuote(null);
  };

  // Cross currency transfer settlement
  const handleCrossTransfer = () => {
    if (walletA[transferFrom] < transferAmount) {
      addLog("Transfer failed: Insufficient USD/EUR balances in Wallet A.", "warn");
      return;
    }

    // Resolve rate
    let pairRate = 1.0;
    const direct = fxRates.find(r => r.from === transferFrom && r.to === transferTo);
    const inverse = fxRates.find(r => r.from === transferTo && r.to === transferFrom);

    if (direct) {
      pairRate = direct.midRate;
    } else if (inverse) {
      pairRate = 1 / inverse.midRate;
    }

    const netRate = pairRate * (1 - feeSpread);
    const creditAmt = transferAmount * netRate;

    const roundedDebit = roundHalfEven(transferAmount, 4);
    const roundedCredit = roundHalfEven(creditAmt, 4);

    // Atomic execution
    setWalletA(prev => ({ ...prev, [transferFrom]: roundHalfEven(prev[transferFrom] - roundedDebit, 4) }));
    setWalletB(prev => ({ ...prev, [transferTo]: roundHalfEven(prev[transferTo] + roundedCredit, 4) }));

    addLog(`Cross-Transfer Complete: Debited Alice ${roundedDebit.toFixed(4)} ${transferFrom} | Credited Bob ${roundedCredit.toFixed(4)} ${transferTo}.`, "success");
  };

  const handleReset = () => {
    setWalletA({ USD: 500.0000, EUR: 120.0000, GBP: 0.0000, JPY: 15000.0000 });
    setWalletB({ USD: 200.0000, EUR: 350.5000, GBP: 80.0000, JPY: 0.0000 });
    setActiveQuote(null);
    setLogs([{ time: "13:50:00", message: "Precise Bankers' Rounding FX registers initialized.", type: "info" }]);
  };

  return (
    <div style={{
      padding: "24px",
      background: "rgba(15, 17, 26, 0.95)",
      borderRadius: "16px",
      border: "1px solid rgba(255, 255, 255, 0.08)",
      color: "#f1f5f9",
      fontFamily: "Inter, sans-serif",
      display: "flex",
      flexDirection: "column",
      gap: "24px"
    }}>

      {/* Top Banner Header */}
      <div style={{ display: "flex", justifyContent: "space-between", alignItems: "center" }}>
        <div>
          <h2 style={{ fontSize: "1.45rem", fontWeight: 700, color: "#fff", margin: 0, display: "flex", alignItems: "center", gap: "10px" }}>
            <span style={{ color: "#38bdf8" }}>❖</span> Precise Multi-Currency Wallet Visualizer
          </h2>
          <p style={{ color: "#94a3b8", fontSize: "0.85rem", marginTop: "4px" }}>
            Locked-in dynamic quotes, bankers' rounding (round-half-even) decimals, and automated markup fee spread calculators.
          </p>
        </div>
        <button onClick={handleReset} style={{
          background: "rgba(255,255,255,0.08)", border: "none", color: "#fff", padding: "8px 16px", borderRadius: "8px", fontSize: "0.8rem", cursor: "pointer"
        }}>🔄 Reset Balances</button>
      </div>

      {/* FX Conversion Rates Board */}
      <div style={{
        background: "rgba(255,255,255,0.01)",
        border: "1px solid rgba(255,255,255,0.06)",
        borderRadius: "12px",
        padding: "16px"
      }}>
        <div style={{ display: "flex", justifyContent: "space-between", alignItems: "center", marginBottom: "12px" }}>
          <h3 style={{ fontSize: "0.95rem", color: "#38bdf8", margin: 0, fontWeight: 650 }}>📊 Live Exchange Conversion Rates Board</h3>
          <div style={{ display: "flex", alignItems: "center", gap: "8px", fontSize: "0.75rem", color: "#94a3b8" }}>
            <span>Adjust Markup spread:</span>
            <input type="range" min="0.005" max="0.05" step="0.005" value={feeSpread} onChange={(e) => setFeeSpread(parseFloat(e.target.value))} style={{ accentColor: "#38bdf8" }} />
            <span style={{ color: "#38bdf8", fontWeight: "bold" }}>{(feeSpread * 100).toFixed(1)}%</span>
          </div>
        </div>

        <div style={{ display: "grid", gridTemplateColumns: "repeat(5, 1fr)", gap: "12px" }}>
          {fxRates.map(rate => (
            <div key={rate.pair} style={{
              background: "rgba(255,255,255,0.02)",
              border: "1px solid rgba(255,255,255,0.06)",
              padding: "10px",
              borderRadius: "8px",
              textAlign: "center"
            }}>
              <div style={{ fontSize: "0.75rem", color: "#64748b", fontWeight: "bold" }}>{rate.pair}</div>
              <div style={{ fontSize: "1.1rem", fontWeight: "bold", color: "#fff", marginTop: "4px" }}>{rate.midRate.toFixed(4)}</div>
              <div style={{ fontSize: "0.65rem", color: "#10b981", marginTop: "2px" }}>Net: {(rate.midRate * (1 - feeSpread)).toFixed(4)}</div>
            </div>
          ))}
        </div>
      </div>

      {/* Main Panel Grid */}
      <div style={{ display: "grid", gridTemplateColumns: "1.2fr 1fr", gap: "24px" }}>

        {/* Left Side: Wallets Holdings */}
        <div style={{ display: "flex", flexDirection: "column", gap: "20px" }}>

          {/* Alice's Wallet */}
          <div style={{
            background: "rgba(255,255,255,0.02)",
            border: "1px solid rgba(255,255,255,0.08)",
            borderRadius: "12px",
            padding: "16px"
          }}>
            <h3 style={{ fontSize: "0.95rem", color: "#38bdf8", margin: "0 0 12px 0", fontWeight: 650 }}>👤 Alice's Multi-Asset Holdings</h3>
            <div style={{ display: "grid", gridTemplateColumns: "repeat(4, 1fr)", gap: "10px" }}>
              {Object.entries(walletA).map(([cur, bal]) => (
                <div key={cur} style={{
                  background: "rgba(0,0,0,0.3)",
                  border: "1px solid rgba(255,255,255,0.06)",
                  padding: "12px",
                  borderRadius: "8px",
                  textAlign: "center"
                }}>
                  <span style={{ fontSize: "0.75rem", color: "#64748b", fontWeight: "bold" }}>{cur}</span>
                  <div style={{ fontSize: "1rem", fontWeight: "bold", color: "#fff", marginTop: "4px" }}>{bal.toFixed(4)}</div>
                </div>
              ))}
            </div>
          </div>

          {/* Bob's Wallet */}
          <div style={{
            background: "rgba(255,255,255,0.02)",
            border: "1px solid rgba(255,255,255,0.08)",
            borderRadius: "12px",
            padding: "16px"
          }}>
            <h3 style={{ fontSize: "0.95rem", color: "#38bdf8", margin: "0 0 12px 0", fontWeight: 650 }}>👤 Bob's Multi-Asset Holdings</h3>
            <div style={{ display: "grid", gridTemplateColumns: "repeat(4, 1fr)", gap: "10px" }}>
              {Object.entries(walletB).map(([cur, bal]) => (
                <div key={cur} style={{
                  background: "rgba(0,0,0,0.3)",
                  border: "1px solid rgba(255,255,255,0.06)",
                  padding: "12px",
                  borderRadius: "8px",
                  textAlign: "center"
                }}>
                  <span style={{ fontSize: "0.75rem", color: "#64748b", fontWeight: "bold" }}>{cur}</span>
                  <div style={{ fontSize: "1rem", fontWeight: "bold", color: "#fff", marginTop: "4px" }}>{bal.toFixed(4)}</div>
                </div>
              ))}
            </div>
          </div>

          {/* Cross Currency Transfer Widget */}
          <div style={{
            background: "rgba(255,255,255,0.02)",
            border: "1px solid rgba(255,255,255,0.06)",
            borderRadius: "12px",
            padding: "16px"
          }}>
            <h3 style={{ fontSize: "0.95rem", color: "#38bdf8", margin: "0 0 12px 0", fontWeight: 650 }}>💸 Execute Cross-Currency Transfer (Alice ──► Bob)</h3>
            <div style={{ display: "grid", gridTemplateColumns: "1fr 1fr 120px", gap: "12px", alignItems: "flex-end" }}>
              <div>
                <label style={{ display: "block", fontSize: "0.75rem", color: "#94a3b8", marginBottom: "6px" }}>Debit asset:</label>
                <select value={transferFrom} onChange={(e) => setTransferFrom(e.target.value as keyof WalletBalances)} style={{
                  width: "100%", background: "rgba(0,0,0,0.5)", border: "1px solid rgba(255,255,255,0.12)", color: "#fff", padding: "8px", borderRadius: "6px"
                }}>
                  {Object.keys(walletA).map(c => <option key={c} value={c}>{c}</option>)}
                </select>
              </div>

              <div>
                <label style={{ display: "block", fontSize: "0.75rem", color: "#94a3b8", marginBottom: "6px" }}>Credit Bob asset:</label>
                <select value={transferTo} onChange={(e) => setTransferTo(e.target.value as keyof WalletBalances)} style={{
                  width: "100%", background: "rgba(0,0,0,0.5)", border: "1px solid rgba(255,255,255,0.12)", color: "#fff", padding: "8px", borderRadius: "6px"
                }}>
                  {Object.keys(walletB).map(c => <option key={c} value={c}>{c}</option>)}
                </select>
              </div>

              <div>
                <label style={{ display: "block", fontSize: "0.75rem", color: "#94a3b8", marginBottom: "6px" }}>Amt:</label>
                <input type="number" value={transferAmount} onChange={(e) => setTransferAmount(Math.max(1, parseInt(e.target.value) || 0))} style={{
                  width: "100%", background: "rgba(0,0,0,0.5)", border: "1px solid rgba(255,255,255,0.12)", color: "#fff", padding: "8px", borderRadius: "6px"
                }} />
              </div>
            </div>
            <button onClick={handleCrossTransfer} style={{
              width: "100%", background: "#38bdf8", border: "none", borderRadius: "8px", color: "#0f111a", padding: "10px", fontWeight: "bold", cursor: "pointer", marginTop: "14px"
            }}>Execute Cross-Currency Settlement</button>
          </div>

        </div>

        {/* Right Side: Quote Calculator & Logs */}
        <div style={{ display: "flex", flexDirection: "column", gap: "20px" }}>

          {/* FX Converter Widget */}
          <div style={{
            background: "rgba(255,255,255,0.02)",
            border: "1px solid rgba(255,255,255,0.06)",
            borderRadius: "12px",
            padding: "20px"
          }}>
            <h3 style={{ fontSize: "0.95rem", color: "#38bdf8", margin: "0 0 16px 0", fontWeight: 650 }}>💱 Locked quote FX converter</h3>
            <div style={{ display: "flex", flexDirection: "column", gap: "12px", fontSize: "0.85rem" }}>

              <div style={{ display: "grid", gridTemplateColumns: "1fr 1fr", gap: "10px" }}>
                <div>
                  <label style={{ display: "block", color: "#94a3b8", marginBottom: "6px" }}>Wallet Owner:</label>
                  <select value={convertWallet} onChange={(e) => setConvertWallet(e.target.value as "A" | "B")} style={{
                    width: "100%", background: "rgba(0,0,0,0.5)", border: "1px solid rgba(255,255,255,0.12)", color: "#fff", padding: "8px", borderRadius: "6px"
                  }}>
                    <option value="A">Alice</option>
                    <option value="B">Bob</option>
                  </select>
                </div>

                <div>
                  <label style={{ display: "block", color: "#94a3b8", marginBottom: "6px" }}>Source Currency:</label>
                  <select value={convertFrom} onChange={(e) => setConvertFrom(e.target.value as keyof WalletBalances)} style={{
                    width: "100%", background: "rgba(0,0,0,0.5)", border: "1px solid rgba(255,255,255,0.12)", color: "#fff", padding: "8px", borderRadius: "6px"
                  }}>
                    {Object.keys(walletA).map(c => <option key={c} value={c}>{c}</option>)}
                  </select>
                </div>
              </div>

              <div style={{ display: "grid", gridTemplateColumns: "1fr 1fr", gap: "10px" }}>
                <div>
                  <label style={{ display: "block", color: "#94a3b8", marginBottom: "6px" }}>Target Currency:</label>
                  <select value={convertTo} onChange={(e) => setConvertTo(e.target.value as keyof WalletBalances)} style={{
                    width: "100%", background: "rgba(0,0,0,0.5)", border: "1px solid rgba(255,255,255,0.12)", color: "#fff", padding: "8px", borderRadius: "6px"
                  }}>
                    {Object.keys(walletA).map(c => <option key={c} value={c}>{c}</option>)}
                  </select>
                </div>

                <div>
                  <label style={{ display: "block", color: "#94a3b8", marginBottom: "6px" }}>Exchange Amt:</label>
                  <input type="number" value={convertAmount} onChange={(e) => setConvertAmount(Math.max(1, parseInt(e.target.value) || 0))} style={{
                    width: "100%", background: "rgba(0,0,0,0.5)", border: "1px solid rgba(255,255,255,0.12)", color: "#fff", padding: "8px", borderRadius: "6px"
                  }} />
                </div>
              </div>

              <button onClick={handleRequestQuote} style={{
                background: "rgba(255,255,255,0.06)", border: "1px solid rgba(255,255,255,0.12)", borderRadius: "8px", color: "#fff", padding: "10px", cursor: "pointer", fontWeight: "bold"
              }}>Get Lock-in FX Rate Quote</button>

              {activeQuote && (
                <div style={{
                  background: "rgba(16, 185, 129, 0.05)",
                  border: "1px solid rgba(16, 185, 129, 0.2)",
                  borderRadius: "8px",
                  padding: "12px",
                  display: "flex",
                  flexDirection: "column",
                  gap: "6px",
                  marginTop: "8px"
                }}>
                  <div style={{ display: "flex", justifyContent: "space-between", fontWeight: "bold" }}>
                    <span>Conversion quote active:</span>
                    <span style={{ color: "#10b981" }}>{quoteTTL}s remaining</span>
                  </div>
                  <div style={{ display: "flex", justifyContent: "space-between" }}>
                    <span>Gross Rate:</span>
                    <span>{activeQuote.rate.toFixed(4)}</span>
                  </div>
                  <div style={{ display: "flex", justifyContent: "space-between", color: "#ef4444" }}>
                    <span>Spread Fee ({(activeQuote.feeRate * 100).toFixed(1)}%):</span>
                    <span>-{(activeQuote.sourceAmount * activeQuote.rate * activeQuote.feeRate).toFixed(4)} {activeQuote.to}</span>
                  </div>
                  <div style={{ display: "flex", justifyContent: "space-between", fontWeight: "bold", borderTop: "1px solid rgba(255,255,255,0.08)", paddingTop: "6px", marginTop: "2px" }}>
                    <span>Estimated Credit:</span>
                    <span style={{ color: "#10b981" }}>{activeQuote.estimatedTarget.toFixed(4)} {activeQuote.to}</span>
                  </div>
                  <button onClick={handleExecuteConvert} style={{
                    width: "100%", background: "#10b981", border: "none", borderRadius: "6px", color: "#0f111a", padding: "8px", fontWeight: "bold", cursor: "pointer", marginTop: "8px"
                  }}>Confirm &amp; Convert Funds</button>
                </div>
              )}

            </div>
          </div>

          {/* Terminal Console Logs */}
          <div style={{
            background: "rgba(0, 0, 0, 0.4)",
            border: "1px solid rgba(255, 255, 255, 0.08)",
            borderRadius: "12px",
            padding: "16px",
            height: "220px",
            display: "flex",
            flexDirection: "column"
          }}>
            <div style={{ display: "flex", justifyContent: "space-between", alignItems: "center", marginBottom: "10px" }}>
              <span style={{ fontSize: "0.75rem", fontWeight: "bold", color: "#94a3b8", textTransform: "uppercase" }}>🖳 FX Platform Daemon Logs</span>
              <button onClick={() => setLogs([])} style={{ background: "none", border: "none", color: "#64748b", fontSize: "0.7rem", cursor: "pointer" }}>Clear</button>
            </div>
            <div style={{
              flex: 1,
              overflowY: "auto",
              display: "flex",
              flexDirection: "column",
              gap: "6px",
              fontFamily: "monospace",
              fontSize: "0.75rem"
            }}>
              {logs.map((log, idx) => (
                <div key={idx} style={{
                  color: log.type === "success" ? "#4ade80" : log.type === "warn" ? "#fbbf24" : "#94a3b8"
                }}>
                  [{log.time}] {log.message}
                </div>
              ))}
            </div>
          </div>

        </div>

      </div>

    </div>
  );
}
