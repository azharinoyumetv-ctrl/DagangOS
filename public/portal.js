const pagePath = location.pathname.slice(1);
for (const link of document.querySelectorAll('[data-route]')) {
  if (link.dataset.route === pagePath) link.setAttribute('aria-current', 'page');
}

const mobileNav = document.querySelector('.mobile-nav');
document.addEventListener('keydown', event => {
  if (event.key === 'Escape' && mobileNav?.open) {
    mobileNav.open = false;
    mobileNav.querySelector('summary').focus();
  }
});

const interactive = document.querySelector('[data-interactive]');
if (interactive) {
  let pending;
  async function selectView(url, push) {
    pending?.abort();
    const request = new AbortController();
    pending = request;
    try {
      interactive.setAttribute('aria-busy', 'true');
      const response = await fetch(url, {signal: request.signal});
      if (!response.ok) throw new Error('Page unavailable');
      const html = await response.text();
      if (request.signal.aborted) return;
      const updated = new DOMParser().parseFromString(html, 'text/html').querySelector('[data-interactive]');
      if (!updated) throw new Error('View unavailable');
      const previousGroup = document.activeElement?.closest('nav, ol')?.tagName;
      interactive.replaceChildren(...updated.childNodes);
      if (push && location.href !== url) history.pushState(null, '', url);
      const focusTarget = previousGroup === 'OL' ? '.steps [aria-current]' : 'nav [aria-current]';
      interactive.querySelector(focusTarget)?.focus({preventScroll: true});
    } catch (error) {
      if (error.name !== 'AbortError') location.assign(url);
    } finally {
      if (pending === request) interactive.removeAttribute('aria-busy');
    }
  }
  interactive.addEventListener('click', event => {
    const link = event.target.closest('a[data-choice]');
    if (!link || event.button || event.ctrlKey || event.metaKey || event.shiftKey || event.altKey) return;
    event.preventDefault();
    selectView(link.href, true);
  });
  window.addEventListener('popstate', () => selectView(location.href, false));
}

const stage = document.querySelector('[data-pavilion]');
if (stage) import('./pavilion.js?v=inlay1').then(module => module.mountPavilion(stage)).catch(() => {
  // The server-rendered illustration already fills the stage.
});

function openPolicySection() {
  const section = document.getElementById(location.hash.slice(1));
  if (section?.matches('.policy-sections details')) section.open = true;
}
openPolicySection();
window.addEventListener('hashchange', openPolicySection);
document.querySelector('.contents')?.addEventListener('click', event => {
  const link = event.target.closest('a');
  const section = link && document.getElementById(link.hash.slice(1));
  if (section instanceof HTMLDetailsElement) section.open = true;
});
