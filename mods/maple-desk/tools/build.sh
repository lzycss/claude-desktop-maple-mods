#!/bin/sh
set -eu
DIR="$(cd "$(dirname "$0")" && pwd)"
swiftc -O "$DIR/winid.swift" -o "$DIR/winid"
swiftc -O "$DIR/wintitle.swift" -o "$DIR/wintitle"
echo "Built winid & wintitle in $DIR"
