import * as THREE from 'three';
import { GLTFLoader } from 'three/addons/loaders/GLTFLoader.js';
import { OrbitControls } from 'three/addons/controls/OrbitControls.js';
import { RoomEnvironment } from 'three/addons/environments/RoomEnvironment.js';
import { EffectComposer } from 'three/addons/postprocessing/EffectComposer.js';
import { RenderPass } from 'three/addons/postprocessing/RenderPass.js';
import { UnrealBloomPass } from 'three/addons/postprocessing/UnrealBloomPass.js';
import { OutputPass } from 'three/addons/postprocessing/OutputPass.js';

// All telemetry below is synthetic. GLB asset IDs and dimensions are real model metadata.
const $ = id => document.getElementById(id);
const records = new Map(), events = [];
const startTime=performance.now(), reduceMotion=matchMedia('(prefers-reduced-motion: reduce)').matches;
let selected='A03', sample=0, eventSequence=0, ready=false, readyMs=0;
let autoRotate=false, showLabels=true, viewMode='global', transition=null;
let renderer, scene, camera, controls, composer, bloom, keyLight, model, outline;
let dirty=true, scheduled=false, lastTime=0, renderCount=0, lastRenderMs=0;
let totalTriangles=0, sceneDrawCalls=0;
const roots=new Map(), labelElements=new Map(), originalMaterials=new WeakMap(), materialVariants=new Map();
const raycaster=new THREE.Raycaster(), pointer=new THREE.Vector2();
const homeTarget=new THREE.Vector3(4.8,1,-3.2), homeDirection=new THREE.Vector3(-.48,.73,1.15).normalize();
const timeString=d=>new Intl.DateTimeFormat('zh-CN',{hour:'2-digit',minute:'2-digit',second:'2-digit',hour12:false}).format(d);
const format=n=>n.toFixed(1);
for(const row of ['A','B']) for(let index=1;index<=8;index++){
 const id=row+String(index).padStart(2,'0'),seed=(row==='A'?0:8)+index;
 records.set(id,{id,kind:'rack',row,index,seed,alarm:false,used:27+seed%12,history:[]});
 const b=document.createElement('button');b.textContent=id;b.dataset.asset=id;b.disabled=true;
 b.addEventListener('click',()=>selectDevice(id));$('row-'+row.toLowerCase()).append(b);
}
for(const [id,kind,seed] of [['UPS01','ups',17],['UPS02','ups',18],['AC01','ac',19],['AC02','ac',20]]) records.set(id,{id,kind,seed,alarm:false,history:[]});
function reading(r,t=sample){
 const wave=Math.sin(t*.21+r.seed)*.45+Math.sin(t*.43)*.35;
 return {temp:(r.alarm?36.8:r.kind==='ac'?21.8:r.kind==='ups'?25.6:23.1)+wave+r.seed*.025,
 power:r.kind==='rack'?2.35+(r.seed%7)*.19+Math.sin(t*.17+r.seed)*.05+Math.sin(t*.39)*.10:r.kind==='ups'?24.1+(r.seed-17)*.7+wave:3.1+(r.seed-19)*.2+wave*.1,
 humidity:44.8+Math.sin(t*.14+r.seed)*1.8+Math.cos(t*.34)*.7,load:52+r.seed%13,battery:98,fan:68+(r.seed%2)*4};
}
for(const r of records.values()) r.history=Array.from({length:12},(_,i)=>reading(r,i-11).temp);
const rackRecords=()=>[...records.values()].filter(r=>r.kind==='rack');
function totals(t=sample){const a=rackRecords();return {temp:a.reduce((v,r)=>v+reading(r,t).temp,0)/16,power:a.reduce((v,r)=>v+reading(r,t).power,0),humidity:a.reduce((v,r)=>v+reading(r,t).humidity,0)/16};}
const histories={temp:[],power:[],humidity:[]};
for(let i=-11;i<=0;i++){const v=totals(i);for(const key in histories)histories[key].push(v[key]);}
// Start with one clearly identified simulated alert to match the approved screen.
records.get('A03').alarm=true;records.get('A03').history[11]=reading(records.get('A03')).temp;
events.push({key:++eventSequence,id:'A03',at:new Date(),active:true});
function pathData(values,{x=0,y=0,width=100,height=50,min=20,max=40}={}){return values.map((v,i)=>`${i?'L':'M'}${(x+i*width/(values.length-1)).toFixed(1)},${(y+height-(THREE.MathUtils.clamp(v,min,max)-min)/(max-min)*height).toFixed(1)}`).join(' ');}
function drawCharts(){
 const r=records.get(selected),d=pathData(r.history,{x:42,y:20,width:268,height:108,min:20,max:40});
 $('temp-line').setAttribute('d',d);$('temp-line').setAttribute('stroke',r.alarm?'#ffca73':'#54dce8');
 $('temp-area').setAttribute('d',d+' L310,128 L42,128 Z');$('temp-point').setAttribute('cx','310');$('temp-point').setAttribute('cy',String(128-(r.history.at(-1)-20)/20*108));$('temp-point').setAttribute('fill',r.alarm?'#ffca73':'#54dce8');
 $('temp-chart').setAttribute('aria-label',`${selected} 最近12个模拟温度采样，每4秒一次`);
 $('spark-temp').setAttribute('d',pathData(histories.temp,{width:130,height:40,y:6,min:21,max:28}));
 $('spark-humidity').setAttribute('d',pathData(histories.humidity,{width:130,height:40,y:6,min:42,max:48}));
 const e=pathData(histories.power,{x:43,y:16,width:249,height:78,min:30,max:60});$('energy-line').setAttribute('d',e);$('energy-area').setAttribute('d',e+' L292,94 L43,94 Z');
}
function updateUI(){
 const a=rackRecords(),alarmRacks=a.filter(r=>r.alarm).length,allAlarms=[...records.values()].filter(r=>r.alarm).length,v=totals();
 $('normal-count').textContent=16-alarmRacks;$('overview-alarms').textContent=alarmRacks;
 $('normal-bar').style.width=`${(16-alarmRacks)/16*100}%`;$('alarm-bar').style.width=`${alarmRacks/16*100}%`;
 $('avg-temp').textContent=format(v.temp);$('env-temp').textContent=format(v.temp);$('env-humidity').textContent=format(v.humidity);$('total-power').textContent=format(v.power);$('alarm-count').textContent=allAlarms;
 const r=records.get(selected),data=reading(r),rack=r.kind==='rack';
 $('device-id').textContent=`${r.id} ${rack?'机柜':r.kind==='ups'?'UPS':'空调'}`;
 $('device-state').textContent=r.alarm?'模拟高温':'正常';$('device-state').classList.toggle('alarm',r.alarm);
 $('device-location').textContent=rack?`${r.row==='A'?'北侧':'南侧'} ${r.row} 排 · 第 ${r.index} 台`:r.kind==='ups'?`西侧设备区 · UPS ${r.id.slice(-2)}`:`东侧设备区 · 精密空调 ${r.id.slice(-2)}`;
 $('device-spec').textContent=rack?'42U · 600 × 1000 × 2000 mm':r.kind==='ups'?'600 × 800 × 1800 mm':'800 × 1000 × 2000 mm';
 $('label-temp').textContent=r.kind==='ac'?'送风温度':r.kind==='ups'?'机内温度':'进风温度';
 $('label-power').textContent=r.kind==='ups'?'输出功率':'当前功率';
 $('device-temp').textContent=format(data.temp);$('device-power').textContent=data.power.toFixed(2);$('metric-temp').classList.toggle('alarm',r.alarm);
 $('label-third').textContent=r.kind==='ups'?'负载率':'相对湿度';$('device-third').textContent=r.kind==='ups'?data.load:format(data.humidity);$('unit-third').textContent=' %';
 $('label-fourth').textContent=rack?'U 位占用':r.kind==='ups'?'电池电量':'风机转速';$('device-fourth').textContent=rack?r.used:r.kind==='ups'?data.battery:data.fan;$('unit-fourth').textContent=rack?' / 42':' %';
 $('trend-title').textContent=r.kind==='ac'?'送风温度趋势':r.kind==='ups'?'机内温度趋势':'进风温度趋势';
 $('simulate').disabled=!ready||r.alarm;$('resolve').disabled=!ready||!r.alarm;$('resolve-all').disabled=!ready||!allAlarms;
 for(const b of document.querySelectorAll('[data-asset]')){const d=records.get(b.dataset.asset);b.setAttribute('aria-pressed',String(d.id===selected));b.classList.toggle('alarm',d.alarm);b.setAttribute('aria-label',`定位 ${d.id}，${d.alarm?'模拟高温告警':'正常'}`);}
 for(const [id,el]of labelElements){const r=records.get(id);el.className='spatial-label'+(id===selected?' selected':'')+(r.alarm?' alarm':'');el.replaceChildren();const text=document.createElement('span');text.textContent=id+(id===selected&&r.alarm?' · 模拟高温':'');el.append(text);if(id===selected){const value=document.createElement('strong');value.textContent=format(reading(r).temp)+'°C';el.append(value);}el.setAttribute('aria-label',`定位 ${id}${r.alarm?' 模拟高温':''}`);}
 drawCharts();
}
function updateEvents(){
 $('event-count').textContent=`${events.length} 条`;$('events-body').replaceChildren();
 if(!events.length){const tr=document.createElement('tr');tr.innerHTML='<td colspan="5" class="empty">暂无事件 · 选择设备后可触发模拟告警</td>';$('events-body').append(tr);return;}
 for(const e of events.slice(0,50)){
  const tr=document.createElement('tr');
  const td=(text)=>{const cell=document.createElement('td');cell.textContent=text;tr.append(cell);return cell;};
  td(timeString(e.at));const name=td('');const asset=document.createElement('button');asset.textContent=e.id;asset.addEventListener('click',()=>selectDevice(e.id));name.append(asset);
  td(`${records.get(e.id).kind==='rack'?'进风':records.get(e.id).kind==='ups'?'机内':'送风'}温度超过 30°C`);
  const status=td('');const badge=document.createElement('span');badge.className='state-pill'+(e.active?' alarm':'');badge.textContent=e.active?'模拟告警':'已解除';status.append(badge);
  const action=td('');const locate=document.createElement('button');locate.textContent='定位';locate.setAttribute('aria-label',`定位告警 ${e.id}`);locate.addEventListener('click',()=>selectDevice(e.id));action.append(locate);$('events-body').append(tr);
 }
}
function setAlarm(id,active){
 const r=records.get(id);if(r.alarm===active)return;r.alarm=active;
 if(active)events.unshift({key:++eventSequence,id,at:new Date(),active:true});else{const e=events.find(e=>e.id===id&&e.active);if(e)e.active=false;}
 // Replace current sample instead of inserting an un-timed fake history point.
 r.history[r.history.length-1]=reading(r).temp;
 const v=totals();for(const key in histories)histories[key][11]=v[key];
 updateUI();updateEvents();updateAppearance();
}
let toastTimer;
function toast(text){$('toast').textContent=text;$('toast').classList.add('show');clearTimeout(toastTimer);toastTimer=setTimeout(()=>$('toast').classList.remove('show'),2600);}
function setMode(mode){viewMode=mode;const titles={global:'全局视角',focus:`镜头跟随 · ${selected}`,manual:'自由视角',top:'俯视视角',rotate:'自动环绕 · 全局'};$('view-status-text').textContent=titles[mode];$('global-view').setAttribute('aria-pressed',String(mode==='global'));$('top-view').setAttribute('aria-pressed',String(mode==='top'));}
function setRotation(enabled){autoRotate=enabled;controls.autoRotate=enabled;$('auto-rotate').setAttribute('aria-pressed',String(enabled));$('auto-rotate').querySelector('span').textContent=enabled?'暂停旋转':'自动旋转';if(enabled)setMode('rotate');invalidate();}
function flyTo(position,target,mode,immediate=false){
 setRotation(false);setMode(mode);controls.enabled=false;
 // Flush residual damping before starting a deterministic camera transition.
 const damping=controls.enableDamping;controls.enableDamping=false;controls.update();controls.enableDamping=damping;
 if(immediate||reduceMotion){transition=null;camera.position.copy(position);controls.target.copy(target);camera.lookAt(target);controls.enabled=true;controls.update();}
 else transition={start:performance.now(),duration:950,from:camera.position.clone(),to:position.clone(),targetFrom:controls.target.clone(),targetTo:target.clone()};
 invalidate();
}
function globalPosition(top=false){const aspect=camera.aspect;const distance=Math.max(14.8,16.0/Math.max(.45,aspect));return homeTarget.clone().add((top?new THREE.Vector3(0,1,.035).normalize():homeDirection).clone().multiplyScalar(top?Math.max(16.5,distance):distance));}
function globalView(immediate=false){if(!ready)return;flyTo(globalPosition(),homeTarget,'global',immediate);}
function focusPosition(id){
 const r=records.get(id),root=roots.get(id),target=root.getWorldPosition(new THREE.Vector3());target.y+=1.05;
 // Elevated close overview avoids the front row occluding the north-row selection.
 const offset=r.kind==='ac'?new THREE.Vector3(-5.0,3.4,3.5):r.kind==='ups'?new THREE.Vector3(-3.2,3.3,5.2):new THREE.Vector3(-2.4,4.1,5.1);
 return {target,position:target.clone().add(offset)};
}
function selectDevice(id,focus=true){if(!ready||!records.has(id))return;selected=id;updateAppearance();updateUI();if(focus){const v=focusPosition(id);flyTo(v.position,v.target,'focus');}else invalidate();}
function materialVariant(m,state){if(!state)return m;const key=m.uuid+state;if(materialVariants.has(key))return materialVariants.get(key);const next=m.clone();if(next.color)next.color.lerp(new THREE.Color(state==='alarm'?'#a76725':'#187b9c'),state==='alarm'?.26:.13);if(next.emissive){if(m.emissiveIntensity>.5&&m.emissive.getHex()!==0){next.emissive.set(state==='alarm'?'#ffb444':'#52e0ff');}else{next.emissive.set(state==='alarm'?'#9b4a09':'#076681');next.emissiveIntensity=.18;}}materialVariants.set(key,next);return next;}
function updateAppearance(){if(!ready)return;for(const[id,root]of roots){const state=records.get(id).alarm?'alarm':id===selected?'selected':'';root.traverse(o=>{if(!o.isMesh)return;const base=originalMaterials.get(o);o.material=Array.isArray(base)?base.map(m=>materialVariant(m,state)):materialVariant(base,state);});}
 outline.box.setFromObject(roots.get(selected));outline.box.min.addScalar(-.015);outline.box.max.addScalar(.015);outline.material.color.set(records.get(selected).alarm?'#ffbf60':'#62e3f4');invalidate();}
function labelsUpdate(){
 if(!ready)return;
 const w=$('viewport').clientWidth,h=$('viewport').clientHeight,occupied=[];
 const connectors=$('label-connectors');connectors.replaceChildren();connectors.setAttribute('viewBox',`0 0 ${w} ${h}`);
 const preferred=new Set([selected,...[...records.values()].filter(r=>r.alarm).map(r=>r.id),'B01','A08','UPS01','AC01']);
 for(const id of [selected,...[...roots.keys()].filter(id=>id!==selected)]){
  const el=labelElements.get(id);el.hidden=true;if(!showLabels||!preferred.has(id))continue;
  const box=new THREE.Box3().setFromObject(roots.get(id)),p=box.getCenter(new THREE.Vector3());p.y=box.max.y+.05;const v=p.clone().project(camera);
  if(v.z<-1||v.z>1)continue;
  const ax=(v.x*.5+.5)*w,ay=(-v.y*.5+.5)*h;
  if(ax<0||ax>w||ay<30||ay>h-18)continue;
  if(id!==selected){const direction=p.clone().sub(camera.position),distance=direction.length();raycaster.set(camera.position,direction.normalize());const hit=raycaster.intersectObject(model,true)[0];if(hit&&hit.distance<distance-.12&&hit.object.userData.assetID!==id)continue;}
  const width=id===selected?138:64,height=id===selected?61:27;
  const placements=[[ax,ay-24],[ax+100,ay-2],[ax-100,ay-2],[ax,ay+height+28]];
  let placed=null;
  for(let[x,y]of placements){x=THREE.MathUtils.clamp(x,width/2+8,w-width/2-8);if(id===selected)y=THREE.MathUtils.clamp(y,height+52,h-32);
   const rect={l:x-width/2,r:x+width/2,t:y-height,b:y};
   if(rect.t<52||rect.b>h-28)continue;
   if(occupied.some(r=>!(rect.r+10<r.l||rect.l-10>r.r||rect.b+8<r.t||rect.t-8>r.b)))continue;
   placed={x,y,rect};break;
  }
  if(!placed)continue;
  const {x,y,rect}=placed;occupied.push(rect);el.style.left=x+'px';el.style.top=y+'px';el.hidden=false;
  const color=records.get(id).alarm?'#efbd60':'#5ecfe3';
  const line=document.createElementNS('http://www.w3.org/2000/svg','line');line.setAttribute('x1',ax);line.setAttribute('y1',ay);line.setAttribute('x2',THREE.MathUtils.clamp(ax,rect.l+8,rect.r-8));line.setAttribute('y2',ay>=rect.b?rect.b:rect.t);line.setAttribute('stroke',color);connectors.append(line);
  const dot=document.createElementNS('http://www.w3.org/2000/svg','circle');dot.setAttribute('cx',ax);dot.setAttribute('cy',ay);dot.setAttribute('r','2.5');dot.setAttribute('fill',color);dot.setAttribute('stroke','none');connectors.append(dot);
 }
}
function invalidate(){dirty=true;if(!scheduled&&!document.hidden){scheduled=true;requestAnimationFrame(frame);}}
function frame(now){scheduled=false;if(document.hidden){lastTime=0;return;}const delta=lastTime?Math.min((now-lastTime)/1000,.05):1/60;lastTime=now;let changed=false;
 if(transition){const t=Math.min(1,(now-transition.start)/transition.duration),ease=t<.5?4*t*t*t:1-Math.pow(-2*t+2,3)/2;camera.position.lerpVectors(transition.from,transition.to,ease);controls.target.lerpVectors(transition.targetFrom,transition.targetTo,ease);camera.lookAt(controls.target);changed=true;if(t===1){transition=null;controls.enabled=true;controls.update();}}
 else changed=controls.update(delta);
 if(dirty||changed||autoRotate){dirty=false;const t=performance.now();renderer.info.reset();composer.render();lastRenderMs=performance.now()-t;renderCount++;sceneDrawCalls=renderer.info.render.calls;labelsUpdate();}
 if(transition||autoRotate||changed)invalidate();
}
function resize(){if(!renderer)return;const w=$('viewport').clientWidth,h=$('viewport').clientHeight;camera.aspect=w/Math.max(h,1);camera.updateProjectionMatrix();renderer.setSize(w,h);composer.setSize(w,h);if(ready&&viewMode==='global')globalView(true);else if(ready&&viewMode==='top')flyTo(globalPosition(true),homeTarget,'top',true);invalidate();}
function quality(){const q=$('quality').value,dpr=Math.min(devicePixelRatio||1,q==='high'?2:q==='performance'?1:1.5);renderer.setPixelRatio(dpr);composer.setPixelRatio(dpr);bloom.enabled=q!=='performance';bloom.strength=q==='high'?.26:.20;keyLight.shadow.mapSize.setScalar(q==='high'?2048:1024);if(keyLight.shadow.map){keyLight.shadow.map.dispose();keyLight.shadow.map=null;}renderer.shadowMap.needsUpdate=true;resize();}
function pick(clientX,clientY){if(!ready)return null;const r=renderer.domElement.getBoundingClientRect();pointer.set((clientX-r.left)/r.width*2-1,-(clientY-r.top)/r.height*2+1);raycaster.setFromCamera(pointer,camera);return raycaster.intersectObject(model,true)[0]?.object.userData.assetID||null;}
function stopMotion(){transition=null;controls.enabled=true;if(autoRotate)setRotation(false);if(ready)setMode('manual');}
async function init(){
 scene=new THREE.Scene();scene.background=new THREE.Color('#081a2c');
 camera=new THREE.PerspectiveCamera(36,1,.1,100);
 renderer=new THREE.WebGLRenderer({antialias:true,powerPreference:'high-performance'});renderer.info.autoReset=false;
 renderer.toneMapping=THREE.ACESFilmicToneMapping;renderer.toneMappingExposure=.96;renderer.shadowMap.enabled=true;renderer.shadowMap.type=THREE.PCFSoftShadowMap;renderer.shadowMap.autoUpdate=false;
 renderer.domElement.setAttribute('aria-label','可旋转缩放的真实机房模型');$('viewport').prepend(renderer.domElement);
 controls=new OrbitControls(camera,renderer.domElement);controls.enableDamping=true;controls.dampingFactor=.085;controls.enablePan=false;controls.minDistance=3.2;controls.maxDistance=45;controls.minPolarAngle=.04;controls.maxPolarAngle=Math.PI/2-.07;controls.autoRotateSpeed=.6;controls.target.copy(homeTarget);camera.position.copy(globalPosition());controls.update();
 controls.addEventListener('change',invalidate);controls.addEventListener('start',()=>{stopMotion();renderer.domElement.style.cursor='grabbing';});controls.addEventListener('end',()=>renderer.domElement.style.cursor='grab');
 renderer.domElement.addEventListener('pointerdown',stopMotion,{capture:true});renderer.domElement.addEventListener('wheel',stopMotion,{capture:true,passive:true});
 const pmrem=new THREE.PMREMGenerator(renderer),environment=new RoomEnvironment();scene.environment=pmrem.fromScene(environment,.04).texture;scene.environmentIntensity=.23;environment.dispose();pmrem.dispose();
 scene.add(new THREE.HemisphereLight('#9dcaff','#0a1026',.32));keyLight=new THREE.DirectionalLight('#b8d8ff',1.65);keyLight.position.set(-3,10,5);keyLight.castShadow=true;Object.assign(keyLight.shadow.camera,{left:-10,right:10,top:10,bottom:-10,near:.1,far:40});keyLight.shadow.bias=-.0003;keyLight.shadow.normalBias=.025;keyLight.target.position.set(4.8,0,-3.6);scene.add(keyLight,keyLight.target);
 const rim=new THREE.DirectionalLight('#556dff',1.7);rim.position.set(9,6,-9);scene.add(rim);
 for(const [x,z]of[[3.5,-3.6],[6.3,-3.6]]){const light=new THREE.PointLight('#0bc8ff',12,8,2);light.position.set(x,2.8,z);scene.add(light);}
 const ground=new THREE.Mesh(new THREE.PlaneGeometry(160,160),new THREE.MeshBasicMaterial({color:'#081a2c'}));ground.rotation.x=-Math.PI/2;ground.position.y=-.08;scene.add(ground);
 const shadow=new THREE.Mesh(new THREE.PlaneGeometry(30,30),new THREE.ShadowMaterial({opacity:.32}));shadow.rotation.x=-Math.PI/2;shadow.position.set(4.8,-.075,-3.6);shadow.receiveShadow=true;scene.add(shadow);
 const renderTarget=new THREE.WebGLRenderTarget(1,1,{type:THREE.HalfFloatType});renderTarget.samples=4;composer=new EffectComposer(renderer,renderTarget);composer.addPass(new RenderPass(scene,camera));bloom=new UnrealBloomPass(new THREE.Vector2(1,1),.20,.45,.95);composer.addPass(bloom);composer.addPass(new OutputPass());quality();
 const connectors=document.createElementNS('http://www.w3.org/2000/svg','svg');connectors.id='label-connectors';connectors.setAttribute('aria-hidden','true');$('spatial-labels').append(connectors);
 const gltf=await new GLTFLoader().loadAsync('./assets/room-v02.glb',p=>{if(p.total)$('load-progress').textContent=`读取模型 · ${Math.round(p.loaded/p.total*100)}%`;});model=gltf.scene;scene.add(model);
 model.traverse(o=>{if(o.userData.asset_id&&records.has(o.userData.asset_id))roots.set(o.userData.asset_id,o);if(o.isMesh){o.castShadow=true;o.receiveShadow=true;totalTriangles+=(o.geometry.index?o.geometry.index.count:o.geometry.attributes.position.count)/3;}});
 if(roots.size!==20)throw new Error(`设备标识不完整：${roots.size}/20`);
 // Darken over-bright trim once per shared source material, preserving opaque low-noise GLB surfaces.
 const seen=new Set();model.traverse(o=>{if(!o.isMesh)return;for(const m of Array.isArray(o.material)?o.material:[o.material]){if(seen.has(m))continue;seen.add(m);if(m.name.includes('Titanium')){m.color.multiplyScalar(.73);m.roughness=.42;}if(m.name.includes('Labels'))m.color.multiplyScalar(.8);}});
 for(const[id,root]of roots){root.traverse(o=>{if(o.isMesh){o.userData.assetID=id;originalMaterials.set(o,o.material);}});const label=document.createElement('button');label.className='spatial-label';label.hidden=true;label.addEventListener('click',()=>selectDevice(id));$('spatial-labels').append(label);labelElements.set(id,label);}
 outline=new THREE.Box3Helper(new THREE.Box3(),0xffbf60);outline.material.toneMapped=false;outline.material.depthTest=true;scene.add(outline);
 renderer.shadowMap.needsUpdate=true;ready=true;readyMs=performance.now()-startTime;
 document.querySelectorAll('[data-ready],[data-asset]').forEach(b=>b.disabled=false);$('loading').hidden=true;$('asset-status').textContent='20 台设备已就绪';updateUI();updateEvents();updateAppearance();globalView(true);
 new ResizeObserver(resize).observe($('viewport'));
 let down=null;
 renderer.domElement.addEventListener('pointerdown',e=>{if(e.button===0)down={x:e.clientX,y:e.clientY,id:e.pointerId};});renderer.domElement.addEventListener('pointercancel',()=>down=null);
 renderer.domElement.addEventListener('pointerup',e=>{if(!down||down.id!==e.pointerId)return;const click=Math.hypot(e.clientX-down.x,e.clientY-down.y)<5;down=null;if(click){const id=pick(e.clientX,e.clientY);if(id)selectDevice(id);}});
 renderer.domElement.addEventListener('webglcontextlost',e=>{e.preventDefault();$('load-error').hidden=false;$('error-message').textContent='图形上下文中断，请点击重新加载恢复场景。';},false);
 window.__dashboardDebug={state:()=>({ready,selected,mode:viewMode,rotating:autoRotate,labels:showLabels,transitioning:!!transition,assetIDs:[...roots.keys()],alarmIDs:[...records.values()].filter(r=>r.alarm).map(r=>r.id),camera:camera.position.toArray(),target:controls.target.toArray(),distance:controls.getDistance(),renderCount,lastRenderMs,loadMs:readyMs,triangles:totalTriangles,drawCalls:sceneDrawCalls,quality:$('quality').value,visibleLabels:[...labelElements].filter(([,el])=>!el.hidden).map(([id])=>id)}),visiblePoints:()=>{const result={},rect=renderer.domElement.getBoundingClientRect();for(let y=rect.top+65;y<rect.bottom-30;y+=12)for(let x=rect.left+16;x<rect.right-16;x+=12){const id=pick(x,y);if(id&&!result[id])result[id]={x,y};}return result;}};
 invalidate();
}
let upsIndex=0,acIndex=0,alarmIndex=0;
const actions={racks:()=>{globalView();toast('全局视角 · 16 台机柜');},ups:()=>selectDevice(['UPS01','UPS02'][upsIndex++%2]),cooling:()=>selectDevice(['AC01','AC02'][acIndex++%2]),
 temperature:()=>{const r=rackRecords().sort((a,b)=>reading(b).temp-reading(a).temp)[0];selectDevice(r.id);toast(`已定位温度最高机柜 ${r.id} · 模拟数据`);},
 humidity:()=>{const r=rackRecords().sort((a,b)=>reading(b).humidity-reading(a).humidity)[0];selectDevice(r.id);toast(`已定位湿度最高机柜 ${r.id} · 模拟数据`);},
 power:()=>{const r=rackRecords().sort((a,b)=>reading(b).power-reading(a).power)[0];selectDevice(r.id);toast(`已定位功率最高机柜 ${r.id} · 模拟数据`);},
 alarm:()=>{const a=[...records.values()].filter(r=>r.alarm);if(a.length)selectDevice(a[alarmIndex++%a.length].id);else toast('暂无活动模拟告警');}};
for(const b of document.querySelectorAll('[data-action]'))b.addEventListener('click',()=>{if(ready)actions[b.dataset.action]();});
$('global-view').addEventListener('click',()=>globalView());$('return-global').addEventListener('click',()=>globalView());
$('auto-rotate').addEventListener('click',()=>{if(autoRotate){setRotation(false);setMode('manual');toast('自动旋转已暂停');}else{globalView(true);setRotation(true);toast('自动环绕已开启，拖动或选择设备即可暂停');}});
$('toggle-labels').addEventListener('click',()=>{showLabels=!showLabels;$('toggle-labels').setAttribute('aria-pressed',String(showLabels));invalidate();});
$('top-view').addEventListener('click',()=>flyTo(globalPosition(true),homeTarget,'top'));
$('locate').addEventListener('click',()=>selectDevice(selected));
for(const id of ['metric-temp','metric-power','metric-third','metric-fourth'])$(id).addEventListener('click',()=>selectDevice(selected));
$('simulate').addEventListener('click',()=>{setAlarm(selected,true);toast(`${selected} 已触发模拟高温告警`);});$('resolve').addEventListener('click',()=>{setAlarm(selected,false);toast(`${selected} 模拟告警已解除`);});$('resolve-all').addEventListener('click',()=>{for(const r of records.values())if(r.alarm)setAlarm(r.id,false);toast('全部模拟告警已解除');});
$('fullscreen').addEventListener('click',async()=>{try{if(document.fullscreenElement)await document.exitFullscreen();else if(document.documentElement.requestFullscreen)await document.documentElement.requestFullscreen();else toast('当前浏览器不支持网页全屏，请使用浏览器的全屏功能');}catch{toast('当前预览环境限制全屏，请在独立 Chrome 浏览器中打开此地址');}});
document.addEventListener('fullscreenchange',()=>{$('fullscreen').querySelector('span').textContent=document.fullscreenElement?'退出全屏':'全屏';resize();});
$('quality').addEventListener('change',()=>{if(renderer){quality();toast('画质已切换');}});$('retry').addEventListener('click',()=>location.reload());
document.addEventListener('visibilitychange',()=>{lastTime=0;if(!document.hidden)invalidate();});
$('viewport').addEventListener('keydown',e=>{if(e.target!==$('viewport')||!ready)return;if(e.key==='Home'){e.preventDefault();globalView();}if(e.key==='Escape'){stopMotion();invalidate();}});
function clock(){$('clock').textContent=timeString(new Date());}clock();setInterval(clock,1000);
setInterval(()=>{if(document.hidden)return;sample++;for(const r of records.values()){r.history.push(reading(r).temp);r.history.shift();}const v=totals();for(const key in histories){histories[key].push(v[key]);histories[key].shift();}updateUI();if(ready)labelsUpdate();$('last-update').textContent=timeString(new Date());},4000);
$('last-update').textContent=timeString(new Date());updateUI();updateEvents();
init().catch(error=>{console.error(error);$('loading').hidden=true;$('load-error').hidden=false;$('error-message').textContent=error.message+'。请检查网络连接，并确认浏览器支持 WebGL 2。';});
