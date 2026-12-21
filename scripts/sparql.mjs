// Wikidata SPARQL queries with retries, shared by the data scripts.

const USER_AGENT =
  "WikiPeopleGuessGame/0.1 (https://github.com/fnavas5/wiki-game; data build script)";
const SPARQL = "https://query.wikidata.org/sparql";
const sleep = (ms) => new Promise((r) => setTimeout(r, ms));

// tries: how many times to ask before giving up. A long answer that keeps
// getting cut off throws an error with cutOff set, so the caller can split
// the query into smaller ones.
export async function sparql(query, attempt = 1, tries = 4) {
  let res;
  try {
    res = await fetch(SPARQL, {
      method: "POST",
      headers: {
        "User-Agent": USER_AGENT,
        Accept: "application/sparql-results+json",
        "Content-Type": "application/x-www-form-urlencoded",
      },
      body: new URLSearchParams({ query }),
    });
  } catch (err) {
    if (attempt < 4) {
      console.warn(`  Wikidata connection dropped (${err.message}), retrying…`);
      await sleep(5000 * attempt);
      return sparql(query, attempt + 1, tries);
    }
    throw err;
  }
  if (!res.ok) {
    if (attempt < 4 && (res.status === 429 || res.status >= 500)) {
      const wait =
        Number(res.headers.get("retry-after")) * 1000 || 5000 * attempt;
      console.warn(
        `  Wikidata said ${res.status}, retrying in ${wait / 1000}s`,
      );
      await sleep(wait);
      return sparql(query, attempt + 1, tries);
    }
    throw new Error(`Wikidata query failed: ${res.status} ${await res.text()}`);
  }
  try {
    const json = await res.json();
    return json.results.bindings;
  } catch (err) {
    // Wikidata sometimes cuts off a long answer midway; ask again.
    if (attempt < tries) {
      console.warn(`  Wikidata answer was cut off (${err.message}), retrying…`);
      await sleep(5000 * attempt);
      return sparql(query, attempt + 1, tries);
    }
    err.cutOff = true;
    throw err;
  }
}
