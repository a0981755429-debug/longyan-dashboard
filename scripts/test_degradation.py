"""Offline integration tests: synthetic CSV sources, real site/ICS generators."""
import csv
import io
import json
import pathlib
import sys
import tempfile
import unittest
from unittest.mock import patch

sys.path.insert(0, str(pathlib.Path(__file__).resolve().parent))
import build


def fixture(key, marker):
    fields = build.SHEETS[key][2]
    values = {
        "編號": {"todo": "T001", "doc": "A01", "rec": "R001"}.get(key, ""),
        "活動代碼": f"行政-TEST-{key.upper()}", "狀態": "未開始", "日期狀態": "已決議",
        "國曆日期": "2027-01-20", "活動日": "2027-01-20",
        "預估日期": "2027-01-20", "期限": "2027-01-20", "日期": "2027-01-20",
        "活動": f"CAL-{marker}" if key == "cal" else f"LUNAR-{marker}",
        "項目": f"LUNAR-{marker}", "會議名稱": f"MTG-{marker}",
    }
    stream = io.StringIO()
    writer = csv.writer(stream, lineterminator="\n")
    writer.writerow(fields)
    writer.writerow([values.get(field, f"{key.upper()}-{marker}") for field in fields])
    return stream.getvalue().encode("utf-8")


class DegradationTest(unittest.TestCase):
    def setUp(self):
        tmp = tempfile.TemporaryDirectory()
        self.addCleanup(tmp.cleanup)
        self.out = pathlib.Path(tmp.name) / "_site"

    def run_build(self, failed=(), old=()):
        failed, old = set(failed), set(old)
        def fetch(url, tries=3):
            for key, (sid, *_) in build.SHEETS.items():
                if f"/d/{sid}/" in url:
                    if key in failed:
                        raise RuntimeError("simulated source outage")
                    return fixture(key, "FRESH")
            if url.endswith("/data/meta.json"):
                return json.dumps({"sheets": {k: {"sourceAt": "2026-12-15T08:00+08:00"} for k in old}}).encode()
            for key in old:
                if url.endswith(f"/data/{key}.csv"):
                    return fixture(key, "OLD")
            raise RuntimeError("simulated missing old copy")

        with patch.object(build, "OUT", self.out), patch.object(build, "fetch", side_effect=fetch):
            build.main()
        return json.loads((self.out / "data/meta.json").read_text(encoding="utf-8"))["sheets"]

    def rows(self, key):
        with (self.out / "data" / f"{key}.csv").open(encoding="utf-8") as f:
            return list(csv.reader(f))

    def assert_independent_services(self):
        self.assertTrue((self.out / "index.html").is_file())
        self.assertTrue((self.out / "fuwu/index.html").is_file())
        self.assertTrue((self.out / "fuwu/sitemap.xml").is_file())
        for src in pathlib.Path("diandeng").rglob("*"):
            if src.is_file():
                self.assertEqual(src.read_bytes(), (self.out / src).read_bytes())
        self.assertTrue((self.out / "diandeng/index.html").is_file())
        ics = (self.out / "calendar.ics").read_text(encoding="utf-8")
        self.assertTrue(ics.startswith("BEGIN:VCALENDAR\n"))
        self.assertTrue(ics.endswith("END:VCALENDAR\n"))
        return ics

    def assert_degraded(self, meta):
        for key in build.SHEETS:
            self.assertEqual(meta[key]["status"], "failed")
            self.assertEqual(meta[key]["rows"], 0)
            self.assertEqual(self.rows(key), [build.SHEETS[key][2]])
        ics = self.assert_independent_services()
        self.assertNotIn("CAL-OLD", ics)
        self.assertNotIn("LUNAR-OLD", ics)
        self.assertNotIn("CAL-FRESH", ics)
        # Static announcement schedule remains available.
        expected = build.ics.from_ann(json.loads((self.out / "announcements.json").read_text(encoding="utf-8")))
        self.assertEqual(ics.count("BEGIN:VEVENT"), len({(x["date"], x["title"].lstrip("✓ ")) for x in expected}))

    def test_all_sources_fail_even_with_old_copies(self):
        self.assert_degraded(self.run_build(failed=build.SHEETS, old=build.SHEETS))

    def test_all_sources_fail_without_old_copies(self):
        self.assert_degraded(self.run_build(failed=build.SHEETS))

    def test_all_sources_normal(self):
        meta = self.run_build()
        for key in build.SHEETS:
            self.assertEqual(meta[key]["status"], "ok")
            self.assertEqual(len(self.rows(key)), 2)
        ics = self.assert_independent_services()
        self.assertIn("SUMMARY:CAL-FRESH", ics)
        self.assertIn("SUMMARY:LUNAR-FRESH", ics)

    def test_partial_failure_preserves_existing_policy(self):
        failed = set(build.NO_FALLBACK) | {"mtg", "lunar"}
        meta = self.run_build(failed=failed, old=build.SHEETS)
        for key in build.NO_FALLBACK:
            self.assertEqual(meta[key]["status"], "failed")
            self.assertEqual(len(self.rows(key)), 1)
        for key in ("mtg", "lunar"):
            self.assertEqual(meta[key]["status"], "fallback")
            self.assertEqual(meta[key]["sourceAt"], "2026-12-15T08:00+08:00")
            self.assertEqual(len(self.rows(key)), 2)
        for key in set(build.SHEETS) - failed:
            self.assertEqual(meta[key]["status"], "ok")
        ics = self.assert_independent_services()
        self.assertIn("SUMMARY:LUNAR-OLD", ics)
        self.assertNotIn("CAL-OLD", ics)

    def test_recovery_rebuilds_calendar_and_csv(self):
        self.assert_degraded(self.run_build(failed=build.SHEETS, old=build.SHEETS))
        meta = self.run_build()
        for key in build.SHEETS:
            self.assertEqual(meta[key]["status"], "ok")
            self.assertEqual(len(self.rows(key)), 2)
        ics = self.assert_independent_services()
        self.assertIn("SUMMARY:CAL-FRESH", ics)
        self.assertIn("SUMMARY:LUNAR-FRESH", ics)
        self.assertNotIn("LUNAR-OLD", ics)


class PublicColumnsTest(unittest.TestCase):
    """01、04、05 正本只公開白名單欄位。"""

    def test_whitelist_drops_internal_columns(self):
        src = "會議名稱,主要決議,摘要重點,來源檔案,正式紀錄\nA,內部決議,內部摘要,F:\\x.docx,有\n"
        out, dropped = build.keep_public_cols("mtg", src)
        self.assertEqual(out.splitlines()[0], "會議名稱,正式紀錄")
        self.assertNotIn("內部決議", out)
        self.assertEqual(set(dropped), {"主要決議", "摘要重點", "來源檔案"})

    def test_required_columns_are_whitelisted(self):
        for key, allow in build.PUBLIC_COLS.items():
            need = build.SHEETS[key][2] + build.SHEETS[key][3]
            self.assertEqual([c for c in need if c not in allow], [], key)

    def test_other_tables_untouched(self):
        src = "編號,待辦事項\nT001,x\n"
        self.assertEqual(build.keep_public_cols("todo", src), (src, []))


if __name__ == "__main__":
    unittest.main()
