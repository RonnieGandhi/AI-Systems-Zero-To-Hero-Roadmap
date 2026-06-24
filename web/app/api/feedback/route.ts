import { NextResponse } from "next/server";
import { createClient } from "@supabase/supabase-js";

const supabaseUrl = process.env.SUPABASE_URL;
const supabaseKey = process.env.SUPABASE_SERVICE_ROLE_KEY || process.env.SUPABASE_ANON_KEY;

const supabase = supabaseUrl && supabaseKey ? createClient(supabaseUrl, supabaseKey) : null;

export async function POST(request: Request) {
  try {
    const { feedback, url, email } = await request.json();

    if (!feedback || typeof feedback !== "string" || !feedback.trim()) {
      return NextResponse.json({ success: false, message: "Feedback content is required" }, { status: 400 });
    }
    if (!url || typeof url !== "string") {
      return NextResponse.json({ success: false, message: "Page URL is required" }, { status: 400 });
    }

    if (!supabase) {
      console.warn("⚠️ Supabase not configured. Mocking feedback save.");
      return NextResponse.json({
        success: true,
        message: "Feedback recorded (mock mode)",
        data: { feedback, url, email }
      });
    }

    const { error } = await supabase
      .from("feedbacks")
      .insert({
        feedback: feedback.trim(),
        url,
        email: email || null
      });

    if (error) {
      console.error("❌ Failed to insert feedback in Supabase:", error.message);
      return NextResponse.json({ success: false, message: error.message }, { status: 500 });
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
