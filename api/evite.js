import { createHash, createHmac, randomUUID, timingSafeEqual } from 'node:crypto';
import { readFile } from 'node:fs/promises';
import { read, responses, save } from '../lib/store.js';
import { closed, dashboard, draft, eventDateValue, invite, invitationFields, login, magicEntry, page, privateLink } from '../lib/views.js';

const password = process.env.ADMIN_PASSWORD;
const secure = process.env.VERCEL ? '; Secure' : '';
const cookieName = secure ? '__Host-organizer' : 'organizer';
const settingsKey = 'event.json';
const sessionAge = 8 * 60 * 60;
const linkLifetime = 24 * 60 * 60 * 1000;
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

function registryUrl(value) {
  if (!value) return '';
  try {
    const url = new URL(value);
    if (url.protocol === 'https:' && !url.username && !url.password && value.length <= 1024) return url.href;
  } catch {
    return null;
  }
  return null;
}

function cutoffTime(value) {
  if (!value) return '';
  if (!/^\d{4}-\d{2}-\d{2}T\d{2}:\d{2}$/.test(value)) return null;
  const date = new Date(value + 'Z');
  if (!Number.isFinite(date.getTime())) return null;
  const iso = date.toISOString();
  return iso.slice(0, 16) === value ? iso : null;
}

function guestTicket() {
  return token('reply', randomUUID(), 2 * 60 * 60 * 1000);
}

async function guest(req, res, url, form) {
  const special = url.pathname === '/special' || url.searchParams.get('special') === '1';
  const guestPath = special ? '/special' : '/';
  const saved = await read(settingsKey);
  const event = saved ? { ...draft, ...saved } : null;
  if (event?.published && event.cutoff && Date.parse(event.cutoff) <= Date.now()) {
    if (url.searchParams.get('art') === '1') return res.writeHead(404).end();
    return html(res, 410, closed());
  }
  if (event) event.registry = special ? '' : registryUrl(event.registry ?? draft.registry);
  if (url.searchParams.get('art') === '1' && req.method === 'GET') {
    if (!event?.published || !event.artwork) return res.writeHead(404).end();
    res.setHeader('Content-Type', 'image/jpeg');
    return res.end(await readFile(new URL('../lib/invite.jpg', import.meta.url)));
  }
  if (req.method === 'GET') {
    return html(res, 200, invite(event, event?.published ? guestTicket() : '', '',
      !!verify('received', url.searchParams.get('saved')), guestPath));
  }
  if (!event?.published) return html(res, 409, invite(event, ''));
  const id = verify('reply', form.get('ticket'));
  const name = (form.get('name') || '').trim();
  const reply = form.get('reply');
  const note = (form.get('note') || '').trim();
  const size = reply === 'no' ? 0 : Number(form.get('size'));
  if (form.get('action') !== 'rsvp' || !id || !name || name.length > 100 || note.length > 500 ||
      !['yes', 'no'].includes(reply) || (reply === 'yes' && (!Number.isInteger(size) || size < 1 || size > 10))) {
    return html(res, 422, invite(event, guestTicket(), 'Please enter your name and a valid RSVP.', false, guestPath));
  }
  await save('responses/' + id + '.json', { name, reply, note, size, time: new Date().toISOString() });
  return redirect(res, guestPath + '?saved=' + token('received', randomUUID(), 10 * 60 * 1000) + '#rsvp');
}

async function organizer(req, res, url, form) {
  if (!key || !password || (!local && (password.length < 20 || key.length < 32))) {
    return html(res, 503, login('Organizer access is waiting for setup.'));
  }
  const cookie = (req.headers.cookie || '').split(/;\s*/).find(part => part.startsWith(cookieName + '='));
  const session = cookie?.slice(cookieName.length + 1);
  const event = { ...draft, ...await read(settingsKey) };
  const cutoff = event.cutoff ? Date.parse(event.cutoff) : Infinity;
  const passwordSession = verify('organizer', session);
  const authorized = passwordSession ||
    (Date.now() < cutoff && verify('organizer-magic', session));
  const action = form?.get('action');
  if (req.method === 'GET' && (url.pathname === '/organizer/access' || url.searchParams.get('access') === '1')) {
    return html(res, 200, magicEntry());
  }
  if (action === 'magic') {
    const value = form.get('token');
    if (Date.now() >= cutoff || !verify('magic', value)) {
      return html(res, 401, page('Link expired or invalid', '<section class="card form-card"><h1>Link expired or invalid</h1><p>Ask the organizer for a new private link.</p></section>', true));
    }
    const deadline = Math.min(cutoff, Number(value.split('.')[1]));
    const age = Math.min(sessionAge, Math.floor((deadline - Date.now()) / 1000));
    if (age <= 0) return res.writeHead(401).end();
    setSession(res, token('organizer-magic', randomUUID(), age * 1000), age);
    return redirect(res, '/organizer');
  }
  if (action === 'login') {
    if (!equal(form.get('password'), password)) return html(res, 401, login('That password did not match.'));
    setSession(res, token('organizer', randomUUID(), sessionAge * 1000), sessionAge);
    return redirect(res, '/organizer');
  }
  if (!authorized) return html(res, req.method === 'POST' ? 401 : 200, login());
  if (action === 'make-link') {
    const now = Date.now();
    if (now >= cutoff) {
      return html(res, 409, dashboard(event, await responses(), 'Set a future cutoff to create a new private link.', !!passwordSession));
    }
    const expires = Number.isFinite(cutoff) ? cutoff : now + linkLifetime;
    const target = new URL('/organizer/access', url);
    target.hash = token('magic', randomUUID(), expires - now);
    const formatted = new Intl.DateTimeFormat('en-US', {
      dateStyle: 'full', timeStyle: 'long', timeZone: 'America/Denver',
    }).format(expires);
    return html(res, 200, privateLink(target.href, formatted));
  }
  if (action === 'logout') {
    setSession(res, '', 0);
    return redirect(res, '/organizer');
  }
  if (req.method === 'GET') {
    return html(res, 200, dashboard(event, await responses(), url.searchParams.has('updated') ? 'Invitation settings saved.' : '', !!passwordSession));
  }
  if (action !== 'settings') return res.writeHead(400).end();
  const updated = {};
  for (const field of Object.keys(invitationFields)) {
    const previousCopy = field === 'invitationHeading' || field === 'invitationMessage' ? event[field] : '';
    updated[field] = (form.get(field) ?? previousCopy).trim();
    if (!updated[field] || updated[field].length > 180) {
      return html(res, 422, dashboard(event, await responses(), 'Complete all event details before saving.', !!passwordSession));
    }
  }
  updated.date = eventDateValue(updated.date);
  if (!updated.date) {
    return html(res, 422, dashboard(event, await responses(), 'Enter a valid event date.', !!passwordSession));
  }
  updated.registry = registryUrl((form.get('registry') || '').trim());
  updated.cutoff = passwordSession ? cutoffTime(form.get('cutoff') || '') :
    event.cutoff;
  if (updated.registry === null || updated.cutoff === null) {
    return html(res, 422, dashboard(event, await responses(),
      'Use an HTTPS registry URL and a valid cutoff in UTC.', !!passwordSession));
  }
  updated.published = form.get('published') === 'on';
  updated.artwork = form.get('artwork') === 'on';
  await save(settingsKey, updated);
  return redirect(res, '/organizer?updated=1');
}

export default async function handler(req, res) {
  res.setHeader('Cache-Control', 'private, no-store');
  res.setHeader('X-Content-Type-Options', 'nosniff');
  res.setHeader('X-Robots-Tag', 'noindex, nofollow');
  res.setHeader('Referrer-Policy', 'same-origin');
  res.setHeader('Content-Security-Policy', "default-src 'none'; img-src 'self'; script-src 'self'; style-src 'self'; form-action 'self'; frame-ancestors 'none'; base-uri 'none'");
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
    const isOrganizer = ['/organizer', '/organizer/access'].includes(url.pathname) || url.searchParams.get('organizer') === '1';
    if (isOrganizer) return await organizer(req, res, url, form);
    if (!key) return html(res, 200, invite(null, ''));
    return await guest(req, res, url, form);
  } catch (error) {
    console.error('Evite request failed:', error.name);
    return html(res, 503, page('Please try again', '<section class="card form-card"><h1>Temporarily unavailable</h1><p>Please try again in a moment.</p></section>'));
  }
}
