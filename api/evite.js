import { createHash, createHmac, randomUUID, timingSafeEqual } from 'node:crypto';
import { readFile } from 'node:fs/promises';
import { read, responses, save } from '../lib/store.js';
import { dashboard, draft, invite, login, page } from '../lib/views.js';

const password = process.env.ADMIN_PASSWORD;
const secure = process.env.VERCEL ? '; Secure' : '';
const cookieName = secure ? '__Host-organizer' : 'organizer';
const settingsKey = 'event.json';
const local = !process.env.VERCEL && process.env.EVITE_DEV;
const key = process.env.APP_SECRET || (local ? password : undefined);

function equal(a, b) {
  const digest = value => createHash('sha256').update(String(value)).digest();
  return timingSafeEqual(digest(a), digest(b));
}

function sign(value) {
  return createHmac('sha256', key).update(value).digest('base64url');
}

function token(scope, identifier, lifetime) {
  const payload = identifier + '.' + (Date.now() + lifetime);
  return payload + '.' + sign(scope + '.' + payload);
}

function verify(scope, value) {
  if (!key || !/^[a-f0-9-]{36}\.\d{13}\.[\w-]{43}$/.test(value || '')) return null;
  const [id, until, signature] = value.split('.');
  return Number(until) >= Date.now() && equal(signature, sign(scope + '.' + id + '.' + until)) ? id : null;
}

function html(res, status, body) {
  res.statusCode = status;
  res.setHeader('Content-Type', 'text/html; charset=utf-8');
  res.end(body);
}

function redirect(res, to) {
  res.writeHead(303, { Location: to }).end();
}

function setSession(res, value, age) {
  res.setHeader('Set-Cookie', `${cookieName}=${value}; Path=/; HttpOnly; SameSite=Strict; Max-Age=${age}${secure}`);
}

async function formData(req) {
  if (!/^application\/x-www-form-urlencoded(?:;|$)/i.test(req.headers['content-type'] || '')) return null;
  if (typeof req.body === 'string') {
    return Buffer.byteLength(req.body) <= 8192 ? new URLSearchParams(req.body) : null;
  }
  if (req.body && typeof req.body === 'object') {
    const fields = new URLSearchParams(req.body);
    return fields.toString().length <= 8192 ? fields : null;
  }
  const chunks = [];
  let length = 0;
  for await (const chunk of req) {
    length += chunk.length;
    if (length > 8192) return null;
    chunks.push(chunk);
  }
  return new URLSearchParams(Buffer.concat(chunks).toString());
}

function guestTicket() {
  return token('reply', randomUUID(), 2 * 60 * 60 * 1000);
}

async function guest(req, res, url, form) {
  const event = await read(settingsKey);
  if (url.searchParams.get('art') === '1' && req.method === 'GET') {
    if (!event?.published || !event.artwork) return res.writeHead(404).end();
    res.setHeader('Content-Type', 'image/jpeg');
    return res.end(await readFile(new URL('../lib/invite.jpg', import.meta.url)));
  }
  if (req.method === 'GET') {
    return html(res, 200, invite(event, event?.published ? guestTicket() : '', '',
      !!verify('received', url.searchParams.get('saved'))));
  }
  if (!event?.published) return html(res, 409, invite(event, ''));
  const id = verify('reply', form.get('ticket'));
  const name = (form.get('name') || '').trim();
  const reply = form.get('reply');
  const note = (form.get('note') || '').trim();
  const size = reply === 'no' ? 0 : Number(form.get('size'));
  if (form.get('action') !== 'rsvp' || !id || !name || name.length > 100 || note.length > 500 ||
      !['yes', 'no'].includes(reply) || (reply === 'yes' && (!Number.isInteger(size) || size < 1 || size > 10))) {
    return html(res, 422, invite(event, guestTicket(), 'Please enter your name and a valid RSVP.'));
  }
  await save('responses/' + id + '.json', { name, reply, note, size, time: new Date().toISOString() });
  return redirect(res, '/?saved=' + token('received', randomUUID(), 10 * 60 * 1000) + '#rsvp');
}

async function organizer(req, res, url, form) {
  if (!key || !password || (!local && (password.length < 20 || key.length < 32))) {
    return html(res, 503, login('Organizer access is waiting for setup.'));
  }
  const cookie = (req.headers.cookie || '').split(/;\s*/).find(part => part.startsWith(cookieName + '='));
  const authorized = verify('organizer', cookie?.slice(cookieName.length + 1));
  const action = form?.get('action');
  if (action === 'login') {
    if (!equal(form.get('password'), password)) return html(res, 401, login('That password did not match.'));
    setSession(res, token('organizer', randomUUID(), 8 * 60 * 60 * 1000), 28800);
    return redirect(res, '/organizer');
  }
  if (!authorized) return html(res, req.method === 'POST' ? 401 : 200, login());
  if (action === 'logout') {
    setSession(res, '', 0);
    return redirect(res, '/organizer');
  }
  if (req.method === 'GET') {
    const [event, records] = await Promise.all([read(settingsKey), responses()]);
    return html(res, 200, dashboard(event || draft, records, url.searchParams.has('updated') ? 'Invitation settings saved.' : ''));
  }
  if (action !== 'settings') return res.writeHead(400).end();
  const event = {};
  for (const field of ['names', 'date', 'time', 'venue', 'address']) {
    event[field] = (form.get(field) || '').trim();
    if (!event[field] || event[field].length > 180) {
      return html(res, 422, dashboard(await read(settingsKey) || draft, await responses(), 'Complete all event details before saving.'));
    }
  }
  event.published = form.get('published') === 'on';
  event.artwork = form.get('artwork') === 'on';
  await save(settingsKey, event);
  return redirect(res, '/organizer?updated=1');
}

export default async function handler(req, res) {
  res.setHeader('Cache-Control', 'private, no-store');
  res.setHeader('X-Content-Type-Options', 'nosniff');
  res.setHeader('X-Robots-Tag', 'noindex, nofollow');
  res.setHeader('Referrer-Policy', 'no-referrer');
  res.setHeader('Content-Security-Policy', "default-src 'none'; img-src 'self'; style-src 'self'; form-action 'self'; frame-ancestors 'none'; base-uri 'none'");
  try {
    const origin = (secure ? 'https://' : 'http://') + req.headers.host;
    const url = new URL(req.url, origin);
    let form;
    if (req.method === 'POST') {
      if (req.headers.origin !== origin) return res.writeHead(403).end();
      form = await formData(req);
      if (!form) return res.writeHead(400).end();
    } else if (req.method !== 'GET') {
      return res.writeHead(405, { Allow: 'GET, POST' }).end();
    }
    const isOrganizer = url.pathname === '/organizer' || url.searchParams.get('organizer') === '1';
    if (isOrganizer) return await organizer(req, res, url, form);
    if (!key) return html(res, 200, invite(null, ''));
    return await guest(req, res, url, form);
  } catch (error) {
    console.error('Evite request failed:', error.name);
    return html(res, 503, page('Please try again', '<section class="card form-card"><h1>Temporarily unavailable</h1><p>Please try again in a moment.</p></section>'));
  }
}
