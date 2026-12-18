from django import forms
from django.contrib.auth import get_user_model
from django.contrib.auth.forms import UserCreationForm

from .models import Invoice, Service, Vehicle


class RegistrationForm(UserCreationForm):
    class Meta(UserCreationForm.Meta):
        model = get_user_model()
        fields = ("username", "email")


class VehicleForm(forms.ModelForm):
    class Meta:
        model = Vehicle
        fields = ("plate", "model")


class ServiceForm(forms.ModelForm):
    vehicle = forms.ModelChoiceField(
        queryset=Vehicle.objects.none(),
        label="Vehicle",
    )
    km = forms.IntegerField(
        min_value=0,
        label="Odometer reading (km)",
        help_text="Read the total distance shown on the vehicle dashboard.",
    )
    cost = forms.DecimalField(
        min_value=0,
        max_digits=12,
        decimal_places=2,
        label="Amount paid",
        help_text="Record the amount from your receipt; this is not an invoice.",
    )

    class Meta:
        model = Service
        fields = ("vehicle", "service_date", "km", "cost")
        widgets = {
            "service_date": forms.DateInput(attrs={"type": "date"}),
        }

    def __init__(self, *args, owner_id, all_vehicles=False, **kwargs):
        super().__init__(*args, **kwargs)
        vehicles = Vehicle.objects.all() if all_vehicles else Vehicle.objects.filter(
            owner_id=owner_id
        )
        self.fields["vehicle"].queryset = vehicles.order_by("plate")


class InvoiceForm(forms.ModelForm):
    amount = forms.DecimalField(
        min_value=0.01,
        max_digits=12,
        decimal_places=2,
    )

    class Meta:
        model = Invoice
        fields = ("vehicle", "description", "amount", "due_date")
        widgets = {
            "description": forms.Textarea(attrs={"rows": 3}),
            "due_date": forms.DateInput(attrs={"type": "date"}),
        }

    def __init__(self, *args, **kwargs):
        super().__init__(*args, **kwargs)
        self.fields["vehicle"].queryset = Vehicle.objects.order_by("plate")
