import { useEffect, useState } from 'react';

/*
 * Tiny hash-based router: URLs look like `#/session/<id>`. Hash routing works
 * on every static host (GitHub Pages, Netlify, S3, ...) without rewrite rules.
 * Screens mirror the native app: Home, Checklists, Settings, Start, Session,
 * and the checklist editor (the native "Checklist Admin").
 */

export type Route =
  | { name: 'home' }
  | { name: 'checklists'; message?: string }
  | { name: 'checklist-edit'; fileId: string | null }
  | { name: 'start' }
  | { name: 'session'; id: string }
  | { name: 'settings' }
  | { name: 'setups' }
  | { name: 'setup'; id: string }
  | { name: 'setup-edit'; id: string | null; from?: string };

export function parseRoute(hash: string): Route {
  const [path, query = ''] = hash.replace(/^#\/?/, '').split('?');
  const parts = path.split('/').filter(Boolean).map(decodeURIComponent);
  const params = new URLSearchParams(query);
  switch (parts[0]) {
    case 'checklists':
      if (parts[1] === 'new') return { name: 'checklist-edit', fileId: null };
      if (parts[1] === 'edit' && parts[2]) return { name: 'checklist-edit', fileId: parts[2] };
      return { name: 'checklists', message: params.get('message') ?? undefined };
    case 'start':
      return { name: 'start' };
    case 'session':
      return parts[1] ? { name: 'session', id: parts[1] } : { name: 'home' };
    case 'settings':
      return { name: 'settings' };
    case 'setups':
      if (parts[1] === 'new') return { name: 'setup-edit', id: null, from: params.get('from') ?? undefined };
      if (parts[1] && parts[2] === 'edit') return { name: 'setup-edit', id: parts[1] };
      if (parts[1]) return { name: 'setup', id: parts[1] };
      return { name: 'setups' };
    default:
      return { name: 'home' };
  }
}

export function href(route: Route): string {
  switch (route.name) {
    case 'home':
      return '#/';
    case 'checklists':
      return route.message ? `#/checklists?${new URLSearchParams({ message: route.message })}` : '#/checklists';
    case 'checklist-edit':
      return route.fileId ? `#/checklists/edit/${encodeURIComponent(route.fileId)}` : '#/checklists/new';
    case 'start':
      return '#/start';
    case 'session':
      return `#/session/${encodeURIComponent(route.id)}`;
    case 'settings':
      return '#/settings';
    case 'setups':
      return '#/setups';
    case 'setup':
      return `#/setups/${encodeURIComponent(route.id)}`;
    case 'setup-edit':
      if (route.id) return `#/setups/${encodeURIComponent(route.id)}/edit`;
      return route.from ? `#/setups/new?${new URLSearchParams({ from: route.from })}` : '#/setups/new';
  }
}

export function navigate(route: Route, opts: { replace?: boolean } = {}) {
  if (opts.replace) {
    window.location.replace(href(route));
  } else {
    window.location.hash = href(route);
  }
}

export function useRoute(): Route {
  const [route, setRoute] = useState(() => parseRoute(window.location.hash));
  useEffect(() => {
    const onChange = () => {
      setRoute(parseRoute(window.location.hash));
      window.scrollTo(0, 0);
    };
    window.addEventListener('hashchange', onChange);
    return () => window.removeEventListener('hashchange', onChange);
  }, []);
  return route;
}
