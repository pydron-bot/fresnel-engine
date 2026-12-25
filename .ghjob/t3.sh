set -o pipefail; npx vitest run --shard=3/3 2>&1 | tail -25
