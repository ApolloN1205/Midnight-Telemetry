async function initialise(){

'use strict';
const el=id=>document.getElementById(id),canvas=el('map'),ctx=canvas.getContext('2d'),rad=Math.PI/180;

const [dataset, archive, geography] = await Promise.all(['events','archive','geography'].map(async name => {
  const response = await fetch('./data/' + name + '.json', {cache:'no-cache'});
  if (!response.ok) throw new Error('Could not load ' + name);
  return response.json();
}));
const cities = dataset.locations;
const records = [...dataset.events, ...archive];
const events = records.map(row => [row.category, row.origin, row.destination, Date.parse(row.time)/1000, row.description]);
const snapshot = Date.parse(dataset.asOf);
const demoMode = dataset.mode === 'demo';
const categories = {'Malware':'#bd93ff','Intrusion':'#58adff','Disruption':'#828cff','Data exposure':'#ab67ff'};
const colour = i => records[i].severity === 'major' ? '#ff465e' : categories[records[i].category];
for (const category of Object.keys(categories)) el('filter').add(new Option(category,category));
function vector(x,y){const c=Math.cos(y*rad);return [c*Math.sin(x*rad),Math.sin(y*rad),c*Math.cos(x*rad)]}
const land=geography.dots.map(([lon,lat])=>vector(lon,lat));
let yaw=-15*rad,tilt=23*rad,spin=true,drag=null,pin=null,start=Date.now(),hits=[],previous='',last=0;
const on=id=>el(id).getAttribute('aria-pressed')==='true';
const ukClock=new Intl.DateTimeFormat('en-GB',{timeZone:'Europe/London',hour:'2-digit',minute:'2-digit',second:'2-digit',hourCycle:'h23',timeZoneName:'short'});
const ukTime=t=>ukClock.format(t);
const flightDuration=400;
let zoom=1,camera=null,replay=null;
const fingers=new Map();
const limitZoom=n=>Math.max(.85,Math.min(3.2,n));
function viewMode(){
  dismissCountry();
  const active=document.body.classList.toggle('solo');
  el('viewMode').textContent=active?'Exit globe view':'Globe only';
  el('viewMode').setAttribute('aria-pressed',active);
  if(active){clear();spin=true;syncSpin()}
}
el('viewMode').onclick=viewMode;
document.addEventListener('keydown',e=>{if(e.key==='Escape'&&document.body.classList.contains('solo'))viewMode()});
function changeZoom(factor){camera=null;zoom=limitZoom(zoom*factor)}
el('zoomIn').onclick=()=>changeZoom(1.25);el('zoomOut').onclick=()=>changeZoom(.8);
canvas.onwheel=e=>{e.preventDefault();changeZoom(Math.exp(-Math.sign(e.deltaY)*.1))};
function aim(a,b){
  const dest=vector(...cities[b]),orig=cities[a]?vector(...cities[a]):dest,mid=dest.map((v,i)=>v+orig[i]);
  const bearing=Math.atan2(mid[0],mid[2]),latitude=Math.atan2(mid[1],Math.hypot(mid[0],mid[2]));
  const delta=Math.atan2(Math.sin(bearing-yaw),Math.cos(bearing-yaw));
  camera={start:performance.now(),yaw,tilt,zoom,delta,latitude};
}

let windowKey='8H', historic=false, cityMode=false;
const cityPlaces = new Map(geography.capitals.map(([name,lon,lat])=>[name,[lon,lat]]));
for(const row of dataset.events)for(const name of [row.origin,row.destination]){
  if(cities[name]) cityPlaces.set(name,cities[name]);
}
for(const name of [...cityPlaces.keys()].sort())el('city').add(new Option(name,name));
el('city').value=cityPlaces.has('London')?'London':el('city').options[0].value;
function distanceFromCity(row){
  const centre=cityPlaces.get(el('city').value);
  const distances=[row.origin,row.destination].filter(name=>cities[name]).map(name=>d3.geoDistance(centre,cities[name])*6371);
  return Math.min(...distances);
}
function openCity(name){
  el('city').value=name;switchFeed(false,true);showPanel(true);
  const [lon,lat]=cityPlaces.get(name);yaw=lon*rad;tilt=lat*rad;spin=false;syncSpin();dismissCountry();
}
el('cityTab').onclick=()=>openCity(el('city').value);
el('city').onchange=()=>openCity(el('city').value);

const historyChoices={'8H':'8 hours','24H':'24 hours','7D':'7 days','1M':'1 month','6M':'6 months','1Y':'1 year'};
const windows=document.querySelector('.windows');
for(const [key,label] of Object.entries(historyChoices)){
  const button=document.createElement('button');
  button.textContent=key;button.title=label;button.setAttribute('aria-label',label);
  button.setAttribute('aria-pressed',key===windowKey);
  button.onclick=()=>{windowKey=key;for(const other of windows.children) other.setAttribute('aria-pressed',other===button);clear()};
  windows.append(button);
}
function cutoff(now){
  const hours={'8H':8,'24H':24,'7D':168}[windowKey];
  if(hours)return now-hours*3600000;
  const d=new Date(now),day=d.getUTCDate();
  d.setUTCDate(1);d.setUTCMonth(d.getUTCMonth()-({'1M':1,'6M':6,'1Y':12}[windowKey]));
  const last=new Date(Date.UTC(d.getUTCFullYear(),d.getUTCMonth()+1,0)).getUTCDate();
  d.setUTCDate(Math.min(day,last));return +d;
}
const replayLength = Math.max(0, ...dataset.events.map(row => Date.parse(row.time) - snapshot));
function timeline(now){return snapshot+(demoMode?Math.min(replayLength,now-start):0)}
function groupsAt(now){
  const clock=timeline(now), lower=cutoff(clock),groups=[];
  records.forEach((row,i)=>{
    const archived=i>=dataset.events.length;
    if((countryMode?archived:historic !== (archived||row.severity==='major')))return;
    if(!archived && events[i][3]*1000>clock)return;
    if(cityMode && distanceFromCity(row)>100)return;
    const time=events[i][3]*1000;
    if(!historic && (time<lower || time>clock))return;
    if(el('filter').value!=='All events' && row.category!==el('filter').value)return;
    groups.push([i]);
  });
  if(countryMode){
    rankCountries(groups);
    const selected=el('countryPicker').value;
    return groups.filter(([i])=>destinations[i]&&(!selected||destinations[i]===selected));
  }
  return groups;
}
let countryMode=false;
const destinations=records.map(row=>{
  const point=cities[row.destination];
  return point?geography.countries.find(country=>d3.geoContains(country.geometry,point))?.name:null;
});
const countryNames=geography.countries.map(country=>country.name).sort((a,b)=>a.localeCompare(b,'en'));
let rankingKey=null;
function rankCountries(groups){
  const sort=el('countrySort').value,key=sort+'|'+groups.map(([i])=>i).join(',');
  if(key===rankingKey)return;
  rankingKey=key;
  const counts=new Map(countryNames.map(name=>[name,0]));
  for(const [i] of groups){const name=destinations[i];if(name)counts.set(name,counts.get(name)+1)}
  const ranked=countryNames.slice().sort((a,b)=>counts.get(b)-counts.get(a));
  const picker=el('countryPicker'),selected=picker.value;
  picker.replaceChildren(new Option('All target countries',''));
  function add(label,names){
    if(!names.length)return;
    const group=document.createElement('optgroup');group.label=label;
    for(const name of names)group.append(new Option(name+' · '+counts.get(name),name));
    picker.append(group);
  }
  if(sort==='top'){
    const top=ranked.filter(name=>counts.get(name)>0).slice(0,10);
    add('Most targeted',top);add('Remaining countries · A–Z',countryNames.filter(name=>!top.includes(name)));
  }else add(sort==='alpha'?'A–Z':'Most targeted',sort==='alpha'?countryNames:ranked);
  picker.value=selected;
}
el('countryPicker').onchange=clear;
el('countriesTab').onclick=()=>switchFeed(false,false,true);
function switchFeed(isArchive,byCity=false,byCountry=false){
  countryMode=byCountry;el('countryBox').hidden=!byCountry;el('countriesTab').setAttribute('aria-pressed',byCountry);
  cityMode=byCity;el('cityBox').hidden=!byCity;el('cityTab').setAttribute('aria-pressed',byCity);
  el('heading').textContent=isArchive?'Incident case files':byCity?'Nearby reports':byCountry?'Target reports':'Incoming reports';
  historic=isArchive;clear();windows.hidden=isArchive;windows.style.display=isArchive?'none':'';
  el('feed').setAttribute('aria-pressed',!historic&&!cityMode&&!countryMode);el('archive').setAttribute('aria-pressed',historic);
  el('archiveIntro').hidden=!historic;el('restart').hidden=historic||!demoMode;
  el('filter').selectedIndex=0;
}
el('feed').onclick=()=>switchFeed(false);el('archive').onclick=()=>switchFeed(true);
function showPanel(open){el('sheet').parentElement.classList.toggle('folded',!open);el('sheet').setAttribute('aria-expanded',open);el('sheet').textContent=open?'Hide reports ▾':'Show reports ▴'}
el('sheet').onclick=()=>showPanel(el('sheet').getAttribute('aria-expanded')!=='true');
function syncSpin(){el('spin').textContent=spin&&pin===null?'Pause spin':'Resume spin'}
function clear(){camera=null;replay=null;pin=null;el('detail').hidden=true;previous='reset';syncSpin()}
function card(title,description,meta){const box=el('detail');syncSpin();box.hidden=false;box.innerHTML='<div class="line"><strong></strong><button aria-label="Close">×</button></div><p></p><small></small>';box.querySelector('strong').textContent=title;box.querySelector('p').textContent=description;box.querySelector('small').textContent=meta;box.querySelector('button').onclick=clear}

function locationText(row){
  if(cities[row.origin] && cities[row.destination])return row.origin+' → '+row.destination;
  if(cities[row.destination])return historic?row.destination:'Origin unknown → '+row.destination;
  if(cities[row.origin])return row.origin+' → Destination unknown';
  return 'Location unknown';
}
function select(i,focus=true){
  clear();pin=i;replay={id:i,start:Date.now()+650};const row=records[i],a=row.origin,b=row.destination;
  if(focus&&(cities[b]||cities[a]))aim(cities[b]?a:null,cities[b]?b:a);
  const date=i>=dataset.events.length?row.time:new Intl.DateTimeFormat('en-GB',{dateStyle:'medium',timeStyle:'short',timeZone:'Europe/London'}).format(new Date(row.time))+' UK';
  card(row.title,row.description,[row.category,row.severity,date,locationText(row)].join(' · '));
  const info=el('detail');
  if(row.url && /^https:\/\//.test(row.url)){
    const link=document.createElement('a');link.href=row.url;link.textContent=row.publisher||'Source';link.target='_blank';link.rel='noopener noreferrer';info.append(link);
  } else if(demoMode){const label=document.createElement('small');label.textContent='Source: fictional demo';info.append(label)}
  if(cities[a]&&cities[b]){
    const btn=document.createElement('button');btn.textContent='Replay route';btn.onclick=()=>{aim(a,b);replay={id:i,start:Date.now()+650}};info.append(btn);
  }
  showPanel(true);
}
el('filter').onchange=clear;el('spin').onclick=()=>{if(pin!==null){clear();spin=true}else spin=!spin;syncSpin()};
el('ships').onclick=()=>el('ships').setAttribute('aria-pressed',!on('ships'));
el('restart').onclick=()=>{start=Date.now();zoom=1;el('filter').selectedIndex=0;yaw=-15*rad;tilt=23*rad;clear()};
function distance(){const [a,b]=fingers.values();return Math.hypot(a.x-b.x,a.y-b.y)}
canvas.onpointerdown=e=>{
  inspectCountry(e);camera=null;canvas.setPointerCapture(e.pointerId);fingers.set(e.pointerId,{x:e.clientX,y:e.clientY});
  if(fingers.size===1)drag={x:e.clientX,y:e.clientY,yaw,tilt,moved:false};
  if(fingers.size===2)drag={moved:true,gap:Math.max(1,distance()),zoom};
};
canvas.onpointermove=e=>{
  if(!fingers.has(e.pointerId)||!drag){if(e.pointerType==='mouse')inspectCountry(e);return}
  dismissCountry();
  fingers.set(e.pointerId,{x:e.clientX,y:e.clientY});
  if(fingers.size>=2){zoom=limitZoom(drag.zoom*distance()/drag.gap);return}
  const dx=e.clientX-drag.x,dy=e.clientY-drag.y;
  if(Math.hypot(dx,dy)>4)drag.moved=true;
  if(drag.moved){yaw=drag.yaw-dx*.006/zoom;tilt=Math.max(-1.45,Math.min(1.45,drag.tilt+dy*.006/zoom))}
};
function finishPointer(e){
  if(!fingers.has(e.pointerId))return;
  if(e.type==='pointerup' && drag && !drag.moved){
    if(e.pointerType!=='touch')inspectCountry(e);
    if(!document.body.classList.contains('solo')){
      const box=canvas.getBoundingClientRect(),x=e.clientX-box.left,y=e.clientY-box.top;
      const nearest=points=>points.map(p=>({...p,d:Math.hypot(p.x-x,p.y-y)})).sort((a,b)=>a.d-b.d)[0];
      const city=nearest(cityHits),report=nearest(hits);
      if(city?.d<8)openCity(city.name);
      else if(report?.d<13)select(report.i);
    }
  }
  if(e.pointerType==='touch')dismissCountry();
  fingers.delete(e.pointerId);
  if(fingers.size===1){const p=[...fingers.values()][0];drag={...p,yaw,tilt,moved:true}}
  else if(!fingers.size)drag=null;
}
canvas.onpointerup=canvas.onpointercancel=finishPointer;


let activeCountry=null, cityHits=[];
const relief = 1.014;
const projection=d3.geoOrthographic().precision(.55);
const landGeometry={type:'GeometryCollection',geometries:geography.countries.map(country=>country.geometry)};
const geoPath=d3.geoPath(projection,ctx);
function inspectCountry(e){
  activeCountry=null;
  const box=canvas.getBoundingClientRect(), point=[e.clientX-box.left,e.clientY-box.top];
  const [cx,cy]=projection.translate();
  if(on('borders')&&Math.hypot(point[0]-cx,point[1]-cy)<=projection.scale()){
    const coordinates=projection.invert(point);
    activeCountry=geography.countries.find(country=>d3.geoContains(country.geometry,coordinates));
  }
  el('country').textContent=activeCountry?[activeCountry.name,activeCountry.capital?.[0]].filter(Boolean).join(' · '):'';
}
function dismissCountry(){activeCountry=null;cityHits=[];el('country').textContent=''}
canvas.onpointerleave=dismissCountry;
el('borders').onclick=()=>{el('borders').setAttribute('aria-pressed',!on('borders'));dismissCountry()};
for(const [label,tone] of Object.entries({...categories,'Major severity':'#ff465e'})){
  const item=document.createElement('span');item.textContent=label;
  item.style.setProperty('--tone',tone);el('legend').append(item);
}
function drawCapital(project){
  cityHits=[];
  if(!activeCountry?.capital)return;
  const [name,lon,lat]=activeCountry.capital;
  const p=project(vector(lon,lat),relief);
  if(p.z<=0)return;
  if(cityPlaces.has(name))cityHits.push({...p,name});
  ctx.save();
  ctx.fillStyle='#e9dcff';ctx.strokeStyle='#19172f';ctx.lineWidth=2;
  ctx.beginPath();ctx.arc(p.x,p.y,3,0,Math.PI*2);ctx.fill();ctx.stroke();
  ctx.font='600 12px system-ui';ctx.lineJoin='round';ctx.lineWidth=3;
  const x=Math.min(canvas.clientWidth-ctx.measureText(name).width-4,p.x+7);
  const y=Math.max(15,p.y-5);
  ctx.strokeText(name,x,y);ctx.fillText(name,x,y);ctx.restore();
}
function face(points) {
  ctx.moveTo(points[0].x,points[0].y);
  for(let i=1;i<points.length;i++)ctx.lineTo(points[i].x,points[i].y);
  ctx.closePath();
}
function ship(lon,lat,heading,project,radius){
  const up=vector(lon,lat),east=vector(lon+90,0),north=vector(lon,lat+90);
  if(project(up).z<.035)return;
  const scale=Math.max(.012,3/radius), c=Math.cos(heading),s=Math.sin(heading);
  const vertex=([x,y,h])=>project(up.map((v,i)=>v*(1+h*scale)+scale*((x*c-y*s)*east[i]+(x*s+y*c)*north[i])));
  const faces=[];
  function prism(base,top,side,deck){
    const add=(points,color)=>{
      const pts=points.map(vertex);
      faces.push({pts,color,depth:pts.reduce((n,p)=>n+p.z,0)/pts.length});
    };
    for(let i=0;i<base.length;i++){
      const j=(i+1)%base.length;
      add([base[i],base[j],top[j],top[i]],side[i%side.length]);
    }
    add(top,deck);
  }
  const hull=[[-2.4,-.75],[1.35,-.83],[2.9,0],[1.35,.83],[-2.4,.75]];
  prism(hull.map(([x,y])=>[x*.9,y*.7,.04]),hull.map(([x,y])=>[x,y,.64]),['#565982','#9192b2','#747c9e','#444b6e'],'#bcc6dc');
  function block(x,y,w,d,base,h,side,top){
    const rect=[[x,y],[x+w,y],[x+w,y+d],[x,y+d]];
    prism(rect.map(p=>[...p,base]),rect.map(p=>[...p,h]),side,top);
  }
  block(-1.9,-.52,.83,1.04,.64,1.53,['#8e98b2','#616c8c'],'#e3e8f5');
  for(const x of [-.73,.22])block(x,-.55,.78,1.1,.64,1.04,['#665e91','#5a5776'],'#9384b8');
  faces.sort((a,b)=>a.depth-b.depth);
  for(const f of faces){ctx.beginPath();face(f.pts);ctx.fillStyle=f.color;ctx.fill()}
}
function frame(t){
requestAnimationFrame(frame);if(t-last<32)return;const dt=Math.min(100,t-last);last=t;if(spin&&!drag&&!activeCountry&&pin===null)yaw+=dt*.000032;
if(camera){
  const phase=Math.min(1,Math.max(0,(t-camera.start)/650)),ease=phase*phase*(3-2*phase);
  yaw=camera.yaw+camera.delta*ease;tilt=camera.tilt+(camera.latitude-camera.tilt)*ease;zoom=camera.zoom+(1-camera.zoom)*ease;
  if(phase===1)camera=null;
}
const w=canvas.clientWidth,h=canvas.clientHeight,scale=Math.min(2,devicePixelRatio||1),r=zoom*Math.min(w*.415,h*.35),cx=w/2,cy=h*.515;
if(canvas.width!==Math.round(w*scale)||canvas.height!==Math.round(h*scale)){canvas.width=Math.round(w*scale);canvas.height=Math.round(h*scale)}
ctx.setTransform(scale,0,0,scale,0,0);ctx.clearRect(0,0,w,h);const sy=Math.sin(yaw),co=Math.cos(yaw),st=Math.sin(tilt),ct=Math.cos(tilt);
function project([a,b,c],k=1){const z=a*sy+c*co;return {x:cx+(a*co-c*sy)*r*k,y:cy-(b*ct-z*st)*r*k,z:b*st+z*ct}}
function path(points,color,width){ctx.beginPath();let pen=false;for(const p of points){if(p.z<0){pen=false;continue}if(pen)ctx.lineTo(p.x,p.y);else ctx.moveTo(p.x,p.y);pen=true}ctx.lineWidth=width;ctx.strokeStyle=color;ctx.stroke()}
for(let i=0;i<80;i++){ctx.fillStyle='#444965';ctx.fillRect(i*173.3%w,i*i*17.7%h,1,1)}
const g=ctx.createRadialGradient(cx-r*.3,cy-r*.4,0,cx,cy,r);g.addColorStop(0,'#233567');g.addColorStop(.84,'#111b39');g.addColorStop(1,'#303959');ctx.beginPath();ctx.arc(cx,cy,r,0,Math.PI*2);ctx.fillStyle=g;ctx.shadowColor='#7871bd';ctx.shadowBlur=15;ctx.fill();ctx.shadowBlur=0;ctx.lineWidth=1;ctx.strokeStyle='#737ba5';ctx.stroke();
for(let y=-60;y<=60;y+=30){const pts=[];for(let x=-180;x<=180;x+=4)pts.push(project(vector(x,y)));path(pts,'#35405d',.6)}
for(let x=-180;x<180;x+=30){const pts=[];for(let y=-90;y<=90;y+=4)pts.push(project(vector(x,y)));path(pts,'#35405d',.6)}
projection.rotate([-yaw/rad,-tilt/rad,0]).translate([cx,cy]).scale(r*relief);
// The basemap and hover overlay use the same geometry and projection.
ctx.beginPath();geoPath(landGeometry);ctx.fillStyle='#283353';
ctx.shadowColor='#535979';ctx.shadowOffsetY=1.4;ctx.fill();ctx.shadowOffsetY=0;
for(const v of land){const p=project(v,relief);if(p.z>0){ctx.fillStyle=p.z>.4?'#8594c5':'#53658b';const size=Math.max(1,r*.008);ctx.fillRect(p.x,p.y,size,size)}}
if(activeCountry && on('borders')){
  ctx.beginPath();geoPath(activeCountry.geometry);ctx.fillStyle='rgba(162,123,255,.12)';ctx.fill();
  ctx.strokeStyle='#d1adff';ctx.lineWidth=1.6;ctx.shadowColor='#9470ff';ctx.shadowBlur=4;ctx.stroke();ctx.shadowBlur=0;
}
drawCapital(project);
if(on('ships'))for(const [x,y] of [[-33,39],[-24,8],[-36,-31],[62,-16],[154,18],[-144,1]]){
  const phase=t/80000+x, drift=Math.sin(phase)*4;
  ship(x+drift,y+Math.cos(phase)*1.2,Math.atan2(-1.2*Math.sin(phase),4*Math.cos(phase)*Math.cos(y*rad)),project,r);
}
const now=Date.now(),groups=groupsAt(now);hits=[];
for(const ids of groups){
  const pinned=ids.includes(pin),i=pinned?pin:ids[0],[type,a,b]=events[i];
  if(!cities[b]&&!cities[a])continue;
  
  const elapsed=replay?.id===i?now-replay.start:now-start-(events[i][3]*1000-snapshot);

  const progress=Math.max(0,Math.min(1,elapsed/flightDuration)),color=colour(i),dest=vector(...(cities[b]||cities[a]));
  ctx.globalAlpha=pin===null||pinned?1:.48;
if(cities[a]&&cities[b] && elapsed>=0 && elapsed<flightDuration+4500){
  const orig=vector(...cities[a]),pts=[];
  const tail=0;
  ctx.save();ctx.globalAlpha*=1-Math.max(0,elapsed-flightDuration)/4500;
  for(let step=0;step<=22;step++){
    const f=tail+(progress-tail)*step/22;
    const v=orig.map((value,k)=>value*(1-f)+dest[k]*f);
    const len=Math.hypot(...v)||1;
    const point=project(v.map(value=>value/len),relief+.14*Math.sin(Math.PI*f));
    pts.push(point);if(point.z>0)hits.push({...point,i});
  }
  ctx.shadowColor=color;ctx.shadowBlur=7;ctx.setLineDash([4,2]);
  path(pts,color,2);ctx.setLineDash([]);ctx.shadowBlur=0;
  const head=pts.at(-1);
  if(progress<1&&head.z>0){ctx.fillStyle='#ffffff';ctx.fillRect(head.x-2,head.y-2,4,4)}
  ctx.restore();
}
const p=project(dest,relief);if(p.z>0&&(!cities[a]||progress===1)){ctx.fillStyle=color;ctx.beginPath();ctx.arc(p.x,p.y,3.2,0,Math.PI*2);ctx.fill();ctx.lineWidth=1;ctx.strokeStyle=color;ctx.beginPath();ctx.arc(p.x,p.y,6+Math.sin(t/650+i),0,Math.PI*2);ctx.stroke();hits.push({...p,i});if(pin===i){ctx.font='bold 14px system-ui';ctx.fillText(b||a,p.x+9,p.y-7)}}
if(ids.length>1&&p.z>0){ctx.font='bold 14px system-ui';ctx.fillStyle=color;ctx.fillText('×'+ids.length,p.x+7,p.y+16)}
if(pinned&&cities[a]){const src=project(vector(...cities[a]),relief);if(src.z>0){ctx.fillStyle=color;ctx.font='bold 14px system-ui';ctx.textAlign='right';ctx.fillText(a,src.x-6,src.y+14);ctx.textAlign='left'}}
ctx.globalAlpha=1;
}
const key=groups.map(ids=>ids.join(',')).join(';')+'/'+pin;
if(key!==previous){
  previous=key;el('count').textContent=groups.reduce((n,ids)=>n+ids.length,0)+' reports';el('list').replaceChildren();
  groups.sort((a,b)=>events[b[0]][3]-events[a[0]][3]);
  for(const ids of groups){
    const i=ids[0],[type,a,b]=events[i],button=document.createElement('button');
    button.className='report';button.setAttribute('aria-pressed',ids.includes(pin));
    button.innerHTML='<strong></strong><small></small>';button.querySelector('strong').textContent=records[i].title;
    button.style.setProperty('--event-colour',colour(i));button.querySelector('small').textContent=records[i].category+' · '+locationText(records[i])+(cityMode?' · '+Math.round(distanceFromCity(records[i]))+' km':'');
    button.onclick=()=>select(i);el('list').append(button);
    
  }
  if(!groups.length)el('list').textContent='Quiet · no matching reports.';
}
el('clock').textContent='UK time · '+ukTime(Date.now())
}

if(!demoMode){document.querySelector('header small').textContent='Published snapshot';el('feed').textContent='Reports';el('restart').hidden=true}
requestAnimationFrame(frame);

}
initialise().catch(error=>{document.getElementById('list').textContent='Unable to load the dataset. Check the JSON files and open through a local server.';console.error(error)});
