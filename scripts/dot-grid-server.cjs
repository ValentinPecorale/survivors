const http = require("node:http")
const fs = require("node:fs")
const path = require("node:path")
const file = path.join(__dirname, "..", "public", "dot-grid-editor.html")
http.createServer((req, res) => {
  if (req.url !== "/" && req.url !== "/dot-grid-editor.html") { res.writeHead(404); res.end(); return }
  res.writeHead(200, { "Content-Type": "text/html; charset=utf-8", "Cache-Control": "no-store" })
  fs.createReadStream(file).pipe(res)
}).listen(3003, "127.0.0.1", () => console.log("Dot grid editor: http://localhost:3003"))
