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
   The blueprint uses Render's free web-service plan to avoid unexpected
   charges. Free services spin down after 15 minutes without traffic; waking
   them can take about a minute. This is suitable for coursework and testing,
   not a production-critical service.
2. Render builds the backend with the Dockerfile in `backend/`. The container
   runs migrations and the optional superuser bootstrap before Gunicorn starts.
   Provide the prompted value for `SUPABASE_URL`. For the database, set
   `DATABASE_URL` to the Supabase **Direct connection** URI. The URI should
   look like `postgresql://postgres:[PASSWORD]@db.[PROJECT_REF].supabase.co:5432/postgres`.
   `DATABASE_URL` takes precedence over the individual `DB_*` variables.
   The blueprint requires TLS (`DB_SSLMODE=require`) and defaults to port
   `5432`. Render generates `DJANGO_SECRET_KEY` for the service.
   To create a Django admin account on startup, set `CREATE_SUPERUSER=true`
   and provide `DJANGO_SUPERUSER_USERNAME`, `DJANGO_SUPERUSER_EMAIL`, and
   `DJANGO_SUPERUSER_PASSWORD`. The startup command runs migrations first.
   Existing usernames are not replaced or modified.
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
     Production requires HTTPS; an HTTP URL is rejected by the API proxy.
3. Deploy, then test sign-in and the vehicle/service API from the Vercel URL.
   Requests go through the Next.js server-side proxy, so the browser does not
   call Render directly.
   The free Render service may sleep between requests. DriveLog retries only
   Render's recognizable `503 Application loading` startup response for up to
   one minute; other API errors are reported without retrying.
4. If using Supabase Auth email confirmation or OAuth redirects, add the
   Vercel production URL and any intended preview URLs to the Supabase Auth
   URL configuration. Use the exact URLs you deploy.

## Owner and mechanic account flow

The app supports two real account roles; there is no client-side role switch.
The signed-in account's trusted `app_metadata.user_role` controls its
workspace. New self-registrations are owners by default. Mechanic role changes
and vehicle assignments must be made by an administrator.

1. Register and confirm one account for the vehicle owner.
2. Register and confirm a **separate, dedicated** account for the mechanic.
   Do not convert an account that already owns vehicles: changing its role to
   mechanic changes which vehicle records it can access.
3. In the Supabase SQL Editor, run the following as a trusted database
   administrator after replacing the two example values. Use the mechanic's
   Auth user UUID and an existing vehicle ID. This updates trusted role
   metadata and creates an assignment; it does not change the schema.

   ```sql
   DO $$
   DECLARE
       target_mechanic_id uuid := 'REPLACE_WITH_MECHANIC_AUTH_USER_UUID';
       target_vehicle_id bigint := 1;
   BEGIN
       UPDATE auth.users
       SET raw_app_meta_data =
           COALESCE(raw_app_meta_data, '{}'::jsonb)
           || jsonb_build_object('user_role', 'mechanic')
       WHERE id = target_mechanic_id;

       IF NOT FOUND THEN
           RAISE EXCEPTION 'Mechanic Auth user was not found.';
       END IF;

       INSERT INTO public.mechanic_vehicle_assignments (mechanic_id, vehicle_id)
       VALUES (target_mechanic_id, target_vehicle_id)
       ON CONFLICT (mechanic_id, vehicle_id) DO NOTHING;
   END
   $$;
   ```

4. Confirm the vehicle ID exists before running the script. Repeat the
   assignment insert for each vehicle the mechanic should access; assign only
   vehicles belonging to the intended owner.
5. Have the mechanic sign out and sign back in so Supabase issues a token with
   the updated trusted role. The mechanic dashboard then lists only assigned
   vehicles and permits service entry/update, but not vehicle changes or
   service deletion.

Never put a Supabase service-role key in the frontend or expose it in a
`NEXT_PUBLIC_*` variable. The script above is for the trusted Supabase SQL
Editor only; it has not been run as part of deployment.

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
