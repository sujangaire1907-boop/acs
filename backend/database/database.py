from google.cloud.firestore import Client
from firebase_admin import firestore

from .connection import get_firebase_app


def get_database() -> Client:
    return firestore.client(app=get_firebase_app())
