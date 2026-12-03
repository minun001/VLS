const project = new URL('/VLS/', location.origin);
const studio = new URL('studio/', project);
const motion = matchMedia('(prefers-reduced-motion: reduce)');
const hero = document.querySelector('#hero-video');
const heroToggle = document.querySelector('#hero-toggle');
const featurePlayer = document.querySelector('[data-feature-player]');
const chapterList = document.querySelector('[data-film-chapters]');
const approvedProgram = document.querySelector('[data-approved-program]');

if (hero && heroToggle) {
  function syncHeroButton() {
    heroToggle.textContent = hero.paused ? '배경 영상 재생' : '배경 영상 일시정지';
    heroToggle.setAttribute('aria-pressed', String(!hero.paused));
  }
  heroToggle.hidden = false;
  heroToggle.addEventListener('click', () => {
    if (hero.paused) hero.play().catch(syncHeroButton);
    else hero.pause();
  });
  hero.addEventListener('play', syncHeroButton);
  hero.addEventListener('pause', syncHeroButton);
  motion.addEventListener('change', event => {
    if (event.matches) hero.pause();
  });
  if (!motion.matches) hero.play().catch(syncHeroButton);
  syncHeroButton();
}

if (chapterList && featurePlayer) {
  const chapters = [...chapterList.querySelectorAll('[data-film-time]')];
  for (const chapter of chapters) {
    chapter.addEventListener('click', () => {
      const time = Number(chapter.dataset.filmTime);
      if (!Number.isFinite(time) || !Number.isFinite(featurePlayer.duration)) return;
      featurePlayer.currentTime = time;
      featurePlayer.play().catch(() => {});
    });
  }
  featurePlayer.addEventListener('timeupdate', () => {
    const active = chapters.findLast(chapter => Number(chapter.dataset.filmTime) <= featurePlayer.currentTime);
    for (const chapter of chapters) {
      if (chapter === active) chapter.setAttribute('aria-current', 'true');
      else chapter.removeAttribute('aria-current');
    }
  });
}

async function readManifest(name) {
  const response = await fetch(new URL('data/' + name, studio), { credentials: 'omit' });
  if (!response.ok) return null;
  const value = await response.json();
  return value.version === 1 ? value : null;
}

function publicMedia(path) {
  return typeof path === 'string' && /^data\/replay\/(?:[A-Za-z0-9_-]+\/)*[A-Za-z0-9_-]+\.(?:mp4|webm|webp|jpg|png)$/.test(path) ?
    new URL(path, studio).href : null;
}

function openScene(scene) {
  const target = new URL(studio);
  target.searchParams.set('scene', scene.id);
  target.hash = 'replay';
  return target.href;
}

async function connectStudy() {
  const [catalogue, approvals] = await Promise.all([
    readManifest('PUBLIC_REPLAY_MANIFEST.json'), readManifest('PUBLIC_DATA_APPROVAL_MANIFEST.json'),
  ]);
  if (!Array.isArray(catalogue?.scenes) || !Array.isArray(approvals?.entries)) return;
  const approved = new Map(approvals.entries.filter(entry => entry.status === 'APPROVED_FOR_INTERNET' &&
    /^[a-f0-9]{64}$/.test(entry.sha256) && [entry.license, entry.attribution, entry.approvalRef].every(value =>
      typeof value === 'string' && value.trim())).map(entry => [entry.path, entry.scope]));
  const scenes = catalogue.scenes.filter(scene => /^[A-Za-z0-9_-]+$/.test(scene.id) && typeof scene.label === 'string' &&
    scene.label.trim() && Array.isArray(scene.assets) && scene.assets.length > 0 &&
    scene.assets.every(asset => approved.get(asset.path) === asset.scope));
  if (approvedProgram && scenes.length) {
    const list = approvedProgram.querySelector('ul');
    for (const scene of scenes) {
      const row = document.createElement('li');
      const link = document.createElement('a');
      link.className = 'text-link';
      link.href = openScene(scene);
      link.textContent = scene.label + ' ↗';
      row.append(link);
      list.append(row);
    }
    approvedProgram.hidden = false;
  }
  const candidates = scenes.map(scene => ({
    scene,
    film: scene.assets.find(asset => asset.scope === 'demonstration_video'),
    poster: scene.assets.find(asset => asset.scope === 'anchor_image'),
  })).filter(entry => publicMedia(entry.film?.path));
  const feature = candidates.find(item => item.scene.category === 'continuous') ?? candidates[0];
  if (!feature || !featurePlayer) return;
  const href = publicMedia(feature.film.path);
  const poster = publicMedia(feature.poster?.path);
  if (!poster && hero) return;
  const wasPlaying = !featurePlayer.paused;
  featurePlayer.src = href;
  if (poster) featurePlayer.poster = poster;
  else featurePlayer.removeAttribute('poster');
  featurePlayer.setAttribute('aria-label', feature.scene.label);
  const label = document.querySelector('[data-feature-source]');
  if (label) label.textContent = '공개 승인된 연구 시연 · ' + feature.scene.label;
  const link = document.querySelector('[data-feature-link]');
  if (link) link.href = openScene(feature.scene);
  if (chapterList) chapterList.hidden = true;
  featurePlayer.load();
  if (wasPlaying) featurePlayer.play().catch(() => {});
}
if (featurePlayer || approvedProgram) connectStudy().catch(() => {});

const actionNames = { keep: '차로 유지', accelerate: '가속 고려', decelerate: '감속 고려',
  left: '좌측 변경 고려', right: '우측 변경 고려', abstain: '판단 보류' };
const scenarioNames = { curve: '곡선 주행', gap: '간격 변화', maneuver: '차로 기동', interaction: '가림과 상호작용',
  cutin: '타차의 차로 기동', exit: '타차의 차로 기동' };

function exampleLink(scene, stage, time) {
  const target = new URL(studio);
  target.searchParams.set('example', scene.id);
  target.searchParams.set('stage', stage);
  target.searchParams.set('time', time.toFixed(2));
  return target.href;
}

function initComparison(root, scenes, graphics) {
  const { comparisonStages, drawRoad, frameAt } = graphics;
  const features = root.dataset.vlsCompare === 'gallery';
  const allScenes = features ? scenes : [scenes[0]];
  let scene = allScenes.find(item => item.id === root.dataset.initialScene) ?? allScenes[0];
  let stage = 'intelligence';
  let index = Math.round(scene.fps * (features ? 3.2 : 4.6));
  let playing = false;
  let request;
  const byName = name => root.querySelector('[data-' + name + ']');
  const tabs = byName('compare-tabs');
  const figure = byName('compare-visual');
  const canvas = figure.querySelector('canvas');
  const aside = byName('compare-side');
  const asideCanvas = aside.querySelector('canvas');
  const toggle = byName('compare-pair');
  const fullscreen = byName('compare-fullscreen');
  const transport = byName('compare-play');
  const scrub = byName('compare-range');
  const clock = byName('compare-time');
  const launch = byName('compare-link');
  const heading = byName('compare-heading');
  const summary = byName('compare-summary');
  const limit = () => Math.ceil(scene.fps * scene.duration) - 1;

  function update() {
    const record = frameAt(scene, index);
    const stageInfo = comparisonStages.find(item => item.id === stage);
    const comparison = root.classList.contains('is-comparing');
    figure.querySelector('figcaption').textContent = comparison ? 'Original' : stageInfo.description;
    const label = (stage === 'original' ? comparisonStages[2] : stageInfo).label;
    aside.querySelector('figcaption').textContent = label;
    drawRoad(canvas, record, { layer: comparison ? 'original' : stage });
    if (comparison) drawRoad(asideCanvas, record, { layer: stage === 'original' ? 'intelligence' : stage });
    canvas.setAttribute('aria-label', comparison ? '설명용 원본 장면' : stageInfo.description);
    asideCanvas.setAttribute('aria-label', label + ' 비교 화면');
    scrub.max = String(limit());
    scrub.value = String(index);
    scrub.setAttribute('aria-valuetext', record.time.toFixed(2) + '초');
    clock.value = record.time.toFixed(2) + '초';
    launch.href = exampleLink(scene, stage, record.time);
  }

  function chooseStage(id) {
    stage = id;
    for (const tab of tabs.querySelectorAll('[role="tab"]')) {
      const active = tab.dataset.stage === id;
      tab.setAttribute('aria-selected', String(active));
      tab.tabIndex = active ? 0 : -1;
    }
    byName('compare-viewport').setAttribute('aria-labelledby', root.id + '-' + id);
    update();
  }

  comparisonStages.forEach(item => {
    const tab = document.createElement('button');
    tab.type = 'button';
    tab.id = root.id + '-' + item.id;
    tab.dataset.stage = item.id;
    tab.setAttribute('role', 'tab');
    tab.setAttribute('aria-controls', byName('compare-viewport').id);
    tab.textContent = item.label;
    tab.addEventListener('click', () => chooseStage(item.id));
    tabs.append(tab);
  });
  tabs.addEventListener('keydown', event => {
    const active = comparisonStages.findIndex(item => item.id === stage);
    let next;
    if (event.key === 'ArrowLeft') next = (active + comparisonStages.length - 1) % comparisonStages.length;
    if (event.key === 'ArrowRight') next = (active + 1) % comparisonStages.length;
    if (event.key === 'Home') next = 0;
    if (event.key === 'End') next = comparisonStages.length - 1;
    if (next === undefined) return;
    event.preventDefault();
    chooseStage(comparisonStages[next].id);
    tabs.children[next].focus();
  });

  function stop() {
    playing = false;
    cancelAnimationFrame(request);
    transport.textContent = '재생';
  }

  function play() {
    if (playing) {
      stop();
      return;
    }
    if (index >= limit()) index = 0;
    const start = index;
    const origin = performance.now();
    playing = true;
    transport.textContent = '정지';
    function tick(now) {
      const next = Math.min(limit(), start + Math.floor((now - origin) * scene.fps / 1000));
      if (next !== index) {
        index = next;
        update();
      }
      if (index >= limit()) stop();
      else request = requestAnimationFrame(tick);
    }
    request = requestAnimationFrame(tick);
  }
  transport.addEventListener('click', play);
  scrub.addEventListener('input', () => {
    stop();
    index = Number(scrub.value);
    update();
  });
  function setComparison(selected) {
    root.classList.toggle('is-comparing', selected);
    toggle.setAttribute('aria-pressed', String(selected));
    aside.hidden = !selected;
    update();
  }
  toggle.addEventListener('click', () => setComparison(!root.classList.contains('is-comparing')));
  matchMedia('(max-width: 740px)').addEventListener('change', event => {
    if (event.matches && root.classList.contains('is-comparing')) setComparison(false);
  });
  fullscreen.hidden = !document.fullscreenEnabled;
  fullscreen.addEventListener('click', () => {
    if (document.fullscreenElement === root) document.exitFullscreen().catch(() => {});
    else root.requestFullscreen?.().catch(() => {});
  });
  document.addEventListener('keydown', event => {
    if (event.key === 'Escape' && document.fullscreenElement === root) document.exitFullscreen().catch(() => {});
  });
  document.addEventListener('fullscreenchange', () => {
    fullscreen.textContent = document.fullscreenElement === root ? '전체 화면 종료' : '전체 화면';
    fullscreen.setAttribute('aria-pressed', String(document.fullscreenElement === root));
  });

  if (features) {
    const gallery = byName('gallery-scenes');
    const filter = byName('gallery-filter');
    function showScenes() {
      const visibleScenes = allScenes.filter(item => filter.value === 'all' ||
        item.action === filter.value || item.group === filter.value || item.tags?.includes(filter.value));
      if (!visibleScenes.some(item => item.id === scene.id)) {
        scene = visibleScenes[0];
        index = Math.round(scene.fps * 3.2);
        stop();
      }
      gallery.replaceChildren();
      for (const item of visibleScenes) {
        const button = document.createElement('button');
        button.type = 'button';
        button.className = 'gallery-shot';
        button.setAttribute('aria-pressed', String(item.id === scene.id));
        button.setAttribute('aria-label', (item.caseTitle ?? actionNames[item.action]) + ' · ' + item.label);
        const thumbnail = document.createElement('canvas');
        thumbnail.width = 360;
        thumbnail.height = 152;
        thumbnail.setAttribute('aria-hidden', 'true');
        drawRoad(thumbnail, frameAt(item, Math.round(item.fps * 3.2)), { layer: 'intelligence' });
        const title = document.createElement('strong');
        title.textContent = item.caseTitle ?? actionNames[item.action];
        const type = document.createElement('span');
        type.textContent = scenarioNames[item.group];
        button.append(thumbnail, title, type);
        button.addEventListener('click', () => {
          scene = item;
          index = Math.round(scene.fps * 3.2);
          stop();
          for (const sibling of gallery.children) sibling.setAttribute('aria-pressed', String(sibling === button));
          describe();
          update();
        });
        gallery.append(button);
      }
      describe();
      update();
    }
    filter.addEventListener('change', showScenes);
    showScenes();
  }

  function describe() {
    heading.textContent = scene.label;
    summary.textContent = scene.summary;
  }

  describe();
  chooseStage(stage);
  root.dataset.ready = 'true';
}

const interactive = [...document.querySelectorAll('[data-vls-compare]')];
if (interactive.length) {
  Promise.all([
    import(new URL('assets/visualization.mjs', project)),
    fetch(new URL('data/illustration.json', project), { credentials: 'omit' }).then(response => {
      if (!response.ok) throw new Error('장면 요청 실패');
      return response.json();
    }),
  ]).then(([graphics, data]) => {
    const scenes = graphics.illustrationScenes(data);
    interactive.forEach(root => initComparison(root, scenes, graphics));
  }).catch(() => {
    for (const root of interactive) {
      const error = document.createElement('p');
      error.setAttribute('role', 'status');
      error.textContent = '비교를 불러오지 못했습니다. Driving Studio에서 다시 시도하세요.';
      root.querySelector('[data-compare-fallback]').append(error);
    }
  });
}
