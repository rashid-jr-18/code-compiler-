#!/usr/bin/env bash
# ==============================================================================
# EduTech Compiler - Install Standard Languages into Piston Container
# ==============================================================================

set -e

echo "=== Installing All 18 Piston Packages (Covers All 20 Standard Languages) ==="

# 18 Piston packages (gcc covers both C & C++; HTML runs in browser)
LANGUAGES=("python" "gcc" "java" "node" "typescript" "dotnet" "go" "rust" "kotlin" "swift" "ruby" "php" "dart" "scala" "elixir" "erlang" "sqlite3" "bash")

for LANG in "${LANGUAGES[@]}"; do
  echo "Installing $LANG..."
  curl -fsS -X POST http://localhost:2000/api/v2/packages \
    -H "Content-Type: application/json" \
    -d "{\"language\":\"$LANG\",\"version\":\"*\"}" || echo "Failed or already installed: $LANG"
done

echo ""
echo "=== Installed Languages Check ==="
curl -s http://localhost:2000/api/v2/runtimes
echo ""
