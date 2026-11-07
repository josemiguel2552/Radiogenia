/**
 * Runs once when the server process starts, before it serves anything.
 *
 * The only thing here is the guarantee the downloadable version makes:
 * that it talks to nobody. Installing it at this point rather than inside
 * a route means it covers every request path, including the ones added
 * later by someone who has never read local-network-guard.ts.
 */
export async function register() {
  const { isLocalMode } = await import("./lib/local-mode");
  if (!isLocalMode()) return;
  const { installLocalNetworkGuard } = await import("./lib/local-network-guard");
  installLocalNetworkGuard();
  console.log("[local] red bloqueada salvo esta máquina");
}
