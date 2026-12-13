#!/usr/bin/env bash
# Connects LYRICFORGE to Supabase, Cloudflare and GitHub. Run with: bash connect-lyricforge.sh
# Safe to run again if a step fails.
set -euo pipefail
REPO="${LF_DIR:-$HOME/LYRICFORGE-by-Audio-Hospital}"
KEY="$HOME/.ssh/audiohospital_lyricforge"
SITE="https://audiohospital.github.io"
say() { printf '\n== %s\n' "$*"; }
die() { printf '\nSTOPPED: %s\n' "$*" >&2; exit 1; }
cd "$REPO" || die "Cannot find $REPO"

say "1/6 GitHub push access"
mkdir -p "$HOME/.ssh"; chmod 700 "$HOME/.ssh"
[ -f "$KEY" ] || ssh-keygen -q -t ed25519 -f "$KEY" -C "audiohospital-lyricforge"
git config core.sshCommand "ssh -i $KEY -o IdentitiesOnly=yes"
until git push --dry-run -q origin HEAD 2>/dev/null; do
  echo "Signed in to GitHub as audiohospital, open:"
  echo "  https://github.com/audiohospital/LYRICFORGE-by-Audio-Hospital/settings/keys/new"
  echo "Paste this key, tick 'Allow write access', save:"; echo; cat "$KEY.pub"; echo
  read -r -p "Press Enter when saved (Ctrl+C to quit). If it repeats, run 'git pull --rebase' first. "
done
echo "Push access OK."

say "2/6 Supabase"
read -r -p "Supabase project URL (https://xxxx.supabase.co): " SB
SB="${SB%/}"; SB="${SB%/rest/v1}"
[[ "$SB" =~ ^https://[a-z0-9]+\.supabase\.co$ ]] || die "That is not a Supabase project URL."
read -r -p "PUBLISHABLE key (starts sb_publishable_): " PUB
[[ "$PUB" == sb_publishable_* ]] || die "That is not a publishable key. Never put a secret key in the app."
[[ "$PUB" =~ ^[A-Za-z0-9_-]+$ ]] || die "The key has unexpected characters. Copy it again."
echo "In Supabase > SQL Editor, paste ALL of $REPO/schema.sql and press Run."
while true; do
  read -r -p "Press Enter once it says Success. "
  REPLY_BODY=$(curl -s "$SB/rest/v1/projects?select=id&limit=1" -H "apikey: $PUB") || die "Cannot reach Supabase."
  case "$REPLY_BODY" in
    *PGRST205*|*"does not exist"*) echo "The tables are not there yet." ;;
    *"Invalid API key"*) die "Supabase rejected that publishable key." ;;
    *) break ;;
  esac
done

say "3/6 Worker settings"
sed -i "s#^ALLOWED_ORIGINS = .*#ALLOWED_ORIGINS = \"$SITE\"#; s#^SUPABASE_URL = .*#SUPABASE_URL = \"$SB\"#" wrangler.toml

say "4/6 Deploy to Cloudflare"
npx wrangler whoami 2>/dev/null | grep -qi "not authenticated" && npx wrangler login
npx wrangler deploy
read -r -p "Copy the https://....workers.dev address printed above and paste it here: " API
API="${API%/}"
[[ "$API" =~ ^https://[A-Za-z0-9.-]+\.workers\.dev$ ]] || die "That is not a workers.dev address."
echo "Now the Gemini API key (typing stays hidden):"
npx wrangler secret put GEMINI_API_KEY
echo "Now the Supabase SECRET key (starts sb_secret_):"
npx wrangler secret put SUPABASE_SERVICE_KEY

say "5/6 Connect the app"
sed -i "s#supabaseUrl: '[^']*'#supabaseUrl: '$SB'#; s#supabaseAnonKey: '[^']*'#supabaseAnonKey: '$PUB'#; s#apiUrl: '[^']*'#apiUrl: '$API'#" config.js
sleep 5
CHECK=$(curl -s "$API/api/me" || true)
case "$CHECK" in *"Sign in to continue"*) echo "Worker answers correctly." ;; *) echo "WARNING: unexpected Worker answer: $CHECK" ;; esac

say "6/6 Push"
git add worker.js schema.sql wrangler.toml config.js
git diff --cached --quiet || git commit -q -m "Connect Supabase and Worker"
git push origin HEAD

say "Done. Two things left, both in the Supabase website (not the terminal):"
echo "A) Authentication > URL Configuration: set Site URL and Redirect URL to"
echo "   $SITE/LYRICFORGE-by-Audio-Hospital/"
echo "B) Register in the app, then run in SQL Editor:"
echo "   update public.profiles set is_admin = true where email = 'your email';"
