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
  if (!secret) return null;
  const expected = createHmac("sha256", secret).update(userId).digest("hex");
  const a = Buffer.from(sig);
  const b = Buffer.from(expected);
  if (a.length !== b.length || !timingSafeEqual(a, b)) return null;
  return userId;
}

const supabaseUrl = process.env.SUPABASE_URL;
const supabaseKey = process.env.SUPABASE_SERVICE_ROLE_KEY || process.env.SUPABASE_ANON_KEY;
const supabase = supabaseUrl && supabaseKey ? createClient(supabaseUrl, supabaseKey) : null;

async function getAuthUser() {
  try {
    const cookieStore = await cookies();
    const rawSession = cookieStore.get("tdr_session")?.value;
    return verifySession(rawSession);
  } catch {
    return null;
  }
}

export async function PUT(request: Request) {
  try {
    const userId = await getAuthUser();
    if (!userId) {
      return NextResponse.json({ success: false, message: "Unauthorized" }, { status: 401 });
    }

    if (!supabase) {
      return NextResponse.json({ success: false, message: "Supabase not configured" }, { status: 500 });
    }

    const { username } = await request.json();

    if (!username || typeof username !== "string") {
      return NextResponse.json({ success: false, message: "Username is required" }, { status: 400 });
    }

    const validUsernameRegex = /^[a-zA-Z0-9_]{3,20}$/;
    if (!validUsernameRegex.test(username)) {
      return NextResponse.json(
        {
          success: false,
          message: "Username must be 3-20 characters long and can only contain letters, numbers, and underscores.",
        },
        { status: 400 }
      );
    }

    const lowerUsername = username.toLowerCase();

    const { data: existing, error: fetchError } = await supabase
      .from("users")
      .select("id")
      .eq("username", lowerUsername)
      .single();

    if (existing && existing.id !== userId) {
      return NextResponse.json({ success: false, message: "Username is already taken." }, { status: 409 });
    }

    if (fetchError && fetchError.code !== "PGRST116") {
      console.error("Supabase error checking username:", fetchError.message);
      return NextResponse.json({ success: false, message: "Database error" }, { status: 500 });
    }

    const { data: currentUserRow } = await supabase
      .from("users")
      .select("username")
      .eq("id", userId)
      .single();

    const { error: updateError } = await supabase
      .from("users")
      .update({ username: lowerUsername })
      .eq("id", userId);

    if (updateError) {
      console.error("Supabase error updating username:", updateError.message);
      return NextResponse.json({ success: false, message: "Failed to update username" }, { status: 500 });
    }

    if (currentUserRow?.username && currentUserRow.username !== lowerUsername) {
      revalidatePath(`/profile/${currentUserRow.username}`);
    }
    revalidatePath(`/profile/${lowerUsername}`);

    return NextResponse.json({ success: true, message: "Username updated successfully", username: lowerUsername });
  } catch (err: unknown) {
    console.error("API error inside PUT /api/user/profile:", err);
    return NextResponse.json(
      { success: false, message: "Server error during profile update." },
      { status: 500 }
    );
  }
}

export async function GET(request: Request) {
  try {
    const { searchParams } = new URL(request.url);
    const usernameParam = searchParams.get("username");

    // Public lookup for user stats popup card
    if (usernameParam) {
      const targetUsername = usernameParam.toLowerCase();

      if (!supabase) {
        return NextResponse.json({
          success: true,
          user: {
            name: targetUsername,
            username: targetUsername,
            image_url: "",
            created_at: new Date().toISOString(),
            totalSolved: 12,
            sysDesignSolved: 8,
            mcSolved: 4,
            tier: "SDE II",
          },
        });
      }

      const { data, error } = await supabase
        .from("users")
        .select("name, username, image_url, progress, created_at")
        .eq("username", targetUsername)
        .single();

      if (error || !data) {
        return NextResponse.json({ success: false, message: "User not found" }, { status: 404 });
      }

      const stats = computeUserStatsFromProgress(data.progress || {});

      return NextResponse.json(
        {
          success: true,
          user: {
            name: data.name || data.username,
            username: data.username,
            image_url: data.image_url,
            created_at: data.created_at,
            totalSolved: stats.totalSolved,
            sysDesignSolved: stats.sysDesignSolved,
            mcSolved: stats.mcSolved,
            tier: stats.tier,
            badge: stats.badge,
          },
        },
        {
          headers: {
            "Cache-Control": "public, s-maxage=300, stale-while-revalidate=600",
          },
        }
      );
    }

    // Default: Get current logged-in user profile
    const userId = await getAuthUser();
    if (!userId) {
      return NextResponse.json(
        { success: false, message: "Unauthorized" },
        { status: 401, headers: { "Cache-Control": "private, no-store" } }
      );
    }

    if (!supabase) {
      return NextResponse.json({ success: false, message: "Supabase not configured" }, { status: 500 });
    }

    const { data, error } = await supabase
      .from("users")
      .select("username")
      .eq("id", userId)
      .single();

    if (error) {
      return NextResponse.json({ success: false, message: "Database error" }, { status: 500 });
    }

    return NextResponse.json(
      { success: true, username: data.username },
      {
        headers: {
          "Cache-Control": "private, no-store",
        },
      }
    );
  } catch (err: unknown) {
    return NextResponse.json({ success: false }, { status: 500 });
  }
}
