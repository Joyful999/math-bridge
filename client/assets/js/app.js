import { api } from './api.js';
import { bindStatus } from './net.js';
import { onInstallChange, promptInstall } from './pwa.js';
import { startAutoSync } from './sync.js';
import { session, restoreSession, logIn, logOut } from './session.js';
import { el, bookIcon, tintFor } from './ui.js';
const $ = (s) => document.querySelector(s);
const DASHBOARD_HOME = {
  super_admin: ['/admin/dashboard.html', 'Admin'],
  school_admin: ['/school/dashboard.html', 'My institution'],
  teacher: ['/teacher/dashboard.html', 'My classes'],
  guardian: ['/guardian/dashboard.html', 'My children'],
  learner: ['/learner/dashboard.html', 'My dashboard'],
};
const primaryRole = (user) => ['super_admin', 'school_admin', 'teacher', 'guardian', 'learner'].find((r) => user?.roles.includes(r));
const dashboardHome = (user) => DASHBOARD_HOME[primaryRole(user)];

/* greeting */
const h = new Date().getHours();
$('#greeting').firstChild.textContent = `${h < 12 ? 'Good morning' : h < 17 ? 'Good afternoon' : 'Good evening'}, learner `;

/* online / offline / sync indicator, install prompt */
bindStatus($('#net'), $('#net-label'));
onInstallChange((can) => { $('#install').hidden = !can; });
$('#install').addEventListener('click', () => promptInstall());

/* hamburger */
const burger = $('#burger'), menu = $('#menu');
burger.addEventListener('click', () => {
  const open = menu.hidden; menu.hidden = !open; burger.setAttribute('aria-expanded', String(open));
});
menu.addEventListener('click', (e) => { if (e.target.tagName === 'A') { menu.hidden = true; burger.setAttribute('aria-expanded', 'false'); } });

/* auth modal */
const modal = $('#auth'), form = $('#auth-form'), msg = $('#auth-msg');
let mode = 'login', lastFocus = null;
const TITLES = { login: ['Welcome back', 'Log in to continue where you stopped.', 'Login'],
  register: ['Create your account', 'Choose your educational level so MATHBRIDGE can organise learning resources for you.', 'Create account'],
  forgot: ['Reset your password', 'Enter your email and we will send you a reset link.', 'Send reset link'] };
function setMode(m) {
  mode = m; const reg = m === 'register', forgot = m === 'forgot';
  $('#tab-login').setAttribute('aria-selected', String(m !== 'register')); $('#tab-register').setAttribute('aria-selected', String(reg));
  $('#reg-only').hidden = !reg; form.password.closest('label').hidden = forgot; $('#forgot').hidden = m !== 'login'; msg.hidden = true;
  $('#auth-title').textContent = TITLES[m][0]; $('#auth-sub').textContent = TITLES[m][1];
  form.password.autocomplete = reg ? 'new-password' : 'current-password';
  $('#auth-submit').firstChild.textContent = TITLES[m][2] + ' ';
  syncRegFields();
}
function syncRegFields() {
  const guardian = form.role.value === 'guardian';
  $('#learner-only').hidden = guardian;
  const dob = form.date_of_birth.value; const minor = !!dob && (Date.now() - new Date(dob).getTime()) / 31557600000 < 18;
  $('#guardian-wrap').hidden = guardian || !minor;
}
form.role.addEventListener('change', syncRegFields); form.date_of_birth.addEventListener('change', syncRegFields);
function openAuth(m = 'login') { lastFocus = document.activeElement; setMode(m); modal.hidden = false; form.email.focus(); }
function closeAuth() { modal.hidden = true; lastFocus?.focus(); }
$('#open-auth').addEventListener('click', () => openAuth()); $('#avatar').addEventListener('click', () => (session.user ? menu.hidden = false : openAuth()));
$('#auth-close').addEventListener('click', closeAuth);
modal.addEventListener('click', (e) => { if (e.target === modal) closeAuth(); });
addEventListener('keydown', (e) => { if (e.key === 'Escape' && !modal.hidden) closeAuth(); });
$('#tab-login').addEventListener('click', () => setMode('login')); $('#tab-register').addEventListener('click', () => setMode('register'));
$('#forgot').addEventListener('click', () => setMode('forgot'));
if (new URLSearchParams(location.search).has('login')) openAuth();

function say(text, ok = false) { msg.textContent = text; msg.className = 'form-msg' + (ok ? ' ok' : ''); msg.hidden = false; }
function markInvalid(names) { for (const f of form.elements) if (f.name) f.setAttribute('aria-invalid', String(names.includes(f.name))); }

function paintUser() {
  const u = session.user;
  $('#open-auth').hidden = !!u; $('#logout').hidden = !u; const home = u && dashboardHome(u);
  $('#dash-link').hidden = !home; if (home) { $('#dash-link').href = home[0]; $('#dash-link').textContent = home[1]; }
  $('#avatar').textContent = u ? (u.first_name[0] + u.last_name[0]).toUpperCase() : 'MB';
  $('#avatar').setAttribute('aria-label', u ? `Signed in as ${u.first_name}` : 'Your account');
  const hr = new Date().getHours(); const part = hr < 12 ? 'Good morning' : hr < 17 ? 'Good afternoon' : 'Good evening';
  $('#greeting').firstChild.textContent = `${part}, ${u ? u.first_name : 'learner'} `;
}
$('#logout').addEventListener('click', async () => { try { await logOut(); } catch { /* cookie cleared server-side best effort */ } paintUser(); menu.hidden = true; });

form.addEventListener('submit', async (e) => {
  e.preventDefault(); msg.hidden = true;
  const d = Object.fromEntries(new FormData(form)); const bad = [];
  if (!/^\S+@\S+\.\S+$/.test(d.email || '')) bad.push('email');
  if (mode !== 'forgot' && (d.password || '').length < (mode === 'register' ? 8 : 1)) bad.push('password');
  if (mode === 'register') {
    if (!d.first_name) bad.push('first_name'); if (!d.last_name) bad.push('last_name');
    if (d.role === 'learner') { if (!d.date_of_birth) bad.push('date_of_birth'); if (!d.level) bad.push('level'); if (!$('#guardian-wrap').hidden && !d.guardian_email) bad.push('guardian_email'); }
  }
  markInvalid(bad);
  if (bad.length) return say('Please complete the highlighted fields with valid details.');
  const btn = $('#auth-submit'); btn.disabled = true;
  try {
    if (mode === 'login') { const user = await logIn(d.email, d.password); paintUser(); closeAuth(); form.reset(); const home = dashboardHome(user); if (home) location.assign(home[0]); }
    else if (mode === 'forgot') { const { data } = await api('/auth/forgot-password', { method: 'POST', body: { email: d.email } }); say(data.message, true); }
    else {
      const body = { ...d }; for (const k of Object.keys(body)) if (body[k] === '') delete body[k];
      if (d.role === 'guardian') for (const k of ['date_of_birth', 'level', 'state', 'guardian_email']) delete body[k];
      const { data } = await api('/auth/register', { method: 'POST', body }); say(data.message, true);
    }
  } catch (err) {
    if (err.details) { markInvalid(Object.keys(err.details)); say(Object.values(err.details)[0]); }
    else say(err.offline ? 'You are offline. Connect to the internet to log in or register.' : err.message);
  } finally { btn.disabled = false; }
});

/* catalogue */
async function loadCategories() {
  const box = $('#categories');
  try {
    const { data } = await api('/categories');
    const tech = data.filter((c) => c.kind === 'technical');
    box.replaceChildren(...tech.map((c) => el('article', { class: 'card cat' },
      el('span', { class: 'cat__icon' }, bookIcon('')), el('h3', { text: c.name }),
      el('small', { text: c.availability === 'planned' ? 'Planned course pathway' : 'Available' }))));
  } catch (err) { box.replaceChildren(el('p', { class: 'muted', text: 'Pathways could not be loaded right now.' })); }
}
async function loadLessons() {
  const box = $('#lessons'), rec = $('#rec-list');
  try {
    const { data, meta } = await api('/lessons?limit=12');
    $('#lib-count').textContent = `${meta.total} lesson${meta.total === 1 ? '' : 's'}`;
    $('#st-available').textContent = meta.total;
    if (!data.length) {
      box.replaceChildren(el('div', { class: 'empty', text: 'No lessons are published yet. New lessons will appear here as soon as they are added.' }));
      rec.replaceChildren(); return;
    }
    box.replaceChildren(...data.map((l) => {
      const tint = tintFor(l.subject + l.topic);
      return el('article', { class: 'lesson' },
        el('div', { class: `lesson__side ${tint}` }, bookIcon(''), el('span', { text: l.topic })),
        el('div', { class: 'lesson__body' },
          el('div', { class: 'lesson__meta' }, el('span', { text: l.class_name || l.level }), el('span', { text: `${l.duration_minutes} min` })),
          el('h3', { text: l.title }), el('p', { text: l.description || '' }),
          el('div', { class: 'lesson__foot' }, el('span', { class: 'status', text: 'Not started' }),
            el('a', { class: 'start', href: `learner/lesson-view.html?slug=${encodeURIComponent(l.slug)}` }, 'Start lesson ', el('span', { 'aria-hidden': 'true', text: '›' })))));
    }));
    rec.replaceChildren(...data.slice(0, 3).map((l) => el('li', {},
      el('span', { class: `cat__icon ${tintFor(l.subject + l.topic)}` }, bookIcon('')),
      el('div', { class: 'grow' }, el('b', { text: l.title }), el('small', { text: `${l.class_name || l.level} · ${l.topic} · ${l.duration_minutes} min` })),
      el('span', { class: 'status', text: 'New' }))));
  } catch (err) {
    box.replaceChildren(el('div', { class: 'empty', text: err.offline ? 'You are offline. Downloaded lessons will appear here once offline learning is added.' : 'Lessons could not be loaded. Open "Connection check" at the bottom of the page to see what is wrong.' }));
  }
}
loadCategories(); loadLessons(); restoreSession().then((u) => { paintUser(); if (u && u.roles.includes('learner')) startAutoSync(); });
