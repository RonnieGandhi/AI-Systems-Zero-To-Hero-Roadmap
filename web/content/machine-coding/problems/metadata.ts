// This file is auto-generated and enriched with popular companies.

export interface ProblemMeta {
  title: string;
  summary: string;
  category: string;
  difficulty: number;
  keyFocus: string;
  companies?: string[];
}

export const problemsMetadata: Record<string, ProblemMeta> = {
  "01-parking-lot": {
    "title": "Parking Lot",
    "summary": "Design a multi-floor parking lot that supports entry/exit gates, spot allocation by vehicle type, ticket generation, fee calculation, and pluggable payment processing.",
    "category": "Utility",
    "difficulty": 2,
    "keyFocus": "Inheritance, Enums, Strategy Pattern",
    "companies": ["Amazon", "Google", "Microsoft", "Uber", "Walmart"]
  },
  "02-snake-and-ladder": {
    "title": "Snake & Ladder",
    "summary": "Design a Snake & Ladder board game supporting multiple players, configurable snakes/ladders, and dice rolls with win detection.",
    "category": "Games",
    "difficulty": 2,
    "keyFocus": "Entity Modeling, Game Loop",
    "companies": ["Amazon", "Flipkart", "Microsoft", "Grab"]
  },
  "03-elevator-system": {
    "title": "Elevator System",
    "summary": "Design an elevator control system for a building with N floors and M elevators, handling concurrent floor requests and minimizing wait time.",
    "category": "Infrastructure",
    "difficulty": 3,
    "keyFocus": "Strategy (Dispatching), Enum State Machine",
    "companies": ["Google", "Amazon", "Microsoft", "Uber"]
  },
  "04-meeting-scheduler": {
    "title": "Meeting Scheduler",
    "summary": "Design a meeting scheduler that books rooms for time slots, prevents double-booking, finds available rooms, and handles concurrent reservation attempts.",
    "category": "Productivity",
    "difficulty": 3,
    "keyFocus": "Concurrency, Interval Trees",
    "companies": ["Microsoft", "Google", "Uber", "Goldman Sachs"]
  },
  "05-splitwise": {
    "title": "Splitwise",
    "summary": "Design an expense-splitting app where users can add shared expenses, track who owes whom, and settle debts with minimum cash-flow transactions.",
    "category": "Fintech",
    "difficulty": 4,
    "keyFocus": "Min-Cash Flow, Graph Modeling",
    "companies": ["Uber", "Microsoft", "Flipkart", "Grab"]
  },
  "06-movie-booking-bms": {
    "title": "Movie Booking (BookMyShow)",
    "summary": "Design a movie ticket booking system supporting concurrent seat reservations, preventing double-booking, and handling payment failure with rollback.",
    "category": "Commerce",
    "difficulty": 4,
    "keyFocus": "Concurrency, Transactional Locks",
    "companies": ["Amazon", "Flipkart", "Ticketmaster", "Paytm"]
  },
  "07-vending-machine": {
    "title": "Vending Machine",
    "summary": "Design a vending machine that accepts coins/notes, dispenses products, handles insufficient funds, gives change, and supports admin restocking.",
    "category": "Utility",
    "difficulty": 3,
    "keyFocus": "State Pattern (Idle/Dispense)",
    "companies": ["Google", "Amazon", "Microsoft"]
  },
  "08-api-rate-limiter": {
    "title": "API Rate Limiter",
    "summary": "Design a thread-safe API rate limiter supporting multiple algorithms (token bucket, sliding window) configurable per client, with fail-open and fail-closed modes.",
    "category": "Infrastructure",
    "difficulty": 3,
    "keyFocus": "Token Bucket, Sliding Window",
    "companies": ["Stripe", "Google", "Amazon", "Microsoft", "Lyft"]
  },
  "09-tic-tac-toe": {
    "title": "Tic-Tac-Toe",
    "summary": "Design an NxN Tic-Tac-Toe game supporting two or more players, win detection in O(1) per move, and extensible win check strategies.",
    "category": "Games",
    "difficulty": 2,
    "keyFocus": "Scalable NxN Board & Win Strategies",
    "companies": ["Google", "Microsoft", "Amazon", "Uber"]
  },
  "10-in-memory-kv-store": {
    "title": "In-Memory Key-Value Store",
    "summary": "Design an in-memory key-value store supporting GET, SET, DELETE, and ACID transactions with BEGIN, COMMIT, and ROLLBACK, using the Command pattern and a layered write buffer per transaction.",
    "category": "Infrastructure",
    "difficulty": 4,
    "keyFocus": "Nested Transactions & Command Logs",
    "companies": ["RedisLabs", "Google", "Amazon", "Microsoft"]
  },
  "11-pub-sub": {
    "title": "Pub-Sub System (Kafka-lite)",
    "summary": "Design an in-process pub-sub message broker supporting topics, multiple consumer groups, at-least-once delivery, and backpressure.",
    "category": "Infrastructure",
    "difficulty": 4,
    "keyFocus": "Pull-based Consumer Groups & Thread-safe Offset Streams",
    "companies": ["LinkedIn", "Confluent", "Uber", "Netflix"]
  },
  "12-library-management": {
    "title": "Library Management System",
    "summary": "Design a library management system supporting book search, member checkout/return, reservation queue, and overdue penalty calculations under multiple strategies.",
    "category": "Utility",
    "difficulty": 2,
    "keyFocus": "Search & Strategy Penalty Logic",
    "companies": ["Amazon", "Microsoft", "Google"]
  },
  "13-atm-machine": {
    "title": "ATM Machine",
    "summary": "Design an ATM system supporting authentication, balance inquiry, cash withdrawal, and deposit with concurrent account access safety.",
    "category": "Fintech",
    "difficulty": 3,
    "keyFocus": "Chain of Responsibility & State Pattern",
    "companies": ["Google", "Microsoft", "JPMorgan Chase"]
  },
  "14-chess-game": {
    "title": "Chess Game",
    "summary": "Design a two-player chess game with piece movement, move validation, check/checkmate detection, and move history for undo.",
    "category": "Games",
    "difficulty": 4,
    "keyFocus": "Validator Strategy & Command Move Reversal",
    "companies": ["Amazon", "Microsoft", "Riot Games"]
  },
  "15-logger-library": {
    "title": "Logger Library",
    "summary": "Design a flexible logging library supporting multiple log levels, multiple sinks (file, console, remote), asynchronous writing, and per-logger configuration.",
    "category": "Infrastructure",
    "difficulty": 3,
    "keyFocus": "Strategy Formatter & Asynchronous Composite Sinks",
    "companies": ["Google", "Amazon", "Splunk", "Microsoft"]
  },
  "16-hotel-booking": {
    "title": "Hotel Booking System",
    "summary": "Design a hotel booking system supporting room search by date range and type, reservation management, concurrent booking prevention, and cancellation with refund policy.",
    "category": "Commerce",
    "difficulty": 3,
    "keyFocus": "Strategy Refund & Fine-Grained Concurrent Booking",
    "companies": ["Booking.com", "Airbnb", "Expedia"]
  },
  "17-cricbuzz-scoreboard": {
    "title": "Cricbuzz Scoreboard",
    "summary": "Design a real-time cricket scoring system supporting live score updates, multiple subscriber dashboards, dynamic final score projections, and historical ball-by-ball commentary.",
    "category": "Real-time",
    "difficulty": 3,
    "keyFocus": "Observer Pattern, Strategy Pattern, Thread Safety",
    "companies": ["Yahoo", "Paytm", "Hotstar"]
  },
  "18-notification-service": {
    "title": "Notification Service",
    "summary": "Design a multi-channel notification service supporting push, SMS, and email delivery with priority routing strategies, rate limiting, message decorators, and delivery tracking.",
    "category": "Infrastructure",
    "difficulty": 3,
    "keyFocus": "Simple Factory, Adapter Pattern, Strategy Pattern, Decorator Pattern, Rate Limiting",
    "companies": ["Meta", "Amazon", "Apple", "Google"]
  },
  "19-digital-wallet": {
    "title": "Digital Wallet",
    "summary": "Design a highly robust digital wallet supporting top-up, withdraw, atomic peer-to-peer transfers with alphabetical lock-ordering, and full transaction histories using the Command Pattern to facilitate atomic rollback operations.",
    "category": "Fintech",
    "difficulty": 4,
    "keyFocus": "Command Pattern, Deadlock Prevention, Transaction Rollback, ACID",
    "companies": ["PayPal", "Block", "Stripe", "Coinbase"]
  },
  "20-file-system": {
    "title": "File System (Unix-like)",
    "summary": "Design an in-memory Unix-like file system using the Composite Pattern to manage directories and files uniformly, supported by fine-grained read-write locks for safe concurrent operations and recursive resolution.",
    "category": "Infrastructure",
    "difficulty": 3,
    "keyFocus": "Composite Pattern, Concurrent Read/Write Locks, Hierarchical Path Resolution",
    "companies": ["Microsoft", "Apple", "Google", "Dropbox"]
  },
  "21-task-planner": {
    "title": "Task Planner (Jira-lite)",
    "summary": "Design a dynamic task planning system supporting capacity-allocated sprints, task lifecycle flows under the State Design Pattern, and real-time status transitions with an Observer model.",
    "category": "Productivity",
    "difficulty": 3,
    "keyFocus": "State Pattern, Observer Pattern, Factory Method, Capacity Check",
    "companies": ["Atlassian", "Microsoft", "Slack"]
  },
  "22-food-delivery": {
    "title": "Food Delivery (Zomato-lite)",
    "summary": "Design a food delivery system supporting restaurant searches, order placement with dynamic Strategy-based driver matching, order tracking, and Observer-based state notification pipelines.",
    "category": "Marketplace",
    "difficulty": 4,
    "keyFocus": "Strategy Pattern, Observer Pattern, Thread-Safe Resource Acquisition, State Transition Guards",
    "companies": ["DoorDash", "Uber", "Swiggy", "Zomato"]
  },
  "23-cab-sharing": {
    "title": "Cab Sharing (Uber-lite)",
    "summary": "Design a ride-hailing platform supporting ride matching by proximity, Strategy-based dynamic/surge pricing, atomic state CAS modifications, and Observer-based trip status tracking.",
    "category": "Geo",
    "difficulty": 4,
    "keyFocus": "Strategy Pattern, Observer Pattern, Compare-And-Swap Concurrency, Geo Proximity",
    "companies": ["Uber", "Lyft", "Grab", "Ola"]
  },
  "24-inventory-management": {
    "title": "Inventory Management",
    "summary": "Design a highly concurrent inventory management system for e-commerce platforms featuring two-phase stock reservations with TTL expirations, and Observer-driven low-stock threshold alerts.",
    "category": "Commerce",
    "difficulty": 4,
    "keyFocus": "Soft Reservation Holds, TTL Cleanup, Observer Pattern, Thread-Safe Inventory Decrements",
    "companies": ["Amazon", "Walmart", "Shopify"]
  },
  "25-search-engine-trie": {
    "title": "Search Engine with Trie",
    "summary": "Design a concurrent search engine supporting trie-based autocomplete suggestions, inverted index keyword searches with multi-term OR queries, and dynamic Strategy-based document ranking using TF-IDF metric calculations.",
    "category": "Search",
    "difficulty": 4,
    "keyFocus": "Trie suggestions, Inverted Index, TF-IDF Strategy, Multi-Term OR Ranking",
    "companies": ["Google", "Microsoft", "Yahoo"]
  },
  "26-coffee-machine": {
    "title": "Coffee Machine",
    "summary": "Design a smart Coffee Machine implementing the Decorator Pattern for modular beverage add-ons, alongside the State Design Pattern to govern machine cycles and ingredient inventories.",
    "category": "Utility",
    "difficulty": 3,
    "keyFocus": "Decorator Pattern, State Pattern, Inventory Checks, Atomic Ingredient Consumption",
    "companies": ["Google", "Amazon", "Microsoft"]
  },
  "27-online-judge": {
    "title": "Online Judge (LeetCode-lite)",
    "summary": "Design an online judge platform featuring Strategy-based sandbox execution runners, asynchronous thread pools for code evaluation, and Observer-based leaderboard/user profile updates.",
    "category": "Education",
    "difficulty": 4,
    "keyFocus": "Sandbox Strategy, Observer Pattern, Thread-Safe Judge Pool, Leaderboard Aggregation",
    "companies": ["Google", "Microsoft", "HackerRank"]
  },
  "28-linkedin-social-graph": {
    "title": "LinkedIn (Social Graph)",
    "summary": "Design a highly optimized professional social graph network featuring Bidirectional BFS pathfinding for connection degrees, Strategy-based member recommendations, and Observer notifications.",
    "category": "Social",
    "difficulty": 4,
    "keyFocus": "Bidirectional BFS, Strategy Pattern, Observer Pattern, Graph Traversals, Concurrent Graph Nodes",
    "companies": ["LinkedIn", "Meta", "Twitter"]
  },
  "29-stock-brokerage": {
    "title": "Stock Brokerage System",
    "summary": "Design a concurrent Stock Brokerage System featuring a price-time priority matching engine, dynamic Command-based trading transactions, and Observer trade event notification pipelines.",
    "category": "Fintech",
    "difficulty": 4,
    "keyFocus": "Command Pattern, Order Matching Engine, Priority Queues, Observer Pattern, Thread-Safe Order Books",
    "companies": ["Robinhood", "Coinbase", "Goldman Sachs"]
  },
  "30-distributed-id-gen": {
    "title": "Distributed ID Generator",
    "summary": "Design a highly concurrent distributed ID generation service supporting multiple Strategy-based generation algorithms (Snowflake vs UUID) with mockable Clock Providers and resilient clock-skew backoffs.",
    "category": "Infrastructure",
    "difficulty": 3,
    "keyFocus": "Snowflake Strategy, Clock Providers, Resilient Clock-Skew Backoffs, Thread-Safe Bitwise Math",
    "companies": ["Twitter", "Meta", "Microsoft", "Amazon"]
  },
  "31-in-memory-cache-lru": {
    "title": "In-Memory Cache (LRU/LFU)",
    "summary": "Design a thread-safe in-memory cache with configurable eviction strategies (LRU, LFU), dynamic dynamic TTL expiration, and comprehensive telemetry metrics tracking.",
    "category": "Infrastructure",
    "difficulty": 3,
    "keyFocus": "Strategy Pattern, Generics, Concurrent Read-Write Locks, Eviction Mechanics",
    "companies": ["RedisLabs", "Amazon", "Twitter", "Google"]
  },
  "32-job-scheduler": {
    "title": "Job Scheduler",
    "summary": "Design a cron-style job scheduler supporting one-time & recurring tasks, priority queues, exponential back-off retries, dynamic cancellations, and observer-based execution telemetry.",
    "category": "Infrastructure",
    "difficulty": 4,
    "keyFocus": "Command & Observer Patterns, PriorityQueue, Exponential Backoff, Concurrent Locks",
    "companies": ["Google", "Airbnb", "Netflix", "Uber"]
  },
  "33-deck-of-cards-poker": {
    "title": "Deck of Cards / Poker",
    "summary": "Model a standard 52-card deck with Fisher-Yates shuffling, card dealing, and a rule-engine Poker hand evaluator that classifies hand tiers (Royal Flush down to High Card) and implements kicker-based tie breaking.",
    "category": "Games",
    "difficulty": 3,
    "keyFocus": "Rule Engine, Hand Evaluation, Sorting, Kickers Tie-breaking",
    "companies": ["Sony", "Microsoft", "Zynga"]
  },
  "34-car-rental-system": {
    "title": "Car Rental System",
    "summary": "Design a concurrent Car Rental System featuring location-based fleet management, Strategy-based dynamic pricing policies, atomic reservations, dynamic return billing with late/damage fee assessments, and Observer alert systems.",
    "category": "Marketplace",
    "difficulty": 3,
    "keyFocus": "Strategy Pattern, Guarded State Transitions, Concurrent Collections, Atomic Reference, Observer Notifications",
    "companies": ["Uber", "Lyft", "Hertz", "Turo"]
  },
  "35-smart-home-system": {
    "title": "Smart Home System",
    "summary": "Design a smart home controller utilizing the Command Pattern for executable remote commands, the Composite Pattern for scene macro configurations, thread-safe device states, and Observer-based state logs.",
    "category": "IoT",
    "difficulty": 3,
    "keyFocus": "Command & Composite Patterns, State Synchronization, Observer Registry, Bounded History Logs",
    "companies": ["Apple", "Google", "Amazon"]
  },
  "36-coupon-management": {
    "title": "Coupon Management System",
    "summary": "Design a coupon management system supporting creation of percentage/flat/BOGO coupons, applicability rules (min order, category, user segment), stacking policies, and real-time redemption with usage caps.",
    "category": "Commerce",
    "difficulty": 3,
    "keyFocus": "Rule Engine, Stacking Logic",
    "companies": ["Amazon", "Walmart", "Shopify"]
  },
  "37-discord-slack": {
    "title": "Discord / Slack (Messaging)",
    "summary": "Design a team messaging platform supporting workspaces, channels, direct messages, real-time message delivery, read receipts, and online presence.",
    "category": "Messaging",
    "difficulty": 4,
    "keyFocus": "Session Management, Pub-Sub",
    "companies": ["Discord", "Slack", "Meta", "Microsoft"]
  },
  "38-circuit-breaker": {
    "title": "Circuit Breaker",
    "summary": "Design a circuit breaker component that wraps remote service calls, tracks failure rates in a sliding window, transitions through CLOSED/OPEN/HALF_OPEN states, and auto-recovers.",
    "category": "Resilience",
    "difficulty": 3,
    "keyFocus": "State Transitions (Open/Closed)",
    "companies": ["Netflix", "AWS", "Google", "Microsoft"]
  },
  "39-in-memory-db-sql": {
    "title": "In-Memory SQL Database",
    "summary": "Design an in-memory relational database supporting CREATE TABLE, INSERT, SELECT (with WHERE, ORDER BY, LIMIT), DELETE, and basic transactions.",
    "category": "Infrastructure",
    "difficulty": 4,
    "keyFocus": "Row Storage, Filtering and Ordering, Transactions",
    "companies": ["Oracle", "Microsoft", "AWS"]
  },
  "40-expense-tracker": {
    "title": "Expense Tracker",
    "summary": "Design a personal expense tracker supporting transaction entry, category tagging, monthly budget limits, spending summaries, and trend visualization data.",
    "category": "Fintech",
    "difficulty": 2,
    "keyFocus": "Aggregation, Category Strategy",
    "companies": ["Robinhood", "Block", "Intuit"]
  },
  "41-ride-pooling-logic": {
    "title": "Ride Pooling Logic",
    "summary": "Design the core matching and routing logic for a ride-pooling system covering finding compatible rides, computing optimal multi-stop routes, and calculating per-rider fare splits.",
    "category": "Geo",
    "difficulty": 4,
    "keyFocus": "Route Overlap Algorithms",
    "companies": ["Uber", "Lyft", "Grab", "Ola"]
  },
  "42-ad-serving-engine": {
    "title": "Ad-Serving Engine",
    "summary": "Design a real-time ad serving engine supporting advertiser bid management, second-price auction for slot allocation, targeting filters (geo, device, audience), and impression/click tracking.",
    "category": "Ads",
    "difficulty": 4,
    "keyFocus": "Bid Selection, Auction Logic",
    "companies": ["Google", "TradeDesk", "Meta"]
  },
  "43-survey-monkey": {
    "title": "Survey Monkey (Survey System)",
    "summary": "Design a survey platform supporting dynamic form creation with diverse question types, conditional logic (skip-logic), response collection, and result aggregation.",
    "category": "Productivity",
    "difficulty": 3,
    "keyFocus": "Dynamic Form Modeling",
    "companies": ["Qualtrics", "Google", "Microsoft"]
  },
  "44-crypto-wallet": {
    "title": "Crypto Wallet",
    "summary": "Design a non-custodial crypto wallet supporting key-pair generation, transaction signing, UTXO-based balance calculation, multi-address management, and immutable transaction log.",
    "category": "Fintech",
    "difficulty": 4,
    "keyFocus": "Signing, Ledger Immutability",
    "companies": ["Coinbase", "Binance", "Ledger", "Kraken"]
  },
  "45-tinder-swipe-engine": {
    "title": "Tinder Swipe Engine",
    "summary": "Design the swipe and matching engine for a dating app covering user profile serving, swipe recording, mutual match detection, geo-based candidate filtering, and daily swipe cap enforcement.",
    "category": "Social",
    "difficulty": 3,
    "keyFocus": "Matching Logic, Geo-filter",
    "companies": ["Match Group", "Tinder", "Bumble"]
  },
  "46-podcast-player": {
    "title": "Podcast Player",
    "summary": "Design a podcast player supporting episode browsing, subscription management, playback with variable speed, download for offline, and listen history tracking.",
    "category": "Media",
    "difficulty": 3,
    "keyFocus": "State (Play/Pause), Playlists",
    "companies": ["Spotify", "Apple", "Google"]
  },
  "47-workflow-engine": {
    "title": "Workflow Engine",
    "summary": "Design a workflow execution engine that runs directed acyclic graphs (DAGs) of tasks, supports parallel branches, handles step failures with retry/compensation, and provides execution status visibility.",
    "category": "Infrastructure",
    "difficulty": 4,
    "keyFocus": "DAG Execution, Callback",
    "companies": ["Temporal", "Uber", "Netflix", "Stripe"]
  },
  "48-ab-testing-library": {
    "title": "A/B Testing Library",
    "summary": "Design an A/B testing library supporting experiment creation with multiple variants, deterministic user bucketing, traffic allocation, feature flag integration, and experiment result tracking.",
    "category": "Infrastructure",
    "difficulty": 3,
    "keyFocus": "Hashing, User Bucketing",
    "companies": ["Netflix", "Meta", "Optimizely", "Google"]
  },
  "49-fraud-detection-rules": {
    "title": "Fraud Detection Rules Engine",
    "summary": "Design a real-time fraud detection rules engine that evaluates incoming transactions against a configurable rule set, computes a risk score, and triggers actions (block, challenge, allow).",
    "category": "Security",
    "difficulty": 4,
    "keyFocus": "Predicate Logic, Thresholds",
    "companies": ["Stripe", "PayPal", "Coinbase", "Robinhood"]
  },
  "50-blockchain-basic": {
    "title": "Basic Blockchain",
    "summary": "Design a simplified blockchain data structure supporting block creation with transactions, proof-of-work mining, chain validation, and chain fork resolution.",
    "category": "Infrastructure",
    "difficulty": 3,
    "keyFocus": "Hashing, Chain Validation",
    "companies": ["Coinbase", "Binance", "Ripple"]
  },
  "51-package-manager": {
    "title": "Package Manager",
    "summary": "Design a package manager supporting package installation with dependency resolution, version constraint satisfaction, conflict detection, and lock file generation.",
    "category": "Infrastructure",
    "difficulty": 4,
    "keyFocus": "Dependency Graph Resolution",
    "companies": ["npm", "GitHub", "Microsoft", "Google"]
  },
  "52-news-feed-ranker": {
    "title": "News Feed Ranker",
    "summary": "Design a news feed ranking system that selects and scores posts from a user's social graph, applies engagement-based ranking signals, and produces a personalized, paginated feed.",
    "category": "Social",
    "difficulty": 3,
    "keyFocus": "Scoring Algorithms",
    "companies": ["Meta", "ByteDance", "Twitter", "LinkedIn"]
  },
  "53-airport-management": {
    "title": "Airport Management System",
    "summary": "Design an airport management system supporting flight scheduling, gate assignment, baggage belt allocation, and ground crew dispatch with conflict detection.",
    "category": "Infrastructure",
    "difficulty": 3,
    "keyFocus": "Resource Allocation (Gates)",
    "companies": ["Amadeus", "Sabre", "Boeing"]
  },
  "54-auction-system": {
    "title": "Auction System",
    "summary": "Design an auction platform handling high-frequency bidding for limited-time auctions, with reserve prices, proxy bidding, last-minute extension, and concurrent bid safety.",
    "category": "Commerce",
    "difficulty": 4,
    "keyFocus": "Observer, High-freq Bidding",
    "companies": ["eBay", "Alibaba", "Sotheby's"]
  },
  "55-unit-testing-framework": {
    "title": "Unit Testing Framework",
    "summary": "Design a lightweight unit testing framework (JUnit-lite) supporting test discovery via annotations, setup/teardown lifecycle, assertions, and a result reporter.",
    "category": "Infrastructure",
    "difficulty": 3,
    "keyFocus": "Reflection, Annotation Logic",
    "companies": ["JetBrains", "Microsoft", "Google"]
  },
  "56-excel-spreadsheet": {
    "title": "Excel / Spreadsheet Engine",
    "summary": "Design an in-memory spreadsheet engine supporting cell value/formula assignment, reference resolution (`A1` style), dependency-ordered recalculation, and circular reference detection.",
    "category": "Productivity",
    "difficulty": 4,
    "keyFocus": "Dependency Graph, Cell Eval",
    "companies": ["Microsoft", "Google", "Apple"]
  },
  "57-email-client": {
    "title": "Email Client",
    "summary": "Design an email client supporting send/receive, folder hierarchy, full-text search, threading, and filter rules for automated sorting.",
    "category": "Messaging",
    "difficulty": 3,
    "keyFocus": "Search, Folder Hierarchy",
    "companies": ["Google", "Microsoft", "Yahoo"]
  },
  "58-health-tracker": {
    "title": "Health Tracker",
    "summary": "Design a health and fitness tracker storing vitals (heart rate, steps, sleep, blood pressure), aggregating daily/weekly stats, and alerting on threshold breaches.",
    "category": "Management",
    "difficulty": 2,
    "keyFocus": "Time-series Data Aggregation",
    "companies": ["Apple", "Fitbit", "Google"]
  },
  "59-food-recipe-app": {
    "title": "Food Recipe App",
    "summary": "Design a recipe management app supporting recipe creation with structured ingredients, unit conversion, dietary filter search, and serving-size scaling.",
    "category": "Lifestyle",
    "difficulty": 2,
    "keyFocus": "Unit Conversion, Filtering",
    "companies": ["Yummly", "Tasty", "Pinterest"]
  },
  "60-property-rental-airbnb": {
    "title": "Property Rental (Airbnb)",
    "summary": "Design a property rental platform supporting listing management, availability calendar, search by location/dates/guests, booking with payment hold, and host/guest review exchange.",
    "category": "Marketplace",
    "difficulty": 3,
    "keyFocus": "Search, Booking Consistency",
    "companies": ["Airbnb", "Booking.com", "Expedia"]
  },
  "61-ecommerce-cart": {
    "title": "E-commerce Cart & Checkout",
    "summary": "Design a shopping cart and checkout system supporting item management, promo code application, tax calculation by jurisdiction, shipping cost estimation, and order placement.",
    "category": "Commerce",
    "difficulty": 3,
    "keyFocus": "Promotion Engine, Tax Logic",
    "companies": ["Amazon", "Walmart", "Shopify", "eBay"]
  },
  "62-railway-booking": {
    "title": "Railway Booking System",
    "summary": "Design a railway booking system supporting seat allocation with quota categories (general, ladies, tatkal, foreign tourist), waitlist management, PNR generation, and cancellation with fare refund rules.",
    "category": "Commerce",
    "difficulty": 4,
    "keyFocus": "Quota Logic, Waitlisting",
    "companies": ["Amtrak", "IRCTC", "Trainline"]
  },
  "63-distributed-lock": {
    "title": "Distributed Lock Manager",
    "summary": "Design an LLD model of a distributed lock manager supporting lease-based locking, lock renewal, fencing tokens to prevent stale-lock actions, and deadlock detection.",
    "category": "Infrastructure",
    "difficulty": 4,
    "keyFocus": "Lease Management, Fencing",
    "companies": ["Uber", "Google", "Amazon", "HashiCorp"]
  },
  "64-pastebin-lld": {
    "title": "Pastebin (LLD)",
    "summary": "Design the low-level data model and service logic for a Pastebin-like service supporting paste creation with optional TTL, Base62 short URL generation, and expiry cleanup.",
    "category": "Web Services",
    "difficulty": 2,
    "keyFocus": "TTL, Base62 Encoding",
    "companies": ["Google", "Dropbox", "Amazon"]
  },
  "65-image-gallery": {
    "title": "Image Gallery",
    "summary": "Design an image gallery app supporting album creation, image upload with metadata, hierarchical folder organization, tag-based search, and shared album access.",
    "category": "Media",
    "difficulty": 2,
    "keyFocus": "Metadata, Folder Structure",
    "companies": ["Pinterest", "Snap", "Instagram"]
  },
  "66-music-playlist": {
    "title": "Music Playlist Manager",
    "summary": "Design a music playlist data structure supporting O(1) add, remove, move, and next/prev navigation using a doubly linked list, with shuffle mode and repeat variants.",
    "category": "Media",
    "difficulty": 2,
    "keyFocus": "Doubly Linked List Logic",
    "companies": ["Spotify", "Apple", "Amazon"]
  },
  "67-thumbnail-service": {
    "title": "Thumbnail Service",
    "summary": "Design a thumbnail generation service that accepts image upload events, generates multiple resolution variants asynchronously, stores results, and notifies callers on completion.",
    "category": "Media",
    "difficulty": 3,
    "keyFocus": "Async Job Processing",
    "companies": ["Pinterest", "Netflix", "Dropbox"]
  },
  "68-ephemeral-stories": {
    "title": "Ephemeral Stories",
    "summary": "Design an ephemeral stories feature (Instagram/Snapchat style) where media posts expire after 24 hours, are visible to followers, support view tracking, and are archived for the creator.",
    "category": "Social",
    "difficulty": 3,
    "keyFocus": "Soft Delete, Expiry Logic",
    "companies": ["Meta", "Snap", "WhatsApp"]
  },
  "69-user-presence": {
    "title": "User Presence System",
    "summary": "Design a user presence system tracking online/away/offline status via heartbeats, broadcasting status changes to relevant subscribers, and handling network partitions gracefully.",
    "category": "Messaging",
    "difficulty": 3,
    "keyFocus": "Heartbeat, Map State",
    "companies": ["Slack", "WhatsApp", "Microsoft"]
  },
  "70-follower-system": {
    "title": "Follower / Following System",
    "summary": "Design a follower/following system supporting asymmetric relationships (follow without approval), mutual follow detection, follower/following counts, and efficient feed candidate lookup.",
    "category": "Social",
    "difficulty": 2,
    "keyFocus": "Asymmetric Relation Modeling",
    "companies": ["Meta", "Twitter", "LinkedIn", "Pinterest"]
  },
  "71-mentions-tagging": {
    "title": "Mentions & Tagging System",
    "summary": "Design a mentions and tagging system for a social platform that parses @user and #hashtag tokens from post content, resolves usernames to IDs, stores tag associations, and sends mention notifications.",
    "category": "Social",
    "difficulty": 2,
    "keyFocus": "String Parsing, Notifications",
    "companies": ["Meta", "Twitter", "Slack", "LinkedIn"]
  },
  "72-live-reactions": {
    "title": "Live Reactions System",
    "summary": "Design a live reactions system for streaming events (concerts, sports) handling millions of concurrent emoji reactions per second, aggregating counts in real time, and broadcasting aggregated stats to all viewers.",
    "category": "Real-time",
    "difficulty": 4,
    "keyFocus": "Aggregator, High Write Load",
    "companies": ["Meta", "ByteDance", "Twitter", "LinkedIn"]
  },
  "73-live-comments": {
    "title": "Live Comments System",
    "summary": "Design a live comment system for streaming events that handles high-volume comment ingestion, orders comments by timestamp, applies moderation filtering, and delivers paginated comment streams to viewers.",
    "category": "Real-time",
    "difficulty": 3,
    "keyFocus": "Buffer Management, Ordering",
    "companies": ["Meta", "YouTube", "Twitch", "ByteDance"]
  },
  "74-like-count-sharded": {
    "title": "Like Count System (Sharded)",
    "summary": "Design a like/reaction count system for high-profile posts that handles extreme write throughput via sharded counters, eventual consistency, and periodic rollup.",
    "category": "Infrastructure",
    "difficulty": 3,
    "keyFocus": "Atomic Longs, Sharding",
    "companies": ["Twitter", "Meta", "ByteDance"]
  },
  "75-metrics-aggregator": {
    "title": "Metrics Aggregator",
    "summary": "Design a metrics aggregation system collecting raw metric samples, computing rollups at multiple resolutions (1m/5m/1h), and serving percentile queries (p50/p95/p99).",
    "category": "DevOps",
    "difficulty": 3,
    "keyFocus": "Rollup Logic, Percentiles",
    "companies": ["Datadog", "Splunk", "Dynatrace"]
  },
  "76-realtime-dashboard": {
    "title": "Real-time Dashboard",
    "summary": "Design a real-time metrics dashboard that streams live data to browser clients over WebSocket, materializes frequently-queried aggregates, and handles connection lifecycle.",
    "category": "DevOps",
    "difficulty": 3,
    "keyFocus": "WebSocket Push, Materialized View",
    "companies": ["Datadog", "Grafana", "AWS"]
  },
  "77-oncall-pager": {
    "title": "On-Call Pager / Escalation System",
    "summary": "Design an on-call escalation system that manages alert routing, escalation policies with timeouts, acknowledgment tracking, and rotation schedules.",
    "category": "DevOps",
    "difficulty": 3,
    "keyFocus": "Escalation State Machine",
    "companies": ["PagerDuty", "Atlassian", "Google"]
  },
  "78-geofencing-lib": {
    "title": "Geofencing Library",
    "summary": "Design a geofencing library supporting polygon zone creation, point-in-polygon containment tests, entry/exit event generation, and efficient spatial indexing for large numbers of zones.",
    "category": "Geo",
    "difficulty": 3,
    "keyFocus": "Point-in-Polygon Tests",
    "companies": ["Uber", "Lyft", "DoorDash"]
  },
  "79-foursquare-checkin": {
    "title": "Foursquare Check-In System",
    "summary": "Design a location check-in system supporting venue discovery, check-in recording, tip/review creation, badge awards, and mayor (most-recent-check-in leader) tracking.",
    "category": "Geo",
    "difficulty": 2,
    "keyFocus": "Venue Search, Badges",
    "companies": ["Airbnb", "Foursquare", "Google"]
  },
  "80-eta-calculator": {
    "title": "ETA Calculator",
    "summary": "Design an ETA calculation service that computes estimated travel time using a road graph with live traffic weights, supports re-computation on route deviation, and handles multiple transport modes.",
    "category": "Geo",
    "difficulty": 4,
    "keyFocus": "Dijkstra with Live Weights",
    "companies": ["Uber", "Lyft", "Google"]
  },
  "81-bike-sharing": {
    "title": "Bike Sharing System",
    "summary": "Design a bike-sharing platform supporting dock/dockless bikes, QR/PIN-based unlock, trip lifecycle management, geofenced parking zones, and per-minute billing.",
    "category": "Marketplace",
    "difficulty": 3,
    "keyFocus": "IoT Lock, Trip Lifecycle",
    "companies": ["Lime", "Bird", "Lyft"]
  },
  "82-tinder-advanced": {
    "title": "Tinder Advanced (Elo/Glicko)",
    "summary": "Design the advanced ranking and score update system for a dating app, computing attractiveness scores using Elo or Glicko, personalizing candidate ordering, and managing score decay for inactive users.",
    "category": "Social",
    "difficulty": 4,
    "keyFocus": "Elo/Glicko Scoring",
    "companies": ["Match Group", "Tinder", "Bumble"]
  },
  "83-quora-lld": {
    "title": "Quora (LLD)",
    "summary": "Design Quora's core Q&A features covering question creation, answer submission, topic taxonomy, expertise scoring, and a personalized question feed.",
    "category": "Search",
    "difficulty": 3,
    "keyFocus": "Topic Graph, Expertise Score",
    "companies": ["Quora", "Pinterest", "Google"]
  },
  "84-video-rec-engine": {
    "title": "Video Recommendation Engine (LLD)",
    "summary": "Design the LLD of a video recommendation engine covering feature extraction, candidate generation, two-stage ranking (retrieval then ranking), and real-time feedback incorporation.",
    "category": "ML",
    "difficulty": 4,
    "keyFocus": "Feature Serving, Ranking",
    "companies": ["Netflix", "YouTube", "ByteDance"]
  },
  "85-shopping-cart-merge": {
    "title": "Shopping Cart (Guest Merge)",
    "summary": "Design a shopping cart supporting both guest (session-based) and authenticated (account-based) modes, with cart merge on login and conflict resolution when items exist in both carts.",
    "category": "Commerce",
    "difficulty": 2,
    "keyFocus": "Guest vs Logged-in Merge",
    "companies": ["Amazon", "Walmart", "Shopify"]
  },
  "86-inventory-advanced": {
    "title": "Inventory Management (Advanced)",
    "summary": "Design an advanced inventory system supporting distributed stock across multiple warehouses, overbooking with configurable buffer, global vs local allocation, and real-time low-stock alerts.",
    "category": "Commerce",
    "difficulty": 4,
    "keyFocus": "Overbooking, Global State",
    "companies": ["Amazon", "Walmart", "Shopify", "Target"]
  },
  "87-order-manager": {
    "title": "Order Manager",
    "summary": "Design an order management system tracking orders through their lifecycle with state transitions, compensation on failure, and event emission for downstream services.",
    "category": "Commerce",
    "difficulty": 2,
    "keyFocus": "State Machine, Event-driven",
    "companies": ["Amazon", "Walmart", "Shopify", "Target"]
  },
  "88-review-system": {
    "title": "Review & Rating System",
    "summary": "Design a product review system supporting rating submission, verified-purchase tagging, spam filtering, weighted average computation, and helpful vote ranking.",
    "category": "Commerce",
    "difficulty": 2,
    "keyFocus": "Weighted Average, Spam Filter",
    "companies": ["Yelp", "Amazon", "Google", "TripAdvisor"]
  },
  "89-price-compare": {
    "title": "Price Comparison Engine",
    "summary": "Design a price comparison engine that ingests product prices from multiple retailers, normalizes product entities across sources, detects the same product, and serves the best-price query.",
    "category": "Commerce",
    "difficulty": 2,
    "keyFocus": "Normalization, Entity Matching",
    "companies": ["Google", "Amazon", "PayPal"]
  },
  "90-discount-engine": {
    "title": "Discount Engine",
    "summary": "Design a discount engine that applies multiple promotion types (percentage off, flat off, free shipping, BOGO) to an order, enforces stacking rules, and atomically tracks usage limits.",
    "category": "Commerce",
    "difficulty": 3,
    "keyFocus": "Stacking Policy, Atomic Usage",
    "companies": ["Amazon", "Walmart", "PayPal"]
  },
  "91-surge-pricing": {
    "title": "Surge Pricing Engine",
    "summary": "Design a surge pricing engine for a ride-hailing or delivery platform that computes real-time price multipliers per geo-zone based on supply/demand ratio, with caps and gradual ramp-down.",
    "category": "Commerce",
    "difficulty": 4,
    "keyFocus": "Dynamic Multiplier, Zone-based",
    "companies": ["Uber", "Lyft", "Bolt"]
  },
  "92-digital-wallet-advanced": {
    "title": "Digital Wallet (Advanced)",
    "summary": "Design a digital wallet with serialized, strongly consistent balance updates, optimistic concurrency control, double-entry ledger, and real-time fraud hold.",
    "category": "Fintech",
    "difficulty": 4,
    "keyFocus": "Serialized Balance Updates",
    "companies": ["PayPal", "Block", "Stripe"]
  },
  "93-multi-currency": {
    "title": "Multi-Currency Wallet",
    "summary": "Design a multi-currency wallet supporting holdings in multiple currencies, FX conversion at current rates, cross-currency transfers, and precise decimal handling.",
    "category": "Fintech",
    "difficulty": 3,
    "keyFocus": "FX Rate Service, Rounding",
    "companies": ["Stripe", "PayPal", "Wise", "Airbnb"]
  },
  "94-email-search": {
    "title": "Email Search Engine",
    "summary": "Design full-text email search supporting keyword queries, sender/date filters, thread grouping, attachment filtering, and ranked results.",
    "category": "Messaging",
    "difficulty": 4,
    "keyFocus": "Inverted Index, Threading, Builder Pattern",
    "companies": ["Google", "Microsoft", "Yahoo"]
  },
  "95-crypto-exchange": {
    "title": "Crypto Exchange",
    "summary": "Design a cryptocurrency exchange supporting order book trading, hot/cold wallet architecture, block confirmation tracking, and withdrawal security controls.",
    "category": "Fintech",
    "difficulty": 4,
    "keyFocus": "Hot/Cold Wallet, Block Confirmation",
    "companies": ["Coinbase", "Binance", "Robinhood"]
  },
  "96-leaderboard-games": {
    "title": "Game Leaderboard (Skip List)",
    "summary": "Design a game leaderboard with O(log n) score updates, efficient top-K queries, nearby-rank window queries, and tie-breaking by timestamp.",
    "category": "Games",
    "difficulty": 3,
    "keyFocus": "Skip List Ordered Index, Rank Queries",
    "companies": ["Riot Games", "Epic Games", "Roblox"]
  },
  "97-shared-calendar": {
    "title": "Shared Calendar",
    "summary": "Design a shared team calendar with event creation, recurring event support (daily/weekly/monthly/custom RRULE), conflict detection across participants, and timezone-aware display.",
    "category": "Productivity",
    "difficulty": 3,
    "keyFocus": "Recurring Event Expansion",
    "companies": ["Google", "Microsoft", "Apple"]
  },
  "98-backup-manager": {
    "title": "Backup Manager",
    "summary": "Design a backup management system supporting full and incremental backups, configurable retention policies, restore operations, and RPO/RTO tracking.",
    "category": "Infrastructure",
    "difficulty": 2,
    "keyFocus": "Incrementals, RPO/RTO Logic",
    "companies": ["AWS", "Google", "Microsoft", "Dropbox"]
  },
  "99-feature-store": {
    "title": "Feature Store (ML)",
    "summary": "Design an ML feature store supporting online (low-latency) and offline (bulk) feature serving, point-in-time correct historical feature retrieval, and feature pipeline registration.",
    "category": "ML",
    "difficulty": 4,
    "keyFocus": "Point-in-time Correctness",
    "companies": ["Uber", "Feast", "Tecton", "Airbnb", "Google"]
  },
  "100-search-ranking": {
    "title": "Search Ranking (Learning to Rank)",
    "summary": "Design the LLD of a learning-to-rank search system covering feature extraction per query document pair, model scoring, NDCG evaluation, and an online and offline ranking pipeline.",
    "category": "Search",
    "difficulty": 4,
    "keyFocus": "NDCG, Feature Engineering",
    "companies": ["Google", "Microsoft", "Amazon", "Netflix"]
  },
  "101-log-search-elk": {
    "title": "Log Search (ELK-style)",
    "summary": "Design an ELK-style log ingestion and search system with time-based index rotation, hot-warm-cold tier management, full-text log search, and aggregation queries.",
    "category": "DevOps",
    "difficulty": 4,
    "keyFocus": "Index Rotation, Hot-Warm",
    "companies": ["Splunk", "Elastic", "Datadog"]
  },
  "102-auth-oauth-sso": {
    "title": "Auth Service (OAuth / SSO)",
    "summary": "Design an authentication and authorization service supporting OAuth 2.0 flows, SSO with SAML/OIDC, JWT token issuance with rotation, and RBAC/ABAC policy enforcement.",
    "category": "Security",
    "difficulty": 4,
    "keyFocus": "Token Rotation, RBAC/ABAC",
    "companies": ["Okta", "Microsoft", "Auth0", "Google"]
  },
  "103-banking-ledger": {
    "title": "Banking Ledger",
    "summary": "Design a core banking ledger using double-entry bookkeeping where every financial event creates one journal entry with a debit side and a credit side, maintaining immutability, auditability, and balance invariants.",
    "category": "Fintech",
    "difficulty": 4,
    "keyFocus": "Double-entry, Immutability",
    "companies": ["Stripe", "Block", "Revolut", "JPMorgan Chase"]
  },
  "104-git-version-control": {
    "title": "Git Version Control",
    "summary": "Design an in-memory version control system simulating Git. Implement Objects (Blob, Tree, Commit), hashing, branches, index (staging area), and commit history.",
    "category": "Infrastructure",
    "difficulty": 4,
    "keyFocus": "Facade Pattern, Hashing, Directed Acyclic Graph (DAG)",
    "companies": ["GitHub", "GitLab", "Atlassian", "Microsoft"]
  },
  "105-text-editor-undo-redo": {
      "title": "Text Editor with Undo and Redo",
      "summary": "Design the editing core of a text editor where every change is a Command object with execute and undo, a bounded two-stack history coalesces fast typing into one step, a Memento restores the caret, and observers refresh the view.",
      "category": "Productivity",
      "difficulty": 3,
      "keyFocus": "Command, Memento, Undo Stack",
      "companies": [
          "Microsoft",
          "Google",
          "Atlassian",
          "Notion"
      ]
  },
  "106-traffic-signal-controller": {
      "title": "Traffic Signal Controller",
      "summary": "Design a four-way intersection controller with a state-pattern phase machine, mandatory all-red clearance, pedestrian and emergency-vehicle requests, a fail-safe flashing red mode, and one lock guarding every transition.",
      "category": "Infrastructure",
      "difficulty": 3,
      "keyFocus": "State Pattern, Timers, Safety Invariants",
      "companies": [
          "Google",
          "Uber",
          "Bosch",
          "Tesla"
      ]
  },
  "107-connect-four": {
      "title": "Connect Four",
      "summary": "Design a configurable Connect Four game with gravity drops, strict turn order, clear rejection of invalid moves, and a win check that only walks the four lines through the last disc.",
      "category": "Games",
      "difficulty": 2,
      "keyFocus": "Board Modeling, Win Detection, Turn Order",
      "companies": [
          "Amazon",
          "Microsoft",
          "Atlassian"
      ]
  },
  "108-hit-counter": {
      "title": "Hit Counter",
      "summary": "Design a hit counter that reports how many hits arrived in the last W seconds, comparing an exact timestamp queue with a fixed-memory ring of per-second buckets, with an injectable clock and a thread-safe lazy bucket reset.",
      "category": "Infrastructure",
      "difficulty": 3,
      "keyFocus": "Sliding Window, Bucketing, Thread Safety",
      "companies": [
          "Google",
          "Amazon",
          "Microsoft",
          "Dropbox"
      ]
  },
  "109-helpdesk-ticketing": {
      "title": "Helpdesk Ticketing System",
      "summary": "Design a helpdesk where tickets move through an explicit state machine, agents with skills and capacity receive work through pluggable assignment strategies, and per-priority SLA deadlines are tracked on an injected clock with automatic escalation.",
      "category": "Productivity",
      "difficulty": 3,
      "keyFocus": "State Machine, Assignment Strategy, SLA Escalation",
      "companies": [
          "Zendesk",
          "Freshworks",
          "Atlassian",
          "Salesforce"
      ]
  },
  "110-restaurant-reservation": {
      "title": "Restaurant Reservation System",
      "summary": "Design a restaurant reservation system that books tables for a party over a dining interval, never double books a table, picks the best fitting table, combines adjacent tables for large parties, and promotes a waitlist when a booking is cancelled or a guest does not show up.",
      "category": "Marketplace",
      "difficulty": 3,
      "keyFocus": "Interval Booking, Table Allocation, Waitlist",
      "companies": [
          "OpenTable",
          "DoorDash",
          "Uber",
          "Zomato"
      ]
  }
};
