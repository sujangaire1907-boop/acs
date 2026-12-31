# SecureGate Backend

This directory contains the SecureGate FastAPI service. It is responsible for
Firebase account operations, protected profile and MFA routes, Firestore access,
reCAPTCHA verification, SMTP email, role claims, and administrator controls.

See the [root README](../README.md) for the complete architecture, Firebase
setup, frontend setup, deployment, and data model.

## Entry point

The FastAPI application is declared in [main.py](./main.py):

```python
app = FastAPI(title="SecureGate API", version="0.1.0")
```

Start it from the repository root:

```sh
python -m uvicorn backend.main:app --reload --env-file backend/.env
```

## Local requirements

- Python 3.10 or newer
- Firebase Admin credentials or Application Default Credentials
- Firebase Authentication and Cloud Firestore enabled
- reCAPTCHA and SMTP configuration for registration and email flows

Install dependencies:

```sh
python -m pip install -r backend/requirements.txt
```

## Configuration

Create `backend/.env` using the variables documented in the
[root README](../README.md#environment-variables).

The Firebase client is initialized by
[database/connection.py](./database/connection.py). It uses
`FIREBASE_SERVICE_ACCOUNT_PATH` when set; otherwise it uses
`backend/serviceAccountKey.json` if that file exists, and falls back to
Application Default Credentials.

Never commit `backend/serviceAccountKey.json` or `.env`.

## Important endpoints

| Path | Purpose |
| --- | --- |
| `GET /` | Health check |
| `GET /docs` | Interactive OpenAPI documentation |
| `GET /api/public-config` | Firebase Web and reCAPTCHA public configuration |
| `POST /api/auth/register` | Register an account |
| `POST /api/auth/login` | Password or MFA sign-in |
| `POST /api/auth/forgot-password` | Password-reset request |
| `GET/PATCH /api/user/profile` | Read or update a profile |
| `GET /api/user/security` | Read verification and MFA status |
| `POST /api/user/mfa/setup` | Begin MFA enrollment |
| `POST /api/user/mfa/verify` | Verify and enable MFA |
| `GET /api/user/activity` | Read recent security events |
| `GET/PATCH/POST /api/admin/users/...` | Administrator user operations |
| `GET /test/firestore` | Firestore connectivity check |

Protected routes validate Firebase ID tokens with:

```http
Authorization: Bearer <Firebase ID token>
```

## Firestore access

Use the shared database helper rather than initializing Firestore independently:

```python
from database import get_database

database = get_database()
snapshot = database.collection("users").document("uid").get()
```

The service uses these main collections:

- `users` — profile, role, MFA, and login metadata
- `security_events` — login and administrator activity
- `_health_check` — no persistent data is required; used by the connectivity route

The included [firestore.rules](../firestore.rules) denies direct browser access.
The backend Firebase Admin SDK is the trusted application access path.

## Development checks

With the server running:

```sh
curl http://127.0.0.1:8000/
curl http://127.0.0.1:8000/test/firestore
```

Open `http://127.0.0.1:8000/docs` to inspect request and response schemas.
