const target = new URL('/VLS/experience/', location.origin);
const old = new URLSearchParams(location.search);
for (const key of ['example', 'scene', 'stage', 'time', 'media', 'view']) {
  if (old.has(key)) target.searchParams.set(key, old.get(key));
}
if (/\/presentation(?:\/|$)/.test(location.pathname) || old.get('mode') === 'presentation') {
  target.searchParams.set('view', 'fullscreen');
}
target.hash = ['#illustration', '#replay', '#motion-film', '#research-film'].includes(location.hash)
  ? location.hash : 'scenario-explorer';
location.replace(target.href);
