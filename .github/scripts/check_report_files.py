#!/usr/bin/env python3
"""Usage: check_report_files.py <folder or file>...

Fails when a source map or a debug file is in what ships. A zip file (APK, AAB, IPA, MSIX) is
looked into.
"""

import os
import struct
import sys
import zipfile


class ReportFiles:
    MAPS = (".js.map", ".mjs.map", ".cjs.map", ".css.map")
    DEBUG_FILES = (".pdb", ".dwp", ".debug", ".dbg")
    # Google Play takes this part out of a bundle, so no device gets it.
    PLAY_ONLY = "BUNDLE-METADATA/"

    @classmethod
    def problem(cls, name, data):
        """What is wrong with a file of this name, or None. `data` gives its bytes."""
        lower = name.lower()
        if lower.endswith(cls.MAPS):
            return "a source map"
        if lower.endswith(".map"):
            head = data()
            if head.lstrip().startswith(b"{") and b'"mappings"' in head:
                return "a source map"
        if lower.endswith(cls.DEBUG_FILES) or any(
            part.endswith(".dsym") for part in lower.split("/")
        ):
            return "a debug file"
        if lower.endswith((".so", ".elf")) or "." not in lower.rsplit("/", 1)[-1]:
            if cls.has_debug_data(data()):
                return "a program that still holds its debug data"
        return None

    @staticmethod
    def has_debug_data(data):
        """Whether an ELF program (Linux, Android) holds a `.debug_info` section."""
        if data[:4] != b"\x7fELF":
            return False
        wide = data[4] == 2
        order = "<" if data[5] == 1 else ">"
        table, = struct.unpack_from(order + ("Q" if wide else "I"), data, 40 if wide else 32)
        size, count, names = struct.unpack_from(order + "HHH", data, 58 if wide else 46)
        if table == 0 or names >= count:
            return False
        offset_at = 24 if wide else 16
        text, = struct.unpack_from(
            order + ("Q" if wide else "I"), data, table + names * size + offset_at
        )
        for section in range(count):
            name, = struct.unpack_from(order + "I", data, table + section * size)
            if data[text + name : data.find(b"\0", text + name)] == b".debug_info":
                return True
        return False

    @classmethod
    def in_zip(cls, path):
        with zipfile.ZipFile(path) as archive:
            for name in archive.namelist():
                if name.endswith("/") or name.startswith(cls.PLAY_ONLY):
                    continue
                problem = cls.problem(name, lambda: archive.read(name))
                if problem:
                    yield f"{path}!{name}: {problem}"

    @classmethod
    def in_file(cls, path):
        def data():
            with open(path, "rb") as file:
                return file.read()

        problem = cls.problem(path.replace(os.sep, "/"), data)
        if problem:
            yield f"{path}: {problem}"
        elif zipfile.is_zipfile(path) and not path.lower().endswith(".exe"):
            yield from cls.in_zip(path)

    @classmethod
    def in_path(cls, path):
        if os.path.isfile(path):
            yield from cls.in_file(path)
            return
        for folder, _, names in os.walk(path):
            for name in names:
                file = os.path.join(folder, name)
                # A link ships no bytes of its own, and may point nowhere on this runner.
                if not os.path.islink(file):
                    yield from cls.in_file(file)

    @classmethod
    def run(cls, paths):
        if not paths:
            print(__doc__)
            return 2
        # A path that is not there would pass with nothing looked at.
        missing = [path for path in paths if not os.path.exists(path)]
        for path in missing:
            print(f"::error::{path} is not there")
        found = [problem for path in paths for problem in cls.in_path(path)]
        for problem in found:
            print(f"::error::{problem}")
        if found or missing:
            return 1
        print(f"No source map and no debug file in: {', '.join(paths)}")
        return 0


if __name__ == "__main__":
    sys.exit(ReportFiles.run(sys.argv[1:]))
