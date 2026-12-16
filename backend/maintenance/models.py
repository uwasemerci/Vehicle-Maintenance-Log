
import calendar
import uuid

from django.conf import settings
from django.db import models
from django.utils import timezone


class AccountProfile(models.Model):
    user = models.OneToOneField(
        settings.AUTH_USER_MODEL,
        on_delete=models.CASCADE,
        related_name="vehicle_profile",
    )
    owner_id = models.UUIDField(default=uuid.uuid4, unique=True, editable=False)


class Invoice(models.Model):
    class Status(models.TextChoices):
        PENDING = "pending", "Pending"
        PAID = "paid", "Paid"

    vehicle = models.ForeignKey(
        "maintenance.Vehicle",
        on_delete=models.PROTECT,
        db_constraint=False,
        related_name="invoices",
    )
    created_by = models.ForeignKey(
        settings.AUTH_USER_MODEL,
        on_delete=models.PROTECT,
        related_name="issued_invoices",
    )
    description = models.CharField(max_length=255)
    amount = models.DecimalField(max_digits=12, decimal_places=2)
    due_date = models.DateField(null=True, blank=True)
    status = models.CharField(
        max_length=10,
        choices=Status.choices,
        default=Status.PENDING,
    )
    issued_at = models.DateTimeField(auto_now_add=True)
    paid_at = models.DateTimeField(null=True, blank=True)

    class Meta:
        ordering = ["-issued_at", "-pk"]

    @property
    def reference(self):
        return f"INV-{self.pk:06d}"


class Vehicle(models.Model):
    id = models.BigAutoField(primary_key=True)
    plate = models.CharField(max_length=20, unique=True)
    model = models.CharField(max_length=100)
    owner_id = models.UUIDField()

    class Meta:
        managed = False
        db_table = "vehicles"

    def __str__(self):
        return f"{self.plate} - {self.model}"


class MechanicVehicleAssignment(models.Model):
    id = models.BigAutoField(primary_key=True)
    mechanic_id = models.UUIDField()
    vehicle = models.ForeignKey(
        Vehicle,
        on_delete=models.CASCADE,
        db_column="vehicle_id",
        db_constraint=False,
        related_name="mechanic_assignments",
    )
    created_at = models.DateTimeField(default=timezone.now)

    class Meta:
        managed = False
        db_table = "mechanic_vehicle_assignments"


class Service(models.Model):
    id = models.BigAutoField(primary_key=True)
    vehicle = models.ForeignKey(
        Vehicle,
        on_delete=models.CASCADE,
        db_column="vehicle_id",
        related_name="services",
    )
    service_date = models.DateField()
    km = models.IntegerField()
    cost = models.DecimalField(max_digits=12, decimal_places=2)

    class Meta:
        managed = False
        db_table = "services"

    @property
    def next_service_date(self):
        target_month = self.service_date.month - 1 + 6
        year = self.service_date.year + target_month // 12
        month = target_month % 12 + 1
        day = min(
            self.service_date.day,
            calendar.monthrange(year, month)[1],
        )
        return self.service_date.replace(year=year, month=month, day=day)

    def __str__(self):
        return f"{self.vehicle.plate} - {self.service_date}"
