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

    vehicle_id = input("Enter vehicle ID to delete: ")

    if vehicle_id != "9":
        print("Safety restriction: Only test vehicle 9 can be deleted.")
        exit()

    confirm = input("Type DELETE to confirm: ")

    if confirm != "DELETE":
        print("Deletion cancelled.")
        exit()

    delete_request = Request(
        f"http://127.0.0.1:8000/api/vehicles/{vehicle_id}/",
        headers={
            "Authorization": f"Bearer {access_token}",
            "Accept": "application/json"
        },
        method="DELETE"
    )

    with urlopen(delete_request, timeout=20) as response:
        print("API Status:", response.status)
        print("Vehicle deleted successfully!")

except HTTPError as error:
    print("HTTP Error:", error.code)
    print(error.read().decode("utf-8"))

except URLError:
    print("Connection failed. Check your server and internet.")