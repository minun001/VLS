import React, { lazy, Suspense, useEffect, useRef, useState } from 'react';
import { createRoot } from 'react-dom/client';
import { approvedCatalogue, approvalFile, catalogueFile } from './replay-contract';
import Illustration from './illustration';
import './vls-public.css';

const studio = new URL(import.meta.env.BASE_URL, location.origin);
const project = new URL('../', studio);
const SceneReplay = lazy(() => import('./scene-replay'));
const views = ['showcase', 'analysis', 'fullscreen'];
const viewLabels = ['Showcase', 'Analysis', 'Fullscreen'];
const mediaOptions = ['interactive', 'still', 'compare', 'film'];

async function staticJson(path, signal) {
  const target = new URL(path, studio);
  if (target.origin !== studio.origin || !target.pathname.startsWith(studio.pathname + 'data/')) throw new Error();
  const result = await fetch(target, { signal, credentials: 'omit', cache: 'no-cache' });
  if (!result.ok) throw new Error();
  return result.json();
}

function useReplay() {
  const [catalogue, setCatalogue] = useState(null);
  useEffect(() => {
    const request = new AbortController();
    Promise.all([staticJson(catalogueFile, request.signal), staticJson(approvalFile, request.signal)])
      .then(source => setCatalogue(approvedCatalogue(...source)))
      .catch(() => {});
    return () => request.abort();
  }, []);
  return catalogue;
}

function useSceneAssets(scene) {
  const [result, setResult] = useState(null);
  useEffect(() => {
    if (!scene) return;
    const request = new AbortController();
    Promise.all(scene.assets.map(async ({ scope, path }) => [
      scope, path.endsWith('.json') ? await staticJson(path, request.signal) : path,
    ])).then(rows => setResult({ scene, data: Object.fromEntries(rows) }))
      .catch(error => { if (error.name !== 'AbortError') setResult({ scene, unavailable: true }); });
    return () => request.abort();
  }, [scene]);
  return result?.scene === scene ? result : undefined;
}

function ReplayStatus({ unavailable }) {
  return <p className="public-empty" role={unavailable ? 'alert' : 'status'}>
    {unavailable ? '선택한 연구 자료를 열 수 없습니다.' : '선택한 연구 자료를 불러오는 중입니다.'}
  </p>;
}

function bookmark(values) {
  const url = new URL(location.href);
  for (const [key, value] of Object.entries(values)) {
    if (value === null) url.searchParams.delete(key);
    else url.searchParams.set(key, value);
  }
  history.replaceState(null, '', url);
}

function initialMedia(query) {
  if (mediaOptions.includes(query.get('media'))) return query.get('media');
  return ['#motion-film', '#research-film'].includes(location.hash) ? 'film' : 'interactive';
}

function App() {
  const [initial] = useState(() => new URLSearchParams(location.search));
  const [kind, setKind] = useState(() => initial.has('scene') || location.hash === '#replay' ? 'replay' : 'illustration');
  const [view, setView] = useState(() => views.includes(initial.get('view')) ? initial.get('view') : 'showcase');
  const [media, setMedia] = useState(() => initialMedia(initial));
  const [sceneId, setSceneId] = useState(initial.get('scene'));
  const [expanded, setExpanded] = useState(false);
  const [fallback, setFallback] = useState(false);
  const shell = useRef(null);
  const previousView = useRef(view === 'fullscreen' ? 'showcase' : view);
  const registry = useReplay();
  const scenes = registry?.catalogue.scenes.filter(scene =>
    scene.assets.some(asset => asset.scope !== 'frame_comparison_video' && asset.scope !== 'frame_analysis')) ?? [];
  const scene = scenes.find(item => item.id === sceneId) ?? scenes[0];
  const replay = useSceneAssets(kind === 'replay' ? scene : null);
  const showingReplay = Boolean(scene && kind === 'replay');
  const full = expanded || fallback;

  function chooseMedia(next) {
    setMedia(next);
    bookmark({ media: next === 'interactive' ? null : next });
  }

  function selectScene(id) {
    setSceneId(id);
    bookmark({ scene: id, time: null });
  }

  function selectKind(next) {
    setKind(next);
    const url = new URL(location.href);
    if (next === 'replay') url.searchParams.set('scene', scene.id);
    else url.searchParams.delete('scene');
    for (const key of ['time', 'stage', 'media']) url.searchParams.delete(key);
    url.hash = 'scenario-explorer';
    history.replaceState(null, '', url);
    setMedia('interactive');
  }

  function showView(next) {
    setView(next);
    bookmark({ view: next === 'showcase' ? null : next });
  }

  async function chooseView(next) {
    if (next !== 'fullscreen') {
      previousView.current = next;
      showView(next);
      setFallback(false);
      if (document.fullscreenElement === shell.current) await document.exitFullscreen().catch(() => {});
      return;
    }
    if (full) {
      await chooseView(previousView.current);
      return;
    }
    if (view !== 'fullscreen') previousView.current = view;
    showView('fullscreen');
    if (!shell.current?.requestFullscreen) {
      setFallback(true);
      return;
    }
    try { await shell.current.requestFullscreen(); }
    catch { setFallback(true); }
  }

  useEffect(() => {
    const onChange = () => {
      const now = document.fullscreenElement === shell.current;
      setExpanded(now);
      if (!now) showView(previousView.current);
    };
    document.addEventListener('fullscreenchange', onChange);
    return () => document.removeEventListener('fullscreenchange', onChange);
  }, []);

  useEffect(() => {
    if (!fallback) return;
    const previous = document.body.style.overflow;
    document.body.style.overflow = 'hidden';
    return () => { document.body.style.overflow = previous; };
  }, [fallback]);

  useEffect(() => {
    function useKeys(event) {
      if (event.defaultPrevented || event.altKey || event.ctrlKey || event.metaKey ||
          event.target?.matches?.('input,textarea,select,[contenteditable]') ||
          document.querySelector('dialog[open]')) return;
      if (event.key === 'Escape' && view === 'fullscreen' && !expanded) {
        void chooseView(previousView.current);
      } else if (event.key.toLowerCase() === 'f') {
        event.preventDefault();
        void chooseView('fullscreen');
      }
    }
    window.addEventListener('keydown', useKeys);
    return () => window.removeEventListener('keydown', useKeys);
  });

  return <div ref={shell} id="experience-session" className={'experience-session' + (fallback ? ' expanded' : '')}
    data-view={view}>
    <div className="experience-toolbar">
      <div className="experience-view-controls" role="group" aria-label="보기 방식" lang="en">
        {views.map((option, index) => <button type="button" key={option} aria-pressed={view === option}
          onClick={() => void chooseView(option)}>{option === 'fullscreen' && full ? 'Exit fullscreen' : viewLabels[index]}</button>)}
      </div>
      {scenes.length > 0 && <div className="experience-view-controls" role="group" aria-label="자료 출처">
        <button type="button" onClick={() => selectKind('illustration')} aria-pressed={!showingReplay}>자체 제작 예시</button>
        <button type="button" onClick={() => selectKind('replay')} aria-pressed={showingReplay}>공개 연구 결과</button>
      </div>}
    </div>
    {showingReplay ? <>
      {scenes.length > 1 && <label className="research-scene-picker"><span>공개 연구 장면</span>
        <select value={scene.id} onChange={event => selectScene(event.target.value)}>
          {scenes.map(item => <option key={item.id} value={item.id}>{item.label}</option>)}
        </select>
      </label>}
      {replay?.data ? <Suspense fallback={<ReplayStatus/>}>
        <SceneReplay key={scene.id} scene={scene} data={replay.data} approvals={registry.approved}
          view={view} media={media} onMedia={chooseMedia}/>
      </Suspense> : <ReplayStatus unavailable={replay?.unavailable}/>}
    </> : <Illustration project={project} view={view} media={media} onMedia={chooseMedia}/>}
  </div>;
}

createRoot(document.getElementById('experience-player')).render(<App/>);
