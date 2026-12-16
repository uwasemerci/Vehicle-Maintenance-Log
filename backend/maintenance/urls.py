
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
]
