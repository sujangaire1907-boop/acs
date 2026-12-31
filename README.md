# SecureGate

SecureGate is a full-stack authentication and account-security demo built with:

- A static HTML, CSS, and JavaScript frontend
- A Python FastAPI backend
- Firebase Authentication for identity and ID/custom tokens
- Cloud Firestore for profiles, MFA settings, and security events
- Google reCAPTCHA for registration verification
- TOTP authenticators for optional multi-factor authentication
- SMTP for sign-in notifications and password-reset emails

The project includes registration, email/password sign-in, password recovery,
email verification, TOTP MFA, account profiles, recent security activity, role
management, account disabling, and administrator user management.

> [!IMPORTANT]
> This repository contains application credentials in local environment or
> service-account files. Never commit a `.env` file or Firebase private key.
> Rotate exposed credentials immediately.

## Table of contents

- [Features](#features)
- [Architecture](#architecture)
- [Project structure](#project-structure)
- [Requirements](#requirements)
- [Firebase configuration](#firebase-configuration)
- [Local development](#local-development)
- [Environment variables](#environment-variables)
- [API overview](#api-overview)
- [Authentication and account flows](#authentication-and-account-flows)
- [Firestore data model](#firestore-data-model)
- [Deployment](#deployment)
- [Security notes](#security-notes)
- [Troubleshooting](#troubleshooting)

## Features

### Account and identity

- Account registration with CAPTCHA validation
- Firebase Email/Password authentication
- Email verification and password-reset flows
- Password-strength feedback
- Responsive login, registration, and recovery pages
- Light and dark interface themes

### Account security

- TOTP-based MFA compatible with authenticator apps
- Short-lived, signed MFA challenge tokens
- Firebase ID-token verification for protected API routes
- Recent login and administrator-action activity
- Login notification emails containing the request IP and user agent

### Profile and administration

- Editable display name and username
- Email-verification and MFA status
- Role-based normal and administrator accounts
- Administrator user listing
- Role promotion and demotion
- Account disable and enable controls
- Administrator-triggered password-reset emails

## Architecture

```text
Browser
  ├── Static frontend (frontend/)
  │   ├── Firebase Web SDK loaded from Google's CDN
  │   └── Fetch requests to the SecureGate API
  │
  └── FastAPI backend (backend/main.py)
      ├── Firebase Authentication
      │   ├── Account creation and password sign-in
      │   ├── ID-token and custom-token handling
      │   └── User claims and account controls
      ├── Cloud Firestore
      │   ├── User profiles and roles
      │   ├── MFA secrets and enrollment state
      │   └── Security-event history
      ├── Google reCAPTCHA
      └── SMTP email delivery
```

The backend uses Firebase Admin credentials to create accounts and access
Firestore. The browser receives Firebase public configuration from
`GET /api/public-config`, initializes the Firebase Web SDK, and uses Firebase
credentials for protected API calls. API routes verify the Firebase ID token
from the `Authorization: Bearer <token>` header.

## Project structure

```text
.
├── README.md                    # Project documentation
├── firestore.rules              # Denies direct client access to Firestore
├── frontend/
│   ├── index.html               # Landing page
│   ├── login.html               # Password and MFA sign-in
│   ├── register.html            # New-account registration
│   ├── forgot-password.html     # Recovery request
│   ├── reset-password.html      # Firebase reset action handler
│   ├── verify-email.html        # Email verification
│   ├── setup-mfa.html           # Authenticator setup
│   ├── verify-mfa.html          # MFA verification
│   ├── dashboard.html           # Signed-in user dashboard
│   ├── admin.html               # Administrator user management
│   ├── css/                     # Shared and page-specific styles
│   ├── js/                      # API, auth, dashboard, MFA, and theme logic
│   └── legal/                   # Privacy and terms pages
├── backend/
│   ├── main.py                  # FastAPI application and API routes
│   ├── requirements.txt         # Python dependencies
│   ├── README.md                # Backend-focused instructions
│   ├── serviceAccountKey.json   # Local private key; ignored by Git
│   └── database/
│       ├── connection.py         # Firebase Admin initialization
│       └── database.py           # Firestore client factory
└── frontend.zip                 # Existing frontend archive
```

## Requirements

- Python 3.10 or newer
- A Firebase project with:
  - Email/Password Authentication enabled
  - Cloud Firestore enabled
  - A Firebase Web App
  - Firebase Admin credentials
- A Google reCAPTCHA site key and secret key
- An SMTP account or server for email delivery
- Modern browsers with JavaScript enabled

## Firebase configuration

1. Create or select a Firebase project.
2. Enable **Authentication > Sign-in method > Email/Password**.
3. Create a Firestore database.
4. Register a Firebase Web App and collect:
   - Web API key
   - Auth domain
   - Project ID
5. Create a Firebase Admin service account:
   - Open **Project settings > Service accounts**
   - Generate a new private key
   - Save it as `backend/serviceAccountKey.json`, or place it elsewhere and
     set `FIREBASE_SERVICE_ACCOUNT_PATH`
6. Publish [firestore.rules](./firestore.rules) from Firebase Console
   (`Firestore Database > Rules`) or with the Firebase CLI.

Application Default Credentials may be used instead of a local service-account
key. Leave `FIREBASE_SERVICE_ACCOUNT_PATH` unset and configure Google ADC in
the deployment or development environment.

## Local development

### 1. Configure environment variables

Create `backend/.env` and add the required values described below.

Example format:

```dotenv
FIREBASE_API_KEY=your_firebase_web_api_key
FIREBASE_AUTH_DOMAIN=your-project.firebaseapp.com
FIREBASE_PROJECT_ID=your-project
FIREBASE_SERVICE_ACCOUNT_PATH=serviceAccountKey.json

RECAPTCHA_SITE_KEY=your_recaptcha_site_key
RECAPTCHA_SECRET_KEY=your_recaptcha_secret_key

SMTP_HOST=smtp.gmail.com
SMTP_PORT=465
SMTP_USERNAME=your-email@example.com
SMTP_APP_PASSWORD=your-app-password
SMTP_FROM=your-email@example.com

MFA_CHALLENGE_SECRET=replace-with-a-long-random-secret
PASSWORD_RESET_URL=http://127.0.0.1:5500/frontend/reset-password.html
ADMIN_EMAILS=initial-admin@example.com
```

### 2. Install and run the backend

From the repository root:

```sh
python -m venv .venv
source .venv/bin/activate
python -m pip install -r backend/requirements.txt
python -m uvicorn backend.main:app --reload --env-file backend/.env
```

The backend listens on `http://127.0.0.1:8000`.

Useful backend endpoints while developing:

- `GET http://127.0.0.1:8000/` — health check
- `GET http://127.0.0.1:8000/docs` — interactive Swagger UI
- `GET http://127.0.0.1:8000/test/firestore` — Firestore connectivity test

### 3. Run the frontend

In a separate terminal, serve the repository root:

```sh
python -m http.server 5500
```

Open:

- [Landing page](http://127.0.0.1:5500/frontend/index.html)
- [Registration](http://127.0.0.1:5500/frontend/register.html)
- [Login](http://127.0.0.1:5500/frontend/login.html)

The frontend must be served over HTTP rather than opened with `file://`.

The current frontend API base is `https://acs-tpyu.onrender.com`, so local
browser pages currently call the deployed API by default. To use the local
FastAPI server instead, change `API_BASE` in `frontend/js/app.js` to
`http://127.0.0.1:8000`.

### 4. Create an initial administrator

Set `ADMIN_EMAILS` to a comma-separated list of trusted administrator emails
before registration or sign-in. The first sign-in or registration for an email
in this list resolves that account to the `admin` role.

An existing project owner may also set a user's `role` field to `admin` in the
Firestore `users/<uid>` document. The backend synchronizes this role to the
Firebase Auth custom claim on the user's next sign-in.

## Environment variables

| Variable | Required | Purpose |
| --- | --- | --- |
| `FIREBASE_API_KEY` | Yes | Firebase Web API key for public configuration and backend password sign-in |
| `FIREBASE_AUTH_DOMAIN` | Yes | Firebase Authentication domain used by the Web SDK |
| `FIREBASE_PROJECT_ID` | Yes | Firebase project identifier |
| `FIREBASE_SERVICE_ACCOUNT_PATH` | No | Firebase Admin private-key path; defaults to `backend/serviceAccountKey.json` or Application Default Credentials |
| `RECAPTCHA_SITE_KEY` | Yes | Public reCAPTCHA site key used by the registration page |
| `RECAPTCHA_SECRET_KEY` | Yes | Private reCAPTCHA verification key |
| `SMTP_HOST` | No | SMTP server; defaults to `smtp.gmail.com` |
| `SMTP_PORT` | No | SMTP SSL port; defaults to `465` |
| `SMTP_USERNAME` | Yes for email | SMTP login and default sender |
| `SMTP_APP_PASSWORD` | Yes for email | SMTP password or app password |
| `SMTP_FROM` | No | Sender address; defaults to `SMTP_USERNAME` |
| `MFA_CHALLENGE_SECRET` | Production: yes | Secret used to sign short-lived MFA challenge tokens |
| `PASSWORD_RESET_URL` | Recommended | Local or deployed reset-password page |
| `ADMIN_EMAILS` | Recommended | Comma-separated initial administrator allowlist |

Generate a strong, independent MFA challenge secret, for example:

```sh
python -c "import secrets; print(secrets.token_urlsafe(48))"
```

Do not expose `RECAPTCHA_SECRET_KEY`, `SMTP_APP_PASSWORD`,
`FIREBASE_SERVICE_ACCOUNT_PATH` contents, or `MFA_CHALLENGE_SECRET` through
frontend source or public API responses.

## API overview

All routes return JSON. Authentication-protected routes require:

```http
Authorization: Bearer <Firebase ID token>
```

| Method | Path | Access | Purpose |
| --- | --- | --- | --- |
| `GET` | `/` | Public | Health check |
| `GET` | `/api/public-config` | Public | Firebase Web and reCAPTCHA public configuration |
| `POST` | `/api/auth/register` | Public | Verify CAPTCHA and create an account |
| `POST` | `/api/auth/login` | Public | Verify credentials or complete an MFA challenge |
| `POST` | `/api/auth/forgot-password` | Public | Request a password-reset email |
| `GET` | `/api/user/profile` | Authenticated | Read the signed-in profile |
| `PATCH` | `/api/user/profile` | Authenticated | Update name and username |
| `GET` | `/api/user/security` | Authenticated | Read email and MFA status |
| `POST` | `/api/user/mfa/setup` | Authenticated | Generate an MFA secret and provisioning URI |
| `POST` | `/api/user/mfa/verify` | Authenticated | Verify a TOTP code and enable MFA |
| `GET` | `/api/user/activity` | Authenticated | Read up to five recent security events |
| `GET` | `/api/admin/users` | Admin | Paginate and list Firebase users |
| `PATCH` | `/api/admin/users/{uid}/role` | Admin | Set `normal` or `admin` role |
| `POST` | `/api/admin/users/{uid}/disable` | Admin | Disable an account |
| `POST` | `/api/admin/users/{uid}/enable` | Admin | Re-enable an account |
| `POST` | `/api/admin/users/{uid}/reset-password` | Admin | Send an account reset email |
| `GET` | `/test/firestore` | Public | Verify Firestore connectivity |

Interactive schemas and request examples are available at `/docs` when the
backend is running.

## Authentication and account flows

### Registration

The frontend sends a full name, username, email, password, and reCAPTCHA token.
The backend validates the CAPTCHA, creates the Firebase user, and creates an
initial Firestore profile. Registration defaults to `normal`; an email in
`ADMIN_EMAILS` starts with the `admin` role.

If profile persistence fails after account creation, the backend attempts to
delete the newly created Firebase user to avoid leaving an inconsistent account.

### Sign-in

The frontend exchanges email and password credentials with Firebase Identity
Toolkit through the backend. A normal sign-in creates a custom token and an
auth activity event. The frontend then uses that custom token to sign in to the
Firebase Web SDK.

If MFA is enabled, the backend first issues a short-lived MFA challenge token.
The frontend submits the challenge and six-digit authenticator code to complete
sign-in.

### Password recovery

The forgot-password endpoint intentionally returns the same success-shaped
response whether or not the email exists. When the account exists, the backend
generates a Firebase reset link and wraps it in a configured SecureGate
reset-page URL before sending it through SMTP.

### MFA

MFA setup creates a random `pyotp` TOTP secret and provisioning URI. The secret
is stored in Firestore and is enabled only after a valid six-digit code is
verified. Do not expose the provisioning secret outside the authenticated setup
flow.

## Firestore data model

The backend uses these collections:

### `users/{uid}`

| Field | Type | Purpose |
| --- | --- | --- |
| `fullName` | string | Display name |
| `username` | string | Unique application username (not enforced by backend schema) |
| `email` | string | Account email copied at registration |
| `accountStatus` | string | Profile status, normally `active` |
| `role` | `normal` or `admin` | Authoritative profile role used during sign-in |
| `mfaSecret` | string | TOTP secret while MFA setup or enrollment is active |
| `mfaEnabled` | boolean | Whether MFA must be satisfied at sign-in |
| `createdAt` | timestamp | Registration time |
| `lastLoginAt` | timestamp | Most recent successful login |

### `security_events/{eventId}`

| Field | Type | Purpose |
| --- | --- | --- |
| `userId` | string | Affected Firebase UID |
| `actorId` | string | Administrator UID for admin actions |
| `eventType` | string | Login or administrative event |
| `severity` | string | Event severity |
| `status` | string | Event status |
| `reason` | string | Optional administrator note |
| `timestamp` | timestamp | Event time |

The included `firestore.rules` denies direct browser read/write access to all
documents. Data access should go through the trusted backend Admin SDK. Firebase
Console project owners can still manage role fields directly.

## Deployment

The backend can be deployed as a Python ASGI service. Render, a container
platform, or another Python host is suitable.

At minimum, configure:

- Start command: `python -m uvicorn backend.main:app --host 0.0.0.0 --port $PORT`
- All required environment variables
- Firebase Admin credentials through a mounted secret or Application Default
  Credentials
- HTTPS for the frontend and backend
- `PASSWORD_RESET_URL` to the deployed `reset-password.html` URL

The frontend can be deployed to any static host. Update `API_BASE` in
`frontend/js/app.js` to the deployed backend HTTPS origin, and verify that
Firebase authorized domains and OAuth redirects match the deployed hosts.

For Firestore, publish `firestore.rules` before exposing the application.
Firebase Admin SDK access is server-side and is not limited by these browser
rules.

## Security notes

- Use HTTPS in every deployed environment.
- Keep private Firebase and SMTP credentials out of Git and frontend code.
- Restrict the Firebase project, service account, SMTP account, and reCAPTCHA
  key to the required environments.
- Do not store plaintext passwords; Firebase Authentication handles password
  storage and verification.
- MFA secrets remain sensitive and should be treated as credentials.
- Review `ADMIN_EMAILS` carefully; every matching email receives administrator
  access on sign-in.
- Role changes take effect after the user signs in and receives updated custom
  claims.
- Firestore rules in this repository deny direct client access; keep server-side
  routes as the only application data access path.
- Rotate secrets and revoke exposed service-account keys immediately.

## Troubleshooting

### Backend will not start

- Confirm dependencies: `python -m pip install -r backend/requirements.txt`
- Confirm `backend/.env` exists and is loaded.
- Confirm `FIREBASE_PROJECT_ID` matches the service account project.
- Confirm the service-account key path resolves from the repository.

### Firebase is not configured

Check `/api/public-config`. If public values are empty, set
`FIREBASE_API_KEY`, `FIREBASE_AUTH_DOMAIN`, and `FIREBASE_PROJECT_ID` in the
backend environment.

### Firestore connection fails

Open `GET /test/firestore` and verify:

- Cloud Firestore is created in the Firebase project.
- The service account key is valid.
- The service account has Firestore access.
- `FIREBASE_PROJECT_ID` is correct.

### reCAPTCHA verification fails

- Confirm that the site and secret keys belong to the same reCAPTCHA project.
- Confirm that the current host is allowed by the reCAPTCHA configuration.
- Verify that `RECAPTCHA_SECRET_KEY` exists only in the backend environment.

### MFA code is rejected

- Confirm the authenticator phone/device clock is synchronized.
- Complete MFA setup by submitting a valid six-digit code.
- Avoid accidentally mixing setup secrets from multiple accounts.

### Password-reset or sign-in emails are missing

- Confirm SMTP host and port.
- For Gmail, use an app password rather than the account password.
- Check spam and SMTP provider logs.
- Verify `PASSWORD_RESET_URL` points to the deployed reset page.

### Direct Firestore access is denied

This is expected behavior with the included `firestore.rules`. Application
pages should call backend routes instead of reading Firestore from the browser.
