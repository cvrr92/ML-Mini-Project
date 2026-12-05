/* Hash Router — #home, #dashboard, #student/<id>, #whatif, #planner, #audit */

const VALID_ROUTES = new Set(['home', 'dashboard', 'student', 'whatif', 'planner', 'audit']);

export function parseHash() {
  const raw = (window.location.hash || '#home').replace(/^#/, '');
  if (!raw) return { route: 'home', param: '' };
  const slashIdx = raw.indexOf('/');
  if (slashIdx === -1) {
    return {
      route: VALID_ROUTES.has(raw) ? raw : 'home',
      param: ''
    };
  }
  const route = raw.slice(0, slashIdx);
  const param = decodeURIComponent(raw.slice(slashIdx + 1));
  return {
    route: VALID_ROUTES.has(route) ? route : 'home',
    param
  };
}

export function navigate(route, param = '') {
  const target = param ? `#${route}/${encodeURIComponent(param)}` : `#${route}`;
  if (window.location.hash !== target) {
    window.location.hash = target;
  } else {
    window.dispatchEvent(new HashChangeEvent('hashchange'));
  }
}

export function initRouter(onRouteChange) {
  const handle = () => {
    const parsed = parseHash();
    onRouteChange(parsed);
  };
  window.addEventListener('hashchange', handle);
  handle();
}
