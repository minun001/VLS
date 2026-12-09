import {
  cameraStages, drawSourceFrame, drawVerifiedLayers, hasSourceLayout, layerColors, predictionTimes, preventionReplay,
} from './research-prevention.mjs?v=1';

const stages = [
  { key: 'source', label: '원본 영상' },
  { key: 'roi', label: '도로 ROI', duration: 2200, overlay: 'roi', detail: cameraStages[0].detail },
  { key: 'distance', label: '차량 깊이', duration: 2000, overlay: 'distance', detail: cameraStages[1].detail },
  { key: 'topview', label: '탑뷰', duration: 2100, detail: 'ROI 차량 가운데 유효 깊이가 있는 차량을 Ego 기준으로 배치합니다.' },
  { key: 'observed', label: '관측 TKG', duration: 2600 },
  { key: 'trajectory', label: 'DTGCA 예측', duration: 3600, future: true, detail: '저장된 미래 좌표와 차량별 5초 후 기동입니다.' },
  { key: 'prediction', label: '예측 TKG', duration: 3600, future: true, detail: '같은 미래 시각의 차량 위치끼리 연결합니다.' },
  { key: 'ar', label: 'Ego AR', duration: 3200, overlay: 'ar', detail: '이 프레임의 VLM은 Ego 판단을 보류했습니다.' },
];
const maneuvers = { LK: 'LK · 차로 유지', LLC: 'LLC · 좌측 변경', RLC: 'RLC · 우측 변경' };
const motion = matchMedia('(prefers-reduced-motion: reduce)');

function button(text, action) {
  const item = document.createElement('button');
  item.type = 'button';
  item.textContent = text;
  item.addEventListener('click', action);
  return item;
}

function stroke(context, points, color, width = 1, pattern = []) {
  if (points.length < 2) return;
  context.beginPath();
  context.moveTo(...points[0]);
  for (const point of points.slice(1)) context.lineTo(...point);
  context.lineWidth = width;
  context.strokeStyle = color;
  context.setLineDash(pattern);
  context.stroke();
  context.setLineDash([]);
}

function node(context, [x, y], color, open = false) {
  context.beginPath();
  context.arc(x, y, open ? 5 : 4, 0, Math.PI * 2);
  context.fillStyle = open ? '#101821' : color;
  context.strokeStyle = open ? color : '#101821';
  context.lineWidth = 1.4;
  context.fill();
  context.stroke();
}

function buildMap(canvas, context, anchor, reference) {
  const { width, height } = canvas;
  const values = reference.topview.flatMap(actor =>
    [actor.xy, ...actor.past.flat(), ...actor.forecast.map(item => item.xy)].filter(Boolean));
  const far = Math.ceil((Math.max(...values.map(point => point[0])) + 3) / 20) * 20;
  const side = Math.max(5, 1 + Math.ceil(Math.max(...values.map(point => Math.abs(point[1])))));
  const originY = height - 33;
  const project = ([forward, left]) => [width * .5 - left * width * .38 / side, originY - forward * (height - 60) / far];
  const positions = reference.topview.map(actor => actor.xy ? project(actor.xy) : null);
  const ego = project([0, 0]);

  function background(horizon) {
    context.fillStyle = '#101821';
    context.fillRect(0, 0, width, height);
    context.font = '600 12px system-ui, sans-serif';
    context.fillStyle = '#c4d2dc';
    context.fillText('전방 ↑ · model-m', 14, 19);
    if (horizon !== null) context.fillText('+' + horizon + '초', width - 54, 19);
    for (let distance = 0; distance <= far; distance += 20) {
      const y = project([distance, 0])[1];
      stroke(context, [[width * .11, y], [width * .89, y]], '#334452');
      context.fillText(String(distance), 24, y + 4);
    }
    for (const sideFraction of [-1, -.5, 0, .5, 1]) {
      const lateral = sideFraction * side;
      stroke(context, [project([0, lateral]), project([far, lateral])], '#334452');
    }
    context.fillText('좌측', width * .12, height - 12);
    context.fillText('우측', width * .85, height - 12);
  }

  return function draw(stage, horizon) {
    const future = stage.future;
    background(future ? horizon : null);
    const selected = reference.topview.map(actor => actor.forecast.find(point => point.time === horizon));
    if (future) {
      reference.topview.forEach((actor, index) => {
        if (!positions[index] || !selected[index]) return;
        const path = actor.forecast.filter(point => point.time <= horizon).map(point => project(point.xy));
        stroke(context, [positions[index], ...path], actor.color, 2.2);
      });
    }
    if (stage.key === 'observed') {
      for (const actor of reference.topview) {
        for (const segment of actor.past) stroke(context, segment.map(project), actor.color + '7d', 1.15);
      }
      for (const [source, target, kind] of anchor.observation) {
        const from = source === -1 ? ego : positions[source];
        const to = positions[target];
        if (from && to) stroke(context, [from, to], layerColors[kind], kind === 'lead' ? 2.6 : 1.2, kind === 'ego' ? [3, 4] : []);
      }
    }
    if (stage.key === 'prediction') {
      for (const [source, target, time] of reference.prediction) {
        if (time === horizon) {
          stroke(context, [project(selected[source].xy), project(selected[target].xy)], layerColors.forecast, 1.65, [5, 4]);
        }
      }
    }
    reference.topview.forEach((actor, index) => {
      if (positions[index]) node(context, positions[index], actor.color);
      if (future && selected[index]) node(context, project(selected[index].xy), actor.color, true);
    });
    node(context, ego, '#f4f8fb');
    context.fillStyle = '#f4f8fb';
    context.fillText('Ego', ego[0] + 10, ego[1] + 4);
  };
}

function mount(root, { source, layout, anchor, reference, masks }) {
  const get = name => root.querySelector('[data-decision-' + name + ']');
  const video = get('video');
  const canvas = get('view');
  const ctx = canvas.getContext('2d');
  const loading = get('loading');
  const play = get('play');
  const peek = get('peek');
  const stageList = get('stages');
  const horizons = get('horizons');
  const actors = get('actors');
  const detail = get('detail');
  const progress = get('progress');
  const ar = get('ar');
  const firstSource = document.createElement('canvas');
  const cachedSource = document.createElement('canvas');
  firstSource.width = cachedSource.width = canvas.width = layout.width;
  firstSource.height = cachedSource.height = canvas.height = layout.height;
  const cachedCtx = cachedSource.getContext('2d');
  const drawMap = buildMap(canvas, ctx, anchor, reference);
  const roiMask = masks.get(anchor.first);
  const sourceSeconds = reference.frame / layout.fps;
  const sourceDuration = sourceSeconds * 1000;
  const sourceTime = sourceSeconds.toFixed(2) + '초';
  const durations = [sourceDuration, ...stages.slice(1).map(stage => stage.duration)];
  const total = durations.reduce((sum, duration) => sum + duration, 0);
  const useDecodedClock = 'requestVideoFrameCallback' in video;
  const lead = anchor.observation.find(edge => edge[2] === 'lead');

  let ready = false;
  let anchorReady = false;
  let visible = false;
  let autoStart = !motion.matches;
  let current = 0;
  let horizon = predictionTimes.at(-1);
  let elapsed = 0;
  let decoded = 0;
  let pendingStage = null;
  let playback = 'ready';
  let frameRequest = null;
  let previousTick = null;
  let original = false;

  function draw() {
    if (!ready) return;
    if (current === 0) {
      if (video.readyState >= 2 && !video.seeking) drawSourceFrame(video, canvas, ctx, layout);
      return;
    }
    if (!anchorReady) return;
    const stage = stages[current];
    if (original || stage.overlay) {
      ctx.drawImage(cachedSource, 0, 0);
      if (stage.overlay && !original) drawVerifiedLayers(canvas, ctx, anchor, stage.overlay, horizon, roiMask, reference.evidence);
    } else {
      drawMap(stage, horizon);
    }
    root.dataset.decisionFrame = String(reference.frame);
  }

  function updateReadout() {
    const prior = durations.slice(0, current).reduce((sum, duration) => sum + duration, 0);
    const at = current === 0 ? Math.min(decoded, reference.frame) * 1000 / layout.fps : elapsed;
    progress.value = Math.min(100, (prior + at) * 100 / total);
    if (current === 0) {
      const text = (at / 1000).toFixed(1) + '초';
      if (get('position').textContent !== text) get('position').textContent = text;
    }
  }

  function updatePlayback(mode) {
    playback = mode;
    root.dataset.playback = mode;
    play.setAttribute('aria-pressed', String(mode === 'playing'));
    play.textContent = { ready: '전체 시연 재생', playing: '일시정지', paused: '이어서 재생' }[mode];
  }

  function stop(mode) {
    if (frameRequest !== null) cancelAnimationFrame(frameRequest);
    frameRequest = null;
    previousTick = null;
    video.pause();
    updatePlayback(mode);
  }

  function updateStage() {
    const stage = stages[current];
    const future = stage.future && !original;
    root.dataset.stage = stage.key;
    root.dataset.activeHorizon = future ? String(horizon) : '';
    canvas.setAttribute('aria-label', 'PREVENTION · ' + (original ? '기준 원본 프레임' : stage.label) +
      (future ? ' · +' + horizon + '초' : ''));
    stageButtons.forEach((item, index) => item.setAttribute('aria-pressed', String(index === current)));
    timeButtons.forEach((item, index) => item.setAttribute('aria-pressed', String(predictionTimes[index] === horizon)));
    peek.hidden = current === 0;
    peek.textContent = original ? 'VLS 적용 보기' : '같은 프레임의 원본';
    peek.setAttribute('aria-pressed', String(original));
    ar.hidden = original || stage.key !== 'ar';
    actors.hidden = !future;
    horizons.hidden = !future;
    get('source').textContent = current === 0 ? 'PREVENTION 전방 영상' : 'PREVENTION · 기준 ' + sourceTime;
    get('position').textContent = current ? stage.label : '';
    const observed = lead ? '하늘색 실선은 동일 차로 선행차, 청록색은 주변 차량쌍, 가는 선은 이전 관측 위치입니다.' :
      '청록색은 주변 차량쌍, 가는 선은 이전 관측 위치입니다.';
    detail.textContent = original ? 'VLS 결과와 같은 기준 프레임입니다.' :
      stage.key === 'observed' ? observed : stage.detail ?? '';
    detail.hidden = !detail.textContent;
    draw();
    updateReadout();
  }

  function show(index) {
    current = index;
    original = false;
    elapsed = 0;
    horizon = playback === 'playing' ? predictionTimes[0] : predictionTimes.at(-1);
    updateStage();
  }

  function seek(frame) {
    video.currentTime = (frame + .2) / layout.fps;
  }

  function visit(index) {
    if (!ready) return;
    if (index === 0) {
      pendingStage = null;
      decoded = 0;
      seek(0);
      ctx.drawImage(firstSource, 0, 0);
      root.dataset.decisionFrame = '0';
      show(0);
    } else if (anchorReady) {
      pendingStage = null;
      show(index);
    } else {
      pendingStage = index;
      seek(reference.frame);
    }
  }

  function decodedFrame(frame) {
    if (!ready || video.seeking || video.readyState < 2) return;
    decoded = Math.min(layout.frameCount - 1, frame);
    if (decoded === reference.frame && !anchorReady) {
      drawSourceFrame(video, cachedSource, cachedCtx, layout);
      anchorReady = true;
    }
    if (pendingStage !== null && anchorReady) {
      const target = pendingStage;
      pendingStage = null;
      show(target);
    } else if (current === 0 && pendingStage === null) {
      if (playback === 'playing' && decoded >= reference.frame) {
        video.pause();
        visit(1);
      } else {
        draw();
        root.dataset.decisionFrame = String(decoded);
        updateReadout();
      }
    }
  }

  function clock() {
    decodedFrame(Math.floor(video.currentTime * layout.fps + .025));
  }

  function playClip() {
    video.play().catch(() => {
      if (current === 0 && playback === 'playing' && video.paused && pendingStage === null) stop('paused');
    });
  }

  function tick(now) {
    frameRequest = null;
    if (playback !== 'playing') return;
    const delta = previousTick === null ? 0 : Math.min(now - previousTick, 100);
    previousTick = now;
    if (current === 0) {
      if (!useDecodedClock) clock();
    } else {
      const stage = stages[current];
      elapsed += delta;
      if (elapsed >= stage.duration) {
        if (current === stages.length - 1) {
          visit(0);
          playClip();
        } else {
          show(current + 1);
        }
      } else if (stage.future) {
        const next = predictionTimes[Math.min(2, Math.floor(3 * elapsed / stage.duration))];
        if (next !== horizon) {
          horizon = next;
          updateStage();
        }
      }
      updateReadout();
    }
    if (playback === 'playing') frameRequest = requestAnimationFrame(tick);
  }

  function start(rewind) {
    if (!ready || playback === 'playing') return;
    autoStart = false;
    updatePlayback('playing');
    if (rewind) visit(0);
    if (current === 0 && pendingStage === null) playClip();
    frameRequest = requestAnimationFrame(tick);
  }

  const stageButtons = stages.map(({ label }, index) => {
    const control = button(label, () => {
      autoStart = false;
      stop('ready');
      visit(index);
    });
    control.disabled = true;
    return control;
  });
  const timeButtons = predictionTimes.map(time => button('+' + time + '초', () => {
    stop('ready');
    horizon = time;
    updateStage();
  }));
  stageList.append(...stageButtons);
  horizons.append(...timeButtons);
  actors.replaceChildren(...reference.topview.map((actor, index) => {
    const row = document.createElement('li');
    const swatch = document.createElement('i');
    const name = document.createElement('strong');
    const move = document.createElement('span');
    swatch.setAttribute('aria-hidden', 'true');
    row.style.setProperty('--actor-color', actor.color);
    name.textContent = actor.name;
    move.textContent = maneuvers[anchor.actors[index].move] ?? '기동 결과 없음';
    row.append(swatch, name, move);
    return row;
  }));
  get('action').textContent = reference.decision === 'HOLD' ? '판단 보류' : '';

  peek.addEventListener('click', () => {
    stop('ready');
    original = !original;
    updateStage();
  });
  play.addEventListener('click', () => {
    if (playback === 'playing') stop('paused');
    else start(playback !== 'paused');
  });

  function autoplay() {
    if (visible && autoStart) start(true);
  }

  function fail(message) {
    stop('ready');
    ready = false;
    autoStart = false;
    canvas.hidden = true;
    loading.hidden = false;
    loading.textContent = message;
    play.disabled = true;
    stageButtons.forEach(item => { item.disabled = true; });
  }

  video.addEventListener('loadedmetadata', () => {
    if (!hasSourceLayout(video, layout)) fail('원본 영상과 기준 프레임 자료가 일치하지 않습니다.');
  });
  video.addEventListener('loadeddata', () => {
    if (!hasSourceLayout(video, layout) || ready) return;
    drawSourceFrame(video, firstSource, firstSource.getContext('2d'), layout);
    ready = true;
    root.dataset.decisionFrame = '0';
    loading.hidden = true;
    canvas.hidden = false;
    play.disabled = false;
    stageButtons.forEach(item => { item.disabled = false; });
    if (useDecodedClock) {
      const onFrame = (_now, metadata) => {
        decodedFrame(Math.round(metadata.mediaTime * layout.fps));
        if (ready) video.requestVideoFrameCallback(onFrame);
      };
      video.requestVideoFrameCallback(onFrame);
    }
    updateStage();
    autoplay();
  });
  // A paused seek can finish without another video-frame callback. The seek target
  // lies inside the verified constant-rate frame, so seeked can render it directly.
  video.addEventListener('seeked', clock);
  video.addEventListener('ended', () => {
    if (current === 0 && playback === 'playing') visit(1);
  });
  video.addEventListener('error', () => fail('PREVENTION 원본 영상을 열 수 없습니다.'));
  roiMask.addEventListener('load', draw, { once: true });
  new IntersectionObserver(([entry]) => {
    visible = entry.isIntersecting;
    if (!visible && playback === 'playing') stop('paused');
    autoplay();
  }, { threshold: .18 }).observe(get('screen'));
  motion.addEventListener('change', () => {
    if (!motion.matches) return;
    autoStart = false;
    if (playback === 'playing') stop('paused');
  });
  video.src = source;
}

const hero = document.querySelector('[data-research-decision]');
if (hero) preventionReplay.then(replay => mount(hero, replay)).catch(() => {
  hero.querySelector('[data-decision-loading]').textContent = '같은 프레임의 PREVENTION 영상과 저장 결과를 불러오지 못했습니다.';
});
