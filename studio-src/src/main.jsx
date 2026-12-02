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

const studio=new URL(import.meta.env.BASE_URL,location.origin);
const project=new URL('../',studio);
const SceneReplay=lazy(()=>import('./scene-replay'));

async function staticJson(path,signal) {
  const target=new URL(path,studio);
  if(target.origin!==studio.origin||!target.pathname.startsWith(studio.pathname+'data/')) throw new Error();
  const result=await fetch(target,{signal,credentials:'omit',cache:'no-cache'});
  if(!result.ok) throw new Error();
  return result.json();
}

function useReplay() {
  const [catalogue,setCatalogue]=useState(null);
  const [unavailable,setUnavailable]=useState(false);
  useEffect(()=>{
    const request=new AbortController();
    Promise.all([staticJson(catalogueFile,request.signal),staticJson(approvalFile,request.signal)])
      .then(source=>setCatalogue(approvedCatalogue(...source)))
      .catch(error=>{if(error.name!=='AbortError') setUnavailable(true);});
    return ()=>request.abort();
  },[]);
  return {catalogue,unavailable};
}

function useSceneAssets(scene) {
  const [result,setResult]=useState(null);
  useEffect(()=>{
    if(!scene) return;
    const request=new AbortController();
    Promise.all(scene.assets.map(async ({scope,path})=>[
      scope,path.endsWith('.json')?await staticJson(path,request.signal):path,
    ])).then(rows=>setResult({scene,data:Object.fromEntries(rows)}))
      .catch(error=>{if(error.name!=='AbortError') setResult({scene,unavailable:true});});
    return ()=>request.abort();
  },[scene]);
  return result?.scene===scene?result:undefined;
}

function EmptyReplay({loading,unavailable}) {
  const title=unavailable?'연구 자료를 열 수 없습니다.':loading?'시연을 준비하고 있습니다.':'실제 연구 시연 · 공개 승인 대기';
  return <section className="public-empty" role={unavailable?'alert':'status'}>
    <h2>{title}</h2>
    {!loading&&!unavailable&&<p>공개 승인된 영상과 모델 판단이 등록되면 이 화면에서 원본 시연과 근거를 함께 확인할 수 있습니다.</p>}
  </section>;
}

function App() {
  const query=new URLSearchParams(location.search);
  const presenting=location.pathname.endsWith('/presentation/')||query.get('mode')==='presentation';
  const [selectedTab,setTab]=useState(location.hash==='#illustration'?'illustration':location.hash==='#replay'||query.has('scene')?'replay':null);
  const [sceneId,setSceneId]=useState(query.get('scene'));
  const {catalogue:registry,unavailable}=useReplay();
  const scenes=registry?.catalogue.scenes??[];
  const scene=scenes.find(item=>item.id===sceneId)??scenes[0];
  const tab=selectedTab??(scene?'replay':'illustration');
  const replay=useSceneAssets(tab==='replay'?scene:null);
  const returnPath=new URL(presenting?'studio/':'presentation/',project);
  if(tab==='replay'&&scene) returnPath.searchParams.set('scene',scene.id);
  function selectScene(id) {
    if(!id) return;
    const url=new URL(location.href);
    url.searchParams.set('scene',id);
    url.hash='replay';
    history.replaceState(null,'',url);
    setSceneId(id);
  }
  function selectTab(value) {
    if(!value) return;
    history.replaceState(null,'','#'+value);
    setTab(value);
  }
  return <Theme theme={neutralTheme} mode="light">
    <a href="#studio-main" className="skip-link">Studio 본문으로 이동</a>
    <header className="public-header">
      <div className="layout public-bar">
        <a href={project.href} className="public-wordmark" aria-label="VLS 홈"><i aria-hidden="true"/>VLS</a>
        <nav aria-label="주요 페이지"><a href={new URL('technology/',project)}>Technology</a><a href={new URL('experience/',project)}>Experience</a><a href={new URL('research/',project)}>Research</a></nav>
        <a className="public-header-link" href={returnPath}>{presenting?'Driving Studio':'발표 모드'}</a>
      </div>
    </header>
    <main className={'layout public-main'+(presenting?' public-presentation':'')} id="studio-main" tabIndex={-1}>
      <div className="public-title">
        <h1>{presenting?'Presentation':'VLS Driving Studio'}</h1>
        <p>{presenting?'관측에서 판단 근거까지 여섯 단계를 전체 화면에서 살펴봅니다.':'전방 장면, 차량 관계와 판단의 근거를 같은 시각에서 살펴봅니다.'}</p>
      </div>
      {!presenting&&<TabList role="tablist" value={tab} onChange={selectTab} size="md" aria-label="시연 종류">
        <Tab value="illustration" label="시각화 예시" panelId="panel-illustration"/>
        <Tab value="replay" label="실제 연구 결과" panelId="panel-replay"/>
      </TabList>}
      {tab==='illustration'&&<div id="panel-illustration" role="tabpanel" aria-label="시각화 예시">
        <Illustration project={project} presenting={presenting}/>
      </div>}
      {tab==='replay'&&<div id="panel-replay" role="tabpanel" aria-label="실제 연구 결과">
        {!scene?<EmptyReplay loading={!registry&&!unavailable} unavailable={unavailable}/>:
          <>
            {!presenting&&scenes.length>1&&<Selector label="시연 장면" value={scene.id}
              options={scenes.map(item=>({value:item.id,label:item.label}))} onChange={selectScene}/>}
            {replay?.data?<Suspense fallback={<EmptyReplay loading/>}>
              <SceneReplay key={scene.id} scene={scene} data={replay.data} approvals={registry.approved} presenting={presenting}/>
            </Suspense>:<EmptyReplay loading={!replay?.unavailable} unavailable={replay?.unavailable}/>}
          </>}
      </div>}
      <footer className="public-footer">
        <span>시각화 예시와 승인된 저장 결과를 제공하는 공개 시연입니다.</span>
        <a href={new URL('research/',project)}>연구 및 공개 범위 ↗</a>
      </footer>
    </main>
  </Theme>;
}

createRoot(document.getElementById('root')).render(<App/>);
