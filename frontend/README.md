# Vehicle Maintenance Log frontend

This Next.js app uses Supabase Authentication and the Django REST API.

## Local setup

1. Install Node.js 20.9 or newer and npm.
2. Copy `.env.example` to `.env.local`.
3. Set `NEXT_PUBLIC_SUPABASE_URL` and `NEXT_PUBLIC_SUPABASE_PUBLISHABLE_KEY`
   to the public Supabase project URL and publishable key.
4. Set `DJANGO_API_URL` to the Django API base URL (default:
   `http://127.0.0.1:8000/api`).
5. Run `npm install`, `npm run dev`, and open `http://localhost:3000`.

The Supabase publishable key is intended for browser use. Never put a database
password, Supabase service-role key, or other server secret in a `NEXT_PUBLIC_*`
variable. Django API requests are proxied server-side with the signed-in
Supabase access token; role authorization remains enforced by Django.

Owners can manage their own vehicles and maintenance records. Mechanics can
view assigned vehicles and maintain service records, but cannot change vehicle
records or delete services. Role selection comes only from
`app_metadata.user_role`; registration does not set a role.

## Checks

- `npm run test` exercises the role resolver.
- `npm run lint`
- `npm run typecheck`
- `npm run build`
