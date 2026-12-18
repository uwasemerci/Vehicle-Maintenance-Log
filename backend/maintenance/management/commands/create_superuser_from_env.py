import os

from django.contrib.auth import get_user_model
from django.core.management.base import BaseCommand, CommandError


class Command(BaseCommand):
    help = 'Create a Django superuser from environment variables.'

    def handle(self, *args, **options):
        if os.getenv('CREATE_SUPERUSER', '').strip().lower() not in (
            '1',
            'true',
            'yes',
            'on',
        ):
            self.stdout.write(
                self.style.NOTICE(
                    'CREATE_SUPERUSER is disabled; skipping superuser creation.'
                )
            )
            return

        username = os.getenv('DJANGO_SUPERUSER_USERNAME')
        password = os.getenv('DJANGO_SUPERUSER_PASSWORD')
        email = os.getenv('DJANGO_SUPERUSER_EMAIL', '')

        if not username or not password:
            raise CommandError(
                'CREATE_SUPERUSER requires DJANGO_SUPERUSER_USERNAME '
                'and DJANGO_SUPERUSER_PASSWORD.'
            )

        user_model = get_user_model()
        if user_model.objects.filter(username=username).exists():
            self.stdout.write(
                self.style.WARNING(
                    f'Superuser "{username}" already exists; skipping creation.'
                )
            )
            return

        user_model.objects.create_superuser(
            username=username,
            email=email,
            password=password,
        )
        self.stdout.write(
            self.style.SUCCESS(f'Created superuser "{username}".')
        )
