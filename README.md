# LYRICFORGE — by Audio Hospital
From raw thought to lyrical form.

Plain HTML/CSS/JS app (no build step) + one Cloudflare Worker + Supabase. All files sit in one folder.

## Files
**Website (upload to GitHub Pages):** index.html styles.css config.js lyric.js disc.js export.js api.js app.js sw.js manifest.json legal.html icon.svg icon-180.png icon-192.png icon-512.png icon-maskable.png display.woff2 serif.woff2 mono.woff2
**Server (never needs to be public):** worker.js prompts.js wrangler.toml schema.sql .dev.vars.example

## Deploy (about 30 minutes)
1. **Supabase**: new project. SQL Editor > paste all of schema.sql > Run. Project settings > API keys: note the project URL, the anon/publishable key and the service_role/secret key.
2. **Gemini**: create an API key at https://aistudio.google.com/apikey
3. **Worker** (needs Node on your computer). Edit ALLOWED_ORIGINS and SUPABASE_URL in wrangler.toml. ALLOWED_ORIGINS is the origin only, e.g. `https://audiohospital.github.io` (no path). In this folder:
   ```
   npx wrangler login
   npx wrangler deploy
   npx wrangler secret put GEMINI_API_KEY
   npx wrangler secret put SUPABASE_SERVICE_KEY
   ```
4. **config.js**: fill in the Supabase URL, the anon key and the Worker URL. Never the Gemini or service key.
5. **GitHub Pages**: upload the website files to a repo, Settings > Pages > deploy from branch.
6. **Supabase > Authentication > URL Configuration**: set Site URL and add a Redirect URL equal to the full app address. Without this, confirmation and reset emails point to the wrong place. Set up your own SMTP before a public launch; the built-in mailer is heavily rate limited.
7. Register in the app, then in SQL Editor: `update public.profiles set is_admin = true where email = 'you@example.com';`
8. Generate one song and one refinement. If it fails, `npx wrangler tail` shows why.

## Environment variables
| Name | Where | Secret | Meaning |
|---|---|---|---|
| GEMINI_API_KEY | Worker secret | yes | Google AI key |
| SUPABASE_SERVICE_KEY | Worker secret | yes | bypasses row security; server only |
| SUPABASE_URL | wrangler.toml | no | project URL |
| ALLOWED_ORIGINS | wrangler.toml | no | comma-separated sites allowed to call the API |
| TIMEOUT_MS | wrangler.toml | no | AI timeout, default 60000 |
| PAID_GEMINI | wrangler.toml | no | "true" only once billing is on; lifts the EEA/UK/Swiss block |

Model, daily limits, per-minute throttle, shared daily cap, token limit and the pause switch are changed live in the app's Administrator area.

## Know before launch
- Default model is `gemini-3.8-flash`. Check your real free-tier request limits in Google AI Studio and keep the shared daily cap (default 200) under them.
- Free Gemini tier: Google may use submitted text to improve its products, and apps must not be aimed at under-18s. The app requires 18+ and says so.
- A paid user tier exists in the database (`profiles.tier = 'pro'`, or `daily_limit_override`). There is no payment collection yet.
- PDF export is a picture of the page (so every script prints); its text cannot be selected.
- Syllable counts and rhyme colours are estimates based on spelling, weakest outside English.
