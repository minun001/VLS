import React, { useEffect, useRef, useState } from 'react';
import { matchesScenario, media as publicMedia, scenarioFilters } from '../../site/assets/content.mjs';
import {
  actionLabels, comparisonStages, drawGraph, drawInteraction, drawRoad, frameAt, graphModes,
  illustrationScenes, layerOptions,
} from '../../site/assets/visualization.mjs';
import { ImageTools, MediaChoices, StageTabs, VideoMedia } from './experience-controls.jsx';

const mediaOptions = [['interactive', '장면 재생'], ['still', '정지 이미지'], ['compare', '세 단계 비교'], ['film', '소개 영상']];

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
      .catch(error => { if (error.name !== 'AbortError') setUnavailable(true); });
    return () => request.abort();
  }, [project]);
  return { scenes, unavailable };
}

function bookmark(changes) {
  const url = new URL(location.href);
  Object.entries(changes).forEach(([key, value]) => url.searchParams.set(key, value));
  if (url.hash === '#replay') url.hash = 'scenario-explorer';
  history.replaceState(null, '', url);
}

function TrafficRecord({ record, layer, horizon }) {
  const predicted = layer === 'prediction';
  const lane = lateral => lateral < -1.75 ? -1 : lateral > 1.75 ? 1 : 0;
  const role = ['좌측 차로', '동일 차로', '우측 차로'];
  return <>
    <ul className="traffic-record" aria-label={predicted ? 'Prediction TKG 설명용 데이터' : 'Observation TKG 설명용 데이터'}>
      {record.actors.map(actor => {
        const offset = predicted ? lane(actor.path[horizon * 10].x) - lane(actor.x) : 0;
        const display = predicted ? '+' + horizon + '초 · ' + (offset < 0 ? '좌측 이동' : offset > 0 ? '우측 이동' : '차로 유지') : role[lane(actor.x) + 1];
        return <li key={actor.id}><strong>차량 {actor.id}</strong><span>{display}</span></li>;
      })}
    </ul>
    <ul className="traffic-record traffic-edges" aria-label={predicted ? '표시된 예측 엣지' : '표시된 관측 엣지'}>
      {!predicted && record.relations.ego.map(id => <li key={id}><strong>자차 · 차량 {id}</strong><span>동시각 관측</span></li>)}
      {record.relations.vehiclePairs.map(([left, right]) => <li key={left + ':' + right}>
        <strong>차량 {left} · {right}</strong><span>{predicted ? '+' + horizon + '초 예상 관계' : '동시각 관측'}</span>
      </li>)}
    </ul>
  </>;
}

export default function Illustration({ project, view, media, onMedia }) {
  const [initial] = useState(() => new URLSearchParams(location.search));
  const { scenes, unavailable } = useScenes(project);
  const [sceneId, setSceneId] = useState(initial.get('example'));
  const [filter, setFilter] = useState('all');
  const visibleScenes = scenes.filter(item => matchesScenario(item, filter));
  const scene = visibleScenes.find(item => item.id === sceneId) ?? visibleScenes[0];
  const [position, setPosition] = useState(() => {
    const value = Number(initial.get('time'));
    return Number.isFinite(value) ? Math.max(0, value) : 0;
  });
  const [playing, setPlaying] = useState(false);
  const [speed, setSpeed] = useState(1);
  const [layer, setLayer] = useState(() => layerOptions.some(item => item.id === initial.get('stage')) ?
    initial.get('stage') : view === 'fullscreen' ? 'original' : 'intelligence');
  const [graphMode, setGraphMode] = useState('all');
  const [horizon, setHorizon] = useState(3);
  const [showHorizons, setShowHorizons] = useState(false);
  const [recordLayer, setRecordLayer] = useState('observation');
  const road = useRef(null);
  const graph = useRef(null);
  const chart = useRef(null);
  const compared = useRef({});
  const last = scene ? Math.max(0, Math.ceil(scene.fps * scene.duration) - 1) : 0;
  const index = scene ? Math.min(last, Math.round(position * scene.fps)) : 0;
  const time = scene ? index / scene.fps : 0;
  const timeRef = useRef(time);
  timeRef.current = time;
  const record = scene ? frameAt(scene, index) : undefined;
  const advanced = layer === 'prediction' || layer === 'intelligence';
  const effectiveMode = (graphMode === 'evidence' && layer !== 'intelligence') || (graphMode === 'prediction' && !advanced)
    ? 'all' : graphMode;
  const analysis = view === 'analysis' && media !== 'film' && media !== 'compare';
  const showGraph = analysis && layer !== 'original';
  const activeTab = layer === 'perception' ? 'original' : layer === 'spatial' ? 'prediction' : layer;

  useEffect(() => {
    if (!scene || !playing || media !== 'interactive') return;
    const start = timeRef.current;
    const origin = performance.now();
    let request;
    function advance(now) {
      const next = Math.min(last, Math.floor((start + (now - origin) * speed / 1000) * scene.fps));
      setPosition(next / scene.fps);
      if (next < last) request = requestAnimationFrame(advance);
      else {
        setPlaying(false);
        bookmark({ time: (last / scene.fps).toFixed(2) });
      }
    }
    request = requestAnimationFrame(advance);
    return () => cancelAnimationFrame(request);
  }, [scene, playing, speed, last, media]);

  useEffect(() => {
    if (!scene || media === 'film') return;
    const frame = frameAt(scene, index);
    const options = { layer, graphMode: effectiveMode, horizon, showHorizons };
    if (road.current) drawRoad(road.current, frame, options);
    if (graph.current) drawGraph(graph.current, frame, options);
    if (chart.current) drawInteraction(chart.current, frame);
    if (media === 'compare') for (const { id } of comparisonStages) {
      if (compared.current[id]) drawRoad(compared.current[id], frame, { layer: id, graphMode: 'all', horizon });
    }
  }, [scene, index, layer, effectiveMode, horizon, showHorizons, view, media]);

  function chooseScene(next) {
    if (!next || next.id === scene?.id) return;
    setPlaying(false);
    setPosition(0);
    setSceneId(next.id);
    bookmark({ example: next.id, time: 0 });
  }

  function chooseFilter(value) {
    setFilter(value);
    if (!matchesScenario(scene, value)) chooseScene(scenes.find(item => matchesScenario(item, value)));
  }

  function shiftScene(offset) {
    const index = (visibleScenes.indexOf(scene) + offset + visibleScenes.length) % visibleScenes.length;
    chooseScene(visibleScenes[index]);
  }

  function chooseStage(value) {
    setLayer(value);
    bookmark({ stage: value, time: time.toFixed(2) });
  }

  function chooseMedia(value) {
    setPlaying(false);
    bookmark({ time: time.toFixed(2) });
    onMedia(value);
  }

  function seek(next) {
    const clamped = Math.max(0, Math.min(last, Number(next))) / scene.fps;
    setPlaying(false);
    setPosition(clamped);
    bookmark({ time: clamped.toFixed(2) });
  }

  function togglePlaying() {
    if (playing) bookmark({ time: time.toFixed(2) });
    else if (index >= last) setPosition(0);
    setPlaying(!playing);
  }

  useEffect(() => {
    if (!scene || media === 'film') return;
    const listener = event => {
      if (event.defaultPrevented || event.altKey || event.ctrlKey || event.metaKey ||
          event.target?.matches?.('input,textarea,select,button,a,video,[contenteditable]') ||
          document.querySelector('dialog[open]')) return;
      if (event.code === 'Space' && media === 'interactive') {
        event.preventDefault();
        togglePlaying();
      } else if (event.key === 'ArrowLeft' || event.key === 'ArrowRight') {
        event.preventDefault();
        seek(index + (event.key === 'ArrowLeft' ? -1 : 1) * scene.fps);
      } else if (event.key === 'ArrowUp' || event.key === 'ArrowDown') {
        event.preventDefault();
        shiftScene(event.key === 'ArrowUp' ? -1 : 1);
      }
    };
    window.addEventListener('keydown', listener);
    return () => window.removeEventListener('keydown', listener);
  });

  if (!record) return <p className="public-empty" role={unavailable ? 'alert' : 'status'}>
    {unavailable ? '시각화 예시를 열 수 없습니다.' : '장면을 불러오는 중입니다.'}</p>;

  const current = layerOptions.find(item => item.id === layer);
  const activeRecordLayer = advanced ? recordLayer : 'observation';
  const film = publicMedia.film;

  return <section className="example-panel" id="illustration" aria-label="자체 제작 시각화 예시" data-case={scene.id}>
    <header className="example-heading">
      <div><p className="example-source">VLS 자체 제작 예시 · 모의 교통관계와 AR</p>
        <h2>{media === 'film' ? film.title : scene.label}</h2>
        {media !== 'film' && <p className="experience-scene-summary">{scene.summary}</p>}
      </div>
      {media !== 'film' && <div className="example-actions">
        <label className="scene-picker"><span>유형</span><select aria-label="장면 분류" value={filter}
          onChange={event => chooseFilter(event.target.value)}>
          {scenarioFilters.filter(([id]) => scenes.some(item => matchesScenario(item, id))).map(([id, label]) =>
            <option key={id} value={id}>{label}</option>)}
        </select></label>
        <label className="scene-picker scene-select"><span>장면</span><select aria-label="교통상황" value={scene.id}
          onChange={event => chooseScene(visibleScenes.find(item => item.id === event.target.value))}>
          {visibleScenes.map(item => <option key={item.id} value={item.id}>{item.label}</option>)}
        </select></label>
        <div className="experience-prev-next" role="group" aria-label="장면 이동">
          <button className="compact-control" type="button" onClick={() => shiftScene(-1)} disabled={visibleScenes.length < 2}>이전 장면</button>
          <button className="compact-control" type="button" onClick={() => shiftScene(1)} disabled={visibleScenes.length < 2}>다음 장면</button>
        </div>
      </div>}
    </header>
    <MediaChoices value={media} options={mediaOptions} onChange={chooseMedia}/>

    {media === 'film' ? <div className="experience-film" id="motion-film">
      <VideoMedia src={new URL(film.video, project).href} poster={new URL(film.poster, project).href}
        label="VLS 자체 제작 세 단계 시연 영상" chapters={film.chapters}/>
      <span id="research-film"/>
    </div> : <>
      {media !== 'compare' && <StageTabs layer={layer} onChange={chooseStage} controls="stage-visual"/>}
      {media === 'compare' ? <div className="experience-stage-triptych" aria-label="동일 시각의 세 단계 비교">
        {comparisonStages.map(item => <figure key={item.id}>
          <canvas ref={value => { compared.current[item.id] = value; }} width="1280" height="540" aria-label={item.description}/>
          <figcaption>{item.label}</figcaption>
        </figure>)}
      </div> : <div id="stage-visual" role="tabpanel" aria-labelledby={'stage-visual-' + activeTab}>
        <div className={'canvas-grid' + (showGraph ? '' : ' front-only')}>
          <figure><canvas ref={road} width="1280" height="540" aria-label={current.description}/>
            <figcaption>{current.description}</figcaption></figure>
          {showGraph && <figure className="spatial-stage">
            <canvas ref={graph} width="560" height="540" aria-label="관측 및 예측 교통관계 탑뷰"/>
            <figcaption><span className="legend-key observed">관측 관계</span>
              {advanced && <><span className="legend-key predicted">미래 궤적</span><span className="legend-key predicted-edge">예측 관계</span></>}
              {layer === 'intelligence' && <span className="legend-key advisory">Ego AR</span>}
            </figcaption>
          </figure>}
        </div>
        {media === 'still' && <ImageTools source={() => road.current?.toDataURL('image/png')}
          name={'VLS-' + scene.id + '-' + activeTab + '.png'}/>}
      </div>}

      <div className="scrub-area">
        {media === 'interactive' && <div className="transport">
          <button className="compact-control play-action" type="button" onClick={togglePlaying}>{playing ? '일시정지' : '재생'}</button>
          <button className="compact-control" type="button" onClick={() => seek(index - 1)} aria-label="이전 프레임" disabled={index === 0}>‹</button>
          <button className="compact-control" type="button" onClick={() => seek(index + 1)} aria-label="다음 프레임" disabled={index === last}>›</button>
        </div>}
        <input type="range" min="0" max={last} step="1" value={index} onChange={event => seek(event.target.value)}
          aria-label="프레임 탐색" aria-valuetext={record.time.toFixed(2) + '초'}/>
        <output className="clock" aria-label="현재 재생 시각">{record.time.toFixed(2)}초 / {scene.duration.toFixed(2)}초</output>
        {media === 'interactive' && <label className="speed-control"><span>속도</span>
          <select aria-label="재생 속도" value={speed} onChange={event => setSpeed(Number(event.target.value))}>
            <option value="0.5">0.5×</option><option value="1">1×</option><option value="1.5">1.5×</option><option value="2">2×</option>
          </select></label>}
      </div>

      {media === 'interactive' && <div className="traffic-events" role="group" aria-label="설명용 대응 시점">
        {scene.events.map(event => <button type="button" key={event.t} aria-pressed={event === record.event}
          onClick={() => seek(Math.ceil(event.t * scene.fps))}>{event.t.toFixed(1)}초 <span>{event.title}</span></button>)}
      </div>}

      {analysis && <div className="layer-tools">
        <label><span>표시 레이어</span><select aria-label="표시 레이어" value={layer} onChange={event => chooseStage(event.target.value)}>
          {layerOptions.map(item => <option key={item.id} value={item.id}>{item.label}</option>)}
        </select></label>
        {showGraph && layer !== 'perception' && <label><span>교통 그래프</span>
          <select aria-label="교통 그래프 모드" value={effectiveMode} onChange={event => setGraphMode(event.target.value)}>
            {graphModes.filter(item => item.id !== 'prediction' || advanced).filter(item => item.id !== 'evidence' || layer === 'intelligence')
              .map(item => <option key={item.id} value={item.id}>{item.label}</option>)}
          </select></label>}
        {advanced && <>
          <label><span>미래 관계 시점</span><select aria-label="미래 관계 시점" value={horizon} onChange={event => setHorizon(Number(event.target.value))}>
            {[1, 3, 5].map(offset => <option value={offset} key={offset}>+{offset}초</option>)}
          </select></label>
          <label className="layer-check"><input type="checkbox" checked={showHorizons} onChange={event => setShowHorizons(event.target.checked)}/>
            <span>전방 +1·3·5초 지점</span></label>
        </>}
      </div>}

      {media !== 'compare' && (layer === 'intelligence' || analysis && advanced) && <div className="example-details">
        {layer === 'intelligence' && <div className="example-decision" data-mode={record.event.mode}>
          <p className="example-source">자체 제작 대응 설명</p>
          <h3>{record.event.title}</h3>
          <dl className="advisory-summary">
            <div><dt>횡방향</dt><dd>{actionLabels[record.event.lateral]}</dd></div>
            <div><dt>종방향</dt><dd>{actionLabels[record.event.longitudinal]}</dd></div>
            {record.event.target && <div><dt>주의 대상</dt><dd>차량 {record.event.target}</dd></div>}
          </dl>
          <p>{record.event.detail}</p>
          <p className="condition-copy"><strong>확인 조건</strong> {record.event.conditions}</p>
        </div>}
        {analysis && <div className="example-graph">
          <div className="record-tabs" role="group" aria-label="예시 관계 출처">
            <button className="compact-control" type="button" aria-pressed={activeRecordLayer === 'observation'} onClick={() => setRecordLayer('observation')}>Observation TKG</button>
            {advanced && <button className="compact-control" type="button" aria-pressed={activeRecordLayer === 'prediction'} onClick={() => setRecordLayer('prediction')}>Prediction TKG</button>}
          </div>
          <TrafficRecord record={record} layer={activeRecordLayer} horizon={horizon}/>
        </div>}
      </div>}

      {analysis && advanced && <figure className="interaction-chart">
        <h3>미래 차량 상호작용</h3>
        <canvas ref={chart} width="780" height="249" aria-label={'차량 ' + record.interaction.pair.join('와 ') + '의 예시 상대 거리'}/>
        <figcaption><span className="legend-key observed">과거 관측 예시</span><span className="legend-key predicted">미래 예측 예시</span><span>거리 · 설명용 좌표 단위</span></figcaption>
      </figure>}
      {view === 'fullscreen' && <p className="presentation-keys">Space 재생·정지 · ← → 1초 탐색 · ↑ ↓ 장면 전환 · F 전체 화면 · Esc 닫기</p>}
    </>}
  </section>;
}
