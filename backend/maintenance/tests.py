from decimal import Decimal
from unittest.mock import patch
from uuid import uuid4

from django.contrib.auth import get_user_model
from django.db import IntegrityError, connection
from django.test import SimpleTestCase, TransactionTestCase, override_settings
from django.urls import path
from rest_framework.test import APIClient, APITestCase

from .authentication import SupabaseUser
from .models import (
    AccountProfile,
    Invoice,
    MechanicVehicleAssignment,
    Service,
    Vehicle,
)


def _raise_unhandled_test_error(request):
    raise RuntimeError("test-only server exception")


urlpatterns = [path("api/vehicles/", _raise_unhandled_test_error)]


class HomeRedirectTests(SimpleTestCase):
    def test_homepage_offers_account_creation_and_login(self):
        response = self.client.get("/")
        self.assertEqual(response.status_code, 200)
        self.assertContains(response, 'href="/accounts/register/"')
        self.assertContains(response, 'href="/accounts/login/"')


@override_settings(DEBUG=False, ROOT_URLCONF="maintenance.tests")
class ProductionErrorLoggingTests(SimpleTestCase):
    def test_unhandled_api_error_is_logged_and_returned_as_json(self):
        self.client.raise_request_exception = False

        with self.assertLogs("django.request", level="ERROR") as captured:
            response = self.client.get("/api/vehicles/")

        self.assertEqual(response.status_code, 500)
        self.assertEqual(response["Content-Type"], "application/json")
        self.assertEqual(
            response.json(),
            {"detail": "Internal server error."},
        )
        self.assertTrue(any(record.exc_info for record in captured.records))


class AuthenticationAPITests(APITestCase):
    password = "V3ry-unique!Passw0rd-2026"

    def test_registration_creates_user_and_returns_working_token(self):
        response = self.client.post(
            "/api/auth/register/",
            {
                "username": "new-driver",
                "email": "driver@example.com",
                "password": self.password,
            },
            format="json",
        )

        self.assertEqual(response.status_code, 201)
        self.assertIn("token", response.data)
        user = get_user_model().objects.get(username="new-driver")
        self.assertTrue(user.check_password(self.password))

        self.client.credentials(
            HTTP_AUTHORIZATION=f"Token {response.data['token']}"
        )
        vehicle_response = self.client.get("/api/vehicles/")
        self.assertEqual(vehicle_response.status_code, 200)

    def test_login_returns_token_for_valid_credentials(self):
        get_user_model().objects.create_user(
            username="existing-driver",
            password=self.password,
        )

        response = self.client.post(
            "/api/auth/login/",
            {"username": "existing-driver", "password": self.password},
            format="json",
        )

        self.assertEqual(response.status_code, 200)
        self.assertIn("token", response.data)

    def test_login_rejects_invalid_password(self):
        get_user_model().objects.create_user(
            username="existing-driver",
            password=self.password,
        )

        response = self.client.post(
            "/api/auth/login/",
            {"username": "existing-driver", "password": "wrong-password"},
            format="json",
        )

        self.assertEqual(response.status_code, 401)
        self.assertEqual(
            response.data["detail"],
            "Invalid username or password.",
        )


class VehicleCrudAPITests(TransactionTestCase):
    @classmethod
    def setUpClass(cls):
        super().setUpClass()
        with connection.schema_editor() as schema_editor:
            schema_editor.create_model(Vehicle)
            schema_editor.create_model(Service)
            schema_editor.create_model(MechanicVehicleAssignment)

    @classmethod
    def tearDownClass(cls):
        with connection.schema_editor() as schema_editor:
            schema_editor.delete_model(MechanicVehicleAssignment)
            schema_editor.delete_model(Service)
            schema_editor.delete_model(Vehicle)
        super().tearDownClass()

    def setUp(self):
        MechanicVehicleAssignment.objects.all().delete()
        Service.objects.all().delete()
        Vehicle.objects.all().delete()
        self.client = APIClient()
        self.owner_id = uuid4()
        self.client.force_authenticate(user=SupabaseUser(self.owner_id))

    def make_vehicle(self, plate, owner_id=None):
        return Vehicle.objects.create(
            plate=plate,
            model="Test vehicle",
            owner_id=owner_id or self.owner_id,
        )

    def test_owner_can_register_vehicle(self):
        response = self.client.post(
            "/api/vehicles/",
            {"plate": "CRUD-CREATE", "model": "Created vehicle"},
            format="json",
        )

        self.assertEqual(response.status_code, 201)
        vehicle = Vehicle.objects.get(plate="CRUD-CREATE")
        self.assertEqual(vehicle.owner_id, self.owner_id)

    def test_editable_user_metadata_cannot_grant_mechanic_role(self):
        self.client.force_authenticate(
            user=SupabaseUser(self.owner_id),
            token={"user_metadata": {"user_role": "mechanic"}},
        )

        response = self.client.post(
            "/api/vehicles/",
            {"plate": "CRUD-OWNER-DEFAULT", "model": "Owner vehicle"},
            format="json",
        )

        self.assertEqual(response.status_code, 201)
        self.assertEqual(
            Vehicle.objects.get(plate="CRUD-OWNER-DEFAULT").owner_id,
            self.owner_id,
        )

    def test_editable_user_metadata_cannot_grant_admin_role(self):
        foreign_vehicle = self.make_vehicle("CRUD-ADMIN-METADATA", owner_id=uuid4())
        self.client.force_authenticate(
            user=SupabaseUser(self.owner_id),
            token={"user_metadata": {"user_role": "admin"}},
        )

        response = self.client.patch(
            f"/api/vehicles/{foreign_vehicle.pk}/",
            {"model": "Not allowed"},
            format="json",
        )

        self.assertEqual(response.status_code, 404)
        foreign_vehicle.refresh_from_db()
        self.assertEqual(foreign_vehicle.model, "Test vehicle")

    def test_platform_admin_can_manage_invoices_profiles_and_assignments(self):
        owner = get_user_model().objects.create_user(
            username="admin-managed-owner",
            password="test-password",
        )
        profile, _ = AccountProfile.objects.get_or_create(user=owner)
        vehicle = self.make_vehicle("CRUD-ADMIN-RESOURCES", owner_id=uuid4())
        invoice = Invoice.objects.create(
            vehicle=vehicle,
            created_by=owner,
            description="Admin managed invoice",
            amount="25.00",
        )
        assignment = MechanicVehicleAssignment.objects.create(
            mechanic_id=uuid4(),
            vehicle=vehicle,
        )
        self.client.force_authenticate(
            user=SupabaseUser(self.owner_id),
            token={"app_metadata": {"user_role": "admin"}},
        )

        invoice_response = self.client.patch(
            f"/api/invoices/{invoice.pk}/",
            {"status": Invoice.Status.PAID},
            format="json",
        )
        profile_response = self.client.patch(
            f"/api/account-profiles/{profile.pk}/",
            {"owner_id": str(uuid4())},
            format="json",
        )
        assignment_response = self.client.patch(
            f"/api/assignments/{assignment.pk}/",
            {"mechanic_id": str(uuid4())},
            format="json",
        )

        self.assertEqual(invoice_response.status_code, 200)
        self.assertEqual(profile_response.status_code, 200)
        self.assertEqual(assignment_response.status_code, 200)
        self.assertEqual(
            self.client.get("/api/invoices/").status_code,
            200,
        )
        self.assertEqual(
            self.client.get("/api/account-profiles/").status_code,
            200,
        )
        self.assertEqual(
            self.client.get("/api/assignments/").status_code,
            200,
        )

    def test_owner_can_retrieve_individual_vehicle(self):
        vehicle = self.make_vehicle("CRUD-GET")

        response = self.client.get(f"/api/vehicles/{vehicle.pk}/")

        self.assertEqual(response.status_code, 200)
        self.assertEqual(
            response.data,
            {"id": vehicle.pk, "plate": "CRUD-GET", "model": "Test vehicle"},
        )

    def test_owner_can_update_vehicle(self):
        vehicle = self.make_vehicle("CRUD-PATCH")

        response = self.client.patch(
            f"/api/vehicles/{vehicle.pk}/",
            {"model": "Updated vehicle"},
            format="json",
        )

        self.assertEqual(response.status_code, 200)
        vehicle.refresh_from_db()
        self.assertEqual(vehicle.model, "Updated vehicle")

    def test_owner_cannot_retrieve_another_owners_vehicle(self):
        vehicle = self.make_vehicle("CRUD-FOREIGN-GET", owner_id=uuid4())

        response = self.client.get(f"/api/vehicles/{vehicle.pk}/")

        self.assertEqual(response.status_code, 404)

    def test_deleted_vehicle_id_9_cannot_be_retrieved(self):
        vehicle = Vehicle.objects.create(
            id=9,
            plate="CRUD-DELETED-9",
            model="Disposable test vehicle",
            owner_id=self.owner_id,
        )

        delete_response = self.client.delete(f"/api/vehicles/{vehicle.pk}/")
        retrieve_response = self.client.get(f"/api/vehicles/{vehicle.pk}/")

        self.assertEqual(delete_response.status_code, 204)
        self.assertEqual(retrieve_response.status_code, 404)

    def test_owner_can_delete_disposable_vehicle(self):
        vehicle = self.make_vehicle("CRUD-DELETE")

        response = self.client.delete(f"/api/vehicles/{vehicle.pk}/")

        self.assertEqual(response.status_code, 204)
        self.assertFalse(Vehicle.objects.filter(pk=vehicle.pk).exists())

    def test_owner_cannot_delete_another_owners_vehicle(self):
        vehicle = self.make_vehicle("CRUD-FOREIGN-DELETE", owner_id=uuid4())

        response = self.client.delete(f"/api/vehicles/{vehicle.pk}/")

        self.assertEqual(response.status_code, 404)
        self.assertTrue(Vehicle.objects.filter(pk=vehicle.pk).exists())

    def test_duplicate_plate_is_rejected_without_changing_existing_vehicle(self):
        vehicle = self.make_vehicle("CRUD-DUPLICATE")

        response = self.client.post(
            "/api/vehicles/",
            {"plate": "CRUD-DUPLICATE", "model": "Replacement"},
            format="json",
        )

        self.assertEqual(response.status_code, 400)
        vehicle.refresh_from_db()
        self.assertEqual(vehicle.model, "Test vehicle")

    def test_database_integrity_error_during_creation_returns_conflict(self):
        with patch(
            "maintenance.views.VehicleSerializer.save",
            side_effect=IntegrityError("constraint details"),
        ):
            response = self.client.post(
                "/api/vehicles/",
                {"plate": "CRUD-DB-ERROR", "model": "Test vehicle"},
                format="json",
            )

        self.assertEqual(response.status_code, 409)
        self.assertEqual(
            response.data["detail"],
            "Vehicle conflicts with existing data.",
        )

    def test_database_integrity_error_during_update_returns_conflict(self):
        vehicle = self.make_vehicle("CRUD-UPDATE-ERROR")
        with patch(
            "maintenance.views.VehicleSerializer.save",
            side_effect=IntegrityError("constraint details"),
        ):
            response = self.client.patch(
                f"/api/vehicles/{vehicle.pk}/",
                {"model": "Updated model"},
                format="json",
            )

        self.assertEqual(response.status_code, 409)
        vehicle.refresh_from_db()
        self.assertEqual(vehicle.model, "Test vehicle")

    def test_delete_returns_conflict_when_invoice_protects_vehicle(self):
        vehicle = self.make_vehicle("CRUD-INVOICE")
        creator = get_user_model().objects.create_user(
            username="crud-invoice-provider",
            password="test-password",
        )
        Invoice.objects.create(
            vehicle=vehicle,
            created_by=creator,
            description="Test invoice",
            amount="25.00",
        )

        response = self.client.delete(f"/api/vehicles/{vehicle.pk}/")

        self.assertEqual(response.status_code, 409)
        self.assertTrue(Vehicle.objects.filter(pk=vehicle.pk).exists())


class ServiceAPITests(TransactionTestCase):
    @classmethod
    def setUpClass(cls):
        super().setUpClass()
        with connection.schema_editor() as schema_editor:
            schema_editor.create_model(Vehicle)
            schema_editor.create_model(Service)
            schema_editor.create_model(MechanicVehicleAssignment)

    @classmethod
    def tearDownClass(cls):
        with connection.schema_editor() as schema_editor:
            schema_editor.delete_model(MechanicVehicleAssignment)
            schema_editor.delete_model(Service)
            schema_editor.delete_model(Vehicle)
        super().tearDownClass()

    def setUp(self):
        MechanicVehicleAssignment.objects.all().delete()
        Service.objects.all().delete()
        Vehicle.objects.all().delete()
        self.client = APIClient()
        self.owner_id = uuid4()
        self.client.force_authenticate(user=SupabaseUser(self.owner_id))
        self.vehicle = Vehicle.objects.create(
            plate="SERVICE-API",
            model="Test vehicle",
            owner_id=self.owner_id,
        )

    def make_service(self, service_date, km, cost="100.00", vehicle=None):
        return Service.objects.create(
            vehicle=vehicle or self.vehicle,
            service_date=service_date,
            km=km,
            cost=cost,
        )

    def make_assignment(self, mechanic_id, vehicle):
        return MechanicVehicleAssignment.objects.create(
            mechanic_id=mechanic_id,
            vehicle=vehicle,
        )

    def service_url(self, service):
        return f"/api/services/{service.pk}/"

    def vehicle_services_url(self, vehicle=None):
        vehicle = vehicle or self.vehicle
        return f"/api/vehicles/{vehicle.pk}/services/"

    def test_owner_can_register_service_and_get_calculated_next_date(self):
        response = self.client.post(
            self.vehicle_services_url(),
            {
                "service_date": "2023-08-31",
                "km": 12000,
                "cost": "125.50",
            },
            format="json",
        )

        self.assertEqual(response.status_code, 201)
        self.assertEqual(response.json()["vehicle"], self.vehicle.pk)
        self.assertEqual(response.json()["next_service_date"], "2024-02-29")

    def test_service_history_is_ordered_by_date_and_includes_calculated_date(self):
        later = self.make_service("2025-02-01", 2000)
        earlier = self.make_service("2025-01-01", 1000)

        response = self.client.get(self.vehicle_services_url())

        self.assertEqual(response.status_code, 200)
        self.assertEqual(
            [service["id"] for service in response.data],
            [earlier.pk, later.pk],
        )
        self.assertEqual(
            response.data[0]["next_service_date"].isoformat(),
            "2025-07-01",
        )

    def test_owner_can_retrieve_individual_service(self):
        service = self.make_service("2024-08-31", 1500)

        response = self.client.get(self.service_url(service))

        self.assertEqual(response.status_code, 200)
        self.assertEqual(response.json()["id"], service.pk)
        self.assertEqual(response.json()["next_service_date"], "2025-02-28")

    def test_updating_service_date_recalculates_next_service_date(self):
        service = self.make_service("2023-08-31", 1500)

        response = self.client.patch(
            self.service_url(service),
            {"service_date": "2024-08-31"},
            format="json",
        )

        self.assertEqual(response.status_code, 200)
        self.assertEqual(response.json()["next_service_date"], "2025-02-28")

    def test_owner_can_update_and_delete_service(self):
        service = self.make_service("2025-01-01", 1500)

        update_response = self.client.patch(
            self.service_url(service),
            {"cost": "200.00"},
            format="json",
        )
        delete_response = self.client.delete(self.service_url(service))
        retrieval_response = self.client.get(self.service_url(service))

        self.assertEqual(update_response.status_code, 200)
        self.assertEqual(update_response.data["cost"], "200.00")
        self.assertEqual(delete_response.status_code, 204)
        self.assertEqual(retrieval_response.status_code, 404)

    def test_negative_mileage_and_cost_are_rejected(self):
        for data in (
            {
                "service_date": "2025-01-01",
                "km": -1,
                "cost": "10.00",
            },
            {
                "service_date": "2025-01-01",
                "km": 1,
                "cost": "-0.01",
            },
        ):
            with self.subTest(data=data):
                response = self.client.post(
                    self.vehicle_services_url(),
                    data,
                    format="json",
                )
                self.assertEqual(response.status_code, 400)
        self.assertFalse(Service.objects.filter(vehicle=self.vehicle).exists())

    def test_new_service_cannot_decrease_existing_mileage(self):
        self.make_service("2025-01-01", 1000)

        response = self.client.post(
            self.vehicle_services_url(),
            {
                "service_date": "2025-02-01",
                "km": 999,
                "cost": "10.00",
            },
            format="json",
        )

        self.assertEqual(response.status_code, 400)
        self.assertEqual(Service.objects.filter(vehicle=self.vehicle).count(), 1)

    def test_historical_service_update_cannot_break_mileage_order(self):
        earlier = self.make_service("2025-01-01", 1000)
        later = self.make_service("2025-02-01", 2000)

        response = self.client.patch(
            self.service_url(earlier),
            {"km": 2001},
            format="json",
        )
        earlier.refresh_from_db()
        self.assertEqual(response.status_code, 400)
        self.assertEqual(earlier.km, 1000)

        response = self.client.patch(
            self.service_url(later),
            {"km": 999},
            format="json",
        )
        later.refresh_from_db()
        self.assertEqual(response.status_code, 400)
        self.assertEqual(later.km, 2000)

    def test_owner_can_get_vehicle_annual_maintenance_cost_total(self):
        self.make_service("2024-01-01", 1000, "100.25")
        self.make_service("2024-05-01", 1500, "20.00")
        self.make_service("2025-01-01", 2000, "300.00")

        response = self.client.get(
            f"/api/vehicles/{self.vehicle.pk}/maintenance-costs/?year=2024"
        )

        self.assertEqual(response.status_code, 200)
        self.assertEqual(response.json()["year"], 2024)
        self.assertEqual(response.json()["total_maintenance_cost"], "120.25")

    def test_annual_maintenance_cost_requires_a_valid_year(self):
        missing_year = self.client.get(
            f"/api/vehicles/{self.vehicle.pk}/maintenance-costs/"
        )
        invalid_year = self.client.get(
            f"/api/vehicles/{self.vehicle.pk}/maintenance-costs/?year=0"
        )

        self.assertEqual(missing_year.status_code, 400)
        self.assertEqual(invalid_year.status_code, 400)

    def test_foreign_owner_cannot_use_service_or_analytics_endpoints(self):
        other_vehicle = Vehicle.objects.create(
            plate="SERVICE-OTHER",
            model="Other vehicle",
            owner_id=uuid4(),
        )
        other_service = self.make_service(
            "2025-01-01",
            1000,
            vehicle=other_vehicle,
        )

        history = self.client.get(self.vehicle_services_url(other_vehicle))
        create = self.client.post(
            self.vehicle_services_url(other_vehicle),
            {
                "service_date": "2025-02-01",
                "km": 2000,
                "cost": "10.00",
            },
            format="json",
        )
        analytics = self.client.get(
            f"/api/vehicles/{other_vehicle.pk}/maintenance-costs/?year=2025"
        )
        detail = self.client.get(self.service_url(other_service))
        update = self.client.patch(
            self.service_url(other_service),
            {"cost": "1.00"},
            format="json",
        )
        delete = self.client.delete(self.service_url(other_service))

        self.assertEqual(history.status_code, 404)
        self.assertEqual(create.status_code, 404)
        self.assertEqual(analytics.status_code, 404)
        self.assertEqual(detail.status_code, 404)
        self.assertEqual(update.status_code, 404)
        self.assertEqual(delete.status_code, 404)
        self.assertTrue(Service.objects.filter(pk=other_service.pk).exists())

    def test_mechanic_can_only_use_assigned_vehicle_service_features(self):
        assigned_vehicle = Vehicle.objects.create(
            plate="SERVICE-ASSIGNED",
            model="Assigned vehicle",
            owner_id=uuid4(),
        )
        self.make_assignment(self.owner_id, assigned_vehicle)
        self.client.force_authenticate(
            user=SupabaseUser(self.owner_id),
            token={"app_metadata": {"user_role": "mechanic"}},
        )
        assigned_detail = self.client.get(
            f"/api/vehicles/{assigned_vehicle.pk}/"
        )
        vehicle_list = self.client.get("/api/vehicles/")
        created_service = self.client.post(
            self.vehicle_services_url(assigned_vehicle),
            {
                "service_date": "2025-01-01",
                "km": 1000,
                "cost": "50.00",
            },
            format="json",
        )
        service_history = self.client.get(
            self.vehicle_services_url(assigned_vehicle)
        )
        vehicle_registration = self.client.post(
            "/api/vehicles/",
            {"plate": "MECHANIC-CREATE", "model": "Blocked vehicle"},
            format="json",
        )

        self.assertEqual(assigned_detail.status_code, 200)
        self.assertEqual(
            [vehicle["id"] for vehicle in vehicle_list.data],
            [assigned_vehicle.pk],
        )
        self.assertEqual(created_service.status_code, 201)
        self.assertEqual(service_history.status_code, 200)
        self.assertEqual(vehicle_registration.status_code, 403)

        service_id = created_service.data["id"]
        service_detail = self.client.get(f"/api/services/{service_id}/")
        service_update = self.client.patch(
            f"/api/services/{service_id}/",
            {"cost": "75.00"},
            format="json",
        )
        analytics = self.client.get(
            f"/api/vehicles/{assigned_vehicle.pk}/maintenance-costs/?year=2025"
        )
        vehicle_update = self.client.patch(
            f"/api/vehicles/{assigned_vehicle.pk}/",
            {"model": "Not allowed"},
            format="json",
        )
        vehicle_delete = self.client.delete(
            f"/api/vehicles/{assigned_vehicle.pk}/"
        )
        service_delete = self.client.delete(f"/api/services/{service_id}/")

        self.assertEqual(service_detail.status_code, 200)
        self.assertEqual(service_update.status_code, 200)
        self.assertEqual(analytics.status_code, 200)
        self.assertEqual(vehicle_update.status_code, 403)
        self.assertEqual(vehicle_delete.status_code, 403)
        self.assertEqual(service_delete.status_code, 403)
        self.assertTrue(
            Service.objects.filter(pk=service_id).exists()
        )
        self.assertTrue(
            Vehicle.objects.filter(pk=assigned_vehicle.pk).exists()
        )

    def test_mechanic_cannot_access_unassigned_vehicle(self):
        unassigned_vehicle = Vehicle.objects.create(
            plate="SERVICE-UNASSIGNED",
            model="Unassigned vehicle",
            owner_id=uuid4(),
        )
        self.client.force_authenticate(
            user=SupabaseUser(self.owner_id),
            token={"app_metadata": {"user_role": "mechanic"}},
        )

        response = self.client.get(
            f"/api/vehicles/{unassigned_vehicle.pk}/"
        )

        self.assertEqual(response.status_code, 404)

    def test_platform_admin_can_access_and_modify_foreign_vehicle_services(self):
        foreign_vehicle = Vehicle.objects.create(
            plate="SERVICE-ADMIN",
            model="Foreign vehicle",
            owner_id=uuid4(),
        )
        self.client.force_authenticate(
            user=SupabaseUser(self.owner_id),
            token={"app_metadata": {"user_role": "admin"}},
        )

        list_response = self.client.get("/api/vehicles/")
        vehicle_response = self.client.patch(
            f"/api/vehicles/{foreign_vehicle.pk}/",
            {"model": "Admin updated"},
            format="json",
        )
        create_response = self.client.post(
            self.vehicle_services_url(foreign_vehicle),
            {
                "service_date": "2025-01-01",
                "km": 1000,
                "cost": "50.00",
            },
            format="json",
        )
        service_id = create_response.data["id"]
        update_response = self.client.patch(
            f"/api/services/{service_id}/",
            {"cost": "75.00"},
            format="json",
        )
        delete_response = self.client.delete(f"/api/services/{service_id}/")

        self.assertEqual(list_response.status_code, 200)
        self.assertIn(foreign_vehicle.pk, [v["id"] for v in list_response.data])
        self.assertEqual(vehicle_response.status_code, 200)
        self.assertEqual(create_response.status_code, 201)
        self.assertEqual(update_response.status_code, 200)
        self.assertEqual(delete_response.status_code, 204)

    def test_every_service_endpoint_requires_authentication(self):
        service = self.make_service("2025-01-01", 1000)
        anonymous_client = APIClient()

        responses = [
            anonymous_client.get(self.vehicle_services_url()),
            anonymous_client.post(
                self.vehicle_services_url(),
                {
                    "service_date": "2025-02-01",
                    "km": 2000,
                    "cost": "10.00",
                },
                format="json",
            ),
            anonymous_client.get(self.service_url(service)),
            anonymous_client.patch(
                self.service_url(service),
                {"cost": "15.00"},
                format="json",
            ),
            anonymous_client.delete(self.service_url(service)),
            anonymous_client.get(
                f"/api/vehicles/{self.vehicle.pk}/maintenance-costs/?year=2025"
            ),
        ]

        self.assertTrue(all(response.status_code == 401 for response in responses))


class AccountPageTests(TransactionTestCase):
    password = "V3ry-unique!Passw0rd-2026"

    @classmethod
    def setUpClass(cls):
        super().setUpClass()
        with connection.schema_editor() as schema_editor:
            schema_editor.create_model(Vehicle)
            schema_editor.create_model(Service)
            schema_editor.create_model(MechanicVehicleAssignment)

    @classmethod
    def tearDownClass(cls):
        with connection.schema_editor() as schema_editor:
            schema_editor.delete_model(MechanicVehicleAssignment)
            schema_editor.delete_model(Service)
            schema_editor.delete_model(Vehicle)
        super().tearDownClass()

    def setUp(self):
        MechanicVehicleAssignment.objects.all().delete()
        Service.objects.all().delete()
        Vehicle.objects.all().delete()

    def test_registration_signs_user_in_and_allows_session_api_access(self):
        response = self.client.post(
            "/accounts/register/",
            {
                "username": "web-driver",
                "email": "web-driver@example.com",
                "password1": self.password,
                "password2": self.password,
            },
        )

        self.assertRedirects(response, "/")
        self.assertContains(self.client.get("/"), "Welcome, web-driver")
        self.assertEqual(
            self.client.get("/api/vehicles/").status_code,
            200,
        )

    def test_dashboard_only_lists_the_signed_in_users_records(self):
        user = get_user_model().objects.create_user(
            username="garage-owner",
            password=self.password,
        )
        self.client.force_login(user)
        profile, _ = AccountProfile.objects.get_or_create(user=user)
        owned_vehicle = Vehicle.objects.create(
            plate="OWNED-1",
            model="Owned Car",
            owner_id=profile.owner_id,
        )
        foreign_vehicle = Vehicle.objects.create(
            plate="OTHER-1",
            model="Other Car",
            owner_id="f9d83c75-33ee-4471-adb9-b58cfd192ab3",
        )
        Service.objects.create(
            vehicle=owned_vehicle,
            service_date="2026-05-01",
            km=12000,
            cost="125.50",
        )

        response = self.client.get("/")

        self.assertContains(response, "OWNED-1")
        self.assertContains(response, "125.50")
        self.assertContains(response, "Nov 1, 2026")
        self.assertNotContains(response, "OTHER-1")
        self.assertNotContains(response, "Other Car")

    def test_platform_admin_can_use_web_surfaces_for_all_records(self):
        admin = get_user_model().objects.create_superuser(
            username="platform-admin",
            password=self.password,
            email="admin@example.com",
        )
        owner = get_user_model().objects.create_user(
            username="admin-managed-owner",
            password=self.password,
        )
        profile, _ = AccountProfile.objects.get_or_create(user=owner)
        vehicle = Vehicle.objects.create(
            plate="ADMIN-WEB",
            model="Admin managed car",
            owner_id=profile.owner_id,
        )
        self.client.force_login(admin)

        dashboard = self.client.get("/")
        add_service = self.client.post(
            "/services/add/",
            {
                "vehicle": vehicle.pk,
                "service_date": "2026-05-01",
                "km": 12000,
                "cost": "125.50",
            },
        )
        profile_admin = self.client.get(
            "/admin/maintenance/accountprofile/"
        )
        assignment_admin = self.client.get(
            "/admin/maintenance/mechanicvehicleassignment/"
        )

        self.assertContains(dashboard, "ADMIN-WEB")
        self.assertRedirects(add_service, "/")
        self.assertTrue(Service.objects.filter(vehicle=vehicle).exists())
        self.assertEqual(profile_admin.status_code, 200)
        self.assertEqual(assignment_admin.status_code, 200)

    def test_vehicle_creation_assigns_the_logged_in_users_owner_id(self):
        user = get_user_model().objects.create_user(
            username="new-garage-owner",
            password=self.password,
        )
        self.client.force_login(user)
        profile, _ = AccountProfile.objects.get_or_create(user=user)

        response = self.client.post(
            "/vehicles/add/",
            {"plate": "NEW-1", "model": "New Car"},
        )

        self.assertRedirects(response, "/")
        vehicle = Vehicle.objects.get(plate="NEW-1")
        self.assertEqual(vehicle.owner_id, profile.owner_id)

    def test_service_can_be_added_to_the_logged_in_users_vehicle(self):
        user = get_user_model().objects.create_user(
            username="service-record-owner",
            password=self.password,
        )
        self.client.force_login(user)
        profile, _ = AccountProfile.objects.get_or_create(user=user)
        vehicle = Vehicle.objects.create(
            plate="SERVICE-1",
            model="Service Car",
            owner_id=profile.owner_id,
        )

        response = self.client.post(
            "/services/add/",
            {
                "vehicle": vehicle.pk,
                "service_date": "2026-05-01",
                "km": 12000,
                "cost": "125.50",
            },
        )

        self.assertRedirects(response, "/")
        service = Service.objects.get(vehicle=vehicle)
        self.assertEqual(service.km, 12000)
        self.assertEqual(service.cost, Decimal("125.50"))

    def test_service_cannot_be_added_to_another_users_vehicle(self):
        user = get_user_model().objects.create_user(
            username="service-owner",
            password=self.password,
        )
        self.client.force_login(user)
        other_vehicle = Vehicle.objects.create(
            plate="FOREIGN-1",
            model="Other Owner's Car",
            owner_id="f9d83c75-33ee-4471-adb9-b58cfd192ab3",
        )

        response = self.client.post(
            "/services/add/",
            {
                "vehicle": other_vehicle.pk,
                "service_date": "2026-05-01",
                "km": 12000,
                "cost": "125.50",
            },
        )

        self.assertRedirects(response, "/")
        self.assertFalse(Service.objects.filter(vehicle=other_vehicle).exists())

    def test_provider_can_issue_invoice_and_owner_can_view_it(self):
        owner = get_user_model().objects.create_user(
            username="invoice-owner",
            password=self.password,
        )
        provider = get_user_model().objects.create_user(
            username="garage-provider",
            password=self.password,
            is_staff=True,
        )
        profile, _ = AccountProfile.objects.get_or_create(user=owner)
        vehicle = Vehicle.objects.create(
            plate="INVOICE-1",
            model="Invoice Car",
            owner_id=profile.owner_id,
        )
        self.client.force_login(provider)

        response = self.client.post(
            "/provider/invoices/",
            {
                "vehicle": vehicle.pk,
                "description": "Brake service",
                "amount": "250.00",
                "due_date": "2026-12-01",
            },
        )

        self.assertRedirects(response, "/provider/invoices/")
        invoice = Invoice.objects.get(vehicle_id=vehicle.pk)
        self.assertEqual(invoice.created_by, provider)
        self.assertEqual(invoice.status, Invoice.Status.PENDING)

        other_owner = get_user_model().objects.create_user(
            username="different-invoice-owner",
            password=self.password,
        )
        other_profile, _ = AccountProfile.objects.get_or_create(user=other_owner)
        other_vehicle = Vehicle.objects.create(
            plate="INVOICE-2",
            model="Other Invoice Car",
            owner_id=other_profile.owner_id,
        )
        other_invoice = Invoice.objects.create(
            vehicle=other_vehicle,
            created_by=provider,
            description="Other owner's service",
            amount="100.00",
        )

        self.client.force_login(owner)
        response = self.client.get("/")
        self.assertContains(response, invoice.reference)
        self.assertContains(response, "Brake service")
        self.assertNotContains(response, other_invoice.reference)
        self.assertEqual(
            self.client.get(f"/invoices/{other_invoice.pk}/").status_code,
            404,
        )

    def test_provider_confirmation_generates_owner_receipt(self):
        owner = get_user_model().objects.create_user(
            username="receipt-owner",
            password=self.password,
        )
        provider = get_user_model().objects.create_user(
            username="receipt-provider",
            password=self.password,
            is_staff=True,
        )
        profile, _ = AccountProfile.objects.get_or_create(user=owner)
        vehicle = Vehicle.objects.create(
            plate="RECEIPT-1",
            model="Receipt Car",
            owner_id=profile.owner_id,
        )
        invoice = Invoice.objects.create(
            vehicle=vehicle,
            created_by=provider,
            description="Oil change",
            amount="75.00",
        )
        self.client.force_login(provider)

        response = self.client.post(
            f"/provider/invoices/{invoice.pk}/mark-paid/"
        )

        self.assertRedirects(response, "/provider/invoices/")
        invoice.refresh_from_db()
        self.assertEqual(invoice.status, Invoice.Status.PAID)
        self.assertIsNotNone(invoice.paid_at)

        self.client.force_login(owner)
        response = self.client.get(f"/invoices/{invoice.pk}/")
        self.assertContains(response, "PAYMENT RECEIPT")
        self.assertContains(response, "Payment has been confirmed")

    def test_owner_cannot_issue_or_mark_invoices_paid(self):
        owner = get_user_model().objects.create_user(
            username="regular-owner",
            password=self.password,
        )
        self.client.force_login(owner)

        response = self.client.get("/provider/invoices/")
        self.assertEqual(response.status_code, 403)

    def test_login_page_authenticates_existing_user(self):
        get_user_model().objects.create_user(
            username="existing-web-driver",
            password=self.password,
        )

        response = self.client.post(
            "/accounts/login/",
            {
                "username": "existing-web-driver",
                "password": self.password,
            },
        )

        self.assertRedirects(response, "/")
        self.assertContains(self.client.get("/"), "Welcome, existing-web-driver")

    def test_logout_ends_the_browser_session(self):
        user = get_user_model().objects.create_user(
            username="logout-driver",
            password=self.password,
        )
        self.client.force_login(user)

        response = self.client.post("/accounts/logout/")

        self.assertRedirects(response, "/")
        self.assertContains(self.client.get("/"), "Create an account")
