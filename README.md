# SecureGate

SecureGate is a security-focused authentication demo with a static HTML/CSS/JavaScript frontend and a FastAPI backend. It uses Firebase Authentication and Firestore for accounts and profile data, CAPTCHA for registration, and custom TOTP-based multi-factor authentication.

## Features
- Account registration, email verification, sign-in, and password reset
- Password-strength feedback and registration CAPTCHA verification
- Optional authenticator-app MFA using TOTP (Google Authenticator-compatible)
- User profile, account security status, and recent login activity
- Admin user-management interface
- Email notifications for successful sign-ins

## Requirements
- Python 3.10 or later
- A Firebase project with Email/Password Authentication enabled and Firestore configured
- Firebase Admin service-account credentials or Application Default Credentials
- reCAPTCHA keys for registration
- Gmail SMTP credentials (or another compatible SMTP server) for notifications and reset emails

## Local setup

1. Configure the environment variables listed below in `backend/.env`. Do not commit this file.
2. Provide Firebase Admin credentials at `backend/serviceAccountKey.json`, or configure Application Default Credentials. Do not commit or share the service-account key.
3. Install backend dependencies and start the API from the project root:

   ```sh
   python -m pip install -r backend/requirements.txt
   cd backend
   python -m uvicorn main:app --reload --env-file .env
   ```

4. In a separate terminal, serve the project root so the frontend is available under `/frontend`:

   ```sh
   python -m http.server 5500
   ```

5. Open [http://127.0.0.1:5500/frontend/index.html](http://127.0.0.1:5500/frontend/index.html).

The backend runs locally at `http://127.0.0.1:8000`. In production, the frontend uses `https://acs-tpyu.onrender.com`. The API health check is `/`, and interactive API documentation is available at `/docs`.

## Backend environment

Set these values in `backend/.env`; never put private credentials in frontend files.

| Variable | Purpose |
| --- | --- |
| `FIREBASE_API_KEY` | Firebase web API key used by the backend and returned in public configuration |
| `FIREBASE_AUTH_DOMAIN` | Firebase Authentication domain |
| `FIREBASE_PROJECT_ID` | Firebase project identifier |
| `FIREBASE_SERVICE_ACCOUNT_PATH` | Optional path to the Firebase Admin service-account JSON; the default is `backend/serviceAccountKey.json` |
| `RECAPTCHA_SITE_KEY` | Public reCAPTCHA site key used by the registration page |
| `RECAPTCHA_SECRET_KEY` | Private reCAPTCHA verification key |
| `SMTP_HOST`, `SMTP_PORT` | SMTP server address and port |
| `SMTP_USERNAME`, `SMTP_APP_PASSWORD` | SMTP authentication credentials |
| `SMTP_FROM` | Optional sender address; defaults to `SMTP_USERNAME` |
| `MFA_CHALLENGE_SECRET` | Long, random signing key for short-lived MFA login challenges |
| `PASSWORD_RESET_URL` | Frontend reset-password URL included in reset emails |
| `ADMIN_EMAILS` | Comma-separated email allowlist for bootstrapping administrator accounts |

Use your own project credentials and long random secrets. The repository ignores `.env` files and `backend/serviceAccountKey.json`.

Public registrations receive the `normal` role unless their email is in
`ADMIN_EMAILS`. Set that Render environment variable to a comma-separated list
of initial administrator addresses. The user's Firestore `role` field is
authoritative at login; project owners can set it to `admin` in the Firebase
Console. The backend then synchronizes the Firebase Auth custom claim. Admins
can also promote or demote users from User Management. Role changes take
effect for the user on their next sign-in.

## Main API routes

| Method | Path | Purpose |
| --- | --- | --- |
| `GET` | `/` | Backend health check |
| `GET` | `/api/public-config` | Public Firebase and reCAPTCHA web configuration |
| `POST` | `/api/auth/register` | Verify CAPTCHA and create an account |
| `POST` | `/api/auth/login` | Verify credentials and handle MFA challenges |
| `POST` | `/api/auth/forgot-password` | Send a password-reset email |
| `GET`, `PATCH` | `/api/user/profile` | Read or update the signed-in user's profile |
| `GET` | `/api/user/security` | Read email-verification and MFA status |
| `POST` | `/api/user/mfa/setup` | Start authenticator enrollment |
| `POST` | `/api/user/mfa/verify` | Verify the authenticator code and enable MFA |
| `GET` | `/api/user/activity` | Read recent account activity |
| `GET` | `/api/admin/users` | List accounts (admin only) |
| `PATCH` | `/api/admin/users/{uid}/role` | Set a user's role to `normal` or `admin` (admin only) |
| `POST` | `/api/admin/users/{uid}/disable` | Disable an account (admin only) |
| `POST` | `/api/admin/users/{uid}/enable` | Re-enable an account (admin only) |
| `POST` | `/api/admin/users/{uid}/reset-password` | Email an account password-reset link (admin only) |

Authenticated user routes require a Firebase ID token in the `Authorization: Bearer` header.

## Notes

- MFA secrets, roles, and user profiles are stored in Firestore. Publish the repository's `firestore.rules` in Firebase Console before deployment; these rules deny direct client access while allowing the trusted backend Admin SDK to access data. Project owners can still edit documents in the Firebase Console.
- The frontend uses the Render API at `https://acs-tpyu.onrender.com` from both local and deployed pages.
- Rotate credentials immediately if they are accidentally exposed; do not put real keys or passwords in documentation, source control, or issue reports.
