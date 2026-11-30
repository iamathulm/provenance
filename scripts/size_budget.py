"""Fail when the stack's images exceed the local footprint budget (default 5 GB).

Usage: python scripts/size_budget.py [--limit-gb 5] IMAGE [IMAGE ...]
Sizes come from `docker image inspect`; the images must be built or pulled first.
"""

import argparse
import subprocess
import sys

GB = 1_000_000_000


def image_size(image: str) -> int:
    result = subprocess.run(  # noqa: S603 - fixed argv, no shell
        ["docker", "image", "inspect", "--format", "{{.Size}}", image],  # noqa: S607 - docker on PATH
        capture_output=True,
        text=True,
        check=True,
    )
    return int(result.stdout.strip())


def main() -> int:
    parser = argparse.ArgumentParser(description=__doc__.splitlines()[0])
    parser.add_argument("--limit-gb", type=float, default=5.0)
    parser.add_argument("images", nargs="+")
    args = parser.parse_args()
    total = 0
    for image in args.images:
        size = image_size(image)
        total += size
        print(f"{size / GB:6.2f} GB  {image}")
    verdict = "within" if total <= args.limit_gb * GB else "OVER"
    print(f"{total / GB:6.2f} GB  total, {verdict} the {args.limit_gb:g} GB budget")
    return 0 if verdict == "within" else 1


if __name__ == "__main__":
    sys.exit(main())
