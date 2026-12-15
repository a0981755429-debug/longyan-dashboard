import csv
import json
import pathlib
import sys
import tempfile
import unittest
from unittest.mock import patch

sys.path.insert(0, str(pathlib.Path(__file__).resolve().parent))
import build


class DegradationTest(unittest.TestCase):
    def test_all_sources_fail_even_with_old_copies(self):
        with tempfile.TemporaryDirectory() as tmp:
            out = pathlib.Path(tmp) / "_site"
            def fetch(url, tries=3):
                if "docs.google.com" in url:
                    raise RuntimeError("offline")
                key = url.rsplit("/", 1)[-1].split(".")[0]
                if key in build.SHEETS:
                    return (",".join(build.SHEETS[key][2]) + "\n" +
                            ",".join(["OLD"] * len(build.SHEETS[key][2])) + "\n").encode()
                return b"{}"
            with patch.object(build, "OUT", out), patch.object(build, "fetch", side_effect=fetch), patch.object(build.ics, "build", return_value=0), patch.object(build.fuwu, "build", return_value=0):
                build.main()
            meta = json.loads((out / "data/meta.json").read_text())
            for key in build.SHEETS:
                self.assertEqual(meta["sheets"][key]["status"], "failed")
                with (out / "data" / (key + ".csv")).open() as f:
                    self.assertEqual(len(list(csv.reader(f))), 1)
            self.assertTrue((out / "diandeng/index.html").is_file())


if __name__ == "__main__":
    unittest.main()
