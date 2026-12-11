// rig file server: /c/* with CORS, /n/* without, /r/* 302 -> /n/*, Range support
const http = require('http'), https = require('https'), fs = require('fs'), path = require('path');
const dir = process.argv[2], port = +process.argv[3];
const handler = (q, s) => {
  const u = new URL(q.url, 'http://x'); const m = u.pathname.match(/^\/(c|n|r)\/([\w.-]+)$/);
  console.log(q.method, q.url, q.headers.range || '', q.headers.origin || '');
  if (!m) { s.writeHead(404); return s.end(); }
  if (m[1] === 'r') { s.writeHead(302, { Location: '/n/' + m[2] }); return s.end(); }
  const cors = m[1] === 'c' ? { 'Access-Control-Allow-Origin': '*', 'Access-Control-Allow-Headers': 'Range', 'Access-Control-Expose-Headers': 'Content-Range, Content-Length, Accept-Ranges' } : {};
  if (q.method === 'OPTIONS') { s.writeHead(m[1] === 'c' ? 204 : 405, cors); return s.end(); }
  const f = path.join(dir, m[2]); if (!fs.existsSync(f)) { s.writeHead(404, cors); return s.end(); }
  const size = fs.statSync(f).size; const type = f.endsWith('.mp4') ? 'video/mp4' : 'video/x-matroska';
  const r = /bytes=(\d*)-(\d*)/.exec(q.headers.range || '');
  if (r) { let a = r[1] ? +r[1] : size - +r[2], b = r[1] && r[2] ? Math.min(+r[2], size - 1) : size - 1; if (a >= size) { s.writeHead(416, cors); return s.end(); }
    s.writeHead(206, Object.assign({ 'Content-Type': type, 'Accept-Ranges': 'bytes', 'Content-Range': `bytes ${a}-${b}/${size}`, 'Content-Length': b - a + 1 }, cors));
    if (q.method === 'HEAD') return s.end(); return fs.createReadStream(f, { start: a, end: b }).pipe(s); }
  s.writeHead(200, Object.assign({ 'Content-Type': type, 'Accept-Ranges': 'bytes', 'Content-Length': size }, cors));
  if (q.method === 'HEAD') return s.end(); fs.createReadStream(f).pipe(s);
};
const srv = process.argv[4] ? https.createServer({ cert: fs.readFileSync(process.argv[4]), key: fs.readFileSync(process.argv[5]) }, handler) : http.createServer(handler);
srv.listen(port, '127.0.0.1', () => console.log('listening', port));
