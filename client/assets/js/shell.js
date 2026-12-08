import { el } from './ui.js';
import { session, restoreSession, logOut } from './session.js';
import { api } from './api.js';
import { bindStatus } from './net.js';
import { startAutoSync } from './sync.js';
import './pwa.js';

const LOGO = '<svg viewBox="0 0 24 24" width="26" height="26" fill="none" stroke="currentColor" stroke-width="1.8" stroke-linecap="round" stroke-linejoin="round"><path d="M2 9l10-5 10 5-10 5z"/><path d="M6 11.5V16c0 1.5 2.7 3 6 3s6-1.5 6-3v-4.5"/></svg>';
const NAV_ICONS = {
  Dashboard: 'M3 3h8v8H3z M13 3h8v5h-8z M13 10h8v11h-8z M3 13h8v8H3z',
  Lessons: 'M4 4.5A2.5 2.5 0 0 1 6.5 2H20v17H6.5A2.5 2.5 0 0 0 4 21z M4 4.5v16',
  Assignments: 'M8 3h8l2 2h3v16H3V5h3z M8 11h8 M8 15h8',
  Schools: 'M3 21h18 M5 21V8l7-5 7 5v13 M9 21v-6h6v6',
  Guardians: 'M16 21v-2a4 4 0 0 0-4-4H6a4 4 0 0 0-4 4v2 M9 11a4 4 0 1 0 0-8 4 4 0 0 0 0 8 M20 8v6 M23 11h-6',
  Profile: 'M20 21a8 8 0 0 0-16 0 M12 13a5 5 0 1 0 0-10 5 5 0 0 0 0 10',
  Connections: 'M10 13a5 5 0 0 0 7.5.5l3-3a5 5 0 0 0-7-7l-1.7 1.7 M14 11a5 5 0 0 0-7.5-.5l-3 3a5 5 0 0 0 7 7l1.7-1.7',
  Learners: 'M16 21v-2a4 4 0 0 0-4-4H6a4 4 0 0 0-4 4v2 M9 11a4 4 0 1 0 0-8 4 4 0 0 0 0 8 M20 8v6 M23 11h-6',
  Reports: 'M4 19V5 M4 19h17 M8 15l4-4 3 2 5-7',
  'My classes': 'M3 4h18v16H3z M3 9h18 M8 4v5 M15 4v5 M8 13h3 M14 13h3 M8 16h3',
  Institutions: 'M3 21h18 M5 21V8l7-5 7 5v13 M9 21v-6h6v6',
  Users: 'M16 21v-2a4 4 0 0 0-4-4H6a4 4 0 0 0-4 4v2 M9 11a4 4 0 1 0 0-8 4 4 0 0 0 0 8 M17 11a4 4 0 0 0 0-8 M22 21v-2a4 4 0 0 0-3-3.9',
  Content: 'M4 3h16v18H4z M8 8h8 M8 12h8 M8 16h5',
  'Reference data': 'M4 5h16 M4 12h16 M4 19h16 M8 3v4 M15 10v4 M11 17v4',
  Settings: 'M12 8a4 4 0 1 0 0 8 4 4 0 0 0 0-8 M19.4 15a1.7 1.7 0 0 0 .3 1.9l.1.1-1.7 2.9-.2-.1a1.7 1.7 0 0 0-1.8 0l-.2.1h-3.4l-.1-.2a1.7 1.7 0 0 0-1.5-1l-.2-.1-1.7-2.9.1-.2a1.7 1.7 0 0 0 0-1.7l-.1-.2 1.7-2.9.2.1a1.7 1.7 0 0 0 1.8 0l.2-.1h3.4l.1.2a1.7 1.7 0 0 0 1.5 1l.2.1 1.7 2.9-.1.2a1.7 1.7 0 0 0 0 1.7z',
  'Audit logs': 'M4 4h16v16H4z M8 8h8 M8 12h8 M8 16h5',
};
// Shared page header for inner pages. `role` makes it a guarded page (the API still enforces access).
export async function mountShell({ role, dashboard = false } = {}) {
  const user = session.user || await restoreSession();
  if (role && (!user || !user.roles.includes(role))) { location.replace('/index.html?login=1'); return null; }
  const tile = el('span', { class: 'brand__tile', 'aria-hidden': 'true' }); tile.innerHTML = LOGO;
  const net = el('span', { class: 'pill pill--online', role: 'status' }, el('span', { text: 'Online' }));
  bindStatus(net, net.firstChild); if (user && user.roles.includes('learner')) startAutoSync();
  const out = el('button', { class: 'btn-outline', type: 'button', text: 'Log out' });
  const logout = async () => { try { await logOut(); } catch { /* ignore */ } location.href = '/index.html'; };
  out.addEventListener('click', logout);
  const link = (href, text) => el('a', { href, text, ...(location.pathname === href ? { 'aria-current': 'page' } : {}) });
  const header = el('header', { class: 'topbar' },
    el('a', { class: 'brand', href: '/index.html', 'aria-label': 'MATHBRIDGE home' }, tile, el('span', { class: 'brand__text' }, el('strong', { text: 'MATHBRIDGE' }), el('small', { text: 'LEARN ANYWHERE' }))),
    el('div', { class: 'topbar__actions' }, net, user ? out : el('a', { class: 'btn-outline', href: '/index.html?login=1', text: 'Login' })));
  const bell = el('a', { href: '/notifications.html', text: 'Notifications', ...(location.pathname === '/notifications.html' ? { 'aria-current': 'page' } : {}) });
  if (user) api('/notifications/unread-count').then((r) => { if (r.data.count) bell.textContent = `Notifications (${r.data.count})`; }).catch(() => {});
  const NAVS = { learner: [['/learner/dashboard.html', 'Dashboard'], ['/learner/lessons.html', 'Lessons'], ['/learner/assignments.html', 'Assignments'], ['/learner/connections.html', 'Schools'], ['/learner/guardians.html', 'Guardians'], ['/learner/profile.html', 'Profile']],
    school_admin: [['/school/dashboard.html', 'My institution'], ['/school/links.html', 'Connections'], ['/school/learners.html', 'Learners'], ['/school/reports.html', 'Reports']], teacher: [['/teacher/dashboard.html', 'My classes']], super_admin: [['/admin/dashboard.html', 'Dashboard'], ['/admin/institutions.html', 'Institutions'], ['/admin/users.html', 'Users'], ['/admin/content.html', 'Content'], ['/admin/reference.html', 'Reference data'], ['/admin/settings.html', 'Settings'], ['/admin/audit.html', 'Audit logs']], guardian: [['/guardian/dashboard.html', 'My children']] };
  const primary = user && ['super_admin', 'school_admin', 'teacher', 'guardian', 'learner'].find((r) => user.roles.includes(r));
  if (dashboard || primary) {
    if (!document.querySelector('link[href="/assets/css/dashboard.css"]')) {
      const stylesheet = el('link', { rel: 'stylesheet', href: '/assets/css/dashboard.css' });
      stylesheet.addEventListener('error', () => console.error('Could not load the dashboard layout stylesheet.'));
      document.head.append(stylesheet);
    }
    document.body.classList.add('dashboard-page');
    document.querySelector('main')?.classList.add('dashboard-content');
    const navItems = NAVS[primary] || [];
    const nav = el('nav', { class: 'dashboard-nav', 'aria-label': 'Dashboard navigation' }, ...navItems.map(([href, text]) => {
      const item = link(href, text);
      item.className = 'dashboard-nav__link';
      const icon = el('span', { class: 'dashboard-nav__icon', 'aria-hidden': 'true' });
      icon.innerHTML = `<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.8" stroke-linecap="round" stroke-linejoin="round"><path d="${NAV_ICONS[text] || NAV_ICONS.Dashboard}"/></svg>`;
      item.prepend(icon);
      return item;
    }));
    const sidebarTile = el('span', { class: 'brand__tile', 'aria-hidden': 'true' }); sidebarTile.innerHTML = LOGO;
    const sidebar = el('aside', { class: 'dashboard-sidebar', 'aria-label': 'Main navigation' },
      el('a', { class: 'brand dashboard-brand', href: '/index.html', 'aria-label': 'MATHBRIDGE home' }, sidebarTile,
        el('span', { class: 'brand__text' }, el('strong', { text: 'MATHBRIDGE' }), el('small', { text: 'LEARN ANYWHERE' }))),
      el('p', { class: 'dashboard-sidebar__label', text: `${primary.replace('_', ' ')} workspace` }),
      nav, el('div', { class: 'dashboard-sidebar__spacer' }),
      el('button', { class: 'dashboard-logout', type: 'button', text: 'Log out' }));
    sidebar.querySelector('.dashboard-logout').addEventListener('click', logout);
    const search = el('input', { type: 'search', class: 'dashboard-search', placeholder: 'Search menu…', 'aria-label': 'Search dashboard menu' });
    search.addEventListener('input', () => {
      const query = search.value.trim().toLocaleLowerCase();
      for (const item of nav.querySelectorAll('a')) item.hidden = !item.textContent.toLocaleLowerCase().includes(query);
    });
    const searchIcon = el('span', { class: 'dashboard-search__icon', 'aria-hidden': 'true' });
    searchIcon.innerHTML = '<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round"><circle cx="10.8" cy="10.8" r="6.8"/><path d="m16 16 5 5"/></svg>';
    const badge = el('span', { class: 'dashboard-notifications__badge', hidden: true });
    const bellIcon = el('span', { class: 'dashboard-notifications__icon', 'aria-hidden': 'true' });
    bellIcon.innerHTML = '<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.8" stroke-linecap="round" stroke-linejoin="round"><path d="M18 9a6 6 0 0 0-12 0c0 7-3 7-3 9h18c0-2-3-2-3-9"/><path d="M10 21h4"/></svg>';
    const bell = el('a', { class: 'dashboard-notifications', href: '/notifications.html', 'aria-label': 'Notifications' }, bellIcon, el('span', { class: 'dashboard-notifications__label', text: 'Notifications' }), badge);
    if (user) api('/notifications/unread-count').then((r) => {
      if (r.data.count) { badge.textContent = String(r.data.count); badge.hidden = false; bell.setAttribute('aria-label', `${r.data.count} unread notifications`); }
    }).catch(() => {});
    const initials = `${user.first_name?.[0] || ''}${user.last_name?.[0] || ''}`.toUpperCase();
    const topbar = el('header', { class: 'dashboard-topbar' },
      el('div', { class: 'dashboard-topbar__search' }, searchIcon, search),
      el('div', { class: 'dashboard-topbar__actions' }, net, bell,
        el('div', { class: 'dashboard-user' }, el('span', { class: 'dashboard-user__avatar', text: initials }),
          el('span', { class: 'dashboard-user__name', text: `${user.first_name} ${user.last_name}` }))));
    document.getElementById('shell').replaceChildren(sidebar, topbar);
    return user;
  }
  const nav = primary ? el('nav', { class: 'subnav', 'aria-label': 'Account' }, ...NAVS[primary].map(([h, t]) => link(h, t)), bell) : null;
  document.getElementById('shell').replaceChildren(header, ...(nav ? [nav] : []));
  return user;
}
