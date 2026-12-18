#!/usr/bin/env sh

set -eu

python manage.py migrate --no-input
python manage.py create_superuser_from_env

exec gunicorn config.wsgi:application \
    --bind "0.0.0.0:${PORT:-8000}" \
    --workers 2
