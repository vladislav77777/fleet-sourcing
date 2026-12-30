import os
from pathlib import Path
import httpx
import psycopg
from temporalio.client import Client


async def connect():
    url = (
        os.getenv("DATABASE_URL")
        or (Path(os.environ["CREDENTIALS_DIRECTORY"]) / "db").read_text().strip()
    )
    return await psycopg.AsyncConnection.connect(url, connect_timeout=4)


async def temporal():
    return await Client.connect(
        os.getenv("TEMPORAL_ADDRESS", "127.0.0.1:7233"),
        namespace=os.getenv("FLEET_NAMESPACE", "fleet"),
    )


async def inventory():
    async with httpx.AsyncClient(timeout=6) as client:
        response = await client.get(
            os.getenv("INVENTORY_URL", "http://127.0.0.1:19306/stock")
        )
        response.raise_for_status()
        return response.json()


async def current_stock(warehouse):
    return next(
        (d["stock"] for d in (await inventory())["depots"] if d["name"] == warehouse),
        None,
    )


async def initialize():
    async with await connect() as db:
        await db.execute(
            """CREATE TABLE IF NOT EXISTS fleet_runs (
            session_id text PRIMARY KEY, workflow_id text UNIQUE NOT NULL, created timestamptz NOT NULL DEFAULT now())"""
        )
        await db.execute(
            """CREATE TABLE IF NOT EXISTS fleet_orders (
            workflow_id text PRIMARY KEY, receipt jsonb NOT NULL, created timestamptz NOT NULL DEFAULT now())"""
        )
