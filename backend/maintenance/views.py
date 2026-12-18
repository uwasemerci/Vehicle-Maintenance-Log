from decimal import Decimal

from django.contrib import messages
from django.contrib.auth import login
from django.contrib.auth.decorators import login_required
from django.core.exceptions import PermissionDenied
from django.db import IntegrityError, transaction
from django.db.models import Sum
from django.http import Http404
from django.shortcuts import get_object_or_404, redirect, render
from django.utils import timezone
from django.views.decorators.http import require_POST
from rest_framework import serializers, status
from rest_framework.authtoken.models import Token
from rest_framework.decorators import api_view
from rest_framework.permissions import AllowAny, IsAuthenticated
from rest_framework.response import Response
from rest_framework.views import APIView

from .authentication import SupabaseAuthentication
from .forms import InvoiceForm, RegistrationForm, ServiceForm, VehicleForm
from .models import (
    AccountProfile,
    Invoice,
    MechanicVehicleAssignment,
    Service,
    Vehicle,
)
from .serializers import (
    AccountProfileSerializer,
    InvoiceSerializer,
    LoginSerializer,
    MechanicVehicleAssignmentSerializer,
    RegistrationSerializer,
    ServiceSerializer,
    VehicleSerializer,
)


OWNER_ROLE = "owner"
MECHANIC_ROLE = "mechanic"
ADMIN_ROLE = "admin"


def _supabase_user_role(request):
    claims = request.auth
    app_metadata = claims.get("app_metadata", {}) if isinstance(claims, dict) else {}
    if not isinstance(app_metadata, dict):
        return None

    role = app_metadata.get("user_role", OWNER_ROLE)
    if role in (OWNER_ROLE, MECHANIC_ROLE, ADMIN_ROLE):
        return role
    return None


def _require_owner_role(request):
    if _supabase_user_role(request) not in (OWNER_ROLE, ADMIN_ROLE):
        raise PermissionDenied(
            "Only vehicle owners or platform admins can perform this action."
        )


def _require_admin_role(request):
    if _supabase_user_role(request) != ADMIN_ROLE:
        raise PermissionDenied("Only platform admins can perform this action.")


def _accessible_vehicles(request, for_update=False):
    role = _supabase_user_role(request)
    vehicles = (
        Vehicle.objects.select_for_update()
        if for_update
        else Vehicle.objects.all()
    )
    if role == OWNER_ROLE:
        return vehicles.filter(owner_id=request.user.id)
    if role == MECHANIC_ROLE:
        assignments = MechanicVehicleAssignment.objects.filter(
            mechanic_id=request.user.id
        )
        return vehicles.filter(pk__in=assignments.values("vehicle_id"))
    if role == ADMIN_ROLE:
        return vehicles
    raise PermissionDenied("A valid application role is required.")


def _accessible_vehicle(request, pk, for_update=False):
    return get_object_or_404(
        _accessible_vehicles(request, for_update=for_update),
        pk=pk,
    )


def home(request):
    context = {}
    if request.user.is_authenticated:
        profile, _ = AccountProfile.objects.get_or_create(user=request.user)
        if request.user.is_superuser:
            vehicles = Vehicle.objects.all()
            invoices = Invoice.objects.all()
        else:
            vehicles = Vehicle.objects.filter(owner_id=profile.owner_id)
            invoices = Invoice.objects.filter(
                vehicle__owner_id=profile.owner_id
            )
        vehicles = vehicles.prefetch_related("services", "invoices").order_by(
            "plate"
        )
        invoices = invoices.select_related("vehicle")
        context.update(
            {
                "vehicles": vehicles,
                "invoices": invoices,
                "vehicle_form": VehicleForm(),
                "service_form": ServiceForm(
                    owner_id=profile.owner_id,
                    all_vehicles=request.user.is_superuser,
                ),
            }
        )
    return render(request, "maintenance/home.html", context)


def register(request):
    if request.user.is_authenticated:
        return redirect("home")

    form = RegistrationForm(
        request.POST if request.method == "POST" else None
    )
    if request.method == "POST" and form.is_valid():
        user = form.save()
        login(request, user)
        return redirect("home")

    return render(request, "maintenance/register.html", {"form": form})


@login_required
@require_POST
def add_vehicle(request):
    profile, _ = AccountProfile.objects.get_or_create(user=request.user)
    form = VehicleForm(request.POST)
    if form.is_valid():
        vehicle = form.save(commit=False)
        vehicle.owner_id = profile.owner_id
        vehicle.save()
        messages.success(request, "Vehicle added.")
    else:
        messages.error(request, form.errors.as_text())
    return redirect("home")


@login_required
@require_POST
def add_service(request):
    profile, _ = AccountProfile.objects.get_or_create(user=request.user)
    form = ServiceForm(
        request.POST,
        owner_id=profile.owner_id,
        all_vehicles=request.user.is_superuser,
    )
    if form.is_valid():
        form.save()
        messages.success(request, "Service record added.")
    else:
        messages.error(request, form.errors.as_text())
    return redirect("home")


@login_required
def provider_invoices(request):
    if not request.user.is_staff:
        raise PermissionDenied

    form = InvoiceForm(request.POST if request.method == "POST" else None)
    if request.method == "POST" and form.is_valid():
        invoice = form.save(commit=False)
        invoice.created_by = request.user
        invoice.save()
        messages.success(request, f"Invoice {invoice.reference} created.")
        return redirect("provider-invoices")

    invoices = Invoice.objects.select_related("vehicle", "created_by")
    return render(
        request,
        "maintenance/provider_invoices.html",
        {"form": form, "invoices": invoices},
    )


@login_required
@require_POST
def mark_invoice_paid(request, invoice_id):
    if not request.user.is_staff:
        raise PermissionDenied

    invoice = get_object_or_404(Invoice, pk=invoice_id)
    if invoice.status == Invoice.Status.PENDING:
        invoice.status = Invoice.Status.PAID
        invoice.paid_at = timezone.now()
        invoice.save(update_fields=["status", "paid_at"])
        messages.success(request, f"Invoice {invoice.reference} marked paid.")
    return redirect("provider-invoices")


@login_required
def invoice_detail(request, invoice_id):
    invoice = get_object_or_404(
        Invoice.objects.select_related("vehicle", "created_by"),
        pk=invoice_id,
    )
    if not request.user.is_staff:
        try:
            profile = request.user.vehicle_profile
        except AccountProfile.DoesNotExist as exc:
            raise Http404 from exc
        if invoice.vehicle.owner_id != profile.owner_id:
            raise Http404

    return render(request, "maintenance/invoice_detail.html", {"invoice": invoice})


# API Home
@api_view(["GET"])
def api_home(request):
    return Response({
        "message": "Vehicle Maintenance Log API is working!",
        "status": "success"
    })


class RegistrationView(APIView):
    permission_classes = [AllowAny]

    def post(self, request):
        serializer = RegistrationSerializer(
            data=request.data,
            context={"request": request},
        )
        serializer.is_valid(raise_exception=True)
        user = serializer.save()
        token, _ = Token.objects.get_or_create(user=user)

        return Response(
            {"token": token.key, "user": serializer.data},
            status=status.HTTP_201_CREATED,
        )


class LoginView(APIView):
    permission_classes = [AllowAny]

    def post(self, request):
        serializer = LoginSerializer(
            data=request.data,
            context={"request": request},
        )
        serializer.is_valid(raise_exception=True)
        user = serializer.validated_data["user"]
        token, _ = Token.objects.get_or_create(user=user)

        return Response(
            {
                "token": token.key,
                "user": {
                    "id": user.pk,
                    "username": user.get_username(),
                    "email": user.email,
                },
            }
        )


# Protected Vehicles API


class VehicleListView(APIView):
    authentication_classes = [SupabaseAuthentication]
    permission_classes = [IsAuthenticated]

    # Retrieve vehicles belonging to the logged-in user
    def get(self, request):
        vehicles = _accessible_vehicles(request).order_by("id")

        serializer = VehicleSerializer(vehicles, many=True)

        return Response(serializer.data)

    # Register a new vehicle
    def post(self, request):
        _require_owner_role(request)
        serializer = VehicleSerializer(data=request.data)

        if serializer.is_valid():
            try:
                with transaction.atomic():
                    serializer.save(owner_id=request.user.id)
            except IntegrityError:
                return Response(
                    {"detail": "Vehicle conflicts with existing data."},
                    status=status.HTTP_409_CONFLICT,
                )

            return Response(
                serializer.data,
                status=status.HTTP_201_CREATED
            )

        return Response(
            serializer.errors,
            status=status.HTTP_400_BAD_REQUEST
        )

class VehicleDetailView(APIView):
    authentication_classes = [SupabaseAuthentication]
    permission_classes = [IsAuthenticated]

    # Retrieve a specific vehicle
    def get(self, request, pk):
        vehicle = _accessible_vehicle(request, pk)

        serializer = VehicleSerializer(vehicle)

        return Response(serializer.data)

    # Update vehicle information
    def patch(self, request, pk):
        _require_owner_role(request)
        vehicle = _accessible_vehicle(request, pk)

        serializer = VehicleSerializer(
            vehicle,
            data=request.data,
            partial=True
        )

        if serializer.is_valid():
            try:
                with transaction.atomic():
                    serializer.save()
            except IntegrityError:
                return Response(
                    {"detail": "Vehicle conflicts with existing data."},
                    status=status.HTTP_409_CONFLICT,
                )

            return Response(
                serializer.data,
                status=status.HTTP_200_OK
            )

        return Response(
            serializer.errors,
            status=status.HTTP_400_BAD_REQUEST
        )

    def delete(self, request, pk):
        _require_owner_role(request)
        vehicle = _accessible_vehicle(request, pk)

        try:
            with transaction.atomic():
                vehicle.delete()
        except IntegrityError:
            return Response(
                {"detail": "Vehicle cannot be deleted while related records exist."},
                status=status.HTTP_409_CONFLICT,
            )

        return Response(
            status=status.HTTP_204_NO_CONTENT
        )


class VehicleServicesView(APIView):
    authentication_classes = [SupabaseAuthentication]
    permission_classes = [IsAuthenticated]

    def get(self, request, vehicle_pk):
        vehicle = _accessible_vehicle(request, vehicle_pk)
        services = Service.objects.filter(vehicle=vehicle).order_by(
            "service_date",
            "id",
        )
        serializer = ServiceSerializer(services, many=True)
        return Response(serializer.data)

    def post(self, request, vehicle_pk):
        try:
            with transaction.atomic():
                vehicle = _accessible_vehicle(
                    request,
                    vehicle_pk,
                    for_update=True,
                )
                serializer = ServiceSerializer(
                    data=request.data,
                    context={"vehicle": vehicle},
                )
                if not serializer.is_valid():
                    return Response(
                        serializer.errors,
                        status=status.HTTP_400_BAD_REQUEST,
                    )
                service = serializer.save(vehicle=vehicle)
        except IntegrityError:
            return Response(
                {"detail": "Service conflicts with existing data."},
                status=status.HTTP_409_CONFLICT,
            )

        return Response(
            ServiceSerializer(service).data,
            status=status.HTTP_201_CREATED,
        )


class ServiceDetailView(APIView):
    authentication_classes = [SupabaseAuthentication]
    permission_classes = [IsAuthenticated]

    def get_object(self, request, pk):
        service = get_object_or_404(
            Service.objects.select_related("vehicle"),
            pk=pk,
        )
        _accessible_vehicle(request, service.vehicle_id)
        return service

    def get(self, request, pk):
        service = self.get_object(request, pk)
        serializer = ServiceSerializer(service)
        return Response(serializer.data)

    def patch(self, request, pk):
        service = self.get_object(request, pk)
        try:
            with transaction.atomic():
                vehicle = _accessible_vehicle(
                    request,
                    service.vehicle_id,
                    for_update=True,
                )
                service = get_object_or_404(
                    Service.objects.select_for_update(),
                    pk=pk,
                    vehicle=vehicle,
                )
                serializer = ServiceSerializer(
                    service,
                    data=request.data,
                    partial=True,
                )
                if not serializer.is_valid():
                    return Response(
                        serializer.errors,
                        status=status.HTTP_400_BAD_REQUEST,
                    )
                serializer.save()
        except IntegrityError:
            return Response(
                {"detail": "Service conflicts with existing data."},
                status=status.HTTP_409_CONFLICT,
            )

        return Response(serializer.data, status=status.HTTP_200_OK)

    def delete(self, request, pk):
        _require_owner_role(request)
        service = self.get_object(request, pk)
        try:
            with transaction.atomic():
                _accessible_vehicle(
                    request,
                    service.vehicle_id,
                    for_update=True,
                )
                service = get_object_or_404(
                    Service.objects.select_for_update(),
                    pk=pk,
                    vehicle_id=service.vehicle_id,
                )
                service.delete()
        except IntegrityError:
            return Response(
                {"detail": "Service could not be deleted because of a data conflict."},
                status=status.HTTP_409_CONFLICT,
            )

        return Response(status=status.HTTP_204_NO_CONTENT)


class VehicleMaintenanceCostView(APIView):
    authentication_classes = [SupabaseAuthentication]
    permission_classes = [IsAuthenticated]

    def get(self, request, vehicle_pk):
        vehicle = _accessible_vehicle(request, vehicle_pk)
        year_value = request.query_params.get("year")
        if year_value is None:
            return Response(
                {"year": ["This query parameter is required."]},
                status=status.HTTP_400_BAD_REQUEST,
            )

        try:
            year = serializers.IntegerField(
                min_value=1,
                max_value=9999,
            ).run_validation(year_value)
        except serializers.ValidationError as exc:
            return Response(
                {"year": exc.detail},
                status=status.HTTP_400_BAD_REQUEST,
            )

        total_cost = Service.objects.filter(
            vehicle=vehicle,
            service_date__year=year,
        ).aggregate(total=Sum("cost"))["total"]

        return Response(
            {
                "vehicle_id": vehicle.pk,
                "year": year,
                "total_maintenance_cost": format(
                    total_cost if total_cost is not None else Decimal("0.00"),
                    ".2f",
                ),
            }
        )


class InvoiceListView(APIView):
    authentication_classes = [SupabaseAuthentication]
    permission_classes = [IsAuthenticated]

    def get(self, request):
        _require_admin_role(request)
        serializer = InvoiceSerializer(
            Invoice.objects.select_related("vehicle", "created_by").all(),
            many=True,
        )
        return Response(serializer.data)

    def post(self, request):
        _require_admin_role(request)
        serializer = InvoiceSerializer(data=request.data)
        serializer.is_valid(raise_exception=True)
        serializer.save()
        return Response(serializer.data, status=status.HTTP_201_CREATED)


class InvoiceDetailView(APIView):
    authentication_classes = [SupabaseAuthentication]
    permission_classes = [IsAuthenticated]

    def get_object(self, request, pk):
        _require_admin_role(request)
        return get_object_or_404(
            Invoice.objects.select_related("vehicle", "created_by"),
            pk=pk,
        )

    def get(self, request, pk):
        return Response(InvoiceSerializer(self.get_object(request, pk)).data)

    def patch(self, request, pk):
        invoice = self.get_object(request, pk)
        serializer = InvoiceSerializer(invoice, data=request.data, partial=True)
        serializer.is_valid(raise_exception=True)
        serializer.save()
        return Response(serializer.data)

    def delete(self, request, pk):
        self.get_object(request, pk).delete()
        return Response(status=status.HTTP_204_NO_CONTENT)


class AccountProfileListView(APIView):
    authentication_classes = [SupabaseAuthentication]
    permission_classes = [IsAuthenticated]

    def get(self, request):
        _require_admin_role(request)
        serializer = AccountProfileSerializer(
            AccountProfile.objects.select_related("user").all(),
            many=True,
        )
        return Response(serializer.data)

    def post(self, request):
        _require_admin_role(request)
        serializer = AccountProfileSerializer(data=request.data)
        serializer.is_valid(raise_exception=True)
        serializer.save()
        return Response(serializer.data, status=status.HTTP_201_CREATED)


class AccountProfileDetailView(APIView):
    authentication_classes = [SupabaseAuthentication]
    permission_classes = [IsAuthenticated]

    def get_object(self, request, pk):
        _require_admin_role(request)
        return get_object_or_404(
            AccountProfile.objects.select_related("user"),
            pk=pk,
        )

    def get(self, request, pk):
        return Response(AccountProfileSerializer(self.get_object(request, pk)).data)

    def patch(self, request, pk):
        profile = self.get_object(request, pk)
        serializer = AccountProfileSerializer(
            profile,
            data=request.data,
            partial=True,
        )
        serializer.is_valid(raise_exception=True)
        serializer.save()
        return Response(serializer.data)

    def delete(self, request, pk):
        self.get_object(request, pk).delete()
        return Response(status=status.HTTP_204_NO_CONTENT)


class AssignmentListView(APIView):
    authentication_classes = [SupabaseAuthentication]
    permission_classes = [IsAuthenticated]

    def get(self, request):
        _require_admin_role(request)
        serializer = MechanicVehicleAssignmentSerializer(
            MechanicVehicleAssignment.objects.select_related("vehicle").all(),
            many=True,
        )
        return Response(serializer.data)

    def post(self, request):
        _require_admin_role(request)
        serializer = MechanicVehicleAssignmentSerializer(data=request.data)
        serializer.is_valid(raise_exception=True)
        serializer.save()
        return Response(serializer.data, status=status.HTTP_201_CREATED)


class AssignmentDetailView(APIView):
    authentication_classes = [SupabaseAuthentication]
    permission_classes = [IsAuthenticated]

    def get_object(self, request, pk):
        _require_admin_role(request)
        return get_object_or_404(
            MechanicVehicleAssignment.objects.select_related("vehicle"),
            pk=pk,
        )

    def get(self, request, pk):
        return Response(
            MechanicVehicleAssignmentSerializer(
                self.get_object(request, pk)
            ).data
        )

    def patch(self, request, pk):
        assignment = self.get_object(request, pk)
        serializer = MechanicVehicleAssignmentSerializer(
            assignment,
            data=request.data,
            partial=True,
        )
        serializer.is_valid(raise_exception=True)
        serializer.save()
        return Response(serializer.data)

    def delete(self, request, pk):
        self.get_object(request, pk).delete()
        return Response(status=status.HTTP_204_NO_CONTENT)
