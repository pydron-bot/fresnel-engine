set -o pipefail; npx vitest run --shard=1/3 2>&1 | tail -25
