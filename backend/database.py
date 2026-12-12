import os
import certifi
import mysql.connector
from dotenv import load_dotenv

load_dotenv()


def get_db_connection():
    use_ssl = os.getenv("DB_SSL", "false").strip().lower() in ("true", "1", "yes")
    default_port = "4000" if use_ssl else "3306"

    config = {
        "host": os.getenv("DB_HOST", "localhost"),
        "port": int(os.getenv("DB_PORT", default_port)),
        "user": os.getenv("DB_USER", "root"),
        "password": os.getenv("DB_PASSWORD", "root"),
        "database": os.getenv("DB_NAME", "emergency_shelter"),
        "autocommit": True,
    }

    if use_ssl:
        config["ssl_ca"] = os.getenv("DB_SSL_CA", certifi.where())
        config["ssl_verify_cert"] = True

    return mysql.connector.connect(**config)
