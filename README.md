# AI Equity Disruption Framework — Deployment Guide

## What This Is

A live dashboard connected to your Supabase database that scores public companies
on AI disruption risk and opportunity. It pulls data from 5 Supabase tables and
auto-calculates composite scores via a Postgres trigger.

**Supabase Project:** AI Equity Framework (`otinwzhypuhaapykaqfn`)
**Region:** us-west-1

---

## Deploy to Vercel (5 minutes)

### Step 1: Install dependencies locally

Open your terminal, navigate to this folder, and run:

```bash
cd ai-equity-app
npm install
```

### Step 2: Test locally first

```bash
npm run dev
```

This starts a local server (usually http://localhost:5173). Open it in your browser
to confirm the dashboard loads and shows your Supabase data.

### Step 3: Install Vercel CLI (if you don't have it)

```bash
npm install -g vercel
```

### Step 4: Deploy

```bash
vercel
```

Vercel will ask you a few questions:
- **Set up and deploy?** → `Y`
- **Which scope?** → Select your account
- **Link to existing project?** → `N`
- **Project name?** → `ai-equity-framework` (or whatever you want)
- **Directory?** → `./` (just press Enter)
- **Override settings?** → `N`

Vercel auto-detects Vite and builds it. After ~30 seconds you'll get a live URL like:
`https://ai-equity-framework.vercel.app`

### Step 5: Deploy to production

```bash
vercel --prod
```

This gives you a clean production URL you can share.

---

## Alternative: Deploy via GitHub

1. Push this folder to a new GitHub repo:
   ```bash
   git init
   git add .
   git commit -m "AI Equity Framework dashboard"
   git remote add origin https://github.com/YOUR_USERNAME/ai-equity-framework.git
   git push -u origin main
   ```

2. Go to https://vercel.com/new
3. Import your GitHub repo
4. Vercel auto-detects Vite — click **Deploy**
5. Every push to `main` auto-deploys

---

## Project Structure

```
ai-equity-app/
├── index.html          ← Entry point (loads React)
├── package.json        ← Dependencies (React, Vite)
├── vite.config.js      ← Vite build config
├── vercel.json         ← Vercel deployment config
├── .gitignore          ← Keeps node_modules out of git
└── src/
    ├── main.jsx        ← Mounts AIDashboard to the DOM
    └── AIDashboard.jsx ← The full dashboard component (Supabase-connected)
```

## Adding Companies

Use the **+ Add Company** button in the dashboard header. The Postgres trigger
auto-calculates `composite_score` and `signal` on every insert/update.

You can also insert directly via Supabase:
- Dashboard: https://supabase.com/dashboard/project/otinwzhypuhaapykaqfn
- Table Editor → companies → Insert Row
