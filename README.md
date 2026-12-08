# NEXORA

**NEXORA apprend de tout.** A multilingual quiz platform built with React, TypeScript, Vite and Supabase.

## Included in this foundation
- Pseudonym + password authentication through Supabase Auth.
- Solo quiz sessions with server-validated answers and persistent points.
- Private multiplayer rooms (2–5 players), room codes and Realtime refresh.
- Global leaderboard and the 11 battle-pass thresholds.
- French, Spanish and English interface strings.
- Responsive dark navy / blue visual system.

## 1. Supabase setup
1. Open your existing Supabase project.
2. Open **SQL Editor**.
3. Review `database/nexora_complete.sql` and run it once.
4. In **Authentication → Providers → Email**, keep Email enabled and disable email confirmation. NEXORA uses a generated internal address from the pseudonym, so no real email is required. Passwords are still stored and verified by Supabase Auth, never in the profiles table.
5. In **Project Settings → API**, copy the Project URL and the publishable/anon key. Never use the service_role key in the browser.

> Important: the SQL file is a non-destructive bootstrap; it does not drop existing tables. If the existing project already contains tables with conflicting structures, inspect them before running the script.

## 2. Local development
```bash
npm install
cp .env.example .env
npm run dev
```
Fill `.env` with `VITE_SUPABASE_URL` and `VITE_SUPABASE_ANON_KEY`.

## 3. Deploy
Import this repository into Vercel. Set the same two environment variables in Project Settings → Environment Variables. Framework: Vite; build command: `npm run build`; output directory: `dist`.

## Important implementation notes
- Points are awarded by SQL functions, not by client-side calculations.
- Question correctness is not returned when a session starts; it is returned only after an answer is submitted.
- Multiplayer room actions are validated server-side.
- The starter question bank is intentionally small. Add reviewed questions in all three languages and four difficulty levels before opening the platform to a larger audience.
- Realtime refresh requires the relevant tables to be included in the Supabase Realtime publication if you want push updates; the client also polls room state as a fallback.

## Current battle-pass thresholds
0, 2,500, 6,000, 10,000, 16,000, 24,000, 35,000, 50,000, 70,000, 95,000, 125,000.
