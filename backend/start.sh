#!/usr/bin/env sh

set -eu

printf '%s\n' '[STARTUP] Beginning Django startup'
printf '%s\n' '[STARTUP] Running database migrations'
python manage.py migrate --no-input
printf '%s\n' '[STARTUP] SUCCESS: Database migrations complete'

printf '%s\n' '[STARTUP] Checking superuser configuration'
python manage.py create_superuser_from_env
printf '%s\n' '[STARTUP] SUCCESS: Superuser configuration checked'

printf '%s\n' '[STARTUP] SUCCESS: Django startup complete'
printf '%s\n' '[STARTUP] Starting Gunicorn with access logs enabled'
exec gunicorn config.wsgi:application \
    --bind "0.0.0.0:${PORT:-8000}" \
    --workers 2 \
    --access-logfile - \
    --error-logfile - \
    --capture-output \
    --log-level info
