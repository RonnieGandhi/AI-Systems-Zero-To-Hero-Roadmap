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

export async function GET(request: Request) {
  try {
    const { searchParams } = new URL(request.url);
    const url = searchParams.get("url");

    if (!url) {
      return NextResponse.json({ success: false, message: "URL is required" }, { status: 400 });
    }

    if (!supabase) {
      return NextResponse.json({ success: false, message: "Supabase not configured", comments: [] });
    }

    const { data, error } = await supabase
      .from("comments")
      .select(`
        id,
        content,
        upvotes,
        created_at,
        parent_id,
        users (
          id,
          name,
          username,
          image_url
        )
      `)
      .eq("article_url", url)
      .order("created_at", { ascending: true });

    if (error) {
      console.error("Supabase GET comments error:", error.message);
      return NextResponse.json({ success: false, message: "Database error" }, { status: 500 });
    }

    return NextResponse.json({ success: true, comments: data || [] });
  } catch (err: unknown) {
    console.error("API error inside GET /api/comments:", err);
    return NextResponse.json({ success: false, message: "Server error" }, { status: 500 });
  }
}

export async function POST(request: Request) {
  try {
    const userId = await getAuthUser();
    if (!userId) {
      return NextResponse.json({ success: false, message: "Unauthorized. Please log in to comment." }, { status: 401 });
    }

    if (!supabase) {
      return NextResponse.json({ success: false, message: "Supabase not configured" }, { status: 500 });
    }

    const { url, content, parent_id } = await request.json();

    if (!url || typeof url !== "string") {
      return NextResponse.json({ success: false, message: "Article URL is required" }, { status: 400 });
    }

    if (!content || typeof content !== "string" || !content.trim()) {
      return NextResponse.json({ success: false, message: "Comment content is required" }, { status: 400 });
    }

    const { data, error } = await supabase
      .from("comments")
      .insert({
        article_url: url,
        user_id: userId,
        content: content.trim(),
        parent_id: parent_id || null,
      })
      .select(`
        id,
        content,
        upvotes,
        created_at,
        parent_id,
        users (
          id,
          name,
          username,
          image_url
        )
      `)
      .single();

    if (error) {
      console.error("Supabase POST comment error:", error.message);
      return NextResponse.json({ success: false, message: "Failed to post comment" }, { status: 500 });
    }

    return NextResponse.json({ success: true, message: "Comment posted successfully", comment: data });
  } catch (err: unknown) {
    console.error("API error inside POST /api/comments:", err);
    return NextResponse.json(
      { success: false, message: "Server error posting comment." },
      { status: 500 }
    );
  }
}
