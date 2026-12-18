
from decimal import Decimal

from django.contrib.auth import authenticate, get_user_model
from django.contrib.auth.password_validation import validate_password
from django.db.models import Max, Min, Q
from rest_framework import serializers
from rest_framework.exceptions import AuthenticationFailed

from .models import (
    AccountProfile,
    Invoice,
    MechanicVehicleAssignment,
    Service,
    Vehicle,
)


class RegistrationSerializer(serializers.ModelSerializer):
    password = serializers.CharField(write_only=True, min_length=8)

    class Meta:
        model = get_user_model()
        fields = ["id", "username", "email", "password"]
        read_only_fields = ["id"]
        extra_kwargs = {
            "email": {"required": False, "allow_blank": True, "default": ""},
        }

    def validate_password(self, value):
        user = get_user_model()(
            username=self.initial_data.get("username", ""),
            email=self.initial_data.get("email", ""),
        )
        validate_password(value, user)
        return value

    def create(self, validated_data):
        return get_user_model().objects.create_user(**validated_data)


class LoginSerializer(serializers.Serializer):
    username = serializers.CharField()
    password = serializers.CharField(write_only=True, trim_whitespace=False)

    def validate(self, attrs):
        user = authenticate(
            request=self.context.get("request"),
            username=attrs["username"],
            password=attrs["password"],
        )
        if user is None:
            raise AuthenticationFailed("Invalid username or password.")
        if not user.is_active:
            raise AuthenticationFailed("This account is inactive.")

        attrs["user"] = user
        return attrs


class VehicleSerializer(serializers.ModelSerializer):
    class Meta:
        model = Vehicle
        fields = ["id", "plate", "model"]


class ServiceSerializer(serializers.ModelSerializer):
    vehicle = serializers.PrimaryKeyRelatedField(read_only=True)
    km = serializers.IntegerField(min_value=0)
    cost = serializers.DecimalField(
        max_digits=12,
        decimal_places=2,
        min_value=Decimal("0"),
    )
    next_service_date = serializers.SerializerMethodField()

    class Meta:
        model = Service
        fields = [
            "id",
            "vehicle",
            "service_date",
            "km",
            "cost",
            "next_service_date",
        ]
        read_only_fields = ["id", "vehicle", "next_service_date"]

    def get_next_service_date(self, service):
        return service.next_service_date

    def validate(self, attrs):
        vehicle = self.context.get("vehicle")
        if vehicle is None and self.instance is not None:
            vehicle = self.instance.vehicle

        service_date = attrs.get(
            "service_date",
            self.instance.service_date if self.instance is not None else None,
        )
        km = attrs.get("km", self.instance.km if self.instance is not None else None)
        if vehicle is None or service_date is None or km is None:
            return attrs
        records = Service.objects.filter(vehicle=vehicle)
        if self.instance is None:
            previous_records = records.filter(service_date__lte=service_date)
            later_records = records.filter(service_date__gt=service_date)
        else:
            records = records.exclude(pk=self.instance.pk)
            previous_records = records.filter(
                Q(service_date__lt=service_date)
                | Q(service_date=service_date, pk__lt=self.instance.pk)
            )
            later_records = records.filter(
                Q(service_date__gt=service_date)
                | Q(service_date=service_date, pk__gt=self.instance.pk)
            )

        previous_km = previous_records.aggregate(max_km=Max("km"))["max_km"]
        if previous_km is not None and km < previous_km:
            raise serializers.ValidationError(
                {"km": "Mileage cannot be less than an earlier service record."}
            )

        later_km = later_records.aggregate(min_km=Min("km"))["min_km"]
        if later_km is not None and km > later_km:
            raise serializers.ValidationError(
                {"km": "Mileage cannot be greater than a later service record."}
            )

        return attrs


class InvoiceSerializer(serializers.ModelSerializer):
    reference = serializers.CharField(read_only=True)

    class Meta:
        model = Invoice
        fields = [
            "id",
            "vehicle",
            "created_by",
            "description",
            "amount",
            "due_date",
            "status",
            "issued_at",
            "paid_at",
            "reference",
        ]
        read_only_fields = ["id", "issued_at", "reference"]


class AccountProfileSerializer(serializers.ModelSerializer):
    owner_id = serializers.UUIDField()

    class Meta:
        model = AccountProfile
        fields = ["id", "user", "owner_id"]
        read_only_fields = ["id"]


class MechanicVehicleAssignmentSerializer(serializers.ModelSerializer):
    class Meta:
        model = MechanicVehicleAssignment
        fields = ["id", "mechanic_id", "vehicle", "created_at"]
        read_only_fields = ["id", "created_at"]
