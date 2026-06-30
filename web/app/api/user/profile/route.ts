import { NextResponse } from "next/server";
import { cookies } from "next/headers";
import { createClient } from "@supabase/supabase-js";
import { createHmac, timingSafeEqual } from "crypto";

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

    // Validate username
    if (!username || typeof username !== "string") {
      return NextResponse.json({ success: false, message: "Username is required" }, { status: 400 });
    }

    // Only allow alphanumeric and underscores, length 3-20
    const validUsernameRegex = /^[a-zA-Z0-9_]{3,20}$/;
    if (!validUsernameRegex.test(username)) {
      return NextResponse.json({ 
        success: false, 
        message: "Username must be 3-20 characters long and can only contain letters, numbers, and underscores." 
      }, { status: 400 });
    }

    const lowerUsername = username.toLowerCase();

    // Check if taken by someone else
    const { data: existing, error: fetchError } = await supabase
      .from("users")
      .select("id")
      .eq("username", lowerUsername)
      .single();

    if (existing && existing.id !== userId) {
      return NextResponse.json({ success: false, message: "Username is already taken." }, { status: 409 });
    }

    if (fetchError && fetchError.code !== "PGRST116") {
      // PGRST116 means zero rows found, which is what we want!
      console.error("Supabase error checking username:", fetchError.message);
      return NextResponse.json({ success: false, message: "Database error" }, { status: 500 });
    }

    // Update username
    const { error: updateError } = await supabase
      .from("users")
      .update({ username: lowerUsername })
      .eq("id", userId);

    if (updateError) {
      console.error("Supabase error updating username:", updateError.message);
      return NextResponse.json({ success: false, message: "Failed to update username" }, { status: 500 });
    }

    return NextResponse.json({ success: true, message: "Username updated successfully", username: lowerUsername });
  } catch (err: unknown) {
    console.error("API error inside PUT /api/user/profile:", err);
    return NextResponse.json(
      { success: false, message: "Server error during profile update." },
      { status: 500 }
    );
  }
}

export async function GET() {
  try {
    const userId = await getAuthUser();
    if (!userId) {
      return NextResponse.json({ success: false, message: "Unauthorized" }, { status: 401 });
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

    return NextResponse.json({ success: true, username: data.username });
  } catch (err: unknown) {
    return NextResponse.json({ success: false }, { status: 500 });
  }
}
