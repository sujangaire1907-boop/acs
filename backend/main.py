import logging
import os
import smtplib
import time
from email.message import EmailMessage
from typing import Literal
from urllib.parse import parse_qs, urlencode, urlparse

import requests
import jwt
import pyotp
from firebase_admin import auth, firestore
from firebase_admin.exceptions import FirebaseError
from fastapi import FastAPI, HTTPException, Query, Request
from fastapi.middleware.cors import CORSMiddleware
from google.api_core.exceptions import GoogleAPIError
from google.auth.exceptions import GoogleAuthError
from pydantic import BaseModel, Field

from database import get_database
from database.connection import get_firebase_app

app = FastAPI(title="SecureGate API", version="0.1.0")
logger = logging.getLogger(__name__)
IDENTITY_TOOLKIT_URL = "https://identitytoolkit.googleapis.com/v1"


class RegisterRequest(BaseModel):
    fullName: str = Field(min_length=2, max_length=100)
    username: str = Field(pattern=r"^[A-Za-z0-9_.-]{3,30}$")
    email: str = Field(min_length=3, max_length=254)
    password: str = Field(min_length=15, max_length=128)
    captchaToken: str = Field(min_length=1)


class LoginRequest(BaseModel):
    email: str | None = Field(default=None, max_length=254)
    password: str | None = Field(default=None, max_length=128)
    mfaCode: str | None = Field(default=None, pattern=r"^[0-9]{6}$")
    challengeToken: str | None = None


class ForgotPasswordRequest(BaseModel):
    email: str = Field(min_length=3, max_length=254)


class ProfileUpdateRequest(BaseModel):
    fullName: str = Field(min_length=2, max_length=100)
    username: str = Field(pattern=r"^[A-Za-z0-9_.-]{3,30}$")


class MfaCodeRequest(BaseModel):
    code: str = Field(pattern=r"^[0-9]{6}$")


class AdminRoleUpdateRequest(BaseModel):
    role: Literal["normal", "admin"]


class AdminUserActionRequest(BaseModel):
    reason: str = Field(default="", max_length=500)


app.add_middleware(
    CORSMiddleware,
    allow_origins=[
        "*"
    ],
    allow_credentials=True,
    allow_methods=["*"],
    allow_headers=["*"],
)


@app.get("/")
def health_check() -> dict[str, str]:
    return {"status": "ok"}


@app.get("/api/public-config")
def public_config() -> dict[str, str]:
    return {
        "firebaseApiKey": os.getenv("FIREBASE_API_KEY", ""),
        "firebaseAuthDomain": os.getenv("FIREBASE_AUTH_DOMAIN", ""),
        "firebaseProjectId": os.getenv("FIREBASE_PROJECT_ID", ""),
        "recaptchaSiteKey": os.getenv("RECAPTCHA_SITE_KEY", ""),
    }


def _identity_toolkit_request(
    operation: str,
    payload: dict[str, str | bool],
) -> tuple[int, dict]:
    api_key = os.getenv("FIREBASE_API_KEY")
    if not api_key:
        raise HTTPException(status_code=503, detail="Firebase Authentication is not configured")
    try:
        response = requests.post(
            f"{IDENTITY_TOOLKIT_URL}/{operation}",
            params={"key": api_key},
            json=payload,
            timeout=10,
        )
        response_data = response.json()
    except requests.RequestException as error:
        logger.exception("Firebase Authentication request failed")
        raise HTTPException(status_code=502, detail="Firebase Authentication is unavailable") from error
    if not isinstance(response_data, dict):
        raise HTTPException(status_code=502, detail="Firebase returned an invalid response")
    return response.status_code, response_data


def _firebase_error_code(response_data: dict) -> str:
    error = response_data.get("error")
    if isinstance(error, dict) and isinstance(error.get("message"), str):
        return error["message"].split(":", maxsplit=1)[0]
    return ""


def _authenticated_claims(request: Request) -> dict:
    authorization = request.headers.get("authorization", "")
    scheme, _, token = authorization.partition(" ")
    if scheme.lower() != "bearer" or not token:
        raise HTTPException(status_code=401, detail="Authentication required")
    try:
        return auth.verify_id_token(token)
    except (FirebaseError, ValueError) as error:
        raise HTTPException(status_code=401, detail="Invalid or expired session") from error


def _authenticated_uid(request: Request) -> str:
    decoded = _authenticated_claims(request)
    uid = decoded.get("uid")
    if not isinstance(uid, str):
        raise HTTPException(status_code=401, detail="Invalid or expired session")
    return uid


def _authenticated_admin_uid(request: Request) -> str:
    decoded = _authenticated_claims(request)
    uid = decoded.get("uid")
    if not isinstance(uid, str):
        raise HTTPException(status_code=401, detail="Invalid or expired session")
    try:
        user = auth.get_user(uid)
    except (FirebaseError, GoogleAPIError, GoogleAuthError, OSError, ValueError) as error:
        logger.exception("Unable to verify administrator role for %s", uid)
        raise HTTPException(status_code=503, detail="Unable to verify administrator access") from error
    claims = user.custom_claims or {}
    if claims.get("role") != "admin" and (user.email or "").lower() not in _admin_email_allowlist():
        raise HTTPException(status_code=403, detail="Administrator access required")
    return uid


def _admin_email_allowlist() -> set[str]:
    return {
        email.strip().lower()
        for email in os.getenv("ADMIN_EMAILS", "").split(",")
        if email.strip()
    }


def _resolve_account_role(
    profile: dict,
    firebase_user: auth.UserRecord,
) -> str:
    email = (firebase_user.email or profile.get("email") or "").strip().lower()
    if email in _admin_email_allowlist():
        return "admin"

    profile_role = profile.get("role")
    if profile_role in {"normal", "admin"}:
        return profile_role

    claim_role = (firebase_user.custom_claims or {}).get("role")
    return claim_role if claim_role in {"normal", "admin"} else "normal"


def _verify_captcha(token: str) -> None:
    secret = os.getenv("RECAPTCHA_SECRET_KEY")
    if not secret:
        raise HTTPException(status_code=503, detail="CAPTCHA verification is not configured")
    try:
        response = requests.post(
            "https://www.google.com/recaptcha/api/siteverify",
            data={"secret": secret, "response": token},
            timeout=10,
        )
        response.raise_for_status()
        result = response.json()
    except requests.RequestException as error:
        logger.exception("CAPTCHA verification request failed")
        raise HTTPException(status_code=502, detail="CAPTCHA verification is unavailable") from error
    if not isinstance(result, dict) or result.get("success") is not True:
        error_codes = result.get("error-codes") if isinstance(result, dict) else None
        logger.warning(
            "CAPTCHA verification failed: %s",
            error_codes or "invalid response",
        )
        code = error_codes[0] if isinstance(error_codes, list) and error_codes else "invalid-response"
        raise HTTPException(
            status_code=400,
            detail=f"CAPTCHA verification failed: {code}",
        )


def _send_smtp_email(recipient: str, subject: str, body: str) -> None:
    smtp_host = os.getenv("SMTP_HOST", "smtp.gmail.com")
    smtp_port = int(os.getenv("SMTP_PORT", "465"))
    smtp_username = os.getenv("SMTP_USERNAME")
    smtp_password = os.getenv("SMTP_APP_PASSWORD")
    sender = os.getenv("SMTP_FROM", smtp_username or "")
    if not smtp_username or not smtp_password:
        raise OSError("SMTP credentials are not configured")

    message = EmailMessage()
    message["Subject"] = subject
    message["From"] = sender
    message["To"] = recipient
    message.set_content(body)

    with smtplib.SMTP_SSL(smtp_host, smtp_port, timeout=10) as smtp:
        smtp.login(smtp_username, smtp_password.replace(" ", ""))
        smtp.send_message(message)


def _send_login_notification(
    recipient: str,
    ip_address: str,
    user_agent: str,
) -> None:
    _send_smtp_email(
        recipient,
        "New sign-in to your SecureGate account",
        "A new sign-in was detected for your SecureGate account.\n\n"
        f"Network location (IP address): {ip_address}\n"
        f"Device/browser: {user_agent}\n\n"
        "If this was not you, change your password immediately."
    )


def _verify_totp(secret: str, code: str) -> bool:
    return pyotp.TOTP(secret).verify(code, valid_window=1)


def _mfa_challenge_secret() -> str:
    secret = os.getenv("MFA_CHALLENGE_SECRET")
    if not secret:
        raise OSError("MFA challenge secret is not configured")
    return secret


def _create_mfa_challenge(uid: str) -> str:
    return jwt.encode(
        {"uid": uid, "purpose": "mfa-challenge", "exp": int(time.time()) + 300},
        _mfa_challenge_secret(),
        algorithm="HS256",
    )


def _verify_mfa_challenge(token: str) -> str:
    try:
        payload = jwt.decode(
            token,
            _mfa_challenge_secret(),
            algorithms=["HS256"],
        )
    except (jwt.PyJWTError, OSError, ValueError) as error:
        raise HTTPException(status_code=401, detail="MFA challenge expired") from error
    if payload.get("purpose") != "mfa-challenge":
        raise HTTPException(status_code=401, detail="MFA challenge expired")
    uid = payload.get("uid")
    if not isinstance(uid, str):
        raise HTTPException(status_code=401, detail="MFA challenge expired")
    return uid


@app.post("/api/auth/register", status_code=201)
def register(request: RegisterRequest) -> dict[str, str]:
    _verify_captcha(request.captchaToken)
    try:
        get_firebase_app()
        user = auth.create_user(
            email=request.email,
            password=request.password,
            display_name=request.fullName,
        )
    except auth.EmailAlreadyExistsError as error:
        raise HTTPException(
            status_code=409,
            detail="An account with this email already exists",
        ) from error
    except FirebaseError as error:
        logger.exception("Unable to create Firebase account")
        raise HTTPException(status_code=400, detail="Unable to create the account") from error

    try:
        role = (
            "admin"
            if request.email.strip().lower() in _admin_email_allowlist()
            else "normal"
        )
        get_database().collection("users").document(user.uid).set(
            {
                "fullName": request.fullName,
                "username": request.username,
                "email": request.email,
                "accountStatus": "active",
                "role": role,
                "createdAt": firestore.SERVER_TIMESTAMP,
            }
        )
    except (FirebaseError, GoogleAPIError, GoogleAuthError, OSError, ValueError) as error:
        logger.exception("Unable to save profile for newly registered Firebase user %s", user.uid)
        try:
            auth.delete_user(user.uid)
        except (FirebaseError, GoogleAPIError, GoogleAuthError, ValueError):
            logger.exception("Unable to roll back newly registered Firebase user %s", user.uid)
        raise HTTPException(status_code=503, detail="Unable to save the account profile") from error

    return {"uid": user.uid, "email": request.email}


@app.post("/api/auth/login")
def login(
    login_request: LoginRequest,
    fastapi_request: Request,
) -> dict[str, str | bool]:
    if login_request.challengeToken:
        uid = _verify_mfa_challenge(login_request.challengeToken)
        status_code = 200
        response_data = {"localId": uid}
    else:
        if not login_request.email or not login_request.password:
            raise HTTPException(status_code=422, detail="Email and password are required")
        status_code, response_data = _identity_toolkit_request(
            "accounts:signInWithPassword",
            {
                "email": login_request.email,
                "password": login_request.password,
                "returnSecureToken": True,
            },
        )
        if status_code >= 400:
            error_code = _firebase_error_code(response_data)
            if error_code == "MFA_REQUIRED":
                raise HTTPException(status_code=403, detail="MFA_REQUIRED")
            if error_code == "OPERATION_NOT_ALLOWED":
                raise HTTPException(status_code=503, detail="Email and password sign-in is disabled")
            raise HTTPException(status_code=401, detail="Invalid email or password")

    uid = response_data.get("localId")
    if not isinstance(uid, str):
        raise HTTPException(status_code=502, detail="Firebase returned an invalid sign-in response")

    try:
        profile = (
            get_database()
            .collection("users")
            .document(uid)
            .get()
            .to_dict()
            or {}
        )
    except (FirebaseError, GoogleAPIError, GoogleAuthError, OSError, ValueError) as error:
        logger.exception("Unable to load MFA settings for %s", uid)
        raise HTTPException(status_code=503, detail="Unable to load account security") from error

    try:
        firebase_user = auth.get_user(uid)
    except (FirebaseError, GoogleAPIError, GoogleAuthError, OSError, ValueError) as error:
        logger.exception("Unable to load account role for %s", uid)
        raise HTTPException(status_code=503, detail="Unable to load account role") from error

    account_email = firebase_user.email or profile.get("email") or ""
    role = _resolve_account_role(profile, firebase_user)
    if profile.get("role") != role:
        try:
            get_database().collection("users").document(uid).set(
                {"role": role},
                merge=True,
            )
        except (FirebaseError, GoogleAPIError, GoogleAuthError, OSError, ValueError) as error:
            logger.exception("Unable to save role for %s", uid)
            raise HTTPException(status_code=503, detail="Unable to load account role") from error

    if profile.get("mfaEnabled") is True:
        secret = profile.get("mfaSecret")
        if not isinstance(secret, str) or not secret:
            raise HTTPException(status_code=503, detail="MFA is not configured")
        if not login_request.mfaCode:
            if login_request.challengeToken:
                raise HTTPException(status_code=400, detail="Authenticator code is required")
            return {
                "mfaRequired": True,
                "challengeToken": _create_mfa_challenge(uid),
            }
        if not _verify_totp(secret, login_request.mfaCode):
            raise HTTPException(status_code=401, detail="Invalid authenticator code")

    try:
        custom_claims = dict(firebase_user.custom_claims or {})
        if custom_claims.get("role") != role:
            custom_claims["role"] = role
            auth.set_custom_user_claims(uid, custom_claims)
    except (FirebaseError, GoogleAPIError, GoogleAuthError, OSError, ValueError) as error:
        logger.exception("Unable to set role claims for %s", uid)
        raise HTTPException(status_code=503, detail="Unable to load account role") from error

    try:
        get_firebase_app()
        custom_token = auth.create_custom_token(uid, {"role": role}).decode("utf-8")
    except (FirebaseError, GoogleAPIError, GoogleAuthError, ValueError) as error:
        logger.exception("Unable to create Firebase sign-in token")
        raise HTTPException(status_code=503, detail="Firebase sign-in is unavailable") from error

    try:
        database = get_database()
        database.collection("users").document(uid).set(
            {"lastLoginAt": firestore.SERVER_TIMESTAMP},
            merge=True,
        )
        database.collection("security_events").add(
            {
                "userId": uid,
                "eventType": "Successful login",
                "severity": "Info",
                "status": "Success",
                "timestamp": firestore.SERVER_TIMESTAMP,
            }
        )
    except (FirebaseError, GoogleAPIError, GoogleAuthError, OSError, ValueError):
        logger.exception("Unable to record login activity for %s", uid)

    forwarded_for = fastapi_request.headers.get("x-forwarded-for", "")
    ip_address = forwarded_for.split(",", maxsplit=1)[0].strip()
    if not ip_address:
        ip_address = fastapi_request.client.host if fastapi_request.client else "Unknown"
    user_agent = fastapi_request.headers.get("user-agent", "Unknown")
    try:
        if account_email:
            _send_login_notification(account_email, ip_address, user_agent)
    except (OSError, smtplib.SMTPException, ValueError):
        logger.exception("Unable to send login notification to %s", login_request.email)

    return {"customToken": custom_token}


@app.get("/api/user/profile")
def user_profile(request: Request) -> dict:
    uid = _authenticated_uid(request)
    try:
        user = auth.get_user(uid)
        snapshot = get_database().collection("users").document(uid).get()
    except (FirebaseError, GoogleAPIError, GoogleAuthError, OSError, ValueError) as error:
        logger.exception("Unable to load profile for %s", uid)
        raise HTTPException(status_code=503, detail="Unable to load profile") from error
    profile = snapshot.to_dict() if snapshot.exists else {}
    return {
        "fullName": profile.get("fullName") or user.display_name or "User",
        "username": profile.get("username") or "",
        "email": profile.get("email") or user.email or "",
        "accountStatus": profile.get("accountStatus") or "active",
        "lastLoginAt": profile.get("lastLoginAt"),
    }


@app.patch("/api/user/profile")
def update_user_profile(update: ProfileUpdateRequest, request: Request) -> dict[str, str]:
    uid = _authenticated_uid(request)
    try:
        get_database().collection("users").document(uid).set(
            {"fullName": update.fullName, "username": update.username},
            merge=True,
        )
        auth.update_user(uid, display_name=update.fullName)
    except (FirebaseError, GoogleAPIError, GoogleAuthError, OSError, ValueError) as error:
        logger.exception("Unable to update profile for %s", uid)
        raise HTTPException(status_code=503, detail="Unable to update profile") from error
    return {"status": "updated"}


@app.get("/api/user/security")
def user_security(request: Request) -> dict[str, bool]:
    uid = _authenticated_uid(request)
    try:
        user = auth.get_user(uid)
    except (FirebaseError, GoogleAPIError, GoogleAuthError, OSError, ValueError) as error:
        logger.exception("Unable to load security settings for %s", uid)
        raise HTTPException(status_code=503, detail="Unable to load security settings") from error
    try:
        profile = (
            get_database()
            .collection("users")
            .document(uid)
            .get()
            .to_dict()
            or {}
        )
    except (FirebaseError, GoogleAPIError, GoogleAuthError, OSError, ValueError) as error:
        logger.exception("Unable to load MFA settings for %s", uid)
        raise HTTPException(status_code=503, detail="Unable to load security settings") from error
    return {
        "emailVerified": user.email_verified,
        "mfaEnabled": profile.get("mfaEnabled") is True,
    }


@app.post("/api/user/mfa/setup")
def setup_mfa(request: Request) -> dict[str, str]:
    uid = _authenticated_uid(request)
    try:
        user = auth.get_user(uid)
        secret = pyotp.random_base32()
        get_database().collection("users").document(uid).set(
            {"mfaSecret": secret, "mfaEnabled": False},
            merge=True,
        )
    except (FirebaseError, GoogleAPIError, GoogleAuthError, OSError, ValueError) as error:
        logger.exception("Unable to start MFA setup for %s", uid)
        raise HTTPException(status_code=503, detail="Unable to start MFA setup") from error
    uri = pyotp.TOTP(secret).provisioning_uri(
        name=user.email or uid,
        issuer_name="SecureGate",
    )
    return {"secret": secret, "uri": uri}


@app.post("/api/user/mfa/verify")
def verify_mfa(mfa_request: MfaCodeRequest, request: Request) -> dict[str, str]:
    uid = _authenticated_uid(request)
    try:
        snapshot = get_database().collection("users").document(uid).get()
        profile = snapshot.to_dict() or {}
        secret = profile.get("mfaSecret")
        if not isinstance(secret, str) or not secret:
            raise HTTPException(status_code=400, detail="Start MFA setup first")
        if not _verify_totp(secret, mfa_request.code):
            raise HTTPException(status_code=401, detail="Invalid authenticator code")
        get_database().collection("users").document(uid).set(
            {"mfaEnabled": True},
            merge=True,
        )
    except HTTPException:
        raise
    except (FirebaseError, GoogleAPIError, GoogleAuthError, OSError, ValueError) as error:
        logger.exception("Unable to enable MFA for %s", uid)
        raise HTTPException(status_code=503, detail="Unable to enable MFA") from error
    return {"status": "enabled"}


@app.get("/api/user/activity")
def user_activity(request: Request) -> dict[str, list]:
    uid = _authenticated_uid(request)
    try:
        snapshots = (
            get_database()
            .collection("security_events")
            .where("userId", "==", uid)
            .limit(20)
            .get()
        )
    except (FirebaseError, GoogleAPIError, GoogleAuthError, OSError, ValueError) as error:
        logger.exception("Unable to load activity for %s", uid)
        raise HTTPException(status_code=503, detail="Unable to load account activity") from error
    events = [snapshot.to_dict() for snapshot in snapshots]
    events.sort(
        key=lambda event: event.get("timestamp") or 0,
        reverse=True,
    )
    return {"events": events[:5]}


@app.get("/api/admin/users")
def admin_list_users(
    request: Request,
    page: int = Query(default=1, ge=1),
    limit: int = Query(default=100, ge=1, le=100),
) -> dict:
    _authenticated_admin_uid(request)
    try:
        all_users = list(auth.list_users(max_results=1000).iterate_all())
        start = (page - 1) * limit
        page_users = all_users[start : start + limit]
        database = get_database()
        snapshots = database.get_all(
            [database.collection("users").document(user.uid) for user in page_users]
        )
        profiles = {
            snapshot.id: snapshot.to_dict() or {}
            for snapshot in snapshots
        }
    except (FirebaseError, GoogleAPIError, GoogleAuthError, OSError, ValueError) as error:
        logger.exception("Unable to list users for administrator")
        raise HTTPException(status_code=503, detail="Unable to load users") from error

    users = []
    for user in page_users:
        profile = profiles.get(user.uid, {})
        metadata = user.user_metadata
        role = _resolve_account_role(profile, user)
        users.append(
            {
                "uid": user.uid,
                "email": user.email,
                "fullName": profile.get("fullName") or user.display_name,
                "displayName": user.display_name,
                "role": role,
                "disabled": user.disabled,
                "emailVerified": user.email_verified,
                "mfaEnabled": profile.get("mfaEnabled") is True,
                "createdAt": profile.get("createdAt") or metadata.creation_timestamp,
                "lastLoginAt": profile.get("lastLoginAt") or metadata.last_sign_in_timestamp,
            }
        )
    return {"users": users, "page": page, "limit": limit, "total": len(all_users)}


@app.patch("/api/admin/users/{target_uid}/role")
def admin_update_user_role(
    target_uid: str,
    update: AdminRoleUpdateRequest,
    request: Request,
) -> dict[str, str]:
    admin_uid = _authenticated_admin_uid(request)
    if target_uid == admin_uid and update.role != "admin":
        raise HTTPException(status_code=400, detail="You cannot remove your own admin role")
    try:
        user = auth.get_user(target_uid)
        if update.role == "normal" and (user.email or "").lower() in _admin_email_allowlist():
            raise HTTPException(
                status_code=400,
                detail="Remove this email from ADMIN_EMAILS before changing its role",
            )
        get_database().collection("users").document(target_uid).set(
            {"role": update.role},
            merge=True,
        )
        claims = dict(user.custom_claims or {})
        claims["role"] = update.role
        auth.set_custom_user_claims(target_uid, claims)
    except HTTPException:
        raise
    except (FirebaseError, GoogleAPIError, GoogleAuthError, OSError, ValueError) as error:
        logger.exception("Unable to set role for user %s", target_uid)
        raise HTTPException(status_code=503, detail="Unable to update user role") from error
    return {"uid": target_uid, "role": update.role}


def _record_admin_action(
    admin_uid: str,
    target_uid: str,
    event_type: str,
    reason: str,
) -> None:
    try:
        get_database().collection("security_events").add(
            {
                "userId": target_uid,
                "actorId": admin_uid,
                "eventType": event_type,
                "severity": "Warning",
                "status": "Success",
                "reason": reason,
                "timestamp": firestore.SERVER_TIMESTAMP,
            }
        )
    except (FirebaseError, GoogleAPIError, GoogleAuthError, OSError, ValueError):
        logger.exception("Unable to record admin action %s for %s", event_type, target_uid)


@app.post("/api/admin/users/{target_uid}/disable")
def admin_disable_user(
    target_uid: str,
    action: AdminUserActionRequest,
    request: Request,
) -> dict[str, str]:
    admin_uid = _authenticated_admin_uid(request)
    if target_uid == admin_uid:
        raise HTTPException(status_code=400, detail="You cannot disable your own account")
    try:
        auth.update_user(target_uid, disabled=True)
    except (FirebaseError, GoogleAPIError, GoogleAuthError, OSError, ValueError) as error:
        logger.exception("Unable to disable user %s", target_uid)
        raise HTTPException(status_code=503, detail="Unable to disable account") from error
    _record_admin_action(admin_uid, target_uid, "Account disabled by administrator", action.reason)
    return {"uid": target_uid, "status": "disabled"}


@app.post("/api/admin/users/{target_uid}/enable")
def admin_enable_user(
    target_uid: str,
    action: AdminUserActionRequest,
    request: Request,
) -> dict[str, str]:
    admin_uid = _authenticated_admin_uid(request)
    try:
        auth.update_user(target_uid, disabled=False)
    except (FirebaseError, GoogleAPIError, GoogleAuthError, OSError, ValueError) as error:
        logger.exception("Unable to enable user %s", target_uid)
        raise HTTPException(status_code=503, detail="Unable to enable account") from error
    _record_admin_action(admin_uid, target_uid, "Account enabled by administrator", action.reason)
    return {"uid": target_uid, "status": "enabled"}


@app.post("/api/admin/users/{target_uid}/reset-password")
def admin_reset_user_password(target_uid: str, request: Request) -> dict[str, str]:
    _authenticated_admin_uid(request)
    try:
        user = auth.get_user(target_uid)
        if not user.email:
            raise HTTPException(status_code=400, detail="User does not have an email address")
        firebase_link = auth.generate_password_reset_link(user.email)
        oob_code = parse_qs(urlparse(firebase_link).query).get("oobCode", [None])[0]
        if not oob_code:
            raise ValueError("Firebase reset link did not contain an action code")
        reset_page = os.getenv(
            "PASSWORD_RESET_URL",
            "http://127.0.0.1:5500/frontend/reset-password.html",
        )
        separator = "&" if "?" in reset_page else "?"
        reset_url = (
            f"{reset_page}{separator}"
            f"{urlencode({'mode': 'resetPassword', 'oobCode': oob_code})}"
        )
        _send_smtp_email(
            user.email,
            "Reset your SecureGate password",
            "A password reset was requested by a SecureGate administrator.\n\n"
            f"Reset your password: {reset_url}\n\n"
            "If you were not expecting this, contact your administrator.",
        )
    except HTTPException:
        raise
    except (FirebaseError, OSError, smtplib.SMTPException, ValueError) as error:
        logger.exception("Unable to send password reset to user %s", target_uid)
        raise HTTPException(status_code=503, detail="Unable to send password reset email") from error
    return {"status": "reset email sent"}


@app.post("/api/auth/forgot-password")
def forgot_password(request: ForgotPasswordRequest) -> dict[str, str]:
    try:
        get_firebase_app()
        firebase_link = auth.generate_password_reset_link(request.email)
        oob_code = parse_qs(urlparse(firebase_link).query).get("oobCode", [None])[0]
        if not oob_code:
            raise ValueError("Firebase reset link did not contain an action code")
        reset_page = os.getenv(
            "PASSWORD_RESET_URL",
            "http://127.0.0.1:5500/frontend/reset-password.html",
        )
        separator = "&" if "?" in reset_page else "?"
        reset_url = (
            f"{reset_page}{separator}"
            f"{urlencode({'mode': 'resetPassword', 'oobCode': oob_code})}"
        )
        _send_smtp_email(
            request.email,
            "Reset your SecureGate password",
            "A password reset was requested for your SecureGate account.\n\n"
            f"Reset your password: {reset_url}\n\n"
            "If you did not request this, you can ignore this email.",
        )
    except (auth.UserNotFoundError, auth.UnexpectedResponseError):
        pass
    except (FirebaseError, OSError, smtplib.SMTPException, ValueError) as error:
        logger.exception("Unable to send password reset email to %s", request.email)
        raise HTTPException(status_code=503, detail="Password reset service is unavailable") from error
    return {
        "message": "If an account exists with that email, password reset instructions will be sent."
    }


@app.get("/test/firestore")
def test_firestore_connection() -> dict[str, str]:
    try:
        get_database().collection("_health_check").limit(1).get()
    except (FirebaseError, GoogleAPIError, GoogleAuthError, OSError, ValueError) as error:
        logger.exception("Firestore connectivity test failed")
        raise HTTPException(
            status_code=503,
            detail="Firestore connection failed",
        ) from error
    return {"status": "connected", "service": "firestore"}

