// A DOI's citation as BibTeX, from doi.org's content negotiation (it redirects to the
// registrar, e.g. Crossref). `apps/web/src/utils/doi.ts`, with the fetch injectable.
//
// Plain .ts: the `vue` alias is only for .vue files, which nsh-vue rewrites.

type Fetcher = (url: string, init?: { headers?: Record<string, string>; signal?: AbortSignal }) => Promise<{ ok: boolean; status: number; text(): Promise<string> }>

/** The BibTeX of `doi`; rejects with a sentence the dialog can show. */
export async function fetchDoiBibtex(doi: string, signal?: AbortSignal, fetcher: Fetcher = fetch as unknown as Fetcher): Promise<string> {
  const url = `https://doi.org/${doi.split("/").map(encodeURIComponent).join("/")}`
  let response: Awaited<ReturnType<Fetcher>>
  try {
    response = await fetcher(url, { headers: { Accept: "application/x-bibtex" }, signal })
  } catch (error) {
    if (signal?.aborted) throw error
    throw new Error("Couldn't reach doi.org. Check the connection, or paste the BibTeX instead.")
  }
  if (response.status === 404) throw new Error(`No record found for DOI ${doi}.`)
  if (!response.ok) throw new Error(`doi.org answered ${response.status} for DOI ${doi}.`)
  const text = await response.text()
  if (!text.trim().startsWith("@")) throw new Error(`doi.org has no BibTeX for DOI ${doi}.`)
  return text
}
