# Aso Congregation Mic Schedule — setup using your Redmi phone

This is the website source, not a live website yet. The public page will be view-only. One administrator signs in to manage the schedule.

## 1. Create the database
1. Open https://supabase.com in Chrome and create a project.
2. Choose a strong database password and keep it private.
3. Open **SQL Editor** → **New query**.
4. Open `supabase/schema.sql` from this ZIP, copy all its contents, paste into SQL Editor, and press **Run**.
5. In Supabase open **Project Settings → API**. Copy the Project URL and the `anon` / publishable key. Never use or publish the `service_role` secret key.

## 2. Create the one administrator
1. In Supabase open **Authentication → Users → Add user**.
2. Create the administrator email and password. Do not share the password.
3. Open that user and copy the UUID.
4. In SQL Editor run this statement after replacing the UUID:
   `insert into public.profiles(id, role) values ('PASTE-UUID-HERE','admin') on conflict (id) do update set role='admin';`

There is no public sign-up page. Do not grant admin to anyone else.

## 3. Put the source on GitHub from your phone
1. Extract this ZIP using your phone's Files app.
2. Open https://github.com and create a private or public repository named `aso-mic-schedule`.
3. Upload the extracted project files, preserving folders (`src`, `src/lib`, `supabase`).
   If GitHub's mobile upload is awkward, use Chrome's Desktop site option.
4. In the repository, create a file named `.env` only for local testing; do not commit secrets. For Vercel, set the environment variables in the next step instead.

## 4. Deploy on Vercel
1. Open https://vercel.com and sign in with GitHub.
2. Import `aso-mic-schedule`.
3. Add these Environment Variables:
   - `VITE_SUPABASE_URL` = your Supabase Project URL
   - `VITE_SUPABASE_ANON_KEY` = your Supabase anon/publishable key
4. Press Deploy. Vercel will provide a website URL.

## 5. Test before sharing
- Open the website URL in a private/incognito tab: published schedules should be visible without signing in.
- Sign in with the administrator account and confirm admin tools appear.
- Add the congregation's brothers, generate drafts, review all assignments, then publish.
- Check the public page again: unpublished drafts must not be visible.
- Try signing in as a normal account: it must not have admin tools or write permissions.
- Download the PDF and check the page layout before sharing the link.

## Important notes
- The database enforces permissions using Row Level Security; hiding admin controls in the page is not the security boundary.
- Keep the Supabase `service_role` key private. The frontend must only use the anon/publishable key.
- Schedule generation aims to distribute assignments by historical count. It prevents a brother appearing twice on the same Sunday. Friday and Sunday may include the same person because Friday and Sunday are different meetings.
- Generated schedules are drafts. Always review before publishing.
- This starter version does not yet include automatic cloud backups, audit history, calendar subscriptions, or a full offline/PWA mode. Make a periodic database backup from Supabase.
- If a week already exists, generation replaces its assignments and leaves it unpublished. Avoid regenerating a week after publication unless you intend to replace that week.
