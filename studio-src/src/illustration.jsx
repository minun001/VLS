import React, { useEffect, useRef, useState } from 'react';
import {
  actionLabels, comparisonStages, drawGraph, drawInteraction, drawRoad, frameAt, graphModes,
  illustrationScenes, layerOptions,
} from '../../site/assets/visualization.mjs';

function useScenes(project) {
  const [scenes, setScenes] = useState([]);
  const [unavailable, setUnavailable] = useState(false);
  useEffect(() => {
    const request = new AbortController();
    fetch(new URL('data/illustration.json', project), { credentials: 'omit', signal: request.signal })
      .then(response => {
        if (!response.ok) throw new Error('장면 요청 실패');
        return response.json();
      })
      .then(illustrationScenes)
      .then(setScenes)
      .catch(error => {
        if (error.name !== 'AbortError') setUnavailable(true);
      });
    return () => request.abort();
  }, [project]);
  return { scenes, unavailable };
}

function StageTabs({ layer, onChange }) {
  const tabs = useRef(null);
  function keyboard(event) {
    const activeTab = layer === 'perception' ? 'original' : layer === 'spatial' ? 'prediction' : layer;
    const active = comparisonStages.findIndex(item => item.id === activeTab);
    let next;
    if (event.key === 'ArrowLeft') next = (active + comparisonStages.length - 1) % comparisonStages.length;
    if (event.key === 'ArrowRight') next = (active + 1) % comparisonStages.length;
    if (event.key === 'Home') next = 0;
    if (event.key === 'End') next = comparisonStages.length - 1;
    if (next === undefined) return;
    event.preventDefault();
    onChange(comparisonStages[next].id);
    tabs.current.children[next]?.focus();
  }
  return <div ref={tabs} className="visual-stages" role="tablist" aria-label="시각화 단계" onKeyDown={keyboard}>
    {comparisonStages.map(item => <button type="button" role="tab" key={item.id} id={'mode-' + item.id}
      aria-selected={item.id === layer} tabIndex={item.id === layer || layer === 'perception' && item.id === 'original' ||
        layer === 'spatial' && item.id === 'prediction' ? 0 : -1} aria-controls="stage-visual"
      onClick={() => onChange(item.id)}>{item.label}</button>)}
  </div>;
}

function TrafficRecord({ record, layer, horizon }) {
  const predicted = layer === 'prediction';
  const role = actor => actor.x < -1.7 ? '좌측 인접 차로' : actor.x > 2.8 ? '우측 인접 차로' :
    actor.x > 1.7 ? '우측 차로 경계' : '동일 차로 전방';
  return <ul className="traffic-record" aria-label={predicted ? 'Prediction TKG 설명용 데이터' : 'Observation TKG 설명용 데이터'}>
    {record.actors.map(actor => {
      const future = actor.path[horizon * 10];
      const display = predicted ? '+' + horizon + '초 · ' + role(future) : role(actor);
      return <li key={actor.id}><strong>차량 {actor.id}</strong><span>{display}</span></li>;
    })}
  </ul>;
}

function useFullscreen(panel) {
  const [full, setFull] = useState(false);
  const [fallback, setFallback] = useState(false);
  useEffect(() => {
    const listener = () => setFull(document.fullscreenElement === panel.current);
    document.addEventListener('fullscreenchange', listener);
    return () => document.removeEventListener('fullscreenchange', listener);
  }, [panel]);

  async function toggle() {
    if (full) {
      await document.exitFullscreen();
      return;
    }
    if (fallback) {
      setFallback(false);
      return;
    }
    if (panel.current?.requestFullscreen) {
      try {
        await panel.current.requestFullscreen();
        return;
      } catch {}
    }
    setFallback(true);
  }
  function exit() {
    if (document.fullscreenElement === panel.current) void document.exitFullscreen().catch(() => {});
    setFallback(false);
  }
  return { active: full || fallback, fallback, toggle, exit };
}

export default function Illustration({ project, presenting = false, onBookmark }) {
  const [initial] = useState(() => new URLSearchParams(location.search));
  const { scenes, unavailable } = useScenes(project);
  const [sceneId, setSceneId] = useState(initial.get('example'));
  const scene = scenes.find(item => item.id === sceneId) ?? scenes[0];
  const [position, setPosition] = useState(() => Math.max(0, Number(initial.get('time')) || 0));
  const [playing, setPlaying] = useState(false);
  const [speed, setSpeed] = useState(1);
  const [layer, setLayer] = useState(() => layerOptions.some(item => item.id === initial.get('stage')) ?
    initial.get('stage') : presenting ? 'original' : 'intelligence');
  const [compare, setCompare] = useState(false);
  const [graphMode, setGraphMode] = useState('all');
  const [horizon, setHorizon] = useState(3);
  const [showHorizons, setShowHorizons] = useState(false);
  const [recordLayer, setRecordLayer] = useState('observation');
  const panel = useRef(null);
  const road = useRef(null);
  const graph = useRef(null);
  const chart = useRef(null);
  const compareOriginal = useRef(null);
  const compareSelected = useRef(null);
  const fullscreen = useFullscreen(panel);
  const last = scene ? Math.max(0, Math.ceil(scene.fps * scene.duration) - 1) : 0;
  const index = scene ? Math.min(last, Math.round(position * scene.fps)) : 0;
  const timeRef = useRef(0);
  timeRef.current = scene ? index / scene.fps : 0;
  const record = scene ? frameAt(scene, index) : undefined;
  const advanced = layer === 'prediction' || layer === 'intelligence';
  const effectiveMode = (graphMode === 'evidence' && layer !== 'intelligence') || (graphMode === 'prediction' && !advanced) ?
    'all' : graphMode;
  const showsGraph = layer !== 'original';
  const activeTab = layer === 'perception' ? 'original' : layer === 'spatial' ? 'prediction' : layer;

  useEffect(() => {
    if (!scene || !playing) return;
    const start = timeRef.current;
    const origin = performance.now();
    let request;
    function advance(now) {
      const next = Math.min(last, Math.floor((start + (now - origin) * speed / 1000) * scene.fps));
      setPosition(next / scene.fps);
      if (next < last) request = requestAnimationFrame(advance);
      else setPlaying(false);
    }
    request = requestAnimationFrame(advance);
    return () => cancelAnimationFrame(request);
  }, [scene, playing, speed, last]);

  useEffect(() => {
    if (!scene) return;
    const frame = frameAt(scene, index);
    const options = { layer, graphMode: effectiveMode, horizon, showHorizons };
    drawRoad(road.current, frame, options);
    if (graph.current) drawGraph(graph.current, frame, options);
    if (chart.current) drawInteraction(chart.current, frame);
    if (compareOriginal.current) drawRoad(compareOriginal.current, frame, { layer: 'original' });
    if (compareSelected.current) drawRoad(compareSelected.current, frame, { ...options, layer: layer === 'original' ? 'intelligence' : layer });
  }, [scene, index, layer, effectiveMode, horizon, showHorizons, compare, presenting]);

  function bookmark(changes) {
    const url = new URL(location.href);
    Object.entries(changes).forEach(([key, value]) => url.searchParams.set(key, value));
    if (url.hash === '#replay') url.hash = '';
    history.replaceState(null, '', url);
    onBookmark?.(url.search);
  }

  function chooseScene(id) {
    const next = scenes.find(item => item.id === id);
    if (!next || next.id === scene?.id) return;
    setPlaying(false);
    setPosition(0);
    setSceneId(next.id);
    bookmark({ example: next.id, time: 0 });
  }

  function chooseStage(value) {
    setLayer(value);
    bookmark({ stage: value, time: timeRef.current.toFixed(2) });
  }

  function seek(next, updateBookmark = true) {
    const clamped = Math.max(0, Math.min(last, Number(next))) / scene.fps;
    setPlaying(false);
    setPosition(clamped);
    if (updateBookmark) bookmark({ time: clamped.toFixed(2) });
  }

  function togglePlaying() {
    if (index >= last) setPosition(0);
    setPlaying(!playing);
  }

  useEffect(() => {
    if (!scene) return;
    const listener = event => {
      if (event.defaultPrevented || event.altKey || event.ctrlKey || event.metaKey) return;
      if (event.key === 'Escape') {
        fullscreen.exit();
        return;
      }
      if (event.key.toLowerCase() === 'f' && !event.target?.matches?.('input,textarea,select,[contenteditable]')) {
        event.preventDefault();
        void fullscreen.toggle();
        return;
      }
      if (event.target?.matches?.('input,textarea,select,button,a,video,[contenteditable]')) return;
      if (event.code === 'Space') {
        event.preventDefault();
        togglePlaying();
      } else if (event.key === 'ArrowLeft' || event.key === 'ArrowRight') {
        event.preventDefault();
        const direction = event.key === 'ArrowLeft' ? -1 : 1;
        seek(index + direction * scene.fps * (event.shiftKey ? 2 : 1));
      } else if (event.key === 'ArrowUp' || event.key === 'ArrowDown') {
        event.preventDefault();
        const offset = event.key === 'ArrowUp' ? -1 : 1;
        const target = (scenes.indexOf(scene) + offset + scenes.length) % scenes.length;
        chooseScene(scenes[target].id);
      }
    };
    window.addEventListener('keydown', listener);
    return () => window.removeEventListener('keydown', listener);
  });

  if (!record) return <p className="public-empty" role={unavailable ? 'alert' : 'status'}>
    {unavailable ? '시각화 예시를 열 수 없습니다.' : '시각화 예시를 불러오는 중입니다.'}</p>;

  const current = layerOptions.find(item => item.id === layer);
  const compareView = layer === 'original' ? comparisonStages[2] : current;
  const className = 'example-panel' + (fullscreen.fallback ? ' expanded' : '') + (presenting ? ' presenting' : '') + (compare ? ' comparing' : '');
  return <section ref={panel} className={className} aria-label="VLS 설명용 재생"
    data-scenario={scene.id} data-layer={layer} data-frame-index={index} data-mode={record.event.mode}>
    <header className="example-heading">
      <div>
        <p className="example-source">자체 제작 시각화 · 실제 VLM 판단과 독립</p>
        <h2>{scene.label}</h2>
      </div>
      <div className="example-actions">
        <label className="scene-picker"><span>교통상황</span>
          <select aria-label="교통상황" value={scene.id} onChange={event => chooseScene(event.target.value)}>
            {scenes.map(item => <option value={item.id} key={item.id}>{item.label}</option>)}
          </select>
        </label>
        <button className="compact-control" type="button" onClick={fullscreen.toggle} aria-pressed={fullscreen.active}>
          {fullscreen.active ? '전체 화면 종료' : '전체 화면'}</button>
      </div>
    </header>

    <div className="stage-toolbar">
      <StageTabs layer={layer} onChange={chooseStage}/>
      <button className="compact-control compare-toggle" type="button" onClick={() => setCompare(!compare)} aria-pressed={compare}>나란히 보기</button>
    </div>

    <div id="stage-visual" role="tabpanel" aria-labelledby={'mode-' + activeTab}>
      <div className="canvas-grid standard-stage">
        <figure><canvas ref={road} width="1280" height="540" aria-label={current.description}/>
          <figcaption>{current.description}</figcaption></figure>
        <figure className="spatial-stage">
          {showsGraph ? <>
            <canvas ref={graph} width="560" height="540" aria-label="자차와 주변 차량의 설명용 교통 그래프"/>
            <figcaption><span className="legend-key observed">관측 관계</span>
              {advanced && <span className="legend-key predicted">미래 예측</span>}
              {layer === 'intelligence' && <span className="legend-key advisory">응답의 근거 예시</span>}
            </figcaption>
          </> : <div className="original-aside">
            <p className="example-source">동일 장면 비교</p>
            <p>Prediction에서는 차량과 도로에 시공간 교통관계가 더해집니다.</p>
            <button className="compact-control" type="button" onClick={() => chooseStage('prediction')}>Prediction 보기</button>
          </div>}
        </figure>
      </div>
      {compare && <div className="stage-comparison" aria-label="동일 시각 원본과 현재 단계 비교">
        <figure><canvas ref={compareOriginal} width="1280" height="540" aria-label="비교용 원본 장면"/><figcaption>Original</figcaption></figure>
        <figure><canvas ref={compareSelected} width="1280" height="540" aria-label="비교용 현재 단계"/><figcaption>{compareView.label}</figcaption></figure>
      </div>}
    </div>

    <div className="scrub-area">
      <div className="transport">
        <button className="compact-control play-action" type="button" onClick={togglePlaying} aria-label={playing ? '일시정지' : '재생'}>{playing ? '일시정지' : '재생'}</button>
        <button className="compact-control" type="button" onClick={() => seek(index - 1)} aria-label="이전 프레임" disabled={index === 0}>‹</button>
        <button className="compact-control" type="button" onClick={() => seek(index + 1)} aria-label="다음 프레임" disabled={index === last}>›</button>
      </div>
      <input type="range" min="0" max={last} step="1" value={index} onChange={event => seek(event.target.value)}
        aria-label="프레임 탐색" aria-valuetext={record.time.toFixed(2) + '초'}/>
      <output className="clock" aria-label="현재 재생 시각">{record.time.toFixed(2)}초 / {scene.duration.toFixed(2)}초</output>
      <label className="speed-control"><span>속도</span><select aria-label="재생 속도" value={speed} onChange={event => setSpeed(Number(event.target.value))}>
        <option value="0.5">0.5×</option><option value="1">1×</option><option value="1.5">1.5×</option><option value="2">2×</option>
      </select></label>
    </div>

    <div className="traffic-events" role="group" aria-label="설명용 사건 및 대응 시점">
      {scene.events.map(event => <button type="button" key={event.t} aria-pressed={event === record.event}
        onClick={() => seek(Math.ceil(event.t * scene.fps))}>{event.t.toFixed(1)}초 <span>{event.title}</span></button>)}
    </div>

    {!presenting && <div className="layer-tools">
      <label><span>표시 레이어</span>
        <select aria-label="표시 레이어" value={layer} onChange={event => chooseStage(event.target.value)}>
          {layerOptions.map(item => <option key={item.id} value={item.id}>{item.label}</option>)}
        </select>
      </label>
      {showsGraph && layer !== 'perception' && <label><span>교통 그래프</span>
        <select aria-label="교통 그래프 모드" value={effectiveMode} onChange={event => setGraphMode(event.target.value)}>
          {graphModes.filter(item => item.id !== 'prediction' || advanced).filter(item => item.id !== 'evidence' || layer === 'intelligence')
            .map(item => <option key={item.id} value={item.id}>{item.label}</option>)}
        </select>
      </label>}
      {advanced && <>
        <label><span>미래 관계 시점</span><select aria-label="미래 관계 시점" value={horizon} onChange={event => setHorizon(Number(event.target.value))}>
          {[1, 3, 5].map(offset => <option value={offset} key={offset}>+{offset}초</option>)}
        </select></label>
        <label className="layer-check"><input type="checkbox" checked={showHorizons} onChange={event => setShowHorizons(event.target.checked)}/>
          <span>전방 +1·3·5초 지점</span></label>
      </>}
    </div>}

    {layer === 'intelligence' && <div className="example-details" aria-live="polite">
      <div className="example-decision">
        <p className="example-source">자체 제작 대응 설명</p>
        <h3>{record.event.title}</h3>
        <dl className="advisory-summary">
          <div><dt>횡방향</dt><dd>{actionLabels[record.event.lateral]}</dd></div>
          <div><dt>종방향</dt><dd>{actionLabels[record.event.longitudinal]}</dd></div>
          <div><dt>주의 대상</dt><dd>차량 {record.event.target}</dd></div>
        </dl>
        <p>{record.event.detail}</p>
        <p className="condition-copy"><strong>확인 조건</strong> {record.event.conditions}</p>
      </div>
      {!presenting && <div className="example-graph">
        <div className="record-tabs" role="group" aria-label="예시 관계 출처">
          <button className="compact-control" type="button" aria-pressed={recordLayer === 'observation'} onClick={() => setRecordLayer('observation')}>Observation TKG</button>
          <button className="compact-control" type="button" aria-pressed={recordLayer === 'prediction'} onClick={() => setRecordLayer('prediction')}>Prediction TKG</button>
        </div>
        <TrafficRecord record={record} layer={recordLayer} horizon={horizon}/>
      </div>}
    </div>}

    {!presenting && advanced && <figure className="interaction-chart">
      <h3>미래 차량 상호작용</h3>
      <canvas ref={chart} width="780" height="249" aria-label={'차량 ' + record.interaction.pair.join('와 ') + '의 예시 상대 거리'}/>
      <figcaption><span className="legend-key observed">과거 관측 예시</span><span className="legend-key predicted">미래 예측 예시</span><span>거리 · 설명용 좌표 단위</span></figcaption>
    </figure>}
    {presenting && <p className="presentation-keys">Space 재생·정지 · ← → 1초 탐색 · ↑ ↓ 장면 전환 · F 전체 화면 · Esc 닫기</p>}
  </section>;
}
