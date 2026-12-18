
import os
import jwt

from functools import lru_cache
from uuid import UUID
from rest_framework.authentication import BaseAuthentication
from rest_framework.exceptions import AuthenticationFailed


@lru_cache(maxsize=1)
def _get_supabase_configuration():
    supabase_url = os.getenv("SUPABASE_URL")
    if not supabase_url:
        raise AuthenticationFailed("SUPABASE_URL is not configured.")

    issuer = f"{supabase_url.rstrip('/')}/auth/v1"
    jwks_url = f"{issuer}/.well-known/jwks.json"
    return jwt.PyJWKClient(jwks_url), issuer


class SupabaseUser:
    def __init__(self, user_id):
        self.id = user_id
        self.pk = user_id
        self.is_authenticated = True
        self.is_anonymous = False


class SupabaseAuthentication(BaseAuthentication):

    def authenticate(self, request):
        auth_header = request.headers.get("Authorization", "")

        if not auth_header:
            return None

        parts = auth_header.split()

        if len(parts) != 2 or parts[0].lower() != "bearer":
            raise AuthenticationFailed("Invalid authorization header.")

        token = parts[1]

        try:
            jwks_client, issuer = _get_supabase_configuration()
            signing_key = jwks_client.get_signing_key_from_jwt(token)

            payload = jwt.decode(
                token,
                signing_key.key,
                algorithms=["ES256"],
                audience="authenticated",
                issuer=issuer,
                options={
                    "require": ["exp", "sub", "iss", "aud"]
                },
            )

            user_id = UUID(payload["sub"])

            if payload.get("role") != "authenticated":
                raise AuthenticationFailed("Invalid user role.")

            return SupabaseUser(user_id), payload

        except (jwt.PyJWTError, ValueError, TypeError):
            raise AuthenticationFailed("Invalid or expired access token.")

    def authenticate_header(self, request):
        return "Bearer"
