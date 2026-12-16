
import os
import jwt

from uuid import UUID
from rest_framework.authentication import BaseAuthentication
from rest_framework.exceptions import AuthenticationFailed


SUPABASE_URL = os.environ["SUPABASE_URL"].rstrip("/")
ISSUER = f"{SUPABASE_URL}/auth/v1"
JWKS_URL = f"{ISSUER}/.well-known/jwks.json"

jwks_client = jwt.PyJWKClient(JWKS_URL)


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
            signing_key = jwks_client.get_signing_key_from_jwt(token)

            payload = jwt.decode(
                token,
                signing_key.key,
                algorithms=["ES256"],
                audience="authenticated",
                issuer=ISSUER,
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
