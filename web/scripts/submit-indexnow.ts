import fs from "node:fs";
import path from "node:path";
import sitemap from "../app/sitemap";

const HOST = "thedesignround.com";
const ORIGIN = `https://${HOST}`;
const ENDPOINT = "https://api.indexnow.org/indexnow";
const MAX_URLS_PER_BATCH = 10_000;

function findIndexNowKey(): string {
  const publicDir = path.join(__dirname, "..", "public");
  const candidates = fs
    .readdirSync(publicDir)
    .filter((file) => /^[0-9a-f]{32}\.txt$/.test(file));

  if (candidates.length === 0) {
    throw new Error(
      `No 32-char hex IndexNow key file found in ${publicDir}. Expected e.g. <32-hex>.txt.`
    );
  }
  if (candidates.length > 1) {
    throw new Error(
      `Multiple IndexNow key files found in ${publicDir}: ${candidates.join(", ")}. Keep only one.`
    );
  }

  const keyFile = candidates[0];
  const expectedKey = keyFile.replace(/\.txt$/, "");
  const contents = fs.readFileSync(path.join(publicDir, keyFile), "utf8").trim();

  if (contents !== expectedKey) {
    throw new Error(
      `Key file ${keyFile} contents do not match filename (expected "${expectedKey}").`
    );
  }

  return expectedKey;
}

function collectUrls(args: string[]): string[] {
  const rawTargets = args.filter((arg) => !arg.startsWith("--"));

  if (rawTargets.length === 0) {
    return Array.from(new Set(sitemap().map((entry) => entry.url)));
  }

  const normalized = rawTargets.map((target) => {
    if (target.startsWith("http://") || target.startsWith("https://")) {
      return target;
    }
    return `${ORIGIN}${target.startsWith("/") ? target : `/${target}`}`;
  });

  return Array.from(new Set(normalized));
}

async function main() {
  const args = process.argv.slice(2);
  const dryRun = args.includes("--dry-run");
  const key = findIndexNowKey();
  const keyLocation = `${ORIGIN}/${key}.txt`;
  const urls = collectUrls(args);

  if (urls.length === 0) {
    console.log("No URLs to submit.");
    return;
  }

  console.log(`IndexNow host:        ${HOST}`);
  console.log(`IndexNow keyLocation: ${keyLocation}`);
  console.log(`URLs to submit:       ${urls.length}`);

  if (dryRun) {
    console.log("\n[dry-run] Sample URLs:");
    urls.slice(0, 10).forEach((u) => console.log(`  - ${u}`));
    if (urls.length > 10) console.log(`  ... and ${urls.length - 10} more`);
    return;
  }

  for (let i = 0; i < urls.length; i += MAX_URLS_PER_BATCH) {
    const batch = urls.slice(i, i + MAX_URLS_PER_BATCH);
    const res = await fetch(ENDPOINT, {
      method: "POST",
      headers: { "Content-Type": "application/json; charset=utf-8" },
      body: JSON.stringify({
        host: HOST,
        key,
        keyLocation,
        urlList: batch,
      }),
    });

    const body = await res.text().catch(() => "");
    console.log(
      `Batch ${Math.floor(i / MAX_URLS_PER_BATCH) + 1}: HTTP ${res.status} ${res.statusText} (${batch.length} URLs)${body ? ` — ${body}` : ""}`
    );

    if (res.status !== 200 && res.status !== 202) {
      if (res.status === 403 || res.status === 422) {
        console.error(
          `Hint: Make sure ${keyLocation} is deployed and publicly reachable before running IndexNow.`
        );
      }
      process.exit(1);
    }
  }

  console.log("\nDone! IndexNow accepted the submission.");
}

main().catch((err) => {
  console.error("IndexNow submission failed:", err);
  process.exit(1);
});
