import { pullPlayerStats } from "./lookup.js";

export default {
  async fetch(request, env) {
    const url = new URL(request.url);
    if (url.pathname === "/api/lookup") {
      if (request.method !== "POST") {
        return Response.json({ success: false, error: "Use POST." }, { status: 405 });
      }
      try {
        const body = await request.json();
        const gamertag = String(body.gamertag || "").trim();
        const platform = body.platform || "common-gen5";
        if (!gamertag) {
          return Response.json({ success: false, error: "Enter a gamertag." }, { status: 400 });
        }
        return Response.json(await pullPlayerStats(gamertag, body.club || "", platform));
      } catch (err) {
        const message = err instanceof Error ? err.message : "EA lookup failed.";
        return Response.json({ success: false, error: message }, { status: 502 });
      }
    }
    return env.ASSETS.fetch(request);
  },
};
