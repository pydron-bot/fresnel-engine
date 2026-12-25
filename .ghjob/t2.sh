set -o pipefail; npx vitest run --shard=2/3 2>&1 | tail -25
