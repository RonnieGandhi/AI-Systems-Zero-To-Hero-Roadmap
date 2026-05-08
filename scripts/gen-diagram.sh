#!/usr/bin/env bash
# Usage: ./scripts/gen-diagram.sh <input.mmd> <output-name>
# Example: ./scripts/gen-diagram.sh diagrams/src/api-rate-limiter.mmd api-rate-limiter-hld
#
# Outputs to: web/public/diagrams/<output-name>.svg
# Then reference in markdown as: ![Alt text](/diagrams/<output-name>.svg)

set -e

MMDC=/opt/homebrew/bin/mmdc
INPUT="$1"
NAME="$2"
OUT_DIR="$(dirname "$0")/../web/public/diagrams"
OUTPUT="$OUT_DIR/${NAME}.svg"

if [[ -z "$INPUT" || -z "$NAME" ]]; then
  echo "Usage: $0 <input.mmd> <output-name>"
  exit 1
fi

mkdir -p "$OUT_DIR"

"$MMDC" \
  -i "$INPUT" \
  -o "$OUTPUT" \
  -b transparent \
  -w 1200

echo "✓ Written to $OUTPUT"
echo "  Use in markdown: ![${NAME}](/diagrams/${NAME}.svg)"
