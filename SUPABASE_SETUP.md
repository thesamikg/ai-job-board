# Supabase Setup Guide

This guide explains how to connect the AI Jobboard to Supabase for persistent job storage.

## 1. Create a Supabase project

1. Go to [supabase.com](https://supabase.com) and sign in
2. Create a new project (choose a name, password, and region)
3. Wait for the project to finish provisioning

## 2. Apply the database migrations

In the Supabase Dashboard, go to **SQL Editor** and apply every file in
`supabase/migrations`. Because this repository has three historical `002`
files, use the exact order documented in `JOB_AUTOMATION.md`.

Migrations 009 and 010 add import history, source management, moderation safeguards and expiry. See [JOB_AUTOMATION.md](JOB_AUTOMATION.md) before upgrading an existing deployment. Schedule the daily task separately.

## 3. Get your API keys

1. In the Supabase Dashboard, go to **Project Settings** → **API**
2. Copy the **Project URL**, **anon public** key, and **service role** key

## 4. Configure environment variables

1. Create a `.env` file in the project root (copy from `.env.example`):
   ```bash
   cp .env.example .env
   ```

2. Edit `.env` and add your credentials:
   ```
   VITE_SUPABASE_URL=https://your-project-ref.supabase.co
   VITE_SUPABASE_ANON_KEY=your-anon-key
   SUPABASE_URL=https://your-project-ref.supabase.co
   SUPABASE_SERVICE_ROLE_KEY=your-service-role-key
   JOB_SYNC_TOKEN=replace-with-at-least-32-random-characters
   VITE_ADMIN_EMAILS=admin@yourcompany.com
   ```
   Use your real values from Supabase, not the placeholder text above.

## 4.1. Enable Google login (optional)

If you want Google sign-in to work:

1. In Supabase, go to **Authentication** → **Providers** → **Google**
2. Enable the provider and add your Google OAuth client ID/secret
3. In **Authentication → URL Configuration**, set **Site URL** to `https://airoboticsjob.com`. Allow the exact return paths below. Add corresponding paths for any additional local origins you use.
   - `https://airoboticsjob.com/dashboard` for Google and email confirmation
   - `https://airoboticsjob.com/login` for password recovery
   - `http://localhost:5173/dashboard` and `http://localhost:5173/login`
   - `http://127.0.0.1:5173/dashboard` and `http://127.0.0.1:5173/login`
4. In Google Cloud, the authorized redirect URI is the Supabase provider callback `https://<project-ref>.supabase.co/auth/v1/callback`. Supabase handles the Google response and redirects to the app. Keep the default confirmation and recovery templates using `{{ .ConfirmationURL }}`.
5. Keep the existing browser Supabase URL and anon key. The app selects the production origin or the current loopback origin without an additional environment variable. The Netlify alias redirects to the canonical host before the app starts. Sessions stored under a previous origin require signing in again.

The service-role key is server-only. Never expose it with a `VITE_` prefix.

## 5. Test automated sources

This fetches and normalizes the configured public feeds without database writes:

```bash
npm run jobs:sync:dry
```

See `JOB_AUTOMATION.md` for scheduling, source configuration, and the first
production run.

## 6. Seed sample jobs (optional)

To populate the database with sample jobs:

```bash
npm run seed
```

The seed command uses service-role credentials and idempotent upserts, so
migration 009 must be applied first.

## 7. Run the app

```bash
npm run dev
```

Jobs will now load from and save to Supabase. Without Supabase configuration,
the app shows an empty listings state.
