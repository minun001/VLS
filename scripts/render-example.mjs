import { createRequire } from 'node:module';
import { readFile, writeFile } from 'node:fs/promises';
import { resolve } from 'node:path';

const site=resolve(import.meta.dirname,'../site');
const require=createRequire(resolve(import.meta.dirname,'../studio-src/package.json'));
const { chromium }=require('playwright');
const script=await readFile(resolve(site,'assets/visualization.mjs'),'utf8');
const scene=JSON.parse(await readFile(resolve(site,'data/illustration.json'),'utf8'));
const browser=await chromium.launch({channel:'chrome',headless:true,args:['--autoplay-policy=no-user-gesture-required']});
try {
  const page=await browser.newPage({viewport:{width:1280,height:720}});
  await page.setContent('<canvas id="film" width="1280" height="720"></canvas><canvas id="front" width="1280" height="720"></canvas><canvas id="graph" width="950" height="600"></canvas><canvas id="pair" width="680" height="248"></canvas>');
  await page.addScriptTag({type:'module',content:script+'\nwindow.illustration={drawGraph,drawRoad,drawInteraction,frameAt};'});
  await page.waitForFunction(()=>Boolean(window.illustration));
  const output=await page.evaluate(async scene=>{
    const {drawRoad,drawGraph,drawInteraction,frameAt}=window.illustration;
    const film=document.getElementById('film');
    const front=document.getElementById('front');
    const graph=document.getElementById('graph');
    const pair=document.getElementById('pair');
    const ctx=film.getContext('2d');
    const put=(text,x,y,size,color='#eaf0f4')=>{
      ctx.fillStyle=color;
      ctx.font='600 '+size+'px "Segoe UI", sans-serif';
      ctx.fillText(text,x,y);
    };
    function prepare(frame,layer){
      drawRoad(front,frame,{layer});
      drawGraph(graph,frame,{layer});
      drawInteraction(pair,frame);
    }
    function featured(frame){
      prepare(frame,'intelligence');
      ctx.drawImage(front,0,0);
      ctx.fillStyle='#101722';ctx.fillRect(941,303,312,245);
      ctx.drawImage(graph,943,305,308,241);
      ctx.strokeStyle='#4e5964';ctx.strokeRect(941,303,312,245);
      put(frame.event.mode==='ABSTAIN'?'ILLUSTRATION  /  ADVISORY WITHHELD':'ILLUSTRATION  /  CONDITIONAL ADVISORY',34,671,16);
    }
    function stage(frame,type,layer){
      prepare(frame,layer);
      ctx.fillStyle='#131b23';ctx.fillRect(0,0,1280,720);
      if(type==='perceive'||type==='decide'){
        ctx.drawImage(front,0,0);
        if(type==='decide') put('CONDITIONAL ADVISORY',34,656,21,'#f1cb79');
      } else {
        const top=type==='explain'?44:66;
        ctx.drawImage(front,24,top,824,488);
        ctx.drawImage(graph,862,top,392,488);
        if(type==='explain'){
          ctx.drawImage(pair,24,546,650,146);
          put('CONDITIONAL ADVISORY',711,592,19,'#f1cb79');
          put('LANE REFERENCE AND OBSERVED CONTEXT',711,625,15);
        }else if(type==='understand') {
          put('OBSERVATION  +  FUTURE INTERACTION',34,625,22);
          put('FOCAL VEHICLE  '+frame.event.target,34,665,16,'#f1cb79');
        }else{
          put(type==='represent'?'OBSERVED ROAD AND VEHICLE RELATIONS':'TRAJECTORIES AND PREDICTED INTERACTIONS',34,638,20);
          put('ILLUSTRATIVE SCENARIO',34,676,13,'#aabbc9');
        }
      }
    }
    const frame=frameAt(scene,Math.round(4.5*scene.fps));
    const stills={};
    featured(frame);
    stills['road-example.webp']=film.toDataURL('image/webp',.94);
    stills['graph-example.webp']=graph.toDataURL('image/webp',.94);
    for (const [type,layer] of [['perceive','perception'],['represent','spatial'],['predict','prediction'],
      ['understand','prediction'],['decide','intelligence'],['explain','intelligence']]){
      stage(frame,type,layer);
      stills['flow-'+type+'.webp']=film.toDataURL('image/webp',.94);
    }
    const mimeType=['video/webm;codecs=vp9','video/webm;codecs=vp8'].find(type=>MediaRecorder.isTypeSupported(type));
    if(!mimeType) throw new Error('WebM recording is unavailable');
    const stream=film.captureStream(24);
    const recorder=new MediaRecorder(stream,{mimeType,videoBitsPerSecond:3400000});
    const chunks=[];
    recorder.ondataavailable=event=>{if(event.data.size) chunks.push(event.data);};
    const stopped=new Promise((resolve,reject)=>{recorder.onstop=resolve;recorder.onerror=reject;});
    featured(frameAt(scene,0));
    recorder.start();
    const origin=performance.now();
    await new Promise(resolve=>{
      function tick(now){
        const elapsed=Math.max(0,(now-origin)/1000);
        if(elapsed>=scene.duration){resolve();return;}
        featured(frameAt(scene,Math.floor(elapsed*scene.fps)));
        requestAnimationFrame(tick);
      }
      requestAnimationFrame(tick);
    });
    recorder.stop();
    await stopped;
    stream.getTracks().forEach(track=>track.stop());
    const movie=await new Promise((resolve,reject)=>{
      const reader=new FileReader();
      reader.onload=()=>resolve(reader.result);
      reader.onerror=reject;
      reader.readAsDataURL(new Blob(chunks,{type:mimeType}));
    });
    return {...stills,'road-example.webm':movie};
  },scene);
  for(const [name,value] of Object.entries(output)){
    const content=Buffer.from(value.split(',')[1],'base64');
    if(content.length<1024) throw new Error('렌더 데이터가 비어 있습니다. '+name);
    await writeFile(resolve(site,'assets',name),content);
    console.log(name,content.length);
  }
} finally {
  await browser.close();
}
