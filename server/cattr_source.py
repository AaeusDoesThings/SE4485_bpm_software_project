import os
from zoneinfo import ZoneInfo, ZoneInfoNotFoundError

import mysql.connector
from pydantic import BaseModel, Field

from event_log_store import parse_event_log_csv
from export_cattr_event_log import (
    build_event_rows,
    list_project_users,
    query_records,
    serialize_event_rows,
)


PREVIEW_LIMIT = 50
MAX_PROJECTS = 50
MAX_IMPORT_EVENTS = 100_000


class CattrProjectSelection(BaseModel):
    project_names: list[str] = Field(min_length=1, max_length=MAX_PROJECTS)


class CattrEventLogRequest(CattrProjectSelection):
    user_roles: dict[int, str] = Field(min_length=1)
    stored_timezone: str = Field(min_length=1, max_length=64)


class CattrSourceUnavailable(Exception):
    pass


class CattrSourceDataError(ValueError):
    pass


def _normalized_project_names(project_names: list[str]) -> list[str]:
    names = [name.strip() for name in project_names]
    if any(not name for name in names):
        raise CattrSourceDataError("Select one or more Cattr projects.")
    if len(set(names)) != len(names):
        raise CattrSourceDataError("A Cattr project may only be selected once.")
    return names


def _connect_to_cattr():
    host = os.environ.get("CATTR_DB_HOST", "cattr-db").strip()
    database = os.environ.get("CATTR_DB_NAME", "cattr").strip()
    username = os.environ.get("CATTR_DB_USER", "cattr").strip()
    password = os.environ.get("CATTR_DB_PASSWORD", "")
    try:
        port = int(os.environ.get("CATTR_DB_PORT", "3306"))
    except ValueError as error:
        raise CattrSourceUnavailable(
            "The Cattr database port is not a valid number."
        ) from error

    if not host or not database or not username or not password:
        raise CattrSourceUnavailable(
            "Cattr database access is not configured. Set CATTR_DB_PASSWORD "
            "in the root .env file."
        )
    if not 1 <= port <= 65535:
        raise CattrSourceUnavailable("The Cattr database port is out of range.")

    try:
        return mysql.connector.connect(
            host=host,
            port=port,
            user=username,
            password=password,
            database=database,
            connection_timeout=5,
            read_timeout=30,
            write_timeout=30,
        )
    except mysql.connector.Error as error:
        raise CattrSourceUnavailable(
            "Unable to connect to Cattr's database. Check that Cattr is running "
            "and its database password matches the backend configuration."
        ) from error


def _list_active_projects(connection) -> list[str]:
    with connection.cursor(dictionary=True) as cursor:
        cursor.execute(
            """
            SELECT DISTINCT p.name
            FROM time_intervals AS ti
            JOIN tasks AS t ON t.id = ti.task_id
            JOIN projects AS p ON p.id = t.project_id
            JOIN users AS u ON u.id = ti.user_id
            WHERE ti.deleted_at IS NULL
              AND ti.start_at IS NOT NULL
              AND ti.end_at IS NOT NULL
              AND t.deleted_at IS NULL
              AND p.deleted_at IS NULL
              AND u.deleted_at IS NULL
            ORDER BY p.name
            """
        )
        return [row["name"] for row in cursor.fetchall()]


def _validate_selected_projects(connection, project_names: list[str]) -> None:
    placeholders = ", ".join(["%s"] * len(project_names))
    with connection.cursor(dictionary=True) as cursor:
        cursor.execute(
            f"""
            SELECT p.name, COUNT(DISTINCT p.id) AS project_count
            FROM time_intervals AS ti
            JOIN tasks AS t ON t.id = ti.task_id
            JOIN projects AS p ON p.id = t.project_id
            JOIN users AS u ON u.id = ti.user_id
            WHERE ti.deleted_at IS NULL
              AND ti.start_at IS NOT NULL
              AND ti.end_at IS NOT NULL
              AND t.deleted_at IS NULL
              AND p.deleted_at IS NULL
              AND u.deleted_at IS NULL
              AND p.name IN ({placeholders})
            GROUP BY p.name
            """,
            project_names,
        )
        selected = cursor.fetchall()

    names = {row["name"] for row in selected}
    missing_names = sorted(set(project_names) - names)
    if missing_names:
        raise CattrSourceDataError(
            "No active time intervals found for selected project(s): "
            + ", ".join(missing_names)
        )
    duplicate_names = sorted(
        row["name"] for row in selected if row["project_count"] > 1
    )
    if duplicate_names:
        raise CattrSourceDataError(
            "Project names must be unique to serve as Case ID; duplicate name(s): "
            + ", ".join(duplicate_names)
        )


def list_cattr_projects() -> list[str]:
    connection = _connect_to_cattr()
    try:
        return _list_active_projects(connection)
    except mysql.connector.Error as error:
        raise CattrSourceUnavailable(
            "Unable to read projects from Cattr's database."
        ) from error
    finally:
        connection.close()


def list_cattr_users(project_names: list[str]) -> list[dict]:
    names = _normalized_project_names(project_names)
    connection = _connect_to_cattr()
    try:
        _validate_selected_projects(connection, names)
        users = list_project_users(connection, names)
    except CattrSourceDataError:
        raise
    except mysql.connector.Error as error:
        raise CattrSourceUnavailable(
            "Unable to read users from the selected Cattr projects."
        ) from error
    finally:
        connection.close()

    if not users:
        raise CattrSourceDataError(
            "No users with active time intervals were found in the selected projects."
        )
    return [
        {"id": user["user_id"], "name": user["user_name"]}
        for user in users
    ]


def _validated_request(request: CattrEventLogRequest) -> tuple[list[str], ZoneInfo]:
    names = _normalized_project_names(request.project_names)
    if any(not role.strip() for role in request.user_roles.values()):
        raise CattrSourceDataError("Enter a business role for every Cattr user.")
    if any(len(role.strip()) > 255 for role in request.user_roles.values()):
        raise CattrSourceDataError("Business roles must be 255 characters or fewer.")
    try:
        timezone = ZoneInfo(request.stored_timezone.strip())
    except (ZoneInfoNotFoundError, ValueError) as error:
        raise CattrSourceDataError(
            f"Unknown IANA timezone: {request.stored_timezone.strip()}"
        ) from error
    return names, timezone


def _create_events(
    request: CattrEventLogRequest, limit: int
) -> list[dict]:
    names, timezone = _validated_request(request)
    connection = _connect_to_cattr()
    try:
        _validate_selected_projects(connection, names)
        records = query_records(connection, names, limit=limit)
    except mysql.connector.Error as error:
        raise CattrSourceUnavailable(
            "Unable to read time intervals from Cattr's database."
        ) from error
    finally:
        connection.close()

    if limit > MAX_IMPORT_EVENTS and len(records) > MAX_IMPORT_EVENTS:
        raise CattrSourceDataError(
            f"The selected projects contain more than {MAX_IMPORT_EVENTS:,} events. "
            "Select fewer projects before importing."
        )

    try:
        rows = build_event_rows(records, request.user_roles, timezone)
        for row in rows:
            if len(row["Case_Id"]) > 255 or len(row["Activity"]) > 255:
                raise CattrSourceDataError(
                    "Cattr project and task names must be 255 characters or fewer."
                )
        csv_text = serialize_event_rows(rows)
        events = parse_event_log_csv(csv_text.encode("utf-8"))
    except CattrSourceDataError:
        raise
    except ValueError as error:
        raise CattrSourceDataError(str(error)) from error
    return events


def preview_cattr_event_log(
    request: CattrEventLogRequest,
) -> tuple[list[dict], bool]:
    events = _create_events(request, PREVIEW_LIMIT + 1)
    has_more = len(events) > PREVIEW_LIMIT
    return events[:PREVIEW_LIMIT], has_more


def generate_cattr_event_log_csv(request: CattrEventLogRequest) -> list[dict]:
    return _create_events(request, MAX_IMPORT_EVENTS + 1)
