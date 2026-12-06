#!/usr/bin/env python3
"""Merge Info.ios.plist overrides into generated Tauri iOS Info.plist safely."""
import plistlib
import sys
from pathlib import Path


def main() -> int:
    if len(sys.argv) != 3:
        print("Usage: ios-merge-plist.py <override.plist> <target_Info.plist>", file=sys.stderr)
        return 2

    src_path = Path(sys.argv[1])
    dst_path = Path(sys.argv[2])

    if not src_path.is_file():
        print(f"Override plist not found: {src_path}", file=sys.stderr)
        return 1
    if not dst_path.is_file():
        print(f"Target Info.plist not found: {dst_path}", file=sys.stderr)
        return 1

    with src_path.open("rb") as f:
        override = plistlib.load(f)
    with dst_path.open("rb") as f:
        target = plistlib.load(f)

    merged_keys = []
    for key, value in override.items():
        if key == "NSBonjourServices" and isinstance(value, list) and isinstance(target.get(key), list):
            existing = list(target[key])
            for item in value:
                if item not in existing:
                    existing.append(item)
            target[key] = existing
        else:
            target[key] = value
        merged_keys.append(key)

    with dst_path.open("wb") as f:
        plistlib.dump(target, f, fmt=plistlib.FMT_XML, sort_keys=True)

    print(f"Merged {len(merged_keys)} iOS plist keys into {dst_path}: {', '.join(merged_keys)}")
    return 0


if __name__ == "__main__":
    raise SystemExit(main())
