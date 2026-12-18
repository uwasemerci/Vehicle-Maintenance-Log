import logging

from django.http import JsonResponse


logger = logging.getLogger("django.request")


class APIErrorMiddleware:
    def __init__(self, get_response):
        self.get_response = get_response

    def __call__(self, request):
        return self.get_response(request)

    def process_exception(self, request, exception):
        if not request.path.startswith("/api/"):
            return None

        logger.error(
            "Unhandled exception in API request %s",
            request.path,
            exc_info=(
                type(exception),
                exception,
                exception.__traceback__,
            ),
        )
        return JsonResponse(
            {"detail": "Internal server error."},
            status=500,
        )
