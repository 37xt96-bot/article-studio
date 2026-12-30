export async function onRequestPost(context) {
  const { request, env } = context;

  const jsonHeaders = { "Content-Type": "application/json" };

  try {
    const body = await request.json();
    const { password, slug, title, date, summary, blocks } = body;

    if (!env.PUBLISH_PASSWORD || !env.GITHUB_TOKEN) {
      return new Response(
        JSON.stringify({
          error: "Server is missing PUBLISH_PASSWORD or GITHUB_TOKEN environment variables in Cloudflare."
        }),
        { status: 500, headers: jsonHeaders }
      );
    }

    if (!password || password !== env.PUBLISH_PASSWORD) {
      return new Response(
        JSON.stringify({ error: "Incorrect publish password." }),
        { status: 401, headers: jsonHeaders }
      );
    }

    if (!slug || !title || !Array.isArray(blocks)) {
      return new Response(
        JSON.stringify({ error: "Invalid article data." }),
        { status: 400, headers: jsonHeaders }
      );
    }

    const OWNER = "37xt96-bot";
    const REPO = "article-studio";

    const ghHeaders = {
      "Authorization": `Bearer ${env.GITHUB_TOKEN}`,
      "Accept": "application/vnd.github+json",
      "Content-Type": "application/json",
      "User-Agent": "article-studio-cloudflare-pages"
    };

    const toBase64 = (str) => {
      const bytes = new TextEncoder().encode(str);
      let binary = "";
      for (let i = 0; i < bytes.length; i++) {
        binary += String.fromCharCode(bytes[i]);
      }
      return btoa(binary);
    };

    const fromBase64 = (b64) => {
      const clean = b64.replace(/\s/g, "");
      const binary = atob(clean);
      const bytes = new Uint8Array(binary.length);
      for (let i = 0; i < binary.length; i++) {
        bytes[i] = binary.charCodeAt(i);
      }
      return new TextDecoder().decode(bytes);
    };

    // 1. Save article JSON
    const articlePath = `articles/${slug}.json`;
    const articleGet = await fetch(
      `https://api.github.com/repos/${OWNER}/${REPO}/contents/${articlePath}`,
      { headers: ghHeaders }
    );
    const articleSha = articleGet.ok ? (await articleGet.json()).sha : undefined;

    const articlePut = await fetch(
      `https://api.github.com/repos/${OWNER}/${REPO}/contents/${articlePath}`,
      {
        method: "PUT",
        headers: ghHeaders,
        body: JSON.stringify({
          message: `Publish article: ${title}`,
          content: toBase64(JSON.stringify({ title, date, summary, blocks }, null, 2)),
          sha: articleSha
        })
      }
    );

    if (!articlePut.ok) {
      const errText = await articlePut.text();
      return new Response(
        JSON.stringify({ error: `Failed to save article: ${errText}` }),
        { status: articlePut.status, headers: jsonHeaders }
      );
    }

    // 2. Update articles/index.json
    const indexPath = "articles/index.json";
    const indexGet = await fetch(
      `https://api.github.com/repos/${OWNER}/${REPO}/contents/${indexPath}`,
      { headers: ghHeaders }
    );
    let indexList = [];
    let indexSha;
    if (indexGet.ok) {
      const indexJson = await indexGet.json();
      indexSha = indexJson.sha;
      indexList = JSON.parse(fromBase64(indexJson.content));
    }
    indexList = indexList.filter((item) => item.slug !== slug);
    indexList.unshift({ slug, title, date, summary });

    const indexPut = await fetch(
      `https://api.github.com/repos/${OWNER}/${REPO}/contents/${indexPath}`,
      {
        method: "PUT",
        headers: ghHeaders,
        body: JSON.stringify({
          message: `Update articles index for: ${title}`,
          content: toBase64(JSON.stringify(indexList, null, 2)),
          sha: indexSha
        })
      }
    );

    if (!indexPut.ok) {
      const errText = await indexPut.text();
      return new Response(
        JSON.stringify({ error: `Failed to update index: ${errText}` }),
        { status: indexPut.status, headers: jsonHeaders }
      );
    }

    return new Response(
      JSON.stringify({ success: true, slug, title }),
      { status: 200, headers: jsonHeaders }
    );
  } catch (err) {
    return new Response(
      JSON.stringify({ error: err.message || "Unexpected server error." }),
      { status: 500, headers: jsonHeaders }
    );
  }
}
