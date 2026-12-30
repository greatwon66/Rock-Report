const EA_HEADERS = {
  "User-Agent":
    "Mozilla/5.0 (Windows NT 10.0; Win64; x64) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/131.0.0.0 Safari/537.36",
  Accept: "application/json, text/plain, */*",
  "Accept-Language": "en-US,en;q=0.9",
  Origin: "https://www.ea.com",
  Referer: "https://www.ea.com/",
  "sec-ch-ua": '"Google Chrome";v="131", "Chromium";v="131", "Not_A Brand";v="24"',
  "sec-ch-ua-mobile": "?0",
  "sec-ch-ua-platform": '"Windows"',
  "sec-fetch-dest": "empty",
  "sec-fetch-mode": "cors",
  "sec-fetch-site": "same-site",
};

const LINE_KEYS = [
  "goals", "goalsPg", "assists", "assistsPg", "points", "pointsPg",
  "takeaways", "takeawaysPg", "interceptions", "interceptionsPg",
  "blocks", "blocksPg", "possession", "possessionPg", "wins", "winsPg",
  "losses", "lossesPg", "plusMinus", "plusMinusPg", "shotPct",
  "hits", "hitsPg", "pim", "pimPg",
];

function num(value) {
  if (value == null || value === "") return null;
  const n = Number(value);
  return Number.isFinite(n) ? n : null;
}

function field(member, keys) {
  for (const key of keys) {
    const value = num(member[key]);
    if (value != null) return value;
  }
  return null;
}

function rate(total, games) {
  if (total == null || games == null || games <= 0) return null;
  return Math.round((total / games) * 100) / 100;
}

function positionName(raw) {
  const key = String(raw || "").replace(/[^a-z]/gi, "").toLowerCase();
  if (!key) return "";
  if (key === "c" || key.includes("center")) return "Center";
  if (key === "lw" || key.includes("left")) return "Left Wing";
  if (key === "rw" || key.includes("right")) return "Right Wing";
  if (key === "d" || key.includes("defense") || key.includes("defence")) return "Defense";
  if (key === "g" || key.includes("goal")) return "Goalie";
  return "";
}

function positionFromMember(member) {
  const labeled = positionName(member.favoritePosition);
  if (labeled) return labeled;
  const buckets = [
    ["Center", field(member, ["cgp"])],
    ["Left Wing", field(member, ["lwgp"])],
    ["Right Wing", field(member, ["rwgp"])],
    ["Defense", field(member, ["dgp"])],
    ["Goalie", field(member, ["glgp"])],
  ].sort((a, b) => (b[1] ?? -1) - (a[1] ?? -1));
  return buckets[0] && (buckets[0][1] ?? 0) > 0 ? buckets[0][0] : "";
}

function isFullMember(member) {
  return ("takeaways" in member || "sktakeaways" in member) &&
    ("shotpct" in member || "skshotpct" in member) &&
    ("bs" in member || "skbs" in member);
}

function emptyLine() {
  return Object.fromEntries(LINE_KEYS.map((key) => [key, null]));
}

function lineComplete(line) {
  return LINE_KEYS.every((key) => line[key] != null);
}

function statLineFromMember(member, position) {
  const games = field(member, ["gamesplayed", "gp", "skgp"]);
  const goalie = position === "Goalie";
  const goals = field(member, ["goals", "skgoals"]);
  const assists = field(member, ["assists", "skassists"]);
  const points = field(member, ["points", "skpoints"]) ?? (goals != null && assists != null ? goals + assists : null);
  const takeaways = field(member, ["takeaways", "sktakeaways"]);
  const interceptions = field(member, ["interceptions", "skinterceptions"]);
  const blocks = field(member, ["bs", "skbs"]);
  const possession = field(member, ["possession", "skpossession"]);
  const wins = goalie ? field(member, ["glwins", "wins", "skwins"]) : field(member, ["wins", "skwins"]);
  const losses = goalie ? field(member, ["gllosses", "losses", "sklosses"]) : field(member, ["losses", "sklosses"]);
  const plusMinus = field(member, ["plusmin", "skplusmin"]);
  const shotPct = field(member, ["shotpct", "skshotpct"]);
  const hits = field(member, ["hits", "skhits"]);
  const pim = field(member, ["pim", "skpim"]);
  const line = emptyLine();
  line.goals = goals;
  line.goalsPg = rate(goals, games);
  line.assists = assists;
  line.assistsPg = rate(assists, games);
  line.points = points;
  line.pointsPg = rate(points, games);
  line.takeaways = takeaways;
  line.takeawaysPg = rate(takeaways, games);
  line.interceptions = interceptions;
  line.interceptionsPg = rate(interceptions, games);
  line.blocks = blocks;
  line.blocksPg = rate(blocks, games);
  line.possession = possession;
  line.possessionPg = rate(possession, games);
  line.wins = wins;
  line.winsPg = rate(wins, games);
  line.losses = losses;
  line.lossesPg = rate(losses, games);
  line.plusMinus = plusMinus;
  line.plusMinusPg = rate(plusMinus, games);
  line.shotPct = shotPct;
  line.hits = hits;
  line.hitsPg = rate(hits, games);
  line.pim = pim;
  line.pimPg = rate(pim, games);
  return line;
}

function unchunk(src) {
  let out = "";
  let i = 0;
  while (i < src.length) {
    const nl = src.indexOf("\r\n", i);
    if (nl < 0) break;
    const size = parseInt(src.slice(i, nl), 16);
    if (!Number.isFinite(size) || size <= 0) break;
    const start = nl + 2;
    out += src.slice(start, start + size);
    i = start + size + 2;
  }
  return out;
}

function parseHttp(bytes) {
  const text = new TextDecoder().decode(bytes);
  const split = text.indexOf("\r\n\r\n");
  if (split < 0) throw new Error("EA returned an empty response.");
  const head = text.slice(0, split);
  const status = Number((head.split("\r\n")[0] || "").split(" ")[1] || 0);
  let body = text.slice(split + 4);
  const chunked = head.toLowerCase().includes("transfer-encoding: chunked");
  if (chunked) body = unchunk(body);
  return { status, body };
}

async function eaGetSocket(connect, pathAndQuery) {
  const socket = connect("proclubs.ea.com:443", { secureTransport: "on" });
  const request = [
    "GET /api/nhl/" + pathAndQuery + " HTTP/1.1",
    "Host: proclubs.ea.com",
    "User-Agent: " + EA_HEADERS["User-Agent"],
    "Accept: application/json, text/plain, */*",
    "Accept-Language: en-US,en;q=0.9",
    "Origin: https://www.ea.com",
    "Referer: https://www.ea.com/",
    "sec-ch-ua: " + EA_HEADERS["sec-ch-ua"],
    "sec-ch-ua-mobile: ?0",
    'sec-ch-ua-platform: "Windows"',
    "sec-fetch-dest: empty",
    "sec-fetch-mode: cors",
    "sec-fetch-site: same-site",
    "Connection: close",
    "",
    "",
  ].join("\r\n");
  const writer = socket.writable.getWriter();
  await writer.write(new TextEncoder().encode(request));
  await writer.close();
  const reader = socket.readable.getReader();
  const chunks = [];
  const timer = setTimeout(() => reader.cancel(), 15000);
  try {
    while (true) {
      const { done, value } = await reader.read();
      if (done) break;
      chunks.push(value);
    }
  } finally {
    clearTimeout(timer);
  }
  const total = chunks.reduce((sum, chunk) => sum + chunk.length, 0);
  const bytes = new Uint8Array(total);
  let offset = 0;
  for (const chunk of chunks) {
    bytes.set(chunk, offset);
    offset += chunk.length;
  }
  const parsed = parseHttp(bytes);
  if (parsed.status !== 200) throw new Error("EA returned " + parsed.status + ".");
  return JSON.parse(parsed.body);
}

async function eaGet(pathAndQuery) {
  let connect = null;
  try {
    ({ connect } = await import("cloudflare:sockets"));
  } catch {
    connect = null;
  }
  if (connect) return eaGetSocket(connect, pathAndQuery);
  const res = await fetch("https://proclubs.ea.com/api/nhl/" + pathAndQuery, {
    headers: EA_HEADERS,
    signal: AbortSignal.timeout(15000),
  });
  if (!res.ok) throw new Error("EA returned " + res.status + ".");
  return res.json();
}

async function searchMembers(gamertag, platform) {
  const query = new URLSearchParams({ platform, memberName: gamertag });
  try {
    const res = await fetch("https://stats.chelhead.com/search-members?" + query, {
      headers: {
        Accept: "application/json",
        "User-Agent": EA_HEADERS["User-Agent"],
        Origin: "https://chelhead.com",
        Referer: "https://chelhead.com/",
      },
      signal: AbortSignal.timeout(15000),
    });
    if (res.ok) {
      const body = await res.json();
      if (Array.isArray(body.members)) return body;
    }
  } catch {
    /* EA search is the fallback. */
  }
  const fallback = await eaGet(
    "members/search?platform=" + encodeURIComponent(platform) + "&memberName=" + encodeURIComponent(gamertag),
  );
  return { members: fallback.members || [], playerClubs: {} };
}

async function findClub(clubName, platform) {
  const search = await eaGet(
    "clubs/search?platform=" + encodeURIComponent(platform) + "&clubName=" + encodeURIComponent(clubName),
  );
  const clubs = Object.entries(search || {}).map(([key, club]) => ({
    clubId: String((club && club.clubId) || key),
    name: String((club && club.name) || ""),
  }));
  if (!clubs.length) throw new Error("No club matches “" + clubName + "”.");
  const wanted = clubName.trim().toLowerCase();
  return clubs.find((club) => club.name.toLowerCase() === wanted) || clubs[0];
}

function rosterHint(names) {
  const sample = (names || []).filter(Boolean).slice(0, 8).join(", ");
  return sample ? " Roster includes " + sample + "." : "";
}

async function fullMember(gamertag, clubId, platform) {
  const paths = ["members/stats", "members/career/stats"];
  let names = [];
  for (const path of paths) {
    const body = await eaGet(path + "?platform=" + encodeURIComponent(platform) + "&clubId=" + encodeURIComponent(clubId));
    const members = body.members || [];
    if (!names.length) names = members.map((member) => member.name || "").filter(Boolean);
    const tag = gamertag.trim().toLowerCase();
    const member = members.find((item) => String(item.name || "").toLowerCase() === tag);
    if (member && isFullMember(member)) return { member, names };
  }
  return names.length ? { member: null, names } : null;
}

function finish(member, clubId, clubName, allowPartial) {
  const position = positionFromMember(member);
  if (!position) throw new Error("EA didn't include a position.");
  const stats = statLineFromMember(member, position);
  if (!allowPartial && !lineComplete(stats)) throw new Error("EA's stat line was incomplete.");
  if (allowPartial && Object.values(stats).every((value) => value == null)) {
    throw new Error("EA has “" + (member.name || "that player") + "” but no stat line.");
  }
  const games = field(member, ["gamesplayed", "gp", "skgp"]);
  const winpct = position === "Goalie"
    ? field(member, ["glwinpct", "winpct", "skwinpct"])
    : field(member, ["winpct", "skwinpct"]);
  return { success: true, clubId, club: clubName, position, games, winpct, stats };
}

async function pullFromClub(gamertag, clubId, clubName, platform) {
  const found = await fullMember(gamertag, clubId, platform);
  if (!found || !found.member) {
    throw new Error("“" + gamertag + "” is not on " + clubName + "." + rosterHint(found && found.names));
  }
  return finish(found.member, clubId, clubName, false); 
}

async function pullByGamertag(gamertag, platform) {
  const found = await searchMembers(gamertag, platform);
  const tag = gamertag.trim().toLowerCase();
  const exact = (found.members || []).filter((member) => String(member.name || "").toLowerCase() === tag);
  if (!exact.length) {
    const sample = (found.members || []).map((member) => member.name).filter(Boolean).slice(0, 6).join(", ");
    throw new Error(sample ? "No exact match for “" + gamertag + "”. Close names: " + sample + "." : "No EA player matches “" + gamertag + "”.");
  }
  exact.sort((a, b) => (num(b.gamesplayed) || 0) - (num(a.gamesplayed) || 0));
  const member = exact[0];
  const linked = member.blazeId && found.playerClubs ? found.playerClubs[member.blazeId] : null;
  const clubId = linked && linked.clubId != null ? String(linked.clubId) : "";
  const clubName = linked && linked.clubName ? String(linked.clubName).trim() : "";
  if (clubId) {
    try {
      return await pullFromClub(gamertag, clubId, clubName || "that club", platform);
    } catch (err) {
      if (String(err && err.message || err).indexOf("is not on") < 0) throw err;
    }
  }
  return finish(member, clubId, clubName, true);
}

export async function pullPlayerStats(gamertag, clubName, platform) {
  const trimmed = String(clubName || "").trim();
  if (!trimmed) return pullByGamertag(gamertag, platform);
  const club = await findClub(trimmed, platform);
  return pullFromClub(gamertag, club.clubId, club.name || trimmed, platform);
}

export async function onRequestPost(context) {
  try {
    const body = await context.request.json();
    const gamertag = String(body.gamertag || "").trim();
    const platform = body.platform || "common-gen5";
    if (!gamertag) {
      return Response.json({ success: false, error: "Enter a gamertag." }, { status: 400 });
    }
    const pulled = await pullPlayerStats(gamertag, body.club || "", platform);
    return Response.json(pulled);
  } catch (err) {
    const message = err instanceof Error ? err.message : "EA lookup failed.";
    return Response.json({ success: false, error: message }, { status: 502 });
  }
}
