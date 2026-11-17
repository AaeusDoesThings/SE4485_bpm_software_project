import unittest
from datetime import datetime
from unittest.mock import patch

from cattr_source import (
    CattrEventLogRequest,
    CattrSourceDataError,
    generate_cattr_event_log_csv,
    preview_cattr_event_log,
)
from event_log_store import parse_event_log_csv


class CattrSourceTests(unittest.TestCase):
    def setUp(self):
        self.request = CattrEventLogRequest(
            project_names=["ONB-TEST-001"],
            user_roles={3: "HR Manager"},
            stored_timezone="America/Chicago",
        )
        self.record = {
            "project_id": 1,
            "project_name": "ONB-TEST-001",
            "task_name": "Review Documents",
            "interval_id": 14,
            "user_id": 3,
            "user_name": "Test User",
            "start_at": datetime(2026, 11, 9, 14, 0, 0),
            "end_at": datetime(2026, 11, 9, 14, 2, 0),
        }

    def test_generates_csv_in_memory_and_returns_normalized_events(self):
        connection = FakeConnection()
        with (
            patch("cattr_source._connect_to_cattr", return_value=connection),
            patch("cattr_source._validate_selected_projects"),
            patch("cattr_source.query_records", return_value=[self.record]),
            patch(
                "cattr_source.parse_event_log_csv",
                wraps=parse_event_log_csv,
            ) as parse_csv,
        ):
            events = generate_cattr_event_log_csv(self.request)

        self.assertTrue(connection.closed)
        csv_bytes = parse_csv.call_args.args[0]
        self.assertTrue(csv_bytes.startswith(b"Case_Id,Activity,Timestamp,Role"))
        self.assertEqual(len(events), 1)
        self.assertEqual(events[0]["case_id"], "ONB-TEST-001")
        self.assertEqual(events[0]["activity"], "Review Documents")
        self.assertEqual(
            events[0]["timestamp_original"],
            "2026-11-09T14:02:00-06:00",
        )
        self.assertEqual(events[0]["role"], "HR Manager")

    def test_preview_returns_at_most_fifty_events_and_indicates_more(self):
        records = [dict(self.record, interval_id=index + 1) for index in range(51)]
        with (
            patch("cattr_source._connect_to_cattr", return_value=FakeConnection()),
            patch("cattr_source._validate_selected_projects"),
            patch("cattr_source.query_records", return_value=records) as query,
        ):
            events, has_more = preview_cattr_event_log(self.request)

        self.assertEqual(len(events), 50)
        self.assertTrue(has_more)
        self.assertEqual(query.call_args.kwargs["limit"], 51)

    def test_rejects_more_than_one_hundred_thousand_events(self):
        records = [self.record] * 100_001
        connection = FakeConnection()
        with (
            patch("cattr_source._connect_to_cattr", return_value=connection),
            patch("cattr_source._validate_selected_projects"),
            patch("cattr_source.query_records", return_value=records),
        ):
            with self.assertRaisesRegex(CattrSourceDataError, "more than 100,000"):
                generate_cattr_event_log_csv(self.request)

        self.assertTrue(connection.closed)

    def test_rejects_unknown_timezone_before_connecting(self):
        request = self.request.model_copy(update={"stored_timezone": "Not/AZone"})
        with patch("cattr_source._connect_to_cattr") as connect:
            with self.assertRaisesRegex(CattrSourceDataError, "Unknown IANA timezone"):
                generate_cattr_event_log_csv(request)

        connect.assert_not_called()


class FakeConnection:
    def __init__(self):
        self.closed = False

    def close(self):
        self.closed = True


if __name__ == "__main__":
    unittest.main()
