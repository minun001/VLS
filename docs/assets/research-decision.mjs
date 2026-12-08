const stages = [
  { key: 'source', label: '원본 영상', title: 'PREVENTION 전방 영상', view: 'camera',
    detail: '기준 프레임에서 VLS 결과로 전환합니다.' },
  { key: 'roi', label: '도로 ROI', title: '도로 ROI 안의 차량을 선택합니다', view: 'camera', duration: 2500,
    detail: '도로 ROI에 들어온 차량의 하단 중심을 표시합니다.' },
  { key: 'topview', label: '탑뷰', title: '선택된 차량을 위에서 봅니다', view: 'map', duration: 2300,
    detail: 'ROI 차량의 유효 좌표를 Ego 기준으로 배치했습니다. 좌우 축은 확대했습니다.' },
  { key: 'observed', label: '관측 TKG', title: '현재의 차량 관계와 과거 관측을 연결합니다', view: 'map', duration: 2700,
    detail: '청록색은 현재 관계, 금색은 Ego 판단에 인용한 근거입니다.' },
  { key: 'trajectory', label: 'DTGCA 예측', title: '차량별 궤적과 기동을 함께 봅니다', view: 'map', duration: 3900,
    detail: '미래 5초 궤적과 ROI 차량별 기동 예측입니다.' },
  { key: 'prediction', label: '예측 TKG', title: '같은 미래 시각의 차량을 연결합니다', view: 'map', duration: 3600,
    detail: '보라색은 미래 관계, 금색은 Ego 판단에 인용한 차량입니다.' },
  { key: 'ar', label: 'Ego AR', title: '같은 전방 영상 위에 Ego 판단을 표시합니다', view: 'camera', duration: 3000,
    detail: '오른쪽 인접 차량의 관측과 좌측 변경 예측을 인용했습니다.' },
];

const moves = { LK: 'LK · 차로 유지', LLC: 'LLC · 좌측 변경', RLC: 'RLC · 우측 변경' };
const futureTimes = [1, 3, 5];
const lastStage = stages.length - 1;
const mapBackground = '#101821';
const labelColor = '#b5c5d4';
const illustratedDetails = {
  source: '기준 시각까지 한 장면을 재생합니다.',
  roi: '이 장면의 도로 관심 영역입니다.',
  topview: 'ROI 차량의 현재 위치를 위에서 봅니다.',
  trajectory: '색상별 궤적과 5초 후 기동을 표시합니다.',
  prediction: '엣지는 선택한 시각의 미래 위치끼리 연결합니다.',
  ar: '기준 시각의 전방 장면에 Ego의 조건부 대응을 표시합니다.',
};
const lateralCodes = {
  KEEP_LANE: 'LK', CONSIDER_LEFT_LANE_CHANGE: 'LLC', CONSIDER_RIGHT_LANE_CHANGE: 'RLC',
};

function caption(context, text, x, y, color = labelColor) {
  context.font = '600 12px system-ui, sans-serif';
  context.fillStyle = color;
  context.fillText(text, x, y);
}

function line(context, points, color, width = 1, dashed = false) {
  if (points.length < 2) return;
  context.strokeStyle = color;
  context.lineWidth = width;
  context.setLineDash(dashed ? [4, 4] : []);
  context.beginPath();
  context.moveTo(...points[0]);
  for (const point of points.slice(1)) context.lineTo(...point);
  context.stroke();
  context.setLineDash([]);
}

function dot(context, [x, y], radius, color) {
  context.fillStyle = color;
  context.beginPath();
  context.arc(x, y, radius, 0, Math.PI * 2);
  context.fill();
}

function egoMarker(context, position, height) {
  dot(context, position, 5, '#fff');
  context.textAlign = 'center';
  caption(context, 'Ego', position[0], height - 10, '#eff4f7');
  context.textAlign = 'left';
}

function prepareMap(record, context, width, height, showEgo = true) {
  const { bounds: [front, side] } = record;
  const top = 37;
  const floor = height - 36;
  const center = width * .52;
  const lateralWidth = width * .42;
  const project = ([forward, left]) => [center - left / side * lateralWidth, floor - forward / front * (floor - top)];
  context.fillStyle = mapBackground;
  context.fillRect(0, 0, width, height);
  for (let distance = 20; distance <= front; distance += 20) {
    const y = project([distance, 0])[1];
    line(context, [[width * .1, y], [width * .94, y]], '#283845');
    caption(context, String(distance), 11, y + 4);
  }
  for (let offset = -side; offset <= side; offset += side / 2) {
    const x = project([0, offset])[0];
    line(context, [[x, top], [x, floor]], '#283845');
  }
  caption(context, '전방 ↑ · model-m', 11, 20);
  caption(context, '좌', width * .11, height - 10);
  caption(context, '우', width * .9, height - 10);
  if (showEgo) egoMarker(context, project([0, 0]), height);
  return project;
}

function drawMap(record, context, width, height, stage, horizon) {
  const project = prepareMap(record, context, width, height);
  if (stage === 'observed') {
    for (const actor of record.actors) {
      for (const segment of actor.past) line(context, segment.map(project), actor.color + '45', 1.1);
    }
    for (const edge of record.observations) {
      line(context, edge.points.map(project), edge.evidence ? '#ffda8d' : '#77dcd775', edge.evidence ? 2.2 : 1.1);
    }
  }
  if (stage === 'prediction') {
    for (const edge of record.predictions.filter(edge => edge.time === horizon)) {
      line(context, edge.points.map(project), '#bcabfbc9', 1.8);
    }
  }
  for (const actor of record.actors) {
    if (!actor.xy) continue;
    const point = project(actor.xy);
    const path = stage === 'trajectory' || stage === 'prediction'
      ? actor.forecast.filter(point => point.time <= horizon) : [];
    if (path.length) {
      line(context, path.map(point => project(point.xy)), actor.color, 2.6, true);
      dot(context, project(path.at(-1).xy), 5, actor.color);
    }
    if (actor.evidence && stage !== 'topview') dot(context, point, 8.2, '#ffdb91');
    dot(context, point, 5.6, actor.color);
  }
}

function drawCamera(record, context, width, height, image, advisory) {
  if (!image.complete || !image.naturalWidth) return;
  const mediaHeight = Math.min(height, width * 5 / 16);
  const mediaWidth = mediaHeight * 16 / 5;
  context.save();
  context.translate((width - mediaWidth) / 2, (height - mediaHeight) / 2);
  width = mediaWidth;
  height = mediaHeight;
  context.drawImage(image, 0, 0, width, height);
  for (const actor of record.actors) {
    if (advisory && !actor.evidence) continue;
    const [x, y, xmax, ymax] = actor.box;
    context.strokeStyle = actor.color;
    context.lineWidth = advisory ? 2.2 : 1.55;
    context.strokeRect(x * width, y * height, (xmax - x) * width, (ymax - y) * height);
    if (!advisory) dot(context, [(x + xmax) / 2 * width, ymax * height], 2.9, actor.color);
  }
  context.restore();
}

function fitCanvas(canvas, panel, context) {
  const { width, height } = panel.getBoundingClientRect();
  if (!width || !height) return null;
  const ratio = window.devicePixelRatio || 1;
  const pixelWidth = Math.round(width * ratio);
  const pixelHeight = Math.round(height * ratio);
  if (canvas.width !== pixelWidth || canvas.height !== pixelHeight) {
    canvas.width = pixelWidth;
    canvas.height = pixelHeight;
  }
  context.setTransform(ratio, 0, 0, ratio, 0, 0);
  return { width, height };
}

function button(parent, text, action) {
  const control = document.createElement('button');
  control.type = 'button';
  control.textContent = text;
  control.addEventListener('click', action);
  parent.append(control);
  return control;
}

function actorRows(target, actors, describeTrajectory) {
  target.replaceChildren(...actors.map(actor => {
    const row = document.createElement('li');
    const swatch = document.createElement('i');
    const name = document.createElement('strong');
    const prediction = document.createElement('span');
    swatch.setAttribute('aria-hidden', 'true');
    row.style.setProperty('--actor-color', actor.color);
    name.textContent = actor.name;
    prediction.textContent = [moves[actor.move] ?? '기동 결과 없음', describeTrajectory(actor)].filter(Boolean).join(' · ');
    row.append(swatch, name, prediction);
    return row;
  }));
}

function mount(root, record, illustration) {
  const get = name => root.querySelector('[data-decision-' + name + ']');
  const video = get('video');
  const canvas = get('view');
  const context = canvas.getContext('2d');
  const panel = get('screen');
  const stagesList = get('stages');
  const play = get('play');
  const detail = get('detail');
  const ar = get('ar');
  const evidence = get('evidence');
  const actorsList = get('actors');
  const horizons = get('horizons');
  const position = get('position');
  const progress = get('progress');
  const sourceLabel = get('source');
  const motion = matchMedia('(prefers-reduced-motion: reduce)');
  const images = record ? { roi: new Image(), advisory: new Image() } : {};
  const reviewed = record?.reviewCases?.find(item => item.frame === record.frame);
  const sourceSeconds = record?.source.seconds ?? illustration.referenceIndex / illustration.scene.fps;
  const durations = [sourceSeconds * 1000, ...stages.slice(1).map(stage => stage.duration)];
  const total = durations.reduce((sum, duration) => sum + duration, 0);
  let current = 0;
  let horizon = 5;
  let elapsed = 0;
  let frameRequest = null;
  let lastTick = null;
  let playback = 'ready';
  let autoplayPending = !motion.matches;

  function sourceFrame(at) {
    return Math.min(illustration.referenceIndex, Math.floor(at * illustration.scene.fps / 1000));
  }

  function draw() {
    if (canvas.hidden) return;
    const viewport = fitCanvas(canvas, panel, context);
    if (!viewport) return;
    const { width, height } = viewport;
    const stage = stages[current];
    if (illustration) {
      const { graphics, scene, reference } = illustration;
      const data = stage.key === 'source' ? graphics.frameAt(scene, sourceFrame(elapsed)) : reference;
      context.resetTransform();
      if (stage.view === 'camera') {
        const layer = { source: 'original', roi: 'roi', ar: 'intelligence' }[stage.key];
        graphics.drawRoad(canvas, data, { layer, showActorLabels: false, cameraEvidenceOnly: true });
      } else {
        const layer = { topview: 'spatial', observed: 'spatial', trajectory: 'forecast', prediction: 'prediction' }[stage.key];
        const graphMode = { topview: 'none', observed: 'observation', trajectory: 'none', prediction: 'prediction' }[stage.key];
        graphics.drawGraph(canvas, data, { layer, graphMode, horizon, focusHorizon: true,
          maxForward: illustration.maxForward, showActorLabels: false });
      }
      return;
    }
    if (stage.view === 'camera') {
      context.fillStyle = mapBackground;
      context.fillRect(0, 0, width, height);
      panel.style.setProperty('--camera-inset-y', Math.max(0, height - width * 5 / 16) / 2 + 'px');
      const advisory = stage.key === 'ar';
      drawCamera(record, context, width, height, advisory ? images.advisory : images.roi, advisory);
    } else if (reviewed && stage.key === 'observed') {
      drawReviewedMap(reviewed, context, width, height, false, horizon);
    } else {
      drawMap(record, context, width, height, stage.key, horizon);
    }
  }

  function updatePlayback(mode) {
    playback = mode;
    root.dataset.playback = mode;
    play.textContent = {
      ready: current === 0 ? '전체 시연 재생' : '처음부터 보기',
      playing: '일시정지',
      paused: '이어서 재생',
    }[mode];
    play.setAttribute('aria-pressed', String(mode === 'playing'));
  }

  function stop(mode = 'ready') {
    if (frameRequest !== null) cancelAnimationFrame(frameRequest);
    frameRequest = null;
    lastTick = null;
    video.pause();
    updatePlayback(mode);
  }

  function updateReadout() {
    const stage = stages[current];
    const prior = durations.slice(0, current).reduce((sum, duration) => sum + duration, 0);
    const ms = stage.key === 'source' && record ? video.currentTime * 1000 : elapsed;
    progress.value = Math.min(100, (prior + ms) * 100 / total);
    let label = (current + 1) + ' / ' + stages.length;
    if (stage.key === 'trajectory' || stage.key === 'prediction') label += ' · 미래 +' + horizon.toFixed(1) + '초';
    if (position.textContent !== label) position.textContent = label;
  }

  function setHorizon(value) {
    if (horizon === value) return;
    horizon = value;
    futureButtons.forEach((control, index) => {
      control.setAttribute('aria-pressed', String(futureTimes[index] === horizon));
    });
    draw();
    updateReadout();
  }

  function show(index, transition = false) {
    current = index;
    elapsed = 0;
    const stage = stages[index];
    root.dataset.stage = String(index);
    video.hidden = stage.key !== 'source' || !record;
    canvas.hidden = !video.hidden;
    if (stage.key === 'observed' && illustration) {
      detail.textContent = illustration.graphics.egoObservationSummary(illustration.reference) + ' · 하늘색 실선';
    } else if (stage.key === 'observed' && reviewed) {
      detail.textContent = reviewedLeadSummary(reviewed) + ' · 금색은 VLM 인용 관계';
    } else {
      detail.textContent = illustration ? illustratedDetails[stage.key] : stage.detail;
    }
    sourceLabel.textContent = illustration ? '설명용 시연 · 사전 구성' : 'PREVENTION · ' + record.drive + (index === 0
      ? ' F' + record.source.first + '–' + record.frame : ' · 기준 F' + record.frame);
    canvas.setAttribute('aria-label', illustration ? '설명용 시연 · ' + stageButtons[index].textContent : stage.title);
    ar.hidden = stage.key !== 'ar';
    evidence.hidden = ar.hidden;
    horizons.hidden = stage.key !== 'prediction';
    actorsList.hidden = stage.key !== 'trajectory' && stage.key !== 'prediction';
    stageButtons.forEach((button, i) => button.setAttribute('aria-pressed', String(i === index)));
    if (playback === 'playing' && stage.key === 'trajectory') setHorizon(0);
    else if (playback === 'playing' && stage.key === 'prediction') setHorizon(1);
    else setHorizon(5);
    draw();
    updateReadout();
    if (transition && !motion.matches) {
      const image = video.hidden ? canvas : video;
      image.animate([{ opacity: .55 }, { opacity: 1 }], { duration: 230, easing: 'ease-out' });
    }
  }

  function tick(now) {
    const delta = lastTick === null ? 0 : Math.min(now - lastTick, 120);
    lastTick = now;
    const stage = stages[current];
    const duration = durations[current];
    if (stage.key === 'source' && record) {
      if (video.ended && !video.seeking) show(1, true);
    } else {
      const previous = elapsed;
      elapsed += delta;
      if (elapsed >= duration) {
        if (current === lastStage) playSource(true, true);
        else show(current + 1, true);
      } else if (stage.key === 'trajectory') {
        setHorizon(Math.min(5, Math.floor(56 * elapsed / duration) / 10));
      } else if (stage.key === 'prediction') {
        setHorizon(futureTimes[Math.min(2, Math.floor(3 * elapsed / duration))]);
      } else if (stage.key === 'source' && sourceFrame(previous) !== sourceFrame(elapsed)) {
        draw();
      }
    }
    updateReadout();
    frameRequest = requestAnimationFrame(tick);
  }

  function playSource(rewind, transition = false) {
    if (rewind) {
      if (record) video.currentTime = 0;
      show(0, transition);
    }
    if (!record) return;
    video.play().catch(() => {
      if (current === 0 && playback === 'playing' && video.paused) stop('paused');
    });
  }

  function start(restart) {
    autoplayPending = false;
    updatePlayback('playing');
    if (restart || current === 0) playSource(restart);
    frameRequest = requestAnimationFrame(tick);
  }

  function visit(index) {
    autoplayPending = false;
    stop();
    if (index === 0 && record) video.currentTime = 0;
    show(index);
    updatePlayback('ready');
  }

  const stageButtons = stages.map((stage, index) => {
    const label = illustration && stage.key === 'trajectory' ? '궤적·기동' : stage.label;
    return button(stagesList, label, () => visit(index));
  });
  const futureButtons = futureTimes.map(second => button(horizons, '+' + second + '초', () => {
    stop();
    setHorizon(second);
  }));
  futureButtons.forEach((control, index) => control.setAttribute('aria-pressed', String(futureTimes[index] === horizon)));

  if (record) {
    actorRows(actorsList, record.actors, actor => actor.forecast.length
      ? '궤적 제공' : actor.xy ? '궤적 결과 없음' : '유효 깊이 미확보');
  } else {
    const { reference, graphics } = illustration;
    const action = reference.event.lateral;
    root.classList.add('research-decision-illustration');
    get('ar-title').textContent = 'Ego · 설명용 AR';
    get('ar-action').textContent = [lateralCodes[action], graphics.actionLabels[action]].filter(Boolean).join(' · ');
    get('ar-longitudinal').hidden = true;
    get('observed').textContent = '관측 관계';
    get('predicted').textContent = '예측 관계';
    actorRows(actorsList, reference.actors.map(actor => ({ ...actor, move: graphics.scenarioManeuver(actor) })), () => '');
  }
  for (const [control, key] of [['observed', 'observed'], ['predicted', 'prediction']]) {
    const index = stages.findIndex(stage => stage.key === key);
    get(control).addEventListener('click', () => {
      visit(index);
      stageButtons[index].focus();
    });
  }
  play.addEventListener('click', () => {
    if (playback === 'playing') stop('paused');
    else start(playback !== 'paused');
  });

  for (const key of Object.keys(images)) {
    images[key].addEventListener('load', draw);
    images[key].src = record.images[key];
  }
  if (record) {
    video.poster = record.source.poster;
    video.src = record.source.video;
  }
  root.hidden = false;
  show(0);
  updatePlayback('ready');
  new ResizeObserver(draw).observe(panel);
  new IntersectionObserver(([entry]) => {
    if (entry.isIntersecting && autoplayPending) start(true);
    if (!entry.isIntersecting && playback === 'playing') stop('paused');
  }, { threshold: .18 }).observe(panel);
  motion.addEventListener('change', () => {
    if (!motion.matches) return;
    autoplayPending = false;
    if (playback === 'playing') stop('paused');
  });
}

function reviewedLeadEdge(record) {
  let lead = null;
  let nearest = Infinity;
  for (const edge of record.observedEdges) {
    if (edge.source !== -1 || edge.lane !== 'same_as_ego') continue;
    const distance = record.actors[edge.target]?.xy?.[0];
    if (Number.isFinite(distance) && distance > 0 && distance < nearest) {
      lead = edge;
      nearest = distance;
    }
  }
  return lead;
}

function reviewedLeadSummary(record, lead = reviewedLeadEdge(record)) {
  return lead
    ? '동일 차로 선행차까지 종방향 ' + record.actors[lead.target].xy[0].toFixed(1) + ' model-m'
    : '동일 차로 선행 관계 미확인';
}

function drawReviewedMap(record, context, width, height, future, horizon) {
  const project = prepareMap(record, context, width, height, false);
  const locations = record.actors.map(actor => {
    const xy = future ? actor.forecast.find(point => point.time === horizon)?.xy : actor.xy;
    return xy ? project(xy) : null;
  });
  const ego = project([0, 0]);
  for (const actor of record.actors) {
    if (future && actor.dense) {
      const path = actor.forecast.filter(point => point.time <= horizon).map(point => project(point.xy));
      line(context, path, actor.color, 2, true);
    }
    if (!future) {
      for (const segment of actor.past) line(context, segment.map(project), actor.color + '55', 1);
    }
  }
  const edges = future ? record.predictedEdges.filter(edge => edge.time === horizon) : record.observedEdges;
  const lead = future ? null : reviewedLeadEdge(record);
  // These coordinates also place the node markers, including at the selected forecast horizon.
  const endpoint = index => index === -1 ? ego : locations[index];
  for (const edge of edges) {
    if (edge === lead) continue;
    const source = endpoint(edge.source);
    const target = endpoint(edge.target);
    if (source && target) {
      const otherEgo = !future && edge.source === -1 && !edge.cited;
      const color = future ? '#bcabfb' : edge.cited ? '#ffda8d' : otherEgo ? '#aab9c899' : '#61d4c6b5';
      line(context, [source, target], color, future || edge.cited ? 2 : 1.4, otherEgo);
    }
  }
  if (lead) line(context, [ego, locations[lead.target]], '#8ed4ff', 2.6);
  locations.forEach((point, index) => {
    if (!point) return;
    const actor = record.actors[index];
    const marker = !future && actor.observationCited ? '#ffda8d' : lead?.target === index ? '#8ed4ff' : mapBackground;
    dot(context, point, 7, marker);
    dot(context, point, 5, actor.color);
  });
  if (!future) egoMarker(context, ego, height);
}

function mountEvidence(root, cases, sharedImages) {
  const get = name => root.querySelector('[data-evidence-' + name + ']');
  const canvas = get('canvas');
  const context = canvas.getContext('2d');
  const panel = get('screen');
  const stageOptions = [['roi', '도로 ROI'], ['observed', '관측 TKG'], ['forecast', 'DTGCA·예측 TKG'], ['ar', 'Ego AR']];
  let selectedCase = 0;
  let stage = 'observed';
  let horizon = 3;
  const images = cases.map(() => new Map());
  const caseButtons = cases.map((record, index) => button(get('cases'), record.label, () => {
    selectedCase = index;
    render();
  }));
  const stageButtons = stageOptions.map(([key, label]) => button(get('stages'), label, () => {
    stage = key;
    render();
  }));
  const timeButtons = futureTimes.map(time => button(get('times'), '+' + time + '초', () => {
    horizon = time;
    render();
  }));

  function draw() {
    const size = fitCanvas(canvas, panel, context);
    if (!size) return;
    const { width, height } = size;
    const record = cases[selectedCase];
    const camera = stage === 'roi' || stage === 'ar';
    if (!camera) {
      drawReviewedMap(record, context, width, height, stage === 'forecast', horizon);
      return;
    }
    panel.style.setProperty('--camera-inset-y', Math.max(0, (height - width * 5 / 16) / 2) + 'px');
    context.fillStyle = mapBackground;
    context.fillRect(0, 0, width, height);
    const key = stage === 'roi' || record.action === 'LK' ? stage : 'original';
    const src = record.images?.[key] ?? sharedImages[key === 'ar' ? 'advisory' : key];
    const cache = images[selectedCase];
    if (!cache.has(key)) {
      const image = new Image();
      image.addEventListener('load', draw, { once: true });
      image.src = src;
      cache.set(key, image);
    }
    const actors = stage === 'ar' && record.action !== 'LK' ? [] : record.actors;
    drawCamera({ actors }, context, width, height, cache.get(key), stage === 'ar');
  }

  function render() {
    const record = cases[selectedCase];
    const future = stage === 'forecast';
    get('times').hidden = !future;
    get('actors').hidden = !future;
    get('ar').hidden = stage !== 'ar';
    get('action').textContent = record.action === 'LK' ? 'LK · 조건부 차로 유지' : '판단 보류';
    get('source').textContent = 'PREVENTION ' + record.drive + ' · F' + record.frame;
    let note;
    let entries = [];
    if (stage === 'roi') {
      note = '도로 ROI에 들어온 차량 ' + record.actors.length + '대를 표시합니다.';
      entries = [['차량 하단 중심으로 ROI 소속 확인', '#89c5ca']];
    } else if (stage === 'observed') {
      const lead = reviewedLeadEdge(record);
      note = reviewedLeadSummary(record, lead) + ' · 관측 관계 ' + record.observedEdges.length + '개';
      if (lead) entries.push(['Ego–동일 차로 선행차', '#8ed4ff', 'solid']);
      entries.push(['그 외 Ego 관측 관계', '#aab9c8', 'dashed'], ['주변 차량쌍 관측 관계', '#61d4c6', 'solid']);
      if (record.observedEdges.some(edge => edge.cited)) entries.push(['VLM이 인용한 관측 관계', '#ffda8d', 'solid']);
    } else if (future) {
      const count = record.predictedEdges.filter(edge => edge.time === horizon).length;
      note = '+' + horizon + '초 · 같은 시각의 차량쌍 관계 ' + count + '개 · ' +
        (record.actors.some(actor => actor.dense) ? '0.1초 간격 저장 궤적' : '저장 좌표만 표시');
      entries = [['궤적·미래 위치·5초 기동은 차량별 같은 색', '#bac6d1'], ['예측 TKG 엣지', '#bcabfb']];
      actorRows(get('actors'), record.actors, actor => {
        if (!actor.forecast.length) return '표시할 궤적 없음';
        return actor.dense ? '저장 궤적' : '저장 시점 +1·+3·+5초';
      });
    } else {
      note = record.note;
    }
    get('note').textContent = note;
    const legend = get('legend');
    legend.hidden = !entries.length;
    legend.replaceChildren(...entries.map(([label, color, stroke]) => {
      const item = document.createElement('li');
      item.textContent = label;
      item.style.setProperty('--legend-color', color);
      if (stroke) item.dataset.stroke = stroke;
      return item;
    }));
    caseButtons.forEach((option, index) => option.setAttribute('aria-pressed', String(selectedCase === index)));
    stageButtons.forEach((option, index) => option.setAttribute('aria-pressed', String(stage === stageOptions[index][0])));
    timeButtons.forEach((option, index) => option.setAttribute('aria-pressed', String(horizon === futureTimes[index])));
    canvas.setAttribute('aria-label', note + ' · F' + record.frame);
    draw();
  }

  root.hidden = false;
  render();
  new ResizeObserver(draw).observe(panel);
}

function mountArExamples(root, examples) {
  const gallery = root.querySelector('[data-ar-examples-gallery]');
  for (const example of examples) {
    const figure = document.createElement('figure');
    const image = new Image();
    image.width = example.width ?? 1920;
    image.height = example.height ?? 600;
    image.loading = 'lazy';
    image.src = example.image;
    image.alt = example.label + ' 방향을 표시한 전방 영상';
    const caption = document.createElement('figcaption');
    caption.textContent = example.label;
    figure.append(image, caption);
    gallery.append(figure);
  }
  root.hidden = false;
}

async function mountPublishedDecision(demo, examples) {
  const [graphics, source] = await Promise.all([
    import('./visualization.mjs?v=3'),
    fetch(new URL('../data/illustration.json', import.meta.url), { credentials: 'omit' }).then(response => {
      if (!response.ok) throw new Error('공개 시연 자료를 찾을 수 없습니다.');
      return response.json();
    }),
  ]);
  const catalogue = graphics.illustrationScenes(source);
  const scene = catalogue[0];
  const referenceIndex = Math.floor(Math.min(4, scene.duration - 1 / scene.fps) * scene.fps);
  const reference = graphics.frameAt(scene, referenceIndex);
  const farthest = Math.max(...reference.actors.flatMap(actor => actor.path.map(point => point.z)));
  const maxForward = Math.max(90, Math.ceil((farthest + 5) / 10) * 10);
  mount(demo, null, { graphics, scene, referenceIndex, reference, maxForward });
  if (!examples) return;
  const directions = [['LLC', 'left-adjacent-lane', '좌측 차로 변경'], ['RLC', 'right-adjacent-lane', '우측 차로 변경']];
  const figures = directions.flatMap(([code, id, label]) => {
    const scene = catalogue.find(item => item.id === id);
    const event = scene?.events.find(item => lateralCodes[item.lateral] === code);
    if (!event) return [];
    const canvas = document.createElement('canvas');
    canvas.width = 1280;
    canvas.height = 540;
    const frame = graphics.frameAt(scene, Math.ceil(event.t * scene.fps));
    graphics.drawRoad(canvas, frame, { layer: 'intelligence', showActorLabels: false, cameraEvidenceOnly: true });
    return [{ label: code + ' · ' + label, image: canvas.toDataURL('image/webp', .92), width: canvas.width, height: canvas.height }];
  });
  if (!figures.length) return;
  examples.querySelector('[data-ar-examples-note]').textContent = '사전에 구성한 차로 변경 AR 예시입니다.';
  mountArExamples(examples, figures);
}

const demo = document.querySelector('[data-research-decision]');
const fixture = document.getElementById('vls-decision-scene');
const examples = document.querySelector('[data-ar-examples]');
if (fixture) {
  const record = JSON.parse(fixture.textContent);
  if (demo && record.source) mount(demo, record);
  const evidence = document.querySelector('[data-research-evidence]');
  if (evidence && record.reviewCases?.length) mountEvidence(evidence, record.reviewCases, record.images);
  if (examples && record.arExamples?.length) mountArExamples(examples, record.arExamples);
} else if (demo) {
  mountPublishedDecision(demo, examples).catch(error => console.error(error));
}
