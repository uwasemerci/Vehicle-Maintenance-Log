
from django.urls import path
from . import views

urlpatterns = [
    path("", views.api_home, name="api-home"),

    path(
        "auth/register/",
        views.RegistrationView.as_view(),
        name="api-register"
    ),

    path(
        "auth/login/",
        views.LoginView.as_view(),
        name="api-login"
    ),

    path(
        "vehicles/",
        views.VehicleListView.as_view(),
        name="vehicle-list"
    ),

    path(
        "vehicles/<int:pk>/",
        views.VehicleDetailView.as_view(),
        name="vehicle-detail"
    ),
    path(
        "vehicles/<int:vehicle_pk>/services/",
        views.VehicleServicesView.as_view(),
        name="vehicle-services",
    ),
    path(
        "services/<int:pk>/",
        views.ServiceDetailView.as_view(),
        name="service-detail",
    ),
    path(
        "vehicles/<int:vehicle_pk>/maintenance-costs/",
        views.VehicleMaintenanceCostView.as_view(),
        name="vehicle-maintenance-costs",
    ),
    path("invoices/", views.InvoiceListView.as_view(), name="invoice-list"),
    path(
        "invoices/<int:pk>/",
        views.InvoiceDetailView.as_view(),
        name="invoice-detail-api",
    ),
    path(
        "account-profiles/",
        views.AccountProfileListView.as_view(),
        name="account-profile-list",
    ),
    path(
        "account-profiles/<int:pk>/",
        views.AccountProfileDetailView.as_view(),
        name="account-profile-detail",
    ),
    path(
        "assignments/",
        views.AssignmentListView.as_view(),
        name="assignment-list",
    ),
    path(
        "assignments/<int:pk>/",
        views.AssignmentDetailView.as_view(),
        name="assignment-detail",
    ),
]
