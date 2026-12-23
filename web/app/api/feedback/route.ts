import { NextResponse } from "next/server";
import { createClient } from "@supabase/supabase-js";

const supabaseUrl = process.env.SUPABASE_URL;
const supabaseKey = process.env.SUPABASE_SERVICE_ROLE_KEY || process.env.SUPABASE_ANON_KEY;

const supabase = supabaseUrl && supabaseKey ? createClient(supabaseUrl, supabaseKey) : null;

export async function POST(request: Request) {
  try {
    const { feedback, url, email, rating } = await request.json();

    if (!feedback || typeof feedback !== "string" || !feedback.trim()) {
      return NextResponse.json({ success: false, message: "Feedback content is required" }, { status: 400 });
    }
    const cleanFeedback = feedback.trim();
    if (cleanFeedback.length > 2000) {
      return NextResponse.json({ success: false, message: "Feedback is too long (max 2000 characters)." }, { status: 400 });
    }
    if (!url || typeof url !== "string" || url.length > 500) {
      return NextResponse.json({ success: false, message: "Valid page URL is required" }, { status: 400 });
    }
    const cleanEmail = typeof email === "string" && email.trim() ? email.trim().slice(0, 254) : null;
    const cleanRating =
      typeof rating === "number" && Number.isFinite(rating) && rating >= 1 && rating <= 5 ? rating : null;

    if (!supabase) {
      console.error("❌ Supabase is not configured.");
      return NextResponse.json({
        success: false,
        message: "Something went wrong. Please try again later."
      }, { status: 500 });
    }

    const { data, error } = await supabase
      .from("feedbacks")
      .insert({
        feedback: cleanFeedback,
        url,
        email: cleanEmail,
        rating: cleanRating,
      })
      .select();

    if (error) {
      console.error("❌ Failed to insert feedback in Supabase:", error.message);
      return NextResponse.json({ success: false, message: "Failed to record feedback." }, { status: 500 });
    }

    if (!data || data.length === 0) {
      console.error("❌ Supabase insert returned no data. Check RLS policies.");
      return NextResponse.json({ success: false, message: "Failed to record feedback." }, { status: 500 });
    }

    return NextResponse.json({
      success: true,
      message: "Feedback recorded successfully",
    });
  } catch (err: unknown) {
    console.error("API error inside POST /api/feedback:", err);
    return NextResponse.json(
      { success: false, message: "Server error during feedback recording." },
      { status: 500 }
    );
  }
}
