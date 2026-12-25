#!/bin/sh
# Runs api/widget.ts on http://localhost:8787 the way Vercel does: compiled file
# by file, not bundled. Lets the widget be tried before the endpoint is live.
set -e
cd "$(dirname "$0")/.."
out=$(mktemp -d)
npx tsc api/widget.ts --outDir "$out" --rootDir . --module nodenext --moduleResolution nodenext --target es2022 --skipLibCheck --types node
echo '{"type":"module"}' > "$out/package.json"
cat > "$out/serve.js" <<'JS'
import http from 'node:http'
import handler from './api/widget.js'
http.createServer((req, res) => {
  res.status = (code) => ((res.statusCode = code), res)
  res.json = (body) => (res.setHeader('Content-Type', 'application/json'), res.end(JSON.stringify(body)))
  res.on('finish', () => console.log(new Date().toISOString(), res.statusCode, req.url))
  handler(req, res)
}).listen(8787, () => console.log('http://localhost:8787/api/widget'))
JS
exec node "$out/serve.js"
