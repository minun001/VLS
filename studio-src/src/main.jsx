import React, { lazy, Suspense, useEffect, useState } from 'react';
import { createRoot } from 'react-dom/client';
import { Theme } from '@astryxdesign/core/theme';
import { neutralTheme } from '@astryxdesign/theme-neutral/built';
import { Selector } from '@astryxdesign/core/Selector';
import { Tab, TabList } from '@astryxdesign/core/TabList';
import '@astryxdesign/theme-neutral/fonts.css';
import '@astryxdesign/core/reset.css';
import '@astryxdesign/core/astryx.css';
import '@astryxdesign/theme-neutral/theme.css';
import { approvedCatalogue, approvalFile, catalogueFile } from './replay-contract';
import Illustration from './illustration';
import './shared-studio.css';
import './public-studio.css';
import './vls-public.css';

const route = new URL(import.meta.env.BASE_URL, location.origin);
const project = new URL('../', route);
const SceneReplay = lazy(() => import('./scene-replay'));

async function staticJson(path, signal) {
  const result = await fetch(new URL(path, route), { signal, credentials:'omit', cache:'no-cache' });
  if (!result.ok) throw new Error('정적 파일 HTTP ' + result.status);
  return result.json();
}

function useReplay() {
  const [catalogue,setCatalogue] = useState(null);
  const [error,setError] = useState('');
  useEffect(() => {
    const controller = new AbortController();
    Promise.all([staticJson(catalogueFile,controller.signal),staticJson(approvalFile,controller.signal)])
      .then(source => setCatalogue(approvedCatalogue(...source)))
      .catch(failure => { if(failure.name!=='AbortError') setError(failure.message); });
    return () => controller.abort();
  },[]);
  return {catalogue,error};
}

function useSceneAssets(scene) {
  const [result,setResult] = useState(null);
  useEffect(() => {
    if (!scene) return;
    const controller = new AbortController();
    Promise.all(scene.assets.map(async ({path,scope}) => {
      const value = path.endsWith('.json') ? await staticJson(path,controller.signal) : path;
      return [scope,value];
    })).then(values => setResult({scene,values:Object.fromEntries(values)}))
      .catch(error => { if(error.name!=='AbortError') setResult({scene,error:error.message}); });
    return () => controller.abort();
  },[scene]);
  return result?.scene===scene ? result : undefined;
}

function EmptyReplay({ loading, error }) {
  return <section className="public-empty" role={error?'alert':'status'}>
    <h2>{error?'저장 결과 조회 실패':loading?'저장 결과를 확인하고 있습니다':'실제 연구 시연 · 공개 승인 대기'}</h2>
    <p>{error || (loading?'':'공개 승인된 실제 영상과 VLM 생성 기록이 등록되면 저장 결과를 이 화면에서 확인할 수 있습니다.')}</p>
  </section>;
}

function App() {
  const presenting = location.pathname.endsWith('/presentation/') || new URLSearchParams(location.search).get('mode')==='presentation';
  const [tab,setTab] = useState(!presenting && (location.hash==='#replay' || new URLSearchParams(location.search).has('scene'))?'replay':'illustration');
  const [sceneId,setSceneId] = useState(new URLSearchParams(location.search).get('scene'));
  const {catalogue:registry,error} = useReplay();
  const scenes = registry?.catalogue.scenes ?? [];
  const scene = scenes.find(item=>item.id===sceneId) ?? scenes[0];
  const replay = useSceneAssets(scene);
  function selectScene(id) {
    if (!id) return;
    const url = new URL(location.href);
    url.searchParams.set('scene',id);
    url.hash='replay';
    history.replaceState(null,'',url);
    setSceneId(id);
  }
  function selectTab(value) {
    if (!value) return;
    history.replaceState(null,'','#'+value);
    setTab(value);
  }
  return <Theme theme={neutralTheme} mode="light">
    <a href="#studio-main" className="skip-link">Studio 본문으로 이동</a>
    <header className="public-header">
      <div className="layout public-bar">
        <a href={project.href} className="public-wordmark" aria-label="VLS 홈"><i aria-hidden="true"/>VLS</a>
        <nav aria-label="주요 페이지"><a href={new URL('technology/',project)}>Technology</a><a href={new URL('experience/',project)}>Experience</a><a href={new URL('research/',project)}>Research</a></nav>
        <a className="public-header-link" href={new URL(presenting?'studio/':'presentation/',project)}>{presenting?'Studio로 이동':'발표 모드'}</a>
      </div>
    </header>
    <main className="layout public-main" id="studio-main" tabIndex={-1}>
      <div className="public-title">
        <h1>{presenting?'Presentation':'Driving Studio'}</h1>
        <p>{presenting?'전방 AR과 시공간 교통 그래프를 전체 화면에서 확인하세요.':'프레임별 전방 AR, 시공간 교통 그래프와 자차 안내를 탐색합니다.'}</p>
      </div>
      {!presenting&&<TabList role="tablist" value={tab} onChange={selectTab} size="md" aria-label="시연 종류">
        <Tab value="illustration" label="시각화 예시" panelId="panel-illustration"/>
        <Tab value="replay" label="실제 연구 결과" panelId="panel-replay"/>
      </TabList>}
      {tab==='illustration'&&<div id="panel-illustration" role="tabpanel" aria-label="시각화 예시"><Illustration project={project}/></div>}
      {tab==='replay'&&<div id="panel-replay" role="tabpanel" aria-label="실제 연구 결과">
        {!scene?<EmptyReplay loading={!registry&&!error} error={error}/>:
          <><Selector label="공개 장면" value={scene.id} options={scenes.map(item=>({value:item.id,label:item.label}))} onChange={selectScene}/>
          {replay?.values?<Suspense fallback={<EmptyReplay loading/>}><SceneReplay key={scene.id} scene={scene} data={replay.values} approvals={registry.approved}/></Suspense>:
          <EmptyReplay loading={!replay?.error} error={replay?.error}/>}</>}
      </div>}
      <footer className="public-footer">
        <span>정적 공개 시연 · 자체 제작 예시와 인터넷 공개 승인 자료</span>
        <a href={new URL('research/',project)}>연구 및 공개 범위 ↗</a>
      </footer>
    </main>
  </Theme>;
}

createRoot(document.getElementById('root')).render(<App/>);
