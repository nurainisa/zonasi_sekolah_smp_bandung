import os
from contextlib import contextmanager
from pathlib import Path
import psycopg
from dotenv import load_dotenv
from psycopg.rows import dict_row

load_dotenv(Path(__file__).with_name('.env'))

def get_connection():
    return psycopg.connect(host=os.getenv('DB_HOST', 'localhost'),
        port=os.getenv('DB_PORT', '5432'), dbname=os.getenv('DB_NAME', 'zonasi_sekolah'),
        user=os.getenv('DB_USER', 'postgres'), password=os.getenv('DB_PASSWORD'),
        row_factory=dict_row, connect_timeout=15)

def fetch_all(query, params=None):
    with get_connection() as conn:
        with conn.cursor() as cursor:
            cursor.execute(query, params)
            return cursor.fetchall()

def fetch_one(query, params=None):
    data = fetch_all(query, params)
    return data[0] if data else None

def execute(query, params=None):
    """Jalankan INSERT/UPDATE/DELETE, kembalikan jumlah baris yang berubah."""
    with get_connection() as conn:
        with conn.cursor() as cursor:
            cursor.execute(query, params)
            return cursor.rowcount

@contextmanager
def transaksi():
    """Beberapa perintah dalam satu transaksi: semua berhasil, atau semua dibatalkan."""
    with get_connection() as conn:
        with conn.cursor() as cursor:
            yield cursor
