const { SYSTEM_PROMPT } = require("../lib/prompt");

const MODEL = process.env.MODEL || "claude-sonnet-5-5";
const MAX_CHARS = 8000, MAX_MESSAGES = 40, DAILY_LIMIT = Infinity, MAX_IMAGES = 3;
const MAX_IMG_CHARS = 1400000; // Vercel rejects request bodies over 4.5 MB, so 3 photos must fit under that
const hits = new Map();

const IMAGE_RULES = `

PHOTOS
- Users may attach photos (data plates, gauges, displays, components, wiring).
- When reading a plate or display, state exactly what you read, flag anything unclear, and ask the tech to confirm before using it for decoding or diagnosis.
- Never diagnose from a photo alone. Combine it with the tech's description and readings.
- Do not identify or comment on people in photos.`;

module.exports = async (req, res) => {
  if (req.method !== "POST") return res.status(405).json({ error: "Method not allowed." });

  const invite = process.env.INVITE_CODE, key = process.env.ANTHROPIC_API_KEY;
  if (!invite || !key) return res.status(500).json({ error: "Server not configured yet." });
  if ((req.headers["x-invite-code"] || "") !== invite) return res.status(401).json({ error: "Bad access code." });

  const ip = String(req.headers["x-forwarded-for"] || "unknown").split(",")[0].trim();
  const id = ip + new Date().toISOString().slice(0, 10);
  hits.set(id, (hits.get(id) || 0) + 1);
  if (hits.get(id) > DAILY_LIMIT) return res.status(429).json({ error: "Daily limit reached. Try again tomorrow." });

  let body = req.body;
  if (typeof body === "string") { try { body = JSON.parse(body); } catch (e) { body = {}; } }
  body = body || {};
  let messages = body.messages;
  const wantDebug = body.debug === true;
  if (!Array.isArray(messages) || !messages.length) return res.status(400).json({ error: "No message." });

  const received = messages.reduce((n, m) => n + ((m && Array.isArray(m.images)) ? m.images.length : 0), 0);
  const sizes = [].concat(...messages.map(m => (m && Array.isArray(m.images)) ? m.images.map(s => typeof s === "string" ? Math.round(s.length / 1024) + "kb" : "bad") : []));
  if (messages.some(m => m && Array.isArray(m.images) && m.images.some(s => typeof s === "string" && s.length >= MAX_IMG_CHARS))) {
    return res.status(413).json({ error: "That photo is too large. Try a smaller one." });
  }

  messages = messages.slice(-MAX_MESSAGES)
    .filter(m => m && (m.role === "user" || m.role === "assistant") && typeof m.content === "string")
    .map(m => {
      const text = m.content.slice(0, MAX_CHARS);
      const raw = m.role === "user" && Array.isArray(m.images) ? m.images : [];
      const imgs = raw.filter(s => typeof s === "string" && s.length > 100).slice(0, MAX_IMAGES);
      if (!imgs.length) return { role: m.role, content: text };
      return { role: m.role, content: [
        ...imgs.map(data => ({ type: "image", source: { type: "base64", media_type: "image/jpeg", data } })),
        { type: "text", text }
      ] };
    });
  while (messages.length && messages[0].role !== "user") messages.shift();
  if (!messages.length) return res.status(400).json({ error: "No message." });
  const sent = messages.filter(m => Array.isArray(m.content)).length;

  try {
    const r = await fetch("https://api.anthropic.com/v1/messages", {
      method: "POST",
      headers: { "Content-Type": "application/json", "x-api-key": key, "anthropic-version": "2023-06-01" },
      body: JSON.stringify({ model: MODEL, max_tokens: 1500, system: SYSTEM_PROMPT + IMAGE_RULES, messages })
    });
    const data = await r.json();
    if (!r.ok) {
      console.log("API error:", r.status, JSON.stringify(data).slice(0, 400));
      return res.status(502).json({ error: "The assistant is unavailable right now. Try again shortly." });
    }
    const reply = (data.content || []).filter(c => c.type === "text").map(c => c.text).join("\n").trim();
    const dbg = `\n\n[debug: photos received ${received} (${sizes.join(", ") || "none"}), photo messages sent to AI ${sent}, model ${MODEL}]`;
    return res.status(200).json({ reply: (reply || `No answer came back (${data.stop_reason || "unknown"}). Try rephrasing.`) + (wantDebug ? dbg : "") });
  } catch (e) {
    console.log("fetch failed:", String(e).slice(0, 200));
    return res.status(502).json({ error: "Couldn’t reach the assistant. Try again." });
  }
};
