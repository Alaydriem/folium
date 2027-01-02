#!/usr/bin/env python3
"""Usage: check_report_key.py <IPA or zipped .app>...

Fails when the program of the app does not hold the host of SENTRY_DSN, so that a build that was
given the key and lost it does not ship. No value is printed.
"""

import os
import plistlib
import re
import sys
import zipfile
from urllib.parse import urlsplit


class ReportKey:
    # The Info.plist of an app itself, not of a bundle or an extension inside it.
    APP = re.compile(r"^(?:Payload/)?[^/]+\.app/Info\.plist$")

    @staticmethod
    def host(dsn):
        """The host as it is written in the DSN, or an empty string."""
        return urlsplit(dsn.strip()).netloc.rsplit("@", 1)[-1].split(":")[0]

    @classmethod
    def programs(cls, path):
        with zipfile.ZipFile(path) as archive:
            for name in archive.namelist():
                if cls.APP.match(name):
                    info = plistlib.loads(archive.read(name))
                    program = name[: -len("Info.plist")] + info["CFBundleExecutable"]
                    yield archive.read(program)

    @classmethod
    def run(cls, paths, dsn):
        host = cls.host(dsn)
        if not paths or not host:
            print("::error::no app to look into, or SENTRY_DSN has no host")
            return 2
        for path in paths:
            if not os.path.isfile(path):
                print(f"::error::{path} is not there")
                return 1
            programs = list(cls.programs(path))
            if not programs:
                print(f"::error::{path} holds no app")
                return 1
            if not all(host.encode() in program for program in programs):
                print(f"::error::the program in {path} does not hold the key that the build was given")
                return 1
        print(f"The program holds the report key: {', '.join(paths)}")
        return 0


if __name__ == "__main__":
    sys.exit(ReportKey.run(sys.argv[1:], os.environ.get("SENTRY_DSN", "")))
