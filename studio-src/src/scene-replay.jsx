import React, { useLayoutEffect, useRef, useState } from 'react';
import { AnchorPanel, Decision, ReplayPanel, Topview, Transport, VideoPanel } from './studio-components.jsx';
import { advisoryRecord, currentRecord, elapsedTime, isRecord, list, publicText, sameOriginMedia, spatialRecord, verifiedTimeline } from './replay-adapter.js';
import { MediaChoices, StageTabs } from './experience-controls.jsx';
import { comparisonStages } from '../../site/assets/visualization.mjs';
import './approved-replay.css';

const categories = new Map([
  ['continuous', '연속 주행'], ['interaction', '교통 상호작용'], ['maneuver', '차로 변경'],
  ['advisory', '조건부 주행 판단'], ['uncertainty', '불확실성과 판단 보류'],
]);

function ApprovedCredits({ scene, approvals }) {
  const entries = new Map();
  for (const asset of list(scene.assets)) {
    const row = approvals.get(asset.path);
    const label = publicText(row?.attribution);
    const license = publicText(row?.license);
    if (label && license) entries.set(label + ' · ' + license, true);
  }
  return entries.size > 0 && <details className="approved-credits">
    <summary>공개 자료 출처</summary>
    <ul>{[...entries.keys()].map(label => <li key={label}>{label}</li>)}</ul>
  </details>;
}

function useObservationClock(source, initialTime) {
  const resume = useRef(initialTime);
  const ref = useRef(null);
  const [clock, setClock] = useState({});
  const [frame, setFrame] = useState();
  const [seeking, setSeeking] = useState(false);
  const [position, setPosition] = useState(0);
  const [unavailable, setUnavailable] = useState(false);
  useLayoutEffect(() => {
    const media = ref.current;
    if (!media) return undefined;
    const frameClock = typeof media.requestVideoFrameCallback === 'function';
    const metadata = () => setClock({
      duration: media.duration,
      width: media.videoWidth,
      height: media.videoHeight,
      frameClock,
    });
    const position = () => { resume.current = media.currentTime; setPosition(media.currentTime); };
    const restore = () => {
      if (resume.current > 0 && resume.current < media.duration) media.currentTime = resume.current;
    };
    const loaded = () => { metadata(); position(); };
    const listeners = {
      loadedmetadata: metadata,
      durationchange: metadata,
      resize: metadata,
      loadeddata: loaded,
      timeupdate: position,
      seeking: () => { setFrame(undefined); setSeeking(true); },
      seeked: () => { position(); setSeeking(false); },
      error: () => { setUnavailable(true); setFrame(undefined); },
    };
    for (const [event, listener] of Object.entries(listeners)) media.addEventListener(event, listener);
    media.addEventListener('loadedmetadata', restore);
    metadata();
    if (media.readyState > 0) restore();
    setFrame(undefined);
    setSeeking(media.seeking);
    setUnavailable(Boolean(media.error));

    let request;
    const onFrame = (_now, metadata) => {
      setFrame(metadata.mediaTime);
      request = media.requestVideoFrameCallback(onFrame);
    };
    if (frameClock) request = media.requestVideoFrameCallback(onFrame);
    return () => {
      if (request !== undefined) media.cancelVideoFrameCallback(request);
      for (const [event, listener] of Object.entries(listeners)) media.removeEventListener(event, listener);
      media.removeEventListener('loadedmetadata', restore);
    };
  }, [source]);
  return { ref, clock, frame, position, seeking, unavailable };
}

export default function SceneReplay({ scene, data, approvals, view, media, onMedia }) {
  const observation = sameOriginMedia(data.observation_video);
  const demonstration = sameOriginMedia(data.demonstration_video);
  const anchor = sameOriginMedia(data.anchor_image);
  const isAnalytic = view === 'analysis';
  const stills = comparisonStages.map(stage => sameOriginMedia(data['stage_' + stage.id + '_image']));
  const choices = [
    observation && ['interactive', '관측 영상'],
    (anchor || stills.some(Boolean)) && ['still', '정지 이미지'],
    stills.every(Boolean) && ['compare', '세 단계 비교'],
    demonstration && demonstration !== observation && ['film', '연속 시연 영상'],
  ].filter(Boolean);
  const selectedMedia = choices.some(([id]) => id === media) ? media : choices[0]?.[0];
  const [query] = useState(() => new URLSearchParams(location.search));
  const [selectedLayer, setLayer] = useState(query.get('stage') ?? 'intelligence');
  const initialTime = Number(query.get('time'));
  const playback = useObservationClock(selectedMedia === 'interactive' ? observation : null,
    Number.isFinite(initialTime) ? Math.max(initialTime, 0) : 0);
  const [horizon, setHorizon] = useState(3);

  const duration = playback.clock.duration;
  const aligned = selectedMedia === 'interactive' && observation && playback.clock.frameClock && !playback.unavailable
    ? verifiedTimeline(data.timeline, data.observation_video, duration) : null;
  const active = aligned && !playback.seeking ? currentRecord(aligned, playback.frame) : undefined;
  const analysis = aligned ? active : data;
  const advice = advisoryRecord(analysis?.vlm_results);
  const spatial = spatialRecord(analysis?.tracks, analysis?.future_prediction, Boolean(active));
  const anchorProjection = (data.tracks?.snapshot ?? data.tracks)?.front_projection;
  const videoProjection = active?.front_projection;
  const canStep = selectedMedia === 'interactive' && observation && !playback.unavailable && Number.isFinite(duration) && duration > 0;
  const fps = scene.fps;
  const fixedTime = elapsedTime(scene.reference_seconds);
  const hasFixedAnalysis = anchor || spatial || advice || isRecord(data.observation_tkg) || isRecord(data.prediction_tkg);
  const allowedStages = selectedMedia === 'still' ? comparisonStages.filter((stage, index) =>
    Boolean(stills[index] || index === 0 && anchor)).map(stage => stage.id) : [
      'original', ...(data.timeline || spatial?.prediction ? ['prediction'] : []),
      ...(data.vlm_results || data.timeline && scene.actual_model_generated === true ? ['intelligence'] : []),
    ];
  const layer = allowedStages.includes(selectedLayer) ? selectedLayer : allowedStages.at(-1);
  const displayAdvisory = layer === 'intelligence' ? advice : undefined;
  const stillIndex = comparisonStages.findIndex(stage => stage.id === layer);
  const still = stills[stillIndex] ?? anchor;
  const stillPath = stills[stillIndex] ? data['stage_' + layer + '_image'] : data.anchor_image;

  function changeBookmark(values) {
    const url = new URL(location.href);
    for (const [key, value] of Object.entries(values)) url.searchParams.set(key, value);
    history.replaceState(null, '', url);
  }

  function seek(time) {
    const media = playback.ref.current;
    if (!media || !canStep || !Number.isFinite(time)) return;
    media.pause();
    media.currentTime = Math.max(0, Math.min(Math.max(0, duration - 1 / fps), time));
    changeBookmark({ time: media.currentTime.toFixed(2) });
  }

  function changeLayer(next) {
    setLayer(next);
    changeBookmark({ stage: next, time: (playback.ref.current?.currentTime ?? (Number(query.get('time')) || 0)).toFixed(2) });
  }

  return <div id="replay" className={'approved-replay' + (view === 'fullscreen' ? ' approved-presentation' : '')}>
    <section className="approved-replay-intro" aria-label="공개 재생">
      <div><span>{categories.get(scene.category) ?? '승인된 연구 기록'}</span><h2>{publicText(scene.label) ?? '공개 주행 장면'}</h2></div>
      {scene.actual_model_generated === false && <p>승인된 자료 기반 시각화 · 모의 대응 표현</p>}
    </section>
    {choices.length > 0 && <MediaChoices value={selectedMedia} options={choices} onChange={onMedia}/>}
    {['interactive','still'].includes(selectedMedia) && allowedStages.length > 1 &&
      <StageTabs layer={layer} onChange={changeLayer} controls="replay-stage"/>}
    <div id="replay-stage">
    {selectedMedia === 'interactive' && <>
      <VideoPanel key={observation} src={observation} path={data.observation_video} kind="video" mediaRef={playback.ref}
        unavailable={playback.unavailable} size={playback.clock} projection={layer === 'original' ? undefined : videoProjection}
        advisory={displayAdvisory}/>
      {canStep && <Transport fps={fps} time={playback.position} duration={duration} seek={seek}
        step={direction => seek((playback.ref.current?.currentTime ?? playback.position) + direction / fps)} />}
    </>}
    {selectedMedia === 'film' && <VideoPanel key={demonstration} src={demonstration}
      path={data.demonstration_video} kind="demonstration" />}
    {selectedMedia === 'still' && still && <AnchorPanel key={still} src={still} path={stillPath}
      projection={stills[stillIndex] || layer === 'original' ? undefined : anchorProjection} advisory={displayAdvisory}/>}
    {selectedMedia === 'compare' && <div className="experience-stage-triptych" aria-label="같은 기준 시각의 연구 장면">
      {comparisonStages.map(({ id, label }, index) => <figure key={id}>
        <img src={stills[index]} alt={label + ' · ' + scene.label}/><figcaption>{label}</figcaption>
      </figure>)}
    </div>}
    </div>

    {isAnalytic && (aligned ? <div className="approved-alignment">
      <strong>영상과 분석 기록 연동</strong>
      <span>{Number.isFinite(playback.frame) && !playback.seeking ? '영상 시각 ' + elapsedTime(playback.frame) : '영상 시각 확인 중'}</span>
    </div> : hasFixedAnalysis && <div className="approved-alignment">
      <strong>기준 시각{Number.isFinite(scene.reference_seconds) ? ' · ' + fixedTime : ''}</strong>
      <span>고정된 분석 장면입니다. 영상의 재생 위치와 함께 갱신되지 않습니다.</span>
    </div>)}

    {isAnalytic && (aligned && !active ? <ReplayPanel title="이 재생 위치의 분석">
      <p className="approved-empty">{playback.seeking || !Number.isFinite(playback.frame)
        ? '표시 중인 영상 시각을 확인하고 있습니다.' : '이 재생 위치에는 승인된 분석 기록이 없습니다.'}</p>
    </ReplayPanel> : (aligned || hasFixedAnalysis) && <>
      {spatial?.prediction && <label className="approved-horizon"><span>그래프의 미래 시점</span>
        <select value={horizon} onChange={event => setHorizon(Number(event.target.value))}>
          {[0, 1, 2, 3, 4, 5].map(seconds => <option key={seconds} value={seconds}>{seconds ? '+' + seconds + '초' : '현재'}</option>)}
        </select>
      </label>}
      <div className="approved-analysis">
        <Topview spatial={spatial} observationGraph={analysis?.observation_tkg} predictionGraph={analysis?.prediction_tkg}
          advisory={displayAdvisory} synchronized={Boolean(active)} horizon={horizon} />
        {displayAdvisory && <Decision advisory={displayAdvisory} />}
      </div>
    </>)}
    <ApprovedCredits scene={scene} approvals={approvals} />
  </div>;
}
