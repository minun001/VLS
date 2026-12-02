const cyan = '#75cada';
const purple = '#bca2e5';
const amber = '#f1cb79';
const W = 1280;
const H = 540;
const paintText = (ctx,text,x,y,color,size=14) => {
  ctx.fillStyle=color;
  ctx.font='600 '+size+'px "Segoe UI", sans-serif';
  ctx.fillText(text,x,y);
};

function position(actor,time) {
  const points=actor.history;
  const next=points.findIndex(point=>point.t>=time);
  if (next===0) return points[0];
  const end=next<0?points.at(-1):points[next];
  const start=next<0?points.at(-2):points[next-1];
  const weight=(time-start.t)/(end.t-start.t);
  return {x:start.x+(end.x-start.x)*weight,z:start.z+(end.z-start.z)*weight};
}

export function frameAt(scene,index) {
  const time=index/scene.fps;
  const event=scene.events.findLast(item=>item.t<=time);
  const actors=scene.actors.map(actor=>({
    id:actor.id,name:actor.name,...position(actor,time),
    path:Array.from({length:6},(_,seconds)=>position(actor,time+seconds)),
  }));
  const pair=scene.actors.slice(0,2);
  function distance(offset) {
    const [a,b]=pair.map(actor=>position(actor,time+offset));
    return {offset,value:Math.hypot(a.x-b.x,a.z-b.z)};
  }
  const interaction={
    pair:pair.map(actor=>actor.id),
    observation:[-2,-1.5,-1,-.5,0].filter(offset=>time+offset>=0).map(distance),
    forecast:[0,1,2,3,4,5].map(distance),
  };
  return {time,index,event,actors,interaction};
}

function line(ctx,points,color,width=1,dash=[]) {
  if (points.length<2) return;
  ctx.beginPath();
  ctx.moveTo(...points[0]);
  for (const point of points.slice(1)) ctx.lineTo(...point);
  ctx.strokeStyle=color;
  ctx.lineWidth=width;
  ctx.setLineDash(dash);
  ctx.stroke();
  ctx.setLineDash([]);
}

function polygon(ctx,points,fill) {
  ctx.beginPath();
  ctx.moveTo(...points[0]);
  for (const point of points.slice(1)) ctx.lineTo(...point);
  ctx.closePath();
  ctx.fillStyle=fill;
  ctx.fill();
}

function projection(x,z) {
  const scale=110/(z+11);
  const turn=Math.pow(Math.min(110,z)/110,1.40)*180;
  return [W*.51+x*17*scale+turn,H*.32+scale*41];
}

function samplePoints(near,far,count=42) {
  return Array.from({length:count},(_,index)=>near+(far-near)*index/(count-1));
}

function roadEdge(x,near=0,far=123) {
  return samplePoints(near,far).map(z=>projection(x,z));
}

function horizon(ctx) {
  const sky=ctx.createLinearGradient(0,0,0,H*.50);
  sky.addColorStop(0,'#111923');
  sky.addColorStop(.68,'#5b6b78');
  sky.addColorStop(1,'#23303a');
  ctx.fillStyle=sky;
  ctx.fillRect(0,0,W,H);
  polygon(ctx,[[0,212],[110,185],[218,194],[318,170],[426,198],[610,187],[754,163],
    [853,174],[982,191],[1080,172],[W,197],[W,H],[0,H]],'#25313b');
  polygon(ctx,[[0,224],[175,209],[344,208],[522,203],[752,190],[969,207],[W,200],[W,H],[0,H]],'#161e26');
}

function drawLaneReference(ctx,conditional) {
  const path=samplePoints(0,40);
  const width=i=>.88*Math.cos(i*Math.PI/2);
  const left=path.map((z,i)=>projection(-width(i/(path.length-1)),z));
  const right=path.map((z,i)=>projection(width(i/(path.length-1)),z));
  const tint=ctx.createLinearGradient(0,227,0,H);
  tint.addColorStop(0,conditional?'#f1cb7900':'#cad1d600');
  tint.addColorStop(1,conditional?'#f1cb7960':'#b5c3cf28');
  polygon(ctx,[...left,...right.reverse()],tint);
  if(!conditional) return;
  for (const z of [3.5,7,11.6,17.3,24.5]) {
    const [x,y]=projection(0,z);
    const wing=110/(z+2);
    line(ctx,[[x-wing,y+wing*.24],[x,y-wing*.19],[x+wing,y+wing*.24]],
      '#f3d28cdc',Math.max(1.3,3.3-z*.07));
  }
}

function smoothPath(points) {
  const samples=[];
  for(let i=0;i<points.length-1;i++) {
    const a=points[Math.max(0,i-1)], b=points[i], c=points[i+1], d=points[Math.min(points.length-1,i+2)];
    for(let step=0;step<8;step++) {
      const t=step/8,t2=t*t,t3=t2*t;
      const value=key=>.5*((2*b[key])+(-a[key]+c[key])*t+(2*a[key]-5*b[key]+4*c[key]-d[key])*t2+
        (-a[key]+3*b[key]-3*c[key]+d[key])*t3);
      samples.push({x:value('x'),z:value('z')});
    }
  }
  return [...samples,points.at(-1)];
}

function futureTraffic(ctx,actor,focused) {
  const points=smoothPath(actor.path);
  const thickness=i=>(focused ? .48 : .28)*Math.pow(1-i/(points.length-1),.65);
  const a=points.map((point,i)=>projection(point.x-thickness(i),point.z));
  const b=points.map((point,i)=>projection(point.x+thickness(i),point.z));
  polygon(ctx,[...a,...b.reverse()],focused?'#bca2e587':'#bca2e54d');
  const end=points.at(-1);
  const start=points.at(-4);
  const [x,y]=projection(end.x,end.z);
  const [sx,sy]=projection(start.x,start.z);
  if(Math.hypot(x-sx,y-sy)>1) {
    const angle=Math.atan2(y-sy,x-sx), size=focused?8:5;
    line(ctx,[[x-size*Math.cos(angle-.55),y-size*Math.sin(angle-.55)],[x,y],
      [x-size*Math.cos(angle+.55),y-size*Math.sin(angle+.55)]],purple,1.6);
  }
}

function paintVehicle(ctx,actor,layer,focused) {
  const [x,y]=projection(actor.x,actor.z);
  const w=1450/(actor.z+9), h=w*.52;
  ctx.fillStyle='#090d13';
  ctx.beginPath(); ctx.ellipse(x,y+3,w*.65,h*.25,0,0,Math.PI*2); ctx.fill();
  polygon(ctx,[[x-w*.53,y],[x-w*.54,y-h*.66],[x-w*.36,y-h],[x+w*.36,y-h],[x+w*.55,y-h*.64],[x+w*.55,y]],'#243440');
  polygon(ctx,[[x-w*.32,y-h*.9],[x+w*.34,y-h*.9],[x+w*.41,y-h*.61],[x-w*.39,y-h*.61]],'#708391');
  ctx.fillStyle='#cf706b';
  ctx.fillRect(x-w*.50,y-h*.47,w*.20,2.5);
  ctx.fillRect(x+w*.28,y-h*.47,w*.20,2.5);
  if(layer==='original') return;
  const color=focused?amber:cyan;
  ctx.strokeStyle=color;
  ctx.lineWidth=focused?2:1;
  ctx.strokeRect(x-w*.66,y-h-7,w*1.32,h+11);
  paintText(ctx,actor.id,x+4,y-h-12,color,focused?17:14);
}

export function drawRoad(canvas,record,{layer='intelligence'}={}) {
  const ctx=canvas.getContext('2d');
  ctx.save();
  ctx.scale(canvas.width/W,canvas.height/H);
  horizon(ctx);
  const left=roadEdge(-5.35),right=roadEdge(5.35);
  const asphalt=ctx.createLinearGradient(0,180,0,H);
  asphalt.addColorStop(0,'#303941');asphalt.addColorStop(1,'#171e25');
  polygon(ctx,[...left,...right.toReversed()],asphalt);
  line(ctx,left,'#a7adb795',1.4);
  line(ctx,right,'#a7adb795',1.4);
  if(layer==='perception') polygon(ctx,[...left,...right.toReversed()],'#75cada10');
  for (const boundary of [-1.72,1.72]) {
    const offset=record.time*4%7;
    for (let z=-offset;z<106;z+=7) {
      if(z+3<0) continue;
      line(ctx,[projection(boundary,Math.max(0,z)),projection(boundary,z+3)],
        '#d6dee5ad',Math.max(1,3.4-z*.041));
    }
  }
  if(layer==='prediction'||layer==='intelligence') {
    const isAdvisory=layer==='intelligence'&&record.event.mode==='CONDITIONAL';
    drawLaneReference(ctx,isAdvisory);
    for(const actor of record.actors) futureTraffic(ctx,actor,actor.id===record.event.target);
  }
  for(const actor of [...record.actors].sort((a,b)=>b.z-a.z)){
    paintVehicle(ctx,actor,layer,layer==='intelligence'&&actor.id===record.event.target);
  }
  const shade=ctx.createLinearGradient(0,H*.65,0,H);
  shade.addColorStop(0,'#10131900');
  shade.addColorStop(1,'#0b0e13c9');
  ctx.fillStyle=shade;ctx.fillRect(0,H*.65,W,H*.35);
  paintText(ctx,'VLS  /  FRONT VIEW',34,47,'#f1f5f8',18);
  paintText(ctx,'ILLUSTRATIVE SCENARIO',W-252,H-24,'#d4dce4',13);
  ctx.restore();
}

export function drawGraph(canvas,record,{layer='intelligence'}={}) {
  const ctx=canvas.getContext('2d');
  const w=canvas.width,h=canvas.height;
  const future=layer==='prediction'||layer==='intelligence';
  const point=({x,z})=>[w*.5+x*w*.078,h*.84-z*h*.00965];
  ctx.fillStyle='#151b23';ctx.fillRect(0,0,w,h);
  for(let z=0;z<=70;z+=10) line(ctx,[point({x:-5,z}),point({x:5,z})],'#2d3944');
  for(const x of [-5,-1.75,1.75,5]) line(ctx,[point({x,z:0}),point({x,z:70})],
    '#5b6a79',1,Math.abs(x)===5?[]:[4,6]);
  const ego=point({x:0,z:0});
  const [a,b]=record.actors;
  line(ctx,[point(a),point(b)],'#75cada7a',1.4,[3,4]);
  for(const actor of record.actors){
    const current=point(actor);
    const focused=actor.id===record.event.target&&layer==='intelligence';
    if(layer!=='original') line(ctx,[ego,current],'#75cada79',focused?2:1);
    if(future) {
      line(ctx,smoothPath(actor.path).map(point),purple,focused?3:1.8,[5,4]);
      for(const horizon of [1,3,5]) {
        ctx.beginPath();
        ctx.arc(...point(actor.path[horizon]),focused?4:2.6,0,Math.PI*2);
        ctx.fillStyle=purple;ctx.fill();
      }
    }
    ctx.beginPath();ctx.roundRect(current[0]-8,current[1]-11,16,22,3);
    ctx.fillStyle=cyan;ctx.fill();
    if(focused) {ctx.strokeStyle=amber;ctx.lineWidth=2.5;ctx.stroke();}
    paintText(ctx,actor.id,current[0]+14,current[1]+5,focused?amber:cyan,16);
  }
  ctx.beginPath();ctx.roundRect(ego[0]-8,ego[1]-11,16,22,3);
  ctx.fillStyle='#f3f7fa';ctx.fill();
  paintText(ctx,'EGO',ego[0]+16,ego[1]+5,'#f3f7fa',14);
  paintText(ctx,'VLS  /  TEMPORAL GRAPH',24,34,'#f1f5f8',17);
  paintText(ctx,'ILLUSTRATIVE SCENARIO',24,h-17,'#b2beca',12);
}

export function drawInteraction(canvas,record) {
  const ctx=canvas.getContext('2d');
  const w=canvas.width,h=canvas.height;
  const {observation,forecast}=record.interaction;
  const values=[...observation,...forecast].map(point=>point.value);
  const top=Math.max(6,Math.ceil(Math.max(...values)/3)*3);
  const x=t=>65+(t+2)*(w-92)/7;
  const y=v=>42+(1-v/top)*(h-90);
  ctx.fillStyle='#181f28';ctx.fillRect(0,0,w,h);
  for(let i=0;i<=3;i++) {
    const v=top*i/3;
    line(ctx,[[x(-2),y(v)],[x(5),y(v)]],'#3c4853');
    paintText(ctx,String(v),23,y(v)+4,'#c6cfda',13);
  }
  line(ctx,[[x(0),y(0)],[x(0),y(top)]],'#8a96a2',1.2,[4,4]);
  const coord=p=>[x(p.offset),y(p.value)];
  for(const [series,color,dash] of [[observation,cyan,[]],[forecast,purple,[6,4]]]){
    line(ctx,series.map(coord),color,2.6,dash);
    for(const p of series) {
      ctx.beginPath();ctx.arc(...coord(p),3.4,0,Math.PI*2);
      ctx.fillStyle=color;ctx.fill();
    }
  }
  for(const i of [-2,0,1,3,5]) paintText(ctx,(i>0?'+':'')+i+' s',x(i)-10,h-17,'#c6cfda',13);
  paintText(ctx,record.interaction.pair.join(' – ')+'  /  RELATIVE GAP',24,24,'#f2f5f8',15);
}
