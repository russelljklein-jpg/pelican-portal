// Google sign-in (Google Identity Services, token model) and a small fetch helper for Google's APIs.
// Tokens last about an hour and live only in this tab's session storage. Getting a new one opens
// Google's popup, which browsers only allow right after a tap, so signIn() must be called from a tap.
import { GOOGLE_CLIENT_ID, SCOPES } from './config.js';

let tok = null;
try { tok = JSON.parse(sessionStorage.getItem('pp.tok') || 'null'); } catch {}
let gis = null;

export const signInReady = () => !!GOOGLE_CLIENT_ID;
export const tokenValid = () => !!(tok && Date.now() < tok.exp - 60e3);

export class NeedSignIn extends Error { constructor(m) { super(m || 'Tap to sign in with Google again.'); this.needSignIn = true; } }

export function loadGis() {
  return gis || (gis = new Promise((res, rej) => {
    if (window.google?.accounts?.oauth2) return res();
    const s = document.createElement('script');
    s.src = 'https://accounts.google.com/gsi/client'; s.async = true;
    s.onload = () => res(); s.onerror = () => { gis = null; rej(new Error('Couldn\'t reach Google. Check your connection.')); };
    document.head.append(s);
  }));
}

/** Call from a tap. Resolves with an access token (asks Google only if the current one expired). */
export function signIn(hint) {
  return new Promise((res, rej) => {
    if (tokenValid()) return res(tok.t);
    if (!GOOGLE_CLIENT_ID) return rej(new Error('Google sign-in isn\'t switched on yet.'));
    if (!window.google?.accounts?.oauth2) { loadGis(); return rej(new Error('Google is still loading. Tap again in a second.')); }
    const client = google.accounts.oauth2.initTokenClient({
      client_id: GOOGLE_CLIENT_ID, scope: SCOPES.join(' '), login_hint: hint || undefined,
      callback: r => {
        if (r.error) return rej(new Error(r.error_description || r.error));
        const needed = SCOPES.filter(s => s.includes('classroom'));
        if (!google.accounts.oauth2.hasGrantedAllScopes(r, ...needed)) return rej(new Error('Pelican Portal needs the Classroom boxes checked to show your work and grades. Try again and leave them on.'));
        tok = { t: r.access_token, exp: Date.now() + (r.expires_in || 3600) * 1000 };
        try { sessionStorage.setItem('pp.tok', JSON.stringify(tok)); } catch {}
        res(tok.t);
      },
      error_callback: e => rej(new Error(e.type === 'popup_closed' ? 'Sign-in was closed before it finished.' : e.type === 'popup_failed_to_open' ? 'Your browser blocked the Google popup. Allow popups for this site and try again.' : 'Sign-in didn\'t work. Try again.')),
    });
    client.requestAccessToken({ prompt: '' });
  });
}

export function signOut() {
  if (tok && window.google?.accounts?.oauth2) try { google.accounts.oauth2.revoke(tok.t, () => {}); } catch {}
  tok = null; try { sessionStorage.removeItem('pp.tok'); } catch {}
}

/** fetch() against a Google API with the current token. Throws NeedSignIn when a new token is needed. */
export async function gfetch(url, opts = {}) {
  if (!tokenValid()) throw new NeedSignIn();
  const r = await fetch(url, Object.assign({}, opts, { headers: Object.assign({ Authorization: 'Bearer ' + tok.t }, opts.headers || {}) }));
  if (r.status === 401) { tok = null; try { sessionStorage.removeItem('pp.tok'); } catch {} throw new NeedSignIn(); }
  if (r.status === 204) return null;
  const type = r.headers.get('content-type') || '';
  const body = type.includes('json') ? await r.json() : await r.text();
  if (!r.ok) { const e = new Error((body && body.error && body.error.message) || ('Google said ' + r.status)); e.status = r.status; throw e; }
  return body;
}

/** Every page of a Google list endpoint, joined. */
export async function gall(url, field) {
  const out = []; let tok = '';
  for (let i = 0; i < 40; i++) {
    const u = url + (url.includes('?') ? '&' : '?') + (tok ? 'pageToken=' + encodeURIComponent(tok) : '');
    const r = await gfetch(u);
    (r[field] || []).forEach(x => out.push(x));
    tok = r.nextPageToken; if (!tok) break;
  }
  return out;
}

/** For taps that need Google (sync, calendar): sign in first only if the token ran out. */
export const withSignIn = hint => tokenValid() ? Promise.resolve() : signIn(hint);
