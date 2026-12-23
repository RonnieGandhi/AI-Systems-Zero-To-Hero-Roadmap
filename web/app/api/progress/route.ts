import { NextResponse } from "next/server";
import { cookies } from "next/headers";
import { revalidatePath } from "next/cache";
import { createClient } from "@supabase/supabase-js";
import { createHmac, timingSafeEqual } from "crypto";
import { computeUserStatsFromProgress } from "@/lib/progress-utils";

function verifySession(raw: string | undefined): string | null {
  if (!raw) return null;
  const idx = raw.lastIndexOf(".");
  if (idx === -1) return null;
  const userId = raw.slice(0, idx);
  const sig = raw.slice(idx + 1);
  const secret = process.env.SESSION_SECRET;
  if (!secret) {
    console.error("SESSION_SECRET environment variable is missing.");
    return null;
  }
  const expected = createHmac("sha256", secret)
    .update(userId)
    .digest("hex");
  const a = Buffer.from(sig);
  const b = Buffer.from(expected);
  if (a.length !== b.length || !timingSafeEqual(a, b)) return null;
  return userId;
}
const supabaseUrl = process.env.SUPABASE_URL;
const supabaseKey = process.env.SUPABASE_SERVICE_ROLE_KEY || process.env.SUPABASE_ANON_KEY;

// Create Supabase client
const supabase = supabaseUrl && supabaseKey ? createClient(supabaseUrl, supabaseKey) : null;

// Helper to authenticate request using secure tdr_session cookie
async function getAuthUser() {
  try {
    const cookieStore = await cookies();
    const rawSession = cookieStore.get("tdr_session")?.value;
    return verifySession(rawSession);
  } catch {
    return null;
  }
}

// GET: Retrieve authenticated user's cloud progress
export async function GET() {
  try {
    const userId = await getAuthUser();
    if (!userId) {
      return NextResponse.json({ success: false, message: "Unauthorized" }, { status: 401 });
    }

    if (!supabase) {
      return NextResponse.json({ success: true, progress: {}, message: "Supabase not configured" });
    }

    const { data, error } = await supabase
      .from("users")
      .select("progress")
      .eq("id", userId)
      .single();

    if (error) {
      console.error("❌ Failed to fetch user progress from Supabase:", error.message);
      return NextResponse.json({ success: false, message: "Failed to retrieve progress." }, { status: 500 });
    }

    return NextResponse.json({
      success: true,
      progress: data?.progress || {},
    });
  } catch (err: unknown) {
    console.error("API error inside GET /api/progress:", err);
    return NextResponse.json(
      { success: false, message: "Server error during progress retrieval." },
      { status: 500 }
    );
  }
}

// POST: Save/Sync authenticated user's merged progress map
export async function POST(request: Request) {
  try {
    const userId = await getAuthUser();
    if (!userId) {
      return NextResponse.json({ success: false, message: "Unauthorized" }, { status: 401 });
    }

    if (!supabase) {
      return NextResponse.json({ success: true, message: "Supabase not configured (mock mode)" });
    }

    const { progress } = await request.json();

    if (!progress || typeof progress !== "object" || Array.isArray(progress)) {
      return NextResponse.json({ success: false, message: "Invalid progress map payload" }, { status: 400 });
    }
    if (JSON.stringify(progress).length > 256 * 1024) {
      return NextResponse.json({ success: false, message: "Progress payload too large" }, { status: 413 });
    }

    const { data: existingData, error: fetchError } = await supabase
      .from("users")
      .select("progress, username")
      .eq("id", userId)
      .single();

    if (fetchError) {
      console.error("❌ Failed to fetch existing user progress in Supabase:", fetchError.message);
      return NextResponse.json({ success: false, message: "Failed to sync progress." }, { status: 500 });
    }

    const existingProgress = existingData?.progress || {};
    const prevStats = computeUserStatsFromProgress(existingProgress);
    const mergedProgress = { ...existingProgress, ...progress };
    if (JSON.stringify(mergedProgress).length > 512 * 1024) {
      return NextResponse.json({ success: false, message: "Stored progress limit exceeded" }, { status: 413 });
    }
    const userStats = computeUserStatsFromProgress(mergedProgress);

    const { error } = await supabase
      .from("users")
      .update({ 
        progress: mergedProgress,
        xp_score: userStats.totalXp,
        weekly_xp_score: userStats.weeklyXp
      })
      .eq("id", userId);

    if (error) {
      console.error("❌ Failed to update user progress in Supabase:", error.message);
      return NextResponse.json({ success: false, message: "Failed to sync progress." }, { status: 500 });
    }

    // Only revalidate the static profile when solved counts actually change (skip timer-only syncs).
    if (
      existingData?.username &&
      (prevStats.totalSolved !== userStats.totalSolved ||
        prevStats.sysDesignSolved !== userStats.sysDesignSolved ||
        prevStats.mcSolved !== userStats.mcSolved)
    ) {
      revalidatePath(`/profile/${existingData.username}`);
    }

    return NextResponse.json({
      success: true,
      message: "Progress synced successfully",
    });
  } catch (err: unknown) {
    console.error("API error inside POST /api/progress:", err);
    return NextResponse.json(
      { success: false, message: "Server error during progress sync." },
      { status: 500 }
    );
  }
}
