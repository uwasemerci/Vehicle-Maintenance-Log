# Deployment

The intended layout is:

- **Next.js frontend:** Vercel, using `frontend` as the project root.
- **Django REST API:** Render, using the root `render.yaml` blueprint.
- **PostgreSQL, authentication, and (when needed) uploads:** Supabase.

The Render build installs `backend/requirements.txt` and collects static
assets. It deliberately does **not** run migrations or modify database data.
Use the existing Supabase project and database.

## Before deploying

1. Push this project to a Git provider that both Vercel and Render can access.
   The local project directory must not include `.env` files, virtual
   environments, `db.sqlite3`, or secrets; the root `.gitignore` excludes
   these local files.
2. Keep the existing Supabase project. In its dashboard, collect the project
   URL, public/publishable key, and PostgreSQL connection details. Use the
   Supabase session pooler details if the direct database host is unreachable
   from Render. Keep the database password private.
3. Do not copy the Supabase service-role key into Vercel or a `NEXT_PUBLIC_*`
   variable. The frontend uses Supabase's publishable key and signed-in user
   tokens; Django verifies those tokens.

## Render: Django backend

1. In Render, create a **Blueprint** from the connected repository and select
   the root `render.yaml`.
2. Provide the prompted values for `SUPABASE_URL`, `DB_NAME`, `DB_USER`,
   `DB_PASSWORD`, and `DB_HOST`. Use the connection values shown in Supabase;
   the blueprint sets port `5432` and requires TLS (`DB_SSLMODE=require`).
   Render generates `DJANGO_SECRET_KEY` for the service.
3. After deployment, check the service health at `/api/` and copy the HTTPS
   service URL. The hostname is added to Django's allowed hosts automatically.
   If using a custom Render domain, configure `ALLOWED_HOSTS` and, for
   cross-origin Django form posts, `CSRF_TRUSTED_ORIGINS` in Render's
   environment settings.
4. If the deployment fails while connecting to Postgres, re-check the
   Supabase host, username, password, port, and network-compatible pooler
   selection. Do not put database credentials in source files.

## Vercel: Next.js frontend

1. Import the same repository into Vercel and set **Root Directory** to
   `frontend`. Leave the framework preset as Next.js.
2. Add these environment variables for Production (and Preview if desired):
   - `NEXT_PUBLIC_SUPABASE_URL`: the Supabase project URL.
   - `NEXT_PUBLIC_SUPABASE_PUBLISHABLE_KEY`: the Supabase publishable key.
   - `DJANGO_API_URL`: the Render HTTPS URL followed by `/api`, for example
     `https://your-service.onrender.com/api`.
3. Deploy, then test sign-in and the vehicle/service API from the Vercel URL.
   Requests go through the Next.js server-side proxy, so the browser does not
   call Render directly.
4. If using Supabase Auth email confirmation or OAuth redirects, add the
   Vercel production URL and any intended preview URLs to the Supabase Auth
   URL configuration. Use the exact URLs you deploy.

## Supabase Storage

The current application has no file-upload feature or file fields. Supabase
Storage is therefore not yet connected to a user workflow. When adding uploads,
create a **private** bucket and narrowly scoped Storage RLS policies; do not
make private vehicle or customer documents public. Policy scope depends on
which files are stored and whether owners, assigned mechanics, or both may
view them. No bucket or policy is created by the deployment configuration.

## Local checks

From `backend`, use the existing `venv`:

```powershell
.\venv\Scripts\python.exe manage.py check
```

From `frontend`, after installing dependencies:

```text
npm run test
npm run lint
npm run typecheck
npm run build
```
