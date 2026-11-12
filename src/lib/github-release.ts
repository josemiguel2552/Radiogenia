/**
 * Ficheros de una release del repositorio privado, servidos sin hacerlo
 * público: radiogen.ai pide a GitHub (con un token que solo vive en el
 * servidor) una URL de descarga temporal y redirige a ella. La URL caduca
 * en minutos y no sirve para volver a descargar más tarde.
 *
 * Variables: GITHUB_DESCARGAS_TOKEN (lectura del contenido del repositorio)
 * y, opcional, GITHUB_DESCARGAS_REPO (propietario/repositorio).
 */

const REPO_POR_DEFECTO = "josemiguel2552/Radiogenia";

export async function urlTemporalDeRelease(tag: string, fichero: string): Promise<string | null> {
  const token = process.env.GITHUB_DESCARGAS_TOKEN;
  if (!token) return null;
  const repo = process.env.GITHUB_DESCARGAS_REPO || REPO_POR_DEFECTO;
  const api = "https://api.github.com";
  const cab = { Authorization: `Bearer ${token}`, "X-GitHub-Api-Version": "2022-11-28", "User-Agent": "radiogenia" };
  const rel = await fetch(`${api}/repos/${repo}/releases/tags/${encodeURIComponent(tag)}`, { headers: { ...cab, Accept: "application/vnd.github+json" }, cache: "no-store" });
  if (!rel.ok) return null;
  const datos = (await rel.json()) as { assets?: { id: number; name: string }[] };
  const asset = datos.assets?.find((a) => a.name === fichero);
  if (!asset) return null;
  const res = await fetch(`${api}/repos/${repo}/releases/assets/${asset.id}`, {
    headers: { ...cab, Accept: "application/octet-stream" },
    redirect: "manual",
    cache: "no-store",
  });
  return res.headers.get("location");
}
