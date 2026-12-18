from django.contrib import admin

from .models import (
    AccountProfile,
    Invoice,
    MechanicVehicleAssignment,
    Service,
    Vehicle,
)


admin.site.register(AccountProfile)
admin.site.register(Invoice)
admin.site.register(MechanicVehicleAssignment)
admin.site.register(Service)
admin.site.register(Vehicle)
