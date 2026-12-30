export const draft = {
  names: 'Divya & Shashwath',
  invitationHeading: 'Together with our parents',
  invitationMessage: 'Invite you to our baby shower',
  date: '2027-01-23',
  time: '11 AM to 2 PM Mountain Time',
  venue: 'Kiln Lounge',
  address: '1111 Brickyard Rd, Sugar House, UT 84106',
  registry: 'https://www.amazon.com/baby-reg/divya-pai-march-2027-saltlakecity/N1ZJ8H5W0D56',
  cutoff: '2027-01-11T07:00:00.000Z',
  published: false,
  artwork: true,
};

export const invitationFields = {
  invitationHeading: 'Opening line',
  names: 'Host names',
  invitationMessage: 'Invitation message',
  date: 'Event date',
  time: 'Event time and time zone',
  venue: 'Venue',
  address: 'Address',
};

// Treat the event date as a civil date, independent of server or visitor time zones.
const eventDateFormat = new Intl.DateTimeFormat('en-US', {
  dateStyle: 'full', timeZone: 'UTC',
});

export function eventDateValue(value) {
  let iso = value;
  if (!/^\d{4}-\d{2}-\d{2}$/.test(iso)) {
    // Older events stored English display strings, sometimes with a mismatched weekday.
    const legacy = /^(?:(?:Monday|Tuesday|Wednesday|Thursday|Friday|Saturday|Sunday),\s*)?([A-Za-z]+) (\d{1,2}), (\d{4})$/.exec(value || '');
    if (!legacy) return '';
    const [, month, day, year] = legacy;
    const parsed = Date.parse(`${month} 1, 2000 UTC`);
    if (!Number.isFinite(parsed)) return '';
    const monthNumber = String(new Date(parsed).getUTCMonth() + 1).padStart(2, '0');
    iso = `${year}-${monthNumber}-${day.padStart(2, '0')}`;
  }
  const date = new Date(iso + 'T00:00:00Z');
  return Number.isFinite(date.getTime()) && date.toISOString().slice(0, 10) === iso ? iso : '';
}

function eventDateLabel(value) {
  const iso = eventDateValue(value);
  return iso ? eventDateFormat.format(new Date(iso + 'T00:00:00Z')) : value;
}

export const escape = value => String(value ?? '').replace(/[&<>"']/g, char => ({
  '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;',
})[char]);

export function page(title, body, organizer = false) {
  return `<!doctype html><html lang="en"><head><meta charset="utf-8">
<meta name="viewport" content="width=device-width, initial-scale=1">
<meta name="robots" content="noindex,nofollow"><title>${escape(title)}</title>
<link rel="stylesheet" href="/style.css"></head><body>
<main class="${organizer ? 'organizer' : 'guest'}">${body}</main>
<footer>${organizer ? '<a href="/">Guest invitation</a>' : ''}</footer>
</body></html>`;
}

export function invite(event, ticket, message = '', received = false, guestPath = '/') {
  if (!event?.published) return page('Baby shower invitation', `
    <div class="card waiting"><p class="eyebrow">Baby shower</p>
    <h1>Invitation coming soon</h1><p>Check back once the hosts share the event details.</p></div>`);
  const date = eventDateLabel(event.date);
  return page(event.names + ' · Baby shower', `
    <section class="hero card">
      <div class="intro"><p class="eyebrow">${escape(event.invitationHeading)}</p>
      <h1>${escape(event.names)}</h1><p class="subtitle">${escape(event.invitationMessage)}</p>
      <p class="hero-date"><strong>${escape(date)}</strong><br>${escape(event.time)}</p>
      <div class="choices guest-actions"><a class="button" href="#rsvp">RSVP</a>
      ${event.registry ? `<a class="button secondary" href="${escape(event.registry)}" rel="noopener noreferrer">Baby registry</a>` : ''}</div></div>
      ${event.artwork ? `<figure class="invitation-art" aria-hidden="true">
        <img src="/api/evite?art=1" alt="" width="1254" height="1254">
        <div class="card-copy">
          <p>${escape(event.invitationHeading)}</p>
          <p class="card-names">${escape(event.names)}</p>
          <p>${escape(event.invitationMessage)}</p>
          <p><strong>${escape(date)}</strong><br>${escape(event.time)}</p>
          <p class="card-venue">${escape(event.venue)}<br>${escape(event.address)}</p>
        </div>
      </figure>` : ''}
    </section>
    <section class="details card" aria-label="Event details">
      <div><p class="eyebrow">Where</p><strong>${escape(event.venue)}</strong><br>${escape(event.address)}</div>
    </section>
    <section class="card form-card" id="rsvp">
      <p class="eyebrow">Kindly reply</p><h2>Will you join us?</h2>
      ${received ? '<p class="notice" role="status">Thank you! Your RSVP has been received.</p>' : `
      ${message ? `<p class="notice error" role="alert">${escape(message)}</p>` : ''}
      <form method="post" action="${escape(guestPath)}">
      <input type="hidden" name="action" value="rsvp"><input type="hidden" name="ticket" value="${escape(ticket)}">
      <label>Your name<input name="name" autocomplete="name" required maxlength="100"></label>
      <fieldset><legend>Can you make it?</legend><div class="choices">
        <label><input type="radio" name="reply" value="yes" required> Joyfully accepts</label>
        <label><input type="radio" name="reply" value="no" required> Regretfully declines</label>
      </div></fieldset>
      <label>Party size if attending<select name="size">${Array.from({ length: 10 }, (_, i) =>
        `<option value="${i + 1}">${i + 1}${i === 0 ? ' (just me)' : ''}</option>`).join('')}</select></label>
      <label>Note for the hosts <span>(optional)</span><textarea name="note" rows="3" maxlength="500"></textarea></label>
      <button>Send RSVP</button></form>`}
    </section>`);
}

export function login(message = '') {
  return page('Organizer sign-in', `<section class="card form-card login">
    <p class="eyebrow">Baby shower</p><h1>Organizer sign-in</h1>
    ${message ? `<p class="notice error" role="alert">${escape(message)}</p>` : ''}
    <form method="post" action="/organizer"><input type="hidden" name="action" value="login">
    <label>Organizer password<input type="password" name="password" maxlength="256" autocomplete="current-password" required></label>
    <button>Sign in</button></form></section>`, true);
}

export function dashboard(event, records, message = '', canEditCutoff = false) {
  const attending = records.filter(record => record.reply === 'yes');
  const total = attending.reduce((sum, record) => sum + record.size, 0);
  return page('Organizer dashboard', `<header class="toolbar"><div><p class="eyebrow">Baby shower</p>
    <h1>RSVP tracker</h1></div><form action="/organizer" method="post"><button class="secondary" name="action" value="logout">Sign out</button></form></header>
    ${message ? `<p class="notice" role="status">${escape(message)}</p>` : ''}
    <section class="stats" aria-label="RSVP totals">
      ${[[records.length, 'Responses'], [attending.length, 'Accepted'], [records.length - attending.length, 'Declined'], [total, 'People attending']].map(([value, label]) =>
        `<div class="card stat"><strong>${value}</strong><span>${label}</span></div>`).join('')}
    </section>
    <section class="card form-card"><h2>Guest responses</h2>
    ${records.length ? `<ul class="records">${records.slice().sort((a, b) => b.time.localeCompare(a.time)).map(record =>
      `<li><strong>${escape(record.name)}</strong><span>${record.reply === 'yes' ? 'Attending · ' + record.size : 'Declined'}</span>
      ${record.note ? `<p>${escape(record.note)}</p>` : ''}</li>`).join('')}</ul>` : '<p>No RSVPs yet.</p>'}
    </section>
    <section class="card form-card"><h2>Organizer access</h2>
    <p>Create a private sign-in link. It expires at the guest access cutoff, or after 24 hours if no cutoff is set.</p>
    <form action="/organizer" method="post"><button class="secondary" name="action" value="make-link">Create private link</button></form>
    </section>
    <section class="card form-card"><h2>Invitation settings</h2>
    <p>${event.published ? 'Published. Guests can RSVP at the invitation link.' : 'Draft. Review the details and publish when ready to share.'}</p>
    <form action="/organizer" method="post"><input type="hidden" name="action" value="settings">
      ${Object.entries(invitationFields).map(([key, label]) =>
        `<label>${label}<input type="${key === 'date' ? 'date' : 'text'}" name="${key}" maxlength="180" value="${escape(key === 'date' ? eventDateValue(event[key]) : event[key])}" required></label>`).join('')}
      <label>Registry URL <span>(optional)</span><input type="url" name="registry" value="${escape(event.registry)}" maxlength="1024" placeholder="https://"></label>
      <label>Guest access cutoff in UTC <span>(optional)</span><input type="datetime-local" name="cutoff" value="${escape(event.cutoff?.slice(0, 16))}"${canEditCutoff ? '' : ' readonly'}></label>
      <label class="check"><input type="checkbox" name="artwork"${event.artwork ? ' checked' : ''}> Show the original invitation artwork</label>
      <label class="check"><input type="checkbox" name="published"${event.published ? ' checked' : ''}> Publish invitation and accept RSVPs</label>
      <button>Save settings</button>
    </form></section>`, true);
}


export function closed() {
  return page('Invitation closed', '<section class="card waiting"><p class="eyebrow">Baby shower</p><h1>Invitation closed</h1><p>Guest access and RSVPs have ended.</p></section>');
}

export function magicEntry() {
  return page('Organizer access', `<section class="card form-card login">
    <h1>Organizer access</h1><p>Opening your private link…</p>
    <form method="post" action="/organizer" id="magic-form">
      <input type="hidden" name="action" value="magic"><input type="hidden" name="token">
    </form><noscript><p>Enable JavaScript to open your private link.</p></noscript>
    <script src="/organizer-link.js" defer></script></section>`, true);
}

export function privateLink(value, expiresAt) {
  return page('Private organizer link', `<section class="card form-card login">
    <h1>Private organizer link</h1><p>This link expires ${escape(expiresAt)}. Anyone with it can open your organizer dashboard until it expires. Keep it private.</p>
    <label>Copy this link<input type="text" readonly value="${escape(value)}"></label>
    <p><a href="/organizer">Back to the tracker</a></p></section>`, true);
}
