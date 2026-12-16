
from django.contrib import admin
from django.urls import include, path
from django.contrib.auth import views as auth_views
from maintenance import views

urlpatterns = [
    path("", views.home, name="home"),
    path("accounts/register/", views.register, name="register"),
    path(
        "accounts/login/",
        auth_views.LoginView.as_view(
            template_name="maintenance/login.html",
            redirect_authenticated_user=True,
        ),
        name="login",
    ),
    path(
        "accounts/logout/",
        auth_views.LogoutView.as_view(),
        name="logout",
    ),
    path("vehicles/add/", views.add_vehicle, name="vehicle-add"),
    path("services/add/", views.add_service, name="service-add"),
    path(
        "provider/invoices/",
        views.provider_invoices,
        name="provider-invoices",
    ),
    path(
        "provider/invoices/<int:invoice_id>/mark-paid/",
        views.mark_invoice_paid,
        name="invoice-mark-paid",
    ),
    path(
        "invoices/<int:invoice_id>/",
        views.invoice_detail,
        name="invoice-detail",
    ),
    path('admin/', admin.site.urls),
    path('api/', include('maintenance.urls')),
]
