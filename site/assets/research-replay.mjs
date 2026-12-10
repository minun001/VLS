import {
  actionLabels, drawInteraction, drawPairedMap, drawRoad, egoObservationLegend, egoObservationSummary,
  frameAt, illustrationScenes, insideForwardRoi, integratedLegend, scenarioManeuver,
} from './visualization.mjs?v=8';
import { createVehiclePicker } from './research-prevention.mjs?v=10';
import { fillDepthScale } from './research-depth.mjs?v=3';

const categories = [
  {
    key: 'perception',
    title: '도로와 차량의 깊이',
    detail: '의미 분할로 도로를 구분한 뒤, ROI 안에서 차로 경계와 차량의 전방 거리를 확인합니다.',
    imageLabel: '거리별 색상이 표시된 설명용 전방 도로와 차량',
    imageLayer: 'depth',
    stages: [
      { label: '원본', layer: 'original', description: '' },
      { label: '차량 관측', layer: 'tracking',
        description: '상자는 현재 위치, 점은 최근 관측 위치입니다.',
        legend: [['차량', '#8ed4ff'], ['관측 이력', '#61d4c6']] },
      { label: '의미 분할', layer: 'segmentation', description: '',
        legend: [['도로', '#34b9a9'], ['차량', '#d094ff'], ['하늘', '#88bdeb'], ['주변 배경', '#b58258']] },
      { label: '도로 ROI', layer: 'roi', description: '차량의 도로 소속을 판단할 영역입니다.',
        legend: [['도로 관심 영역', '#3cdaa0']] },
      { label: '차선·차로', layer: 'lanes', description: 'Ego가 있는 차로를 강조합니다.',
        legend: [['차선 경계와 차로 후보', '#f1c55d']] },
      { label: '깊이 지도', layer: 'depth', description: '도로와 차량의 전방 거리를 같은 색상표로 표시합니다.' },
    ],
  },
  {
    key: 'observation',
    title: '3초 후 궤적과 차량 관계',
    detail: '관측 TKG로 Ego와 주변 차량의 관계를 구성합니다. DTGCA는 20개 시점의 관측 특징으로 궤적과 기동을 예측합니다.',
    imageLabel: 'DTGCA 궤적과 3초 후 차량 간 예측 엣지가 표시된 전방 화면',
    imageLayer: 'fusion',
    stages: [
      { label: '관측 TKG', layer: 'spatial', graphMode: 'observation', description: '차량 하단 중심을 기준으로 선행차를 구분합니다.',
        legend: egoObservationLegend },
      { label: '궤적·기동', layer: 'forecast', forecast: true, graphMode: 'none',
        description: '끝점은 선택 시각의 위치입니다. 기동은 5초 후 차로를 기준으로 표시합니다.' },
      { label: '예측 TKG', layer: 'prediction', forecast: true, graphMode: 'prediction',
        description: '엣지는 선택한 미래 시각의 차량 위치끼리 연결합니다.',
        legend: [['미래 차량쌍 관계', '#8ed4ff']] },
      { label: 'DTGCA 통합 예시', layer: 'fusion', forecast: true, seconds: 3.3,
        description: '깊이는 장면 거리(model-m)입니다. 빈 원은 선택 시점의 위치, 기동은 5초 후 차로를 나타냅니다.',
        legend: integratedLegend },
    ],
  },
  {
    key: 'response',
    title: 'Ego AR · LK 경로 예시',
    detail: 'VLM은 전방 RGB 최대 10장과 관측·예측 TKG를 함께 해석합니다. 시연에서 LK·LLC·RLC의 도착 차로를 확인할 수 있습니다.',
    imageLabel: 'Ego가 현재 차로에 도착하는 차로 유지 경로 예시',
    imageLayer: 'intelligence',
    stages: [
      { label: '언어 해석', layer: 'evidence', graphMode: 'evidence', description: '판단에 인용한 차량과 관계를 강조합니다.',
        legend: [['해석 근거에 연결된 차량·관계', '#f6cb77', 'solid']] },
      { label: 'Ego AR', layer: 'intelligence', description: 'Ego 대응의 조건과 보류 상태를 표시합니다.' },
    ],
  },
];
const stages = categories.flatMap(category => category.stages.map(stage => ({ ...stage, category })));
const firstStage = category => category ? stages.findIndex(stage => stage.category === category) : 0;
const replayCases = [['surrounding-cut-in', '주변 차량 차로 변경'], ['closing-gap', '차량 간격 변화']];
const horizons = [1, 3, 5];
const moveLabels = { LK: 'LK · 차로 유지', LLC: 'LLC · 좌측 변경', RLC: 'RLC · 우측 변경' };
const egoArManeuvers = [
  { action: 'KEEP_LANE', code: 'LK', label: 'LK · 차로 유지', arrow: '↑', lane: '현재 차로' },
  { action: 'CONSIDER_LEFT_LANE_CHANGE', code: 'LLC', label: 'LLC · 좌측 차로 변경', arrow: '↖', lane: '왼쪽 차로' },
  { action: 'CONSIDER_RIGHT_LANE_CHANGE', code: 'RLC', label: 'RLC · 우측 차로 변경', arrow: '↗', lane: '오른쪽 차로' },
];
const fusionStage = stages.findIndex(stage => stage.layer === 'fusion');
const stageSeconds = 1.65;
const arTravelSeconds = 1.8;
const arArrivalSeconds = .95;
const arExampleSeconds = arTravelSeconds + arArrivalSeconds;
const arStageSeconds = arExampleSeconds * egoArManeuvers.length;
const reducedMotion = matchMedia('(prefers-reduced-motion: reduce)');

function element(tag, text) {
  const node = document.createElement(tag);
  node.textContent = text;
  return node;
}

function choice(label, callback) {
  const button = element('button', label);
  button.type = 'button';
  button.addEventListener('click', callback);
  return button;
}

function setup(root, catalogue) {
  const get = name => root.querySelector('[data-replay-' + name + ']');
  const scenes = replayCases.map(([id, label]) => ({ label, data: catalogue.find(scene => scene.id === id) }));
  if (scenes.some(scene => !scene.data)) throw new Error('시연에 필요한 교통 장면을 읽을 수 없습니다.');
  for (const scene of scenes) {
    const last = frameAt(scene.data, Math.ceil(scene.data.duration * scene.data.fps) - 1);
    const forward = scene.data.actors.flatMap(actor => actor.history.map(point => point.z));
    scene.maxForward = Math.max(100, Math.ceil((Math.max(...forward, ...last.actors.map(actor => actor.path.at(-1).z)) + 5) / 10) * 10);
  }

  const road = get('road');
  const map = get('map');
  const stageList = get('steps');
  const sceneList = get('scenes');
  const seek = get('time');
  const play = get('play-category');
  const playAll = get('play');
  const categoryButtons = [...get('categories').querySelectorAll('[data-replay-category]')];
  const guideImage = get('guide-image');
  const details = get('details');
  const timeLabel = get('time-label');
  const description = get('description');
  const legend = get('legend');
  const depthScale = get('depth-scale');
  fillDepthScale(depthScale, '설명용 장면의 전방 거리');
  const horizonList = get('horizons');
  const moveList = get('moves');
  const arOptions = get('ar-options');
  const recordFields = new Map();

  for (const title of ['기준 장면', '관측 차량쌍 간격', '미래 차량쌍 간격', '장면 판단 조건']) {
    const value = element('dd', '—');
    get('record').append(element('dt', title), value);
    recordFields.set(title, value);
  }

  let sceneIndex = 0;
  let stageIndex = 0;
  let horizon = 3;
  let sceneTime = 0;
  let stageTime = 0;
  let playback = 'manual';
  let playbackCategory = null;
  let guideKey = '';
  let inView = false;
  let lastTick = null;
  let loopId = null;
  let lastDraw = '';
  let seeking = false;
  let arChoice = null;
  let arProgress = 1;
  let arAnimation = null;
  let selected = null;
  let visibleActors = [];
  const updateVehicles = createVehiclePicker(road, map, get('vehicles'), selectVehicle);

  const scene = () => scenes[sceneIndex].data;
  const stage = () => stages[stageIndex];
  const isArStage = () => stage().layer === 'intelligence';
  const sceneButtons = scenes.map(({ label }, index) => choice(label, () => selectScene(index)));
  const stageButtons = stages.map(({ label }, index) => choice(label, () => selectStage(index)));
  const directionButtons = [...egoArManeuvers, { action: null, label: '장면 판단' }].map(({ action, label }) =>
    ({ action, control: choice(label, () => selectArDirection(action)) }));
  arOptions.append(...directionButtons.map(({ control }) => control));
  const horizonButtons = horizons.map(time => choice('+' + time + '초', () => {
    horizon = time;
    updateStage();
    draw(true);
  }));
  horizonList.append(...horizonButtons);

  sceneList.append(...sceneButtons);
  stageList.append(...stageButtons);
  for (const button of categoryButtons) {
    const category = categories.find(item => item.key === button.dataset.replayCategory);
    button.addEventListener('click', () => selectStage(firstStage(category)));
  }

  function updateControls() {
    play.textContent = { playing: '일시정지', paused: '이어서 재생', manual: '범주 재생' }[playback];
    description.setAttribute('aria-live', playback === 'playing' ? 'off' : 'polite');
  }

  function updateGuide(category) {
    const key = sceneIndex + '/' + category.key;
    if (key === guideKey) return;
    guideKey = key;
    const record = frameAt(scene(), Math.floor(scene().duration * scene().fps / 3));
    const egoRoute = category.key === 'response' ? { action: 'KEEP_LANE', progress: 1, example: true } : undefined;
    drawRoad(guideImage, record, {
      layer: category.imageLayer, horizon: 3, egoRoute, paired: true, showActorLabels: false, cameraEvidenceOnly: true,
    });
    guideImage.setAttribute('aria-label', category.imageLabel);
    get('guide-heading').textContent = category.title;
    get('guide-detail').textContent = category.detail;
  }

  function updateStage() {
    const selection = stage();
    const showForecast = selection.forecast || (isArStage() && selected !== null);
    description.textContent = selection.description;
    description.hidden = !selection.description;
    legend.replaceChildren(...(selection.legend ?? []).map(([label, color, stroke]) => {
      const item = element('li', label);
      item.style.setProperty('--legend-color', color);
      if (stroke) item.dataset.stroke = stroke;
      return item;
    }));
    legend.hidden = !selection.legend;
    depthScale.hidden = selection.layer !== 'depth' && selection.layer !== 'fusion';
    get('forecast-key').hidden = !(selection.layer === 'fusion' || selection.layer === 'prediction' ||
      (showForecast && selected !== null));
    horizonList.hidden = !showForecast;
    moveList.hidden = !selection.forecast;
    const showAr = isArStage();
    get('ar').hidden = !showAr;
    arOptions.hidden = !showAr;
    directionButtons.forEach(({ action, control }) => control.setAttribute('aria-pressed', String(action === arChoice)));
    horizonButtons.forEach((button, index) => button.setAttribute('aria-pressed', String(horizons[index] === horizon)));
    const { category } = selection;
    for (const button of categoryButtons) {
      button.setAttribute('aria-pressed', String(button.dataset.replayCategory === category.key));
    }
    stageButtons.forEach((button, index) => {
      button.hidden = stages[index].category !== category;
      button.setAttribute('aria-pressed', String(index === stageIndex));
    });
    updateGuide(category);
    root.dataset.activeCategory = category.key;
    root.dataset.activeStage = selection.layer;
    root.dataset.activeHorizon = showForecast ? String(horizon) : '';
    const context = '설명용 시연 · ' + selection.label + (showForecast ? ' · +' + horizon + '초' : '');
    road.setAttribute('aria-label', context + ' · Road View');
    map.setAttribute('aria-label', context + ' · Top View');
  }

  function updateScene() {
    seek.max = String(scene().duration - 1 / scene().fps);
    sceneButtons.forEach((button, index) => button.setAttribute('aria-pressed', String(index === sceneIndex)));
    root.dataset.activeScene = scene().id;
  }

  function updateReadout(record) {
    const time = record.time.toFixed(1) + '초';
    timeLabel.value = time;
    if (!seeking) seek.value = String(sceneTime);
    const withoutActorLabels = value => value.replace(/(차량|앞차|대상) [A-Z]\b/g, '$1').replaceAll('자차', 'Ego');
    const selection = stage();
    if (selection.layer === 'spatial') description.textContent = egoObservationSummary(record);
    if (selection.layer === 'evidence') description.textContent = withoutActorLabels(record.event.detail);
    if (isArStage()) {
      const action = arChoice ?? record.event.lateral;
      const maneuver = egoArManeuvers.find(item => item.action === action);
      const label = arChoice ? maneuver.label : [maneuver?.code, actionLabels[action] ?? actionLabels.ABSTAIN].filter(Boolean).join(' · ');
      const status = get('ar-status');
      get('ar-mode').textContent = arChoice ? 'Ego · 경로 예시' : 'Ego · 장면 판단';
      get('ar-arrow').hidden = !maneuver;
      get('ar-arrow').textContent = maneuver?.arrow ?? '';
      get('action').textContent = label;
      status.hidden = !arChoice;
      status.textContent = arChoice ? (arProgress < 1 ? '이동 중' : maneuver.lane + ' 도착') : '';
      description.textContent = arChoice ? '강조한 차로가 예시 경로의 도착 차로입니다.' : withoutActorLabels(record.event.detail);
      road.setAttribute('aria-label', (arChoice ? 'Ego 경로 예시 · ' : 'Ego 장면 판단 · ') + label);
    }
    if (selection.forecast) {
      const actors = record.actors.filter(insideForwardRoi);
      const moves = actors.map(actor => insideForwardRoi(actor.path.at(-1))
        ? moveLabels[scenarioManeuver(actor)] : '5초 후 ROI 이탈');
      const key = sceneIndex + '/' + actors.map((actor, index) => actor.id + '/' + moves[index]).join('/');
      if (moveList.dataset.key !== key) {
        moveList.dataset.key = key;
        moveList.replaceChildren(...actors.map((actor, index) => {
          const row = element('li', '');
          row.style.setProperty('--actor-color', actor.color);
          row.append(element('i', ''), element('strong', actor.name), element('span', moves[index]));
          return row;
        }));
      }
    }
    if (!details.open) return;
    const { observation, forecast } = record.interaction;
    const distance = (sample) => sample ? sample.value.toFixed(1) + ' model-m' : '—';
    recordFields.get('기준 장면').textContent = scenes[sceneIndex].label + ' · ' + time;
    recordFields.get('관측 차량쌍 간격').textContent = distance(observation.at(-1));
    recordFields.get('미래 차량쌍 간격').textContent = '+' + horizon + '초 · ' + distance(forecast.find(sample => sample.offset === horizon));
    recordFields.get('장면 판단 조건').textContent = withoutActorLabels(record.event.conditions || record.event.title);
    drawInteraction(get('gap'), record, { showActorLabels: false, horizon });
  }

  function draw(force = false, readout = true) {
    const index = Math.floor(sceneTime * scene().fps + 0.0001);
    const key = [sceneIndex, stageIndex, index, horizon, selected, arChoice, arProgress].join('/');
    if (key === lastDraw && !force) return;
    lastDraw = key;
    const selection = stage();
    const record = frameAt(scene(), index, { trackHistory: selection.layer === 'tracking' });
    visibleActors = record.actors.filter(insideForwardRoi);
    const selectedIndex = visibleActors.findIndex(actor => actor.id === selected);
    if (selectedIndex < 0 && selected !== null) {
      selected = null;
      updateStage();
    }
    const egoRoute = isArStage() ? { action: arChoice ?? record.event.lateral, progress: arProgress, example: arChoice !== null } : undefined;
    const options = { ...selection, horizon, selected, egoRoute, forecastForSelection: !!selection.forecast || isArStage() };
    const boxes = drawRoad(road, record, { ...options, paired: true, showActorLabels: false, cameraEvidenceOnly: true });
    const positions = drawPairedMap(map, record, { ...options, maxForward: scenes[sceneIndex].maxForward });
    updateVehicles({
      actors: boxes.map(box => ({ box })),
      topview: { actors: visibleActors.map(({ name, color, x, z }) => ({ name, color, xy: [z, -x] })) },
    }, positions, selectedIndex < 0 ? null : selectedIndex);
    if (readout) updateReadout(record);
  }

  function tick(now) {
    loopId = null;
    if (playback !== 'playing' || !inView) return;
    const elapsed = lastTick === null ? 0 : Math.min((now - lastTick) / 1000, .1);
    lastTick = now;
    const previousStage = stageIndex;
    const previousRoute = arChoice;
    const wasArrived = arProgress === 1;
    const duration = isArStage() ? arStageSeconds : stage().seconds ?? stageSeconds;
    if (!isArStage() && !seeking) sceneTime = (sceneTime + elapsed * .82) % scene().duration;
    stageTime += elapsed;
    if (stageTime >= duration) {
      const next = stages[stageIndex + 1];
      if (!next || (playbackCategory && next.category !== playbackCategory)) {
        resetTimeline(firstStage(playbackCategory));
      } else {
        stageIndex += 1;
        stageTime -= duration;
      }
    }
    // All three routes use the same source frame so their destination lanes can be compared.
    if (isArStage()) {
      const index = Math.min(egoArManeuvers.length - 1, Math.floor(stageTime / arExampleSeconds));
      const arTime = stageTime - index * arExampleSeconds;
      arChoice = egoArManeuvers[index].action;
      arProgress = reducedMotion.matches ? 1 : Math.min(1, arTime / arTravelSeconds);
    }
    const selectionChanged = stageIndex !== previousStage || arChoice !== previousRoute;
    if (selectionChanged) updateStage();
    draw(false, !isArStage() || selectionChanged || wasArrived !== (arProgress === 1));
    loopId = requestAnimationFrame(tick);
  }

  function updatePlayback() {
    updateControls();
    if (loopId !== null) cancelAnimationFrame(loopId);
    loopId = null;
    lastTick = null;
    if (playback === 'playing' && inView) loopId = requestAnimationFrame(tick);
  }

  function resetTimeline(start) {
    stageIndex = start;
    sceneTime = 0;
    stageTime = 0;
    seeking = false;
    selected = null;
    arChoice = null;
    arProgress = 1;
  }

  function stopArAnimation() {
    if (arAnimation !== null) cancelAnimationFrame(arAnimation);
    arAnimation = null;
    arProgress = 1;
  }

  function renderArDirection() {
    stopArAnimation();
    if (!arChoice || reducedMotion.matches) {
      draw(true);
      return;
    }
    arProgress = 0;
    draw(true);
    let started;
    const move = now => {
      started ??= now;
      arProgress = Math.min((now - started) / (arTravelSeconds * 1000), 1);
      draw(false, arProgress === 1);
      arAnimation = arProgress === 1 ? null : requestAnimationFrame(move);
    };
    arAnimation = requestAnimationFrame(move);
  }

  function selectVehicle(index) {
    const target = visibleActors[index]?.id ?? null;
    if (selected === null && target === null) return;
    selected = selected === target ? null : target;
    playback = 'manual';
    if (arAnimation !== null) {
      cancelAnimationFrame(arAnimation);
      arAnimation = null;
    }
    if (selected !== null && stage().category.key === 'observation' && !stage().forecast) {
      stageIndex = fusionStage;
      stageTime = 0;
    }
    updateStage();
    updatePlayback();
    draw(true);
  }

  function selectArDirection(action) {
    playback = 'manual';
    arChoice = action;
    updateStage();
    updatePlayback();
    renderArDirection();
  }

  function selectStage(index) {
    if (playback !== 'manual' || stageIndex !== index) {
      arChoice = stages[index].layer === 'intelligence' ? egoArManeuvers[0].action : null;
    }
    playback = 'manual';
    stageIndex = index;
    stageTime = 0;
    if (!stage().forecast && !isArStage()) selected = null;
    updateStage();
    updatePlayback();
    renderArDirection();
  }

  function selectScene(index) {
    if (sceneIndex === index) return;
    sceneIndex = index;
    stopArAnimation();
    resetTimeline(stageIndex);
    if (playback === 'paused') playback = 'manual';
    updateScene();
    updateStage();
    updatePlayback();
    draw(true);
  }

  function startReplay(category) {
    stopArAnimation();
    playbackCategory = category;
    playback = 'playing';
    resetTimeline(firstStage(category));
    updateStage();
    updatePlayback();
    draw(true);
  }

  play.addEventListener('click', () => {
    if (playback === 'manual') {
      startReplay(stage().category);
      return;
    }
    playback = playback === 'playing' ? 'paused' : 'playing';
    updatePlayback();
  });
  playAll.addEventListener('click', () => startReplay(null));
  seek.addEventListener('input', () => {
    seeking = true;
    sceneTime = Number(seek.value);
    draw(true);
  });
  seek.addEventListener('change', () => { seeking = false; });
  seek.addEventListener('blur', () => { seeking = false; });
  details.addEventListener('toggle', () => {
    get('plots').hidden = !details.open;
    draw(true);
  });
  reducedMotion.addEventListener('change', () => {
    if (reducedMotion.matches) {
      if (playback === 'playing') playback = 'paused';
      stopArAnimation();
      draw(true);
    }
    updatePlayback();
  });

  get('loading').hidden = true;
  get('views').dataset.dual = 'true';
  for (const part of [road, get('map-panel'), get('controls'), get('options'), get('guide'), details]) part.hidden = false;
  updateScene();
  updateStage();
  updateControls();
  draw(true);
  for (const button of categoryButtons) button.disabled = false;

  const observer = new IntersectionObserver(([entry]) => {
    inView = entry.isIntersecting;
    updatePlayback();
  }, { rootMargin: '0px', threshold: .1 });
  observer.observe(road);
}

const replay = document.querySelector('[data-research-replay]');
if (replay) {
  fetch(new URL('../data/illustration.json', import.meta.url), { credentials: 'omit' })
    .then(response => {
      if (!response.ok) throw new Error('교통 장면을 찾을 수 없습니다.');
      return response.json();
    })
    .then(source => setup(replay, illustrationScenes(source)))
    .catch(() => {
      const note = replay.querySelector('[data-replay-loading]');
      note.textContent = '시연을 불러오지 못했습니다.';
      note.hidden = false;
    });
}
