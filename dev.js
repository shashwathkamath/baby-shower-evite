import { createServer } from 'node:http';
import { readFile } from 'node:fs/promises';
import { randomBytes } from 'node:crypto';

delete process.env.VERCEL;
process.env.EVITE_DEV = '1';
if (!process.env.ADMIN_PASSWORD) {
  process.env.ADMIN_PASSWORD = randomBytes(20).toString('base64url');
  console.log('Temporary local organizer password:', process.env.ADMIN_PASSWORD);
}
const { default: handler } = await import('./api/evite.js');
const port = Number(process.env.PORT || 3000);
const assets = { '/bunny.jpg': 'image/jpeg', '/style.css': 'text/css', '/organizer-link.js': 'text/javascript' };
createServer(async (req, res) => {
  const path = req.url.split('?')[0];
  if (Object.hasOwn(assets, path)) {
    res.setHeader('Content-Type', assets[path]);
    res.end(await readFile('public' + path));
  } else if (path === '/' || path === '/special' || path === '/organizer' || path === '/organizer/access' || path === '/api/evite') {
    await handler(req, res);
  } else {
    res.writeHead(404).end();
  }
}).listen(port, '127.0.0.1', () => console.log('Evite on http://127.0.0.1:' + port));
