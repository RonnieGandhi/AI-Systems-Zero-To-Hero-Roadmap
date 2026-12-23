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

import { computeUserStatsFromProgress } from "@/lib/progress-utils";

function computeUserStats(userRaw: any) {
  if (!userRaw) return null;
  const stats = computeUserStatsFromProgress(userRaw.progress || {});
  return {
    name: userRaw.name || userRaw.username,
    username: userRaw.username,
    image_url: userRaw.image_url,
    created_at: userRaw.created_at,
    totalSolved: stats.totalSolved,
    sysDesignSolved: stats.sysDesignSolved,
    mcSolved: stats.mcSolved,
    tier: stats.tier,
    badge: stats.badge,
  };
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
          image_url,
          progress,
          created_at
        )
      `)
      .eq("article_url", url)
      .order("created_at", { ascending: true });

    if (error) {
      console.error("Supabase GET comments error:", error.message);
      return NextResponse.json({ success: false, message: "Database error" }, { status: 500 });
    }

    const formattedComments = (data || []).map((c: any) => {
      const u = Array.isArray(c.users) ? c.users[0] : c.users;
      const stats = computeUserStats(u);
      return {
        id: c.id,
        content: c.content,
        upvotes: c.upvotes,
        created_at: c.created_at,
        parent_id: c.parent_id,
        users: {
          id: u?.id,
          name: u?.name || u?.username,
          username: u?.username,
          image_url: u?.image_url,
          stats,
        },
      };
    });

    return NextResponse.json(
      { success: true, comments: formattedComments },
      {
        headers: {
          "Cache-Control": "public, s-maxage=300, stale-while-revalidate=3600",
        },
      }
    );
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

    if (!url || typeof url !== "string" || url.length > 500 || !url.startsWith("/")) {
      return NextResponse.json({ success: false, message: "Valid article URL is required" }, { status: 400 });
    }

    if (!content || typeof content !== "string" || !content.trim()) {
      return NextResponse.json({ success: false, message: "Comment content is required" }, { status: 400 });
    }
    const cleanContent = content.trim();
    if (cleanContent.length > 2000) {
      return NextResponse.json({ success: false, message: "Comment is too long (max 2000 characters)." }, { status: 400 });
    }

    const { data, error } = await supabase
      .from("comments")
      .insert({
        article_url: url,
        user_id: userId,
        content: cleanContent,
        parent_id: typeof parent_id === "string" && parent_id ? parent_id : null,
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
          image_url,
          progress,
          created_at
        )
      `)
      .single();

    if (error) {
      console.error("Supabase POST comment error:", error.message);
      return NextResponse.json({ success: false, message: "Failed to post comment" }, { status: 500 });
    }

    const u = Array.isArray(data.users) ? data.users[0] : data.users;
    const formattedComment = {
      id: data.id,
      content: data.content,
      upvotes: data.upvotes,
      created_at: data.created_at,
      parent_id: data.parent_id,
      users: {
        id: u?.id,
        name: u?.name || u?.username,
        username: u?.username,
        image_url: u?.image_url,
        stats: computeUserStats(u),
      },
    };

    return NextResponse.json({ success: true, message: "Comment posted successfully", comment: formattedComment });
  } catch (err: unknown) {
    console.error("API error inside POST /api/comments:", err);
    return NextResponse.json(
      { success: false, message: "Server error posting comment." },
      { status: 500 }
    );
  }
}
