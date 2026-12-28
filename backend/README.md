# Backend

This FastAPI service provides the Firebase web configuration used by the frontend
and a lazy Firestore connection for server-side routes.

## Run locally

1. Configure the variables described in the root [README](../README.md) in
   `backend/.env`.
2. Put your Firebase Admin service-account key at
   `backend/serviceAccountKey.json` (the default path), or set
   `FIREBASE_SERVICE_ACCOUNT_PATH` in `backend/.env`. Never commit or share
   that private key. Application Default Credentials can be used instead by
   leaving the key out and configuring ADC in your environment.
3. Install dependencies and start the API from the project root:

   ```sh
   python -m pip install -r backend/requirements.txt
   python -m uvicorn backend.main:app --reload --env-file backend/.env
   ```

The API listens on `http://127.0.0.1:8000`. The frontend development server on
port `5500` can access `/api/public-config`; the endpoint only returns Firebase's
public web configuration. Check the Firestore connection with
`GET /test/firestore`. Use `backend.database.get_database()` to access Firestore
from server-side code.
