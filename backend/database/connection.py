import os
from pathlib import Path

import firebase_admin
from firebase_admin import credentials


def get_firebase_app() -> firebase_admin.App:
    try:
        return firebase_admin.get_app()
    except ValueError:
        default_service_account_path = Path(__file__).resolve().parent.parent / "serviceAccountKey.json"
        service_account_path = os.getenv("FIREBASE_SERVICE_ACCOUNT_PATH")
        if service_account_path is None and default_service_account_path.is_file():
            service_account_path = str(default_service_account_path)

        if service_account_path:
            certificate_path = Path(service_account_path)
            if not certificate_path.is_absolute():
                certificate_path = default_service_account_path.parent / certificate_path
            credential = credentials.Certificate(str(certificate_path))
            project_id = os.getenv("FIREBASE_PROJECT_ID")
            options = {"projectId": project_id} if project_id else None
            return firebase_admin.initialize_app(credential, options)

        project_id = os.getenv("FIREBASE_PROJECT_ID")
        options = {"projectId": project_id} if project_id else None
        return firebase_admin.initialize_app(options=options)
