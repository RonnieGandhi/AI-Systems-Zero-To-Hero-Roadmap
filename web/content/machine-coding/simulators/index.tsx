"use client";

import dynamic from "next/dynamic";

// next/dynamic inside a client module so each page downloads only its own simulator.
const simulators = {
  "100-search-ranking": dynamic(() => import("./100-search-ranking")),
  "101-log-search-elk": dynamic(() => import("./101-log-search-elk")),
  "102-auth-oauth-sso": dynamic(() => import("./102-auth-oauth-sso")),
  "103-banking-ledger": dynamic(() => import("./103-banking-ledger")),
  "104-git-version-control": dynamic(() => import("./104-git-version-control")),
  "51-package-manager": dynamic(() => import("./51-package-manager")),
  "83-quora-lld": dynamic(() => import("./83-quora-lld")),
  "84-video-rec-engine": dynamic(() => import("./84-video-rec-engine")),
  "85-shopping-cart-merge": dynamic(() => import("./85-shopping-cart-merge")),
  "86-inventory-advanced": dynamic(() => import("./86-inventory-advanced")),
  "87-order-manager": dynamic(() => import("./87-order-manager")),
  "88-review-system": dynamic(() => import("./88-review-system")),
  "89-price-compare": dynamic(() => import("./89-price-compare")),
  "90-discount-engine": dynamic(() => import("./90-discount-engine")),
  "91-surge-pricing": dynamic(() => import("./91-surge-pricing")),
  "92-digital-wallet-advanced": dynamic(() => import("./92-digital-wallet-advanced")),
  "93-multi-currency": dynamic(() => import("./93-multi-currency")),
  "94-email-search": dynamic(() => import("./94-email-search")),
  "95-crypto-exchange": dynamic(() => import("./95-crypto-exchange")),
  "96-leaderboard-games": dynamic(() => import("./96-leaderboard-games")),
  "97-shared-calendar": dynamic(() => import("./97-shared-calendar")),
  "98-backup-manager": dynamic(() => import("./98-backup-manager")),
  "99-feature-store": dynamic(() => import("./99-feature-store")),
};

export function LazySimulator({ slug }: { slug: keyof typeof simulators }) {
  const Simulator = simulators[slug];
  return <Simulator />;
}
