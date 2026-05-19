# ⚡ Supabase Database Setup Guide – The Design Round

This document contains the permanent SQL database blueprint and step-by-step setup instructions for **The Design Round (TDR)** platform. Use this guide to initialize or migrate the database in any future development, staging, or production environments.

---

## 🛠️ Step 1: Initialize Database Schema

1. Log in to your **[Supabase Dashboard](https://supabase.com)**.
2. Select your project and navigate to the **SQL Editor** tab from the left sidebar (the icon looks like `>_`).
3. Click **New Query** (blank query).
4. Paste the complete SQL script below and click **Run** (bottom right):

```sql
-- ==========================================
-- 1. Create the Users Table
-- ==========================================
CREATE TABLE IF NOT EXISTS public.users (
    id TEXT PRIMARY KEY,                       -- Google OAuth User ID (sub)
    email TEXT NOT NULL UNIQUE,                -- Verified Google Email Address
    name TEXT,                                 -- Display Name (from Google Profile)
    image_url TEXT,                            -- Avatar/Profile Image URL
    progress JSONB DEFAULT '{}'::jsonb,        -- Unified Offline-First Sync progress map (JSONB format)
    last_login_at TIMESTAMPTZ DEFAULT NOW(),   -- Last login timestamp
    created_at TIMESTAMPTZ DEFAULT NOW()       -- Initial account creation timestamp
);

-- ==========================================
-- 2. Enable Row Level Security (RLS)
-- ==========================================
ALTER TABLE public.users ENABLE ROW LEVEL SECURITY;

-- ==========================================
-- 3. Configure Security Policies
-- ==========================================

-- Policy A: Full Admin access for server-side Next.js route handlers
CREATE POLICY "Allow service_role full access" ON public.users
    FOR ALL
    TO service_role
    USING (true)
    WITH CHECK (true);

-- Policy B: Read-only access for anonymous/authenticated visitors
CREATE POLICY "Allow public read access" ON public.users
    FOR SELECT
    TO anon, authenticated
    USING (true);
```

---

## 🔑 Step 2: Next.js Connection Settings

Once the query runs successfully, configure the Next.js server connection keys inside your project environment files (e.g., `.env.local` or `.env`):

```env
# 🚀 Supabase Integration (Server-only Secrets)
# Paste your Supabase console Project URL and Service Role secret key here
SUPABASE_URL="https://YOUR_SUPABASE_PROJECT_URL.supabase.co"
SUPABASE_SERVICE_ROLE_KEY="sb_secret_YOUR_SUPABASE_SERVICE_ROLE_KEY"
```

> ⚠️ **Security Warning:** The `SUPABASE_SERVICE_ROLE_KEY` bypasses Row-Level Security policies to allow admin user profiles upserts. **NEVER** expose this key in client-side code or public GitHub repositories. Keep it safe in `.env` or Vercel Environment Settings.
