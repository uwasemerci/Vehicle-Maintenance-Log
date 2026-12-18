# Vehicle-Maintenance-Log

## Project assumptions

- The next service date is calculated by adding six calendar months to the
  recorded service date. If the target month does not contain that day, its
  final calendar day is used (for example, August 31 advances to February 28
  or 29, depending on the year).
- `next_service_date` is calculated by the Django API and returned with each
  service record. It is not stored as a database column.

## Service API

The vehicle and service endpoints require Supabase Bearer authentication.
Application roles are read only from the trusted
`app_metadata.user_role` claim; when it is absent, the user is treated as an
owner. Editable `user_metadata` is never used for authorization.

Owners can manage their own vehicles and maintenance records. Mechanics can
view assigned vehicles, manage their service records except deletion, and view
analytics. Mechanic access is limited to vehicles in
`public.mechanic_vehicle_assignments`; authenticated clients have read-only
access to their own assignment rows, and assignments must be managed by a
trusted administrator. The approved table definition is recorded in
[`backend/sql/001_mechanic_vehicle_assignments.sql`](./backend/sql/001_mechanic_vehicle_assignments.sql).

The trusted `app_metadata.user_role` value `admin` grants platform-admin
access to all vehicles and service records, plus the invoice, account-profile,
and assignment API resources. The frontend recognizes the same trusted admin
role and shows the platform-admin workspace, including vehicle and service
management. Editable `user_metadata` is never considered for this role. On the
web, Django superusers can view and manage all records, including through the
Django admin; existing staff users retain provider invoice access.

- `GET` / `POST` `/api/vehicles/{vehicle_id}/services/`
- `GET` / `PATCH` / `DELETE` `/api/services/{service_id}/`
- `GET` `/api/vehicles/{vehicle_id}/maintenance-costs/?year={year}`

The annual maintenance-cost endpoint requires a `year` parameter from 1
through 9999.

## Deployment

Deployment guidance for Vercel, Render, and Supabase is in
[`DEPLOYMENT.md`](./DEPLOYMENT.md).
