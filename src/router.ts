import { useEffect, useState } from 'react';

/*
 * Tiny hash-based router: URLs look like `#/run/<id>`. Hash routing works on
 * every static host (GitHub Pages, Netlify, S3, ...) without rewrite rules.
 */

export type Route =
  | { name: 'home' }
  | { name: 'history' }
  | { name: 'run'; id: string }
  | { name: 'templates' }
  | { name: 'template-edit'; id: string | null }
  | { name: 'settings' };

export function parseRoute(hash: string): Route {
  const parts = hash.replace(/^#\/?/, '').split('/').filter(Boolean).map(decodeURIComponent);
  switch (parts[0]) {
    case 'history':
      return { name: 'history' };
    case 'run':
      return parts[1] ? { name: 'run', id: parts[1] } : { name: 'home' };
    case 'templates':
      if (parts[1] === 'new') return { name: 'template-edit', id: null };
      if (parts[1] === 'edit' && parts[2]) return { name: 'template-edit', id: parts[2] };
      return { name: 'templates' };
    case 'settings':
      return { name: 'settings' };
    default:
      return { name: 'home' };
  }
}

export function href(route: Route): string {
  switch (route.name) {
    case 'home':
      return '#/';
    case 'history':
      return '#/history';
    case 'run':
      return `#/run/${encodeURIComponent(route.id)}`;
    case 'templates':
      return '#/templates';
    case 'template-edit':
      return route.id ? `#/templates/edit/${encodeURIComponent(route.id)}` : '#/templates/new';
    case 'settings':
      return '#/settings';
  }
}

export function navigate(route: Route) {
  window.location.hash = href(route);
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
