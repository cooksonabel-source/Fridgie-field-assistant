# Fridgie Field Assistant (Vercel)

- public/        website files (index.html, manifest.json, sw.js, icons)
- api/chat.js    the server function (hides your API key, calls Claude)
- lib/prompt.js  your instructions and knowledge base (private, not served)
- vercel.json    publishes the public folder

Environment variables (Vercel > Project > Settings > Environment Variables):
ANTHROPIC_API_KEY (sensitive), INVITE_CODE, MODEL (optional)
After adding or changing variables, redeploy.

Debug: add ?debug=1 to the site address in a phone browser. Replies then end with a debug line.
