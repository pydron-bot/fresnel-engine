/**
 * Historically patched three r186's `ConditionalNode.setup` double-build bug (which ran nested `If` branches 2^N times
 * and left cross-arm variable reads behind).
 *
 * Verified fixed upstream in three r188 (`ConditionalNode.js` no longer double-builds via `nodeBlock`: nested 6-deep
 * branches run 1 time instead of 64, and cross-arm reads are empty). Kept exported as a safe idempotent no-op for API
 * compatibility.
 */
export function installSingleBranchBuilds(): boolean {
  return false;
}
