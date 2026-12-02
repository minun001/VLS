const hero = document.querySelector('#hero-video');
const toggle = document.querySelector('#hero-toggle');
const featurePlayer = document.querySelector('[data-feature-player]');
const project = new URL('/VLS/',location.origin);
const studio = new URL('studio/',project);
const reducedMotion = matchMedia('(prefers-reduced-motion: reduce)').matches;

if (hero && toggle) {
  function syncPlaybackLabel() {
    toggle.textContent = hero.paused ? '배경 영상 재생' : '배경 영상 일시정지';
    toggle.setAttribute('aria-pressed',String(!hero.paused));
  }
  toggle.hidden = false;
  toggle.addEventListener('click',() => {
    if (hero.paused) hero.play().catch(syncPlaybackLabel);
    else hero.pause();
  });
  hero.addEventListener('play',syncPlaybackLabel);
  hero.addEventListener('pause',syncPlaybackLabel);
  if (!reducedMotion) hero.play().catch(syncPlaybackLabel);
  syncPlaybackLabel();
}

async function readManifest(name) {
  const response = await fetch(new URL('data/'+name,studio),{credentials:'omit'});
  if (!response.ok) return null;
  const value = await response.json();
  return value.version === 1 ? value : null;
}

function publicMedia(path) {
  return typeof path === 'string' && /^data\/replay\/(?:[A-Za-z0-9_-]+\/)*[A-Za-z0-9_-]+\.(?:mp4|webm|webp|jpg|png)$/.test(path)
    ? new URL(path,studio).href : null;
}

function openScene(scene) {
  const target = new URL(studio);
  target.searchParams.set('scene',scene.id);
  target.hash = 'replay';
  return target.href;
}

async function connectStudy() {
  const [catalogue,approvals] = await Promise.all([
    readManifest('PUBLIC_REPLAY_MANIFEST.json'),
    readManifest('PUBLIC_DATA_APPROVAL_MANIFEST.json'),
  ]);
  if (!Array.isArray(catalogue?.scenes) || !Array.isArray(approvals?.entries)) return;
  const approved = new Map(approvals.entries.filter(entry => entry.status === 'APPROVED_FOR_INTERNET')
    .map(entry => [entry.path,entry.scope]));
  const scenes = catalogue.scenes.filter(scene =>
    /^[A-Za-z0-9_-]+$/.test(scene.id) && Array.isArray(scene.assets) &&
    scene.assets.every(asset => approved.get(asset.path) === asset.scope));
  for (const row of document.querySelectorAll('[data-research-category]')) {
    const scene = scenes.find(item => item.category === row.dataset.researchCategory);
    if (scene) {
      row.querySelector('[data-research-status]').textContent = '공개 연구 기록';
      const link = row.querySelector('[data-research-link]');
      link.href = openScene(scene);
      link.hidden = false;
    }
  }
  const candidates = scenes.map(scene => ({
    scene,
    film:scene.assets.find(asset => asset.scope === 'demonstration_video'),
    poster:scene.assets.find(asset => asset.scope === 'anchor_image'),
  })).filter(entry => publicMedia(entry.film?.path));
  const feature = candidates.find(item => item.scene.category === 'continuous') ?? candidates[0];
  if (!feature || !featurePlayer) return;
  const wasPlaying = !featurePlayer.paused;
  featurePlayer.src = publicMedia(feature.film.path);
  const poster = publicMedia(feature.poster?.path);
  if (poster) featurePlayer.poster = poster;
  else featurePlayer.removeAttribute('poster');
  featurePlayer.setAttribute('aria-label',feature.scene.label);
  document.querySelector('[data-feature-source]').textContent = '공개 승인된 연구 시연 · '+feature.scene.label;
  const link = document.querySelector('[data-feature-link]');
  if (link) link.href = openScene(feature.scene);
  featurePlayer.load();
  if (wasPlaying) featurePlayer.play().catch(() => {});
}
if (featurePlayer) connectStudy().catch(() => {});
