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
    if (!url || typeof url !== "string") {
      return NextResponse.json({ success: false, message: "Page URL is required" }, { status: 400 });
    }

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
        feedback: feedback.trim(),
        url,
        email: email || null,
        rating: typeof rating === 'number' ? rating : null
      })
      .select();

    if (error) {
      console.error("❌ Failed to insert feedback in Supabase:", error.message);
      return NextResponse.json({ success: false, message: error.message }, { status: 500 });
    }

    if (!data || data.length === 0) {
      console.error("❌ Supabase insert returned no data. Check RLS policies.");
      return NextResponse.json({ success: false, message: "Insert rejected by database policies (RLS)." }, { status: 500 });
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
