import { experienceUrl, media } from './content.mjs';

const project = new URL('/VLS/', location.origin);
const motion = matchMedia('(prefers-reduced-motion: reduce)');
const hero = document.querySelector('#hero-video');
const heroToggle = document.querySelector('#hero-toggle');
const previews = document.querySelector('[data-stage-previews]');
const program = document.querySelector('[data-approved-program]');

function setupHero() {
  if (!hero || !heroToggle) return;
  function update() {
    heroToggle.textContent = hero.paused ? '배경 영상 재생' : '배경 영상 일시정지';
    heroToggle.setAttribute('aria-pressed', String(!hero.paused));
  }
  heroToggle.hidden = false;
  heroToggle.addEventListener('click', () => {
    if (hero.paused) hero.play().catch(update);
    else hero.pause();
  });
  hero.addEventListener('play', update);
  hero.addEventListener('pause', update);
  motion.addEventListener('change', event => { if (event.matches) hero.pause(); });
  if (!motion.matches) hero.play().catch(update);
  update();
}

async function json(path) {
  const response = await fetch(new URL(path, project), { credentials: 'omit', cache: 'no-cache' });
  if (!response.ok) throw new Error('공개 콘텐츠를 찾을 수 없습니다.');
  return response.json();
}

export function publicMedia(asset, type) {
  if (!asset || typeof asset.path !== 'string' ||
      !/^data\/replay\/(?:[\w-]+\/)*[\w-]+\.(?:mp4|webm|webp|jpg|png|json)$/.test(asset.path)) return;
  if (type === 'image' && !/\.(?:webp|jpg|png)$/.test(asset.path)) return;
  if (type === 'video' && !/\.(?:mp4|webm)$/.test(asset.path)) return;
  if (type === 'analysis' && (asset.scope !== 'frame_analysis' || !asset.path.endsWith('.json'))) return;
  return new URL('studio/' + asset.path, project).href;
}

async function approvedScenes() {
  const [catalogue, approvals] = await Promise.all([
    json('studio/data/PUBLIC_REPLAY_MANIFEST.json'), json('studio/data/PUBLIC_DATA_APPROVAL_MANIFEST.json'),
  ]);
  if (catalogue.version !== 1 || approvals.version !== 1 ||
      !Array.isArray(catalogue.scenes) || !Array.isArray(approvals.entries)) return [];
  const approved = new Map(approvals.entries.filter(entry => entry.status === 'APPROVED_FOR_INTERNET' &&
    /^[a-f0-9]{64}$/.test(entry.sha256) && [entry.license, entry.attribution, entry.approvalRef].every(value =>
      typeof value === 'string' && value.trim())).map(entry => [entry.path, entry]));
  return catalogue.scenes.filter(scene => /^[\w-]+$/.test(scene.id) && typeof scene.label === 'string' &&
    scene.label.trim() && Array.isArray(scene.assets) && scene.assets.length > 0 &&
    scene.assets.every(asset => approved.get(asset.path)?.scope === asset.scope))
    .map(scene => ({
      ...scene, assets: scene.assets.map(asset => ({ ...asset, sha256: approved.get(asset.path).sha256 })),
    }));
}

const asset = (scene, scope) => scene.assets.find(item => item.scope === scope);

function researchLinks(scenes) {
  if (!program || !scenes.length) return;
  const list = program.querySelector('ul');
  for (const scene of scenes) {
    const row = document.createElement('li');
    const link = document.createElement('a');
    link.className = 'text-link';
    if (asset(scene, 'frame_comparison_video')) {
      if (!asset(scene, 'frame_analysis')) continue;
      link.href = new URL(scene.id === 'prevention-lane-keeping' ? 'research/#roi-to-ego' : 'research/#prevention-compare', project).href;
    } else {
      link.href = experienceUrl(project, { scene: scene.id, view: 'analysis' });
    }
    link.textContent = scene.label;
    row.append(link);
    list.append(row);
  }
  program.hidden = !list.childElementCount;
}

async function showTechnology(scenes) {
  if (!previews) return;
  const canvases = [...previews.querySelectorAll('canvas')];
  const approved = scenes.find(scene => Number.isFinite(scene.reference_seconds) &&
    canvases.every(canvas => publicMedia(asset(scene, 'stage_' + canvas.dataset.stage + '_image'), 'image')));
  if (approved) {
    for (const canvas of canvases) {
      const image = new Image();
      image.src = publicMedia(asset(approved, 'stage_' + canvas.dataset.stage + '_image'), 'image');
      image.alt = approved.label + ' · ' + canvas.dataset.stage;
      canvas.replaceWith(image);
    }
    document.querySelector('[data-stage-source]').textContent = '공개 승인된 연구 장면 · ' + approved.label;
    document.querySelector('[data-stage-link]').href = experienceUrl(project, { scene: approved.id, media: 'compare' });
  } else {
    const [source, graphics] = await Promise.all([json('data/illustration.json'), import('./visualization.mjs')]);
    const scene = graphics.illustrationScenes(source)[0];
    const record = graphics.frameAt(scene, Math.round(4.5 * scene.fps));
    for (const canvas of canvases) graphics.drawRoad(canvas, record, { layer: canvas.dataset.stage });
    document.querySelector('[data-stage-link]').href = experienceUrl(project, {
      example: scene.id, media: 'compare', time: record.time.toFixed(2),
    });
  }
  previews.hidden = false;
}

if (hero) {
  hero.poster = new URL(media.hero.poster, project);
  hero.querySelector('source').src = new URL(media.hero.video, project);
}
export const publicStudyScenes = hero || previews || program ? approvedScenes().catch(() => []) : Promise.resolve([]);
if (hero || previews || program) {
  publicStudyScenes.then(scenes => {
    if (hero) {
      const featured = scenes.find(scene => publicMedia(asset(scene, 'anchor_image'), 'image') &&
        publicMedia(asset(scene, 'demonstration_video'), 'video'));
      if (featured) {
        hero.poster = publicMedia(asset(featured, 'anchor_image'), 'image');
        hero.src = publicMedia(asset(featured, 'demonstration_video'), 'video');
        document.querySelector('[data-feature-source]').textContent = '공개 승인된 연구 시연 · ' + featured.label;
        document.querySelector('.hero .actions a').href = experienceUrl(project, { scene: featured.id });
      }
      setupHero();
    }
    researchLinks(scenes);
    return showTechnology(scenes);
  }).catch(() => {});
}
