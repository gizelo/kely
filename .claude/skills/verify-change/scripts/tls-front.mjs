// TLS front for the container, standing in for Render's edge: terminates HTTPS for kely.test and appends X-Forwarded-For.
import https from "node:https";
import http from "node:http";
import { readFileSync } from "node:fs";
const [listen, target] = [Number(process.argv[2]), Number(process.argv[3])];
https.createServer({ key: readFileSync(new URL("./proxy-key.pem", import.meta.url)), cert: readFileSync(new URL("./proxy-cert.pem", import.meta.url)) }, (req, res) => {
  const headers = { ...req.headers, "x-forwarded-for": [req.headers["x-forwarded-for"], req.socket.remoteAddress].filter(Boolean).join(", "), "x-forwarded-proto": "https" };
  const upstream = http.request({ host: "127.0.0.1", port: target, method: req.method, path: req.url, headers }, response => {
    res.writeHead(response.statusCode ?? 502, response.headers);
    response.pipe(res);
  });
  upstream.on("error", () => { res.writeHead(502); res.end("upstream down"); });
  req.pipe(upstream);
}).listen(listen, "127.0.0.1", () => console.log(`proxy https://127.0.0.1:${listen} -> http://127.0.0.1:${target}`));
