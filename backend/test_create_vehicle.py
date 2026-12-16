
import os
import json
from getpass import getpass
from urllib.request import Request, urlopen
from urllib.error import HTTPError, URLError
from dotenv import load_dotenv

load_dotenv()

SUPABASE_URL = os.environ["SUPABASE_URL"].rstrip("/")
API_KEY = os.environ["SUPABASE_PUBLISHABLE_KEY"]

email = input("Enter your Supabase email: ")
password = getpass("Enter your Supabase password: ")

login_url = f"{SUPABASE_URL}/auth/v1/token?grant_type=password"

login_data = json.dumps({
    "email": email,
    "password": password
}).encode("utf-8")

login_request = Request(
    login_url,
    data=login_data,
    headers={
        "apikey": API_KEY,
        "Content-Type": "application/json"
    },
    method="POST"
)

try:
    with urlopen(login_request, timeout=20) as response:
        result = json.loads(response.read())

    access_token = result["access_token"]

    print("\nLogin successful!")

    # Enter new vehicle details
    plate = input("Enter vehicle plate number: ")
    model = input("Enter vehicle model: ")

    vehicle_data = json.dumps({
        "plate": plate,
        "model": model
    }).encode("utf-8")

    vehicle_request = Request(
        "http://127.0.0.1:8000/api/vehicles/",
        data=vehicle_data,
        headers={
            "Authorization": f"Bearer {access_token}",
            "Content-Type": "application/json",
            "Accept": "application/json"
        },
        method="POST"
    )

    with urlopen(vehicle_request, timeout=20) as response:
        vehicle = json.loads(response.read())

        print("\nAPI Status:", response.status)
        print("Vehicle registered successfully!")
        print(json.dumps(vehicle, indent=4))

except HTTPError as error:
    print("HTTP Error:", error.code)
    print(error.read().decode("utf-8"))

except URLError:
    print("Connection failed. Check your internet and Django server.")
