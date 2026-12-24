import {campusSeatedAmount,campusSeatLeg,createCampusWalker,stepCampusTraffic,type CampusActor,type CampusSeatLeg,type CampusWalker} from '../../campus3dTraffic';
import {planCampusPlaces,type CampusPlace,type CampusPlaceRequest,type CampusSeat} from '../../campus3dSeating';
import {campusDelegates} from '../../campus3dDelegation';
import type {SubagentRecord} from '../../subagentPresence';
import type {Obstacle} from '../../campus3dNavigation';
import {useEffect,useRef,useState} from 'react';
import * as THREE from 'three';
import {OrbitControls} from 'three/addons/controls/OrbitControls.js';
import type {CampusSceneProps} from './CampusScene';
import {CAMPUS_ROOMS,campusLayout,createCampusPerson,createCampusWorld,setCampusSeated} from '../lib/campus3dWorld';
import './Campus3D.css';

function label(text:string,background='#202923',color='#f5eddd') {
  const canvas=document.createElement('canvas');canvas.width=512;canvas.height=96;
  const ctx=canvas.getContext('2d')!;ctx.fillStyle=background;ctx.fillRect(0,0,512,96);
  ctx.fillStyle=color;ctx.font='500 32px system-ui';ctx.textAlign='center';ctx.textBaseline='middle';ctx.fillText(text,256,48,480);
  const texture=new THREE.CanvasTexture(canvas);texture.colorSpace=THREE.SRGBColorSpace;
  const sprite=new THREE.Sprite(new THREE.SpriteMaterial({map:texture,depthTest:false}));sprite.scale.set(4,.75,1);sprite.renderOrder=5;return sprite;
}
function disposeTree(root:THREE.Object3D){
  const geometries=new Set<THREE.BufferGeometry>(),materials=new Set<THREE.Material>(),textures=new Set<THREE.Texture>();
  root.traverse(node=>{const mesh=node as THREE.Mesh;if(mesh.geometry)geometries.add(mesh.geometry);if(mesh.material)for(const material of Array.isArray(mesh.material)?mesh.material:[mesh.material])materials.add(material);});
  for(const material of materials){const map=(material as THREE.MeshStandardMaterial).map;if(map)textures.add(map);material.dispose();}
  geometries.forEach(g=>g.dispose());textures.forEach(t=>t.dispose());
}
type GalleryArtifact={id:string;title:string;kind:string;createdAt:string};
type GalleryApi={listArtifacts:(projectId:string)=>Promise<GalleryArtifact[]>;openArtifact:(projectId:string,id:string,mode:"app"|"browser")=>Promise<void>};
// What each person is doing, kept outside three.js user data so it stays typed.
type Actor=CampusActor&{key:string;name:string;person:THREE.Group;place:CampusPlace};
type Runtime={seats:CampusSeat[];actors:Map<string,Actor>;plan:{key:string;places:Map<string,CampusPlace>};place:(actor:Actor)=>void;gallery:THREE.Group;scene:THREE.Scene;camera:THREE.PerspectiveCamera;controls:OrbitControls;people:THREE.Group;renderer:THREE.WebGLRenderer;reset:()=>void;render:()=>void;obstacles:Obstacle[];stop:()=>void;start:()=>void};
const statusText=(state:string)=>({working:'Working',done:'Completed',needs:'Needs input',idle:'Idle'}[state]??state);

export function Campus3D(props:CampusSceneProps & {onFallback:()=>void;subagents:SubagentRecord[];selectedSubagent:string|null;onSelectSubagent:(record:SubagentRecord)=>void}){
  const {project,sessions,agentStates,selectedAgent,onSelectAgent,onRoom,onFallback,subagents,selectedSubagent,onSelectSubagent}=props;
  const host=useRef<HTMLDivElement>(null),runtime=useRef<Runtime|null>(null),latest=useRef(props);latest.current=props;
  const [artifacts,setArtifacts]=useState<GalleryArtifact[]>([]),[galleryMessage,setGalleryMessage]=useState('Loading results…'),[galleryOpen,setGalleryOpen]=useState(false),[galleryRevision,setGalleryRevision]=useState(0);
  const [galleryImages,setGalleryImages]=useState(0);
  const artifactScope=useRef(project.id);artifactScope.current=project.id;
  useEffect(()=>{
    let active=true,busy=false;setArtifacts([]);setGalleryMessage('Loading results…');
    const refresh=async()=>{if(busy||document.hidden)return;busy=true;try{const items=await (api as unknown as GalleryApi).listArtifacts(project.id);if(active){setArtifacts([...items].sort((a,b)=>b.createdAt.localeCompare(a.createdAt)));setGalleryMessage(items.length?'':'No published results yet');}}catch{if(active){setArtifacts([]);setGalleryMessage('Could not load results. Refresh to try again.');}}finally{busy=false;}};
    void refresh();const interval=setInterval(()=>void refresh(),10000);const visible=()=>{if(!document.hidden)void refresh();};document.addEventListener('visibilitychange',visible);
    return()=>{active=false;clearInterval(interval);document.removeEventListener('visibilitychange',visible);};
  },[project.id,galleryRevision]);
  async function openGalleryArtifact(id:string){const scope=project.id;try{await (api as unknown as GalleryApi).openArtifact(scope,id,'app');}catch{if(artifactScope.current===scope)setGalleryMessage('Could not open that result. It may have been removed.');}}
  const galleryAction=useRef(openGalleryArtifact);galleryAction.current=openGalleryArtifact;
  const [delegatePage,setDelegatePage]=useState(0),[delegatesOpen,setDelegatesOpen]=useState(false);
  const [trafficWaiting,setTrafficWaiting]=useState(0),[blocked,setBlocked]=useState('');
  const [moving,setMoving]=useState(0),[unreachable,setUnreachable]=useState<string[]>([]);
  const [failure,setFailure]=useState(''),[ready,setReady]=useState(false),[wing,setWing]=useState(0),[roster,setRoster]=useState(false);
  const pages=Math.max(1,Math.ceil(project.agents.length/12)),page=Math.min(wing,pages-1);
  const visibleParentIds=new Set(project.agents.slice(page*12,(page+1)*12).map(a=>a.id));
  const delegateResult=campusDelegates(subagents,project.id,visibleParentIds,delegatePage+1);
  const delegated={...delegateResult,page:delegateResult.page-1};
  useEffect(()=>{if(selectedSubagent){const records=subagents.filter(r=>r.projectId===project.id&&visibleParentIds.has(r.parentAgentId)&&(r.status==='running'||r.status==='unobserved'));const i=records.findIndex(r=>r.id===selectedSubagent);if(i>=0)setDelegatePage(Math.floor(i/12));}},[selectedSubagent,subagents,page,project.id]);
  useEffect(()=>{if(selectedAgent){const i=project.agents.findIndex(a=>a.id===selectedAgent);if(i>=0)setWing(Math.floor(i/12));}},[selectedAgent,project.agents]);
  useEffect(()=>{
    const container=host.current;if(!container)return;
    let renderer:THREE.WebGLRenderer;
    try{renderer=new THREE.WebGLRenderer({antialias:true,alpha:false});}catch{setFailure('3D rendering is unavailable on this device. You can continue in the original office.');return;}
    renderer.setPixelRatio(Math.min(window.devicePixelRatio,1.5));renderer.shadowMap.enabled=true;renderer.shadowMap.type=THREE.PCFSoftShadowMap;
    renderer.outputColorSpace=THREE.SRGBColorSpace;renderer.toneMapping=THREE.ACESFilmicToneMapping;renderer.toneMappingExposure=1.25;
    renderer.domElement.tabIndex=0;renderer.domElement.setAttribute('aria-label','3D campus. Drag to orbit, right-drag to pan, wheel to zoom.');container.appendChild(renderer.domElement);
    const scene=new THREE.Scene();scene.background=new THREE.Color('#202925');
    const camera=new THREE.PerspectiveCamera(40,1,.1,150);camera.position.set(18.5,21.5,25);
    const controls=new OrbitControls(camera,renderer.domElement);controls.target.set(0,0,0);controls.enableDamping=false;controls.minDistance=10;controls.maxDistance=85;controls.minPolarAngle=.15;controls.maxPolarAngle=Math.PI*.47;
    const ambient=new THREE.HemisphereLight('#fff2d6','#62726a',2.2);scene.add(ambient);
    const sun=new THREE.DirectionalLight('#fff0d5',3.2);sun.position.set(-12,25,10);sun.castShadow=true;sun.shadow.mapSize.set(2048,2048);sun.shadow.camera.left=-25;sun.shadow.camera.right=25;sun.shadow.camera.top=25;sun.shadow.camera.bottom=-25;sun.shadow.normalBias=.035;scene.add(sun);
    const world=createCampusWorld();scene.add(world);world.updateMatrixWorld(true);
    const {obstacles,seats}=campusLayout(world);
    for(const room of CAMPUS_ROOMS){const title=label(room.label);title.position.set(room.x,3.7,room.z-2.8);title.userData.room=room.kind;scene.add(title);}
    const people=new THREE.Group();scene.add(people);const gallery=new THREE.Group();scene.add(gallery);
    const actors=new Map<string,Actor>();
    const render=()=>{renderer.domElement.dataset.seated=String([...actors.values()].filter(actor=>!actor.walker&&actor.place.seat).length);if(!document.hidden)renderer.render(scene,camera);};
    const reduced=window.matchMedia('(prefers-reduced-motion: reduce)');let frame=0,lastTime=0,phase=0,disposed=false;
    const FLOOR=.27,CHAIR=-.14;
    const place=(actor:Actor)=>{
      const {person,position,walker}=actor,leg=campusSeatLeg(walker),seat=actor.place.seat;
      const amount=walker?campusSeatedAmount(actor):seat?1:0;
      person.position.set(position.x,THREE.MathUtils.lerp(FLOOR,CHAIR,amount),position.z);
      person.rotation.y=!walker&&seat?seat.rotation:actor.heading;
      // Turn towards the chair's own direction while sitting down or standing up.
      const facing=leg&&seats.find(s=>s.x===leg.seat.x&&s.z===leg.seat.z);
      if(walker&&facing){const turn=Math.atan2(Math.sin(facing.rotation-actor.heading),Math.cos(facing.rotation-actor.heading));person.rotation.y=actor.heading+turn*amount;}
      setCampusSeated(person,amount);
    };
    const stride=(person:THREE.Group)=>{const gait=Math.sin(phase)*.38;for(const [name,angle] of [['leg-left',gait],['leg-right',-gait],['arm-left',-gait*.65],['arm-right',gait*.65]] as const){const limb=person.getObjectByName(name);if(limb)limb.rotation.x=angle;}};
    const stop=()=>{cancelAnimationFrame(frame);frame=0;lastTime=0;};
    const report=(moving:number,waiting:number,parked:string[])=>{if(disposed)return;setMoving(moving);setTrafficWaiting(waiting);setBlocked(parked.join(', '));renderer.domElement.dataset.animating=String(frame!==0);};
    const snapWalks=()=>{stop();for(const actor of actors.values())if(actor.walker){const end=actor.place.seat??actor.place;actor.walker=null;actor.position={x:end.x,z:end.z};place(actor);}report(0,0,[]);render();};
    const tick=(time:number)=>{
      frame=0;if(disposed)return;if(document.hidden||reduced.matches){snapWalks();return;}
      const dt=lastTime?Math.min((time-lastTime)/1000,.06):0;lastTime=time;phase+=dt*10;
      const traffic=stepCampusTraffic([...actors.values()],obstacles,dt);
      for(const group of [traffic.walking,traffic.waiting,traffic.parked,traffic.arrived])for(const actor of group)place(actor as Actor);
      for(const actor of traffic.walking)if(!campusSeatLeg(actor.walker))stride((actor as Actor).person);
      // Stops for good once only parked walkers remain; the next scene change starts it again.
      if(traffic.active)frame=requestAnimationFrame(tick);else lastTime=0;
      report(traffic.walking.length+traffic.waiting.length,traffic.waiting.length,traffic.parked.map(actor=>(actor as Actor).name));render();
    };
    const start=()=>{stop();if(document.hidden||reduced.matches){snapWalks();return;}
      const walkers=[...actors.values()].filter(actor=>actor.walker);
      if(walkers.some(actor=>!actor.walker!.parked))frame=requestAnimationFrame(tick);
      report(walkers.filter(actor=>!actor.walker!.parked).length,0,walkers.filter(actor=>actor.walker!.parked).map(actor=>actor.name));render();
    };
    const onVisibility=()=>{if(document.hidden)snapWalks();else render();};
    const onMotion=()=>{if(reduced.matches)snapWalks();};reduced.addEventListener('change',onMotion);
    const reset=()=>{camera.position.set(18.5,21.5,25);controls.target.set(0,0,0);controls.update();render();};
    runtime.current={seats,actors,plan:{key:'',places:new Map()},place,gallery,scene,camera,controls,people,renderer,reset,render,obstacles,stop,start};
    const resize=()=>{const w=container.clientWidth,h=container.clientHeight;if(!w||!h)return;camera.aspect=w/h;camera.updateProjectionMatrix();renderer.setSize(w,h);render();};
    const observer=new ResizeObserver(resize);observer.observe(container);controls.addEventListener('change',render);
    const ray=new THREE.Raycaster(),pointer=new THREE.Vector2();let down={x:0,y:0};
    const pointerDown=(e:PointerEvent)=>{down={x:e.clientX,y:e.clientY};};
    const pointerUp=(e:PointerEvent)=>{if(e.button!==0||Math.hypot(e.clientX-down.x,e.clientY-down.y)>5)return;const box=renderer.domElement.getBoundingClientRect();pointer.set((e.clientX-box.left)/box.width*2-1,-(e.clientY-box.top)/box.height*2+1);ray.setFromCamera(pointer,camera);
      for(const hit of ray.intersectObjects(scene.children,true)){let node:THREE.Object3D|null=hit.object;while(node){if(node.userData.artifactId){void galleryAction.current(node.userData.artifactId);return;}if(node.userData.subagentId){const record=latest.current.subagents.find(r=>r.id===node!.userData.subagentId&&r.projectId===latest.current.project.id);if(record)latest.current.onSelectSubagent(record);return;}if(node.userData.agentId){latest.current.onSelectAgent(node.userData.agentId);return;}if(node.userData.room){latest.current.onRoom(node.userData.room);return;}node=node.parent;}}
    };
    const onKey=(e:KeyboardEvent)=>{if(e.key==='0'){reset();e.preventDefault();}if(e.key==='+'||e.key==='-'||e.key==='='){camera.position.sub(controls.target).multiplyScalar(e.key==='-'?1.1:.9).add(controls.target);controls.update();render();e.preventDefault();}};
    const lost=(e:Event)=>{e.preventDefault();stop();setMoving(0);setFailure('The 3D graphics connection was interrupted. Return to the original office, then reopen 3D.');};
    renderer.domElement.addEventListener('pointerdown',pointerDown);renderer.domElement.addEventListener('pointerup',pointerUp);renderer.domElement.addEventListener('keydown',onKey);renderer.domElement.addEventListener('webglcontextlost',lost);
    document.addEventListener('visibilitychange',onVisibility);resize();controls.update();setReady(true);
    return()=>{disposed=true;stop();reduced.removeEventListener('change',onMotion);runtime.current=null;observer.disconnect();controls.removeEventListener('change',render);controls.dispose();document.removeEventListener('visibilitychange',onVisibility);renderer.domElement.removeEventListener('pointerdown',pointerDown);renderer.domElement.removeEventListener('pointerup',pointerUp);renderer.domElement.removeEventListener('keydown',onKey);renderer.domElement.removeEventListener('webglcontextlost',lost);disposeTree(scene);renderer.dispose();renderer.domElement.remove();};
  },[project.id]);
  // The parent passes fresh arrays on every render; rebuild people only when something shown has changed.
  const active=new Map<string,string>();for(const session of sessions.filter(s=>s.projectId===project.id))for(const id of session.agentIds)active.set(id,session.kind);
  const visible=project.agents.slice(page*12,(page+1)*12);
  const sceneKey=JSON.stringify([project.id,page,visible.map(a=>[a.id,a.name,active.get(a.id),agentStates[a.id]]),selectedAgent,delegated.items.map(d=>[d.id,d.parentAgentId,d.description,d.status]),selectedSubagent]);
  useEffect(()=>{
    const r=runtime.current;if(!r)return;
    r.stop();const previous=new Map(r.actors);r.actors.clear();disposeTree(r.people);r.people.clear();const failed:string[]=[];
    const home=[[-11,-1.8],[-8,-1.8],[-4.5,-1.8],[-2,-1.8],[2,-1.8],[8,-1.8],[11,-1.8],[-11,8],[-7,8],[7,8],[10,8],[12,8]];
    const legOf=(place:CampusPlace):CampusSeatLeg|undefined=>place.seat?{seat:place.seat,approach:{x:place.x,z:place.z}}:undefined;
    const queued=new Map<string,number>();
    const requests:CampusPlaceRequest[]=visible.map((agent,index)=>{
      const room=active.get(agent.id);let [x,z]=home[index];
      if(room){const slot=queued.get(room)??0;queued.set(room,slot+1);const spot=CAMPUS_ROOMS.find(item=>item.kind===room)!;x=spot.x-2.4+(slot%4)*1.6;z=spot.z+2.6+Math.floor(slot/4)*.85;}
      const last=previous.get(agent.id)?.place;
      return {id:agent.id,stand:{x,z},room,current:last?.seat&&{seat:last.seat,approach:{x:last.x,z:last.z}}};
    });
    const childSlots=new Map<string,number>();
    for(const record of delegated.items){
      const parent=requests.find(item=>item.id===record.parentAgentId);if(!parent)continue;
      const slot=childSlots.get(record.parentAgentId)??0;childSlots.set(record.parentAgentId,slot+1);
      const angle=slot*Math.PI/3,radius=1.2+Math.floor(slot/6)*.8;
      requests.push({id:'child:'+record.id,stand:{x:parent.stand.x+Math.cos(angle)*radius,z:parent.stand.z+Math.sin(angle)*radius}});
    }
    // Places depend only on who is here and which room they are in, not on status or selection.
    const planKey=JSON.stringify(requests.map(({id,stand,room})=>[id,stand,room]));
    const replanned=r.plan.key!==planKey;
    if(replanned)r.plan={key:planKey,places:planCampusPlaces(requests,r.seats,r.obstacles)};
    const add=(key:string,name:string,person:THREE.Group,order:number)=>{
      const place=r.plan.places.get(key)!,before=previous.get(key),end=place.seat??place;
      const actor:Actor={key,name,person,place,position:{x:end.x,z:end.z},heading:-.25,walker:null};
      if(before){
        const unmoved=before.place.seat===place.seat&&before.place.x===place.x&&before.place.z===place.z;
        // Same destination: carry on exactly as before, including how long it has already waited.
        if(unmoved)Object.assign(actor,{position:before.position,heading:before.heading,walker:before.walker});
        // The crowd changed, so whatever stopped this agent may be gone: let it try again.
        if(unmoved&&replanned&&actor.walker)Object.assign(actor.walker,{parked:false,wait:0,waited:0});
        if(!unmoved){
          const rise=before.walker?campusSeatLeg(before.walker):legOf(before.place);
          const walker=createCampusWalker(before.position,place,r.obstacles,order,{rise,sit:legOf(place)});
          if(walker)Object.assign(actor,{position:before.position,heading:before.heading,walker});else failed.push(name);
        }
      }
      r.actors.set(key,actor);r.people.add(person);r.place(actor);
    };
    const mark=(person:THREE.Group,text:string,background:string,y:number,width:number,height:number,color:string,outer:number)=>{
      const name=label(text,background);name.position.set(0,y,0);name.scale.set(width,height,1);person.add(name);
      const ring=new THREE.Mesh(new THREE.RingGeometry(.38,outer,32),new THREE.MeshBasicMaterial({color,side:THREE.DoubleSide}));ring.rotation.x=-Math.PI/2;ring.position.y=.025;person.add(ring);
    };
    visible.forEach((agent,index)=>{
      const person=createCampusPerson(page*12+index);person.userData.agentId=agent.id;
      const state=active.get(agent.id)==='planning'?'Planning':statusText(agentStates[agent.id]??'idle'),selected=selectedAgent===agent.id;
      mark(person,`${agent.name} · ${state}`,selected?'#685438':'#202923',2.35,3.2,.6,selected?'#ffcf7d':state==='Working'?'#9cbf8d':'#a9a99b',.46);
      add(agent.id,agent.name,person,index);
    });
    delegated.items.forEach((record,index)=>{
      const key='child:'+record.id;if(!r.plan.places.has(key))return;
      const person=createCampusPerson(index+20);person.scale.setScalar(.78);person.userData.subagentId=record.id;person.userData.agentId=record.parentAgentId;
      const running=record.status==='running',selected=selectedSubagent===record.id;
      mark(person,`${record.description} · ${running?'Working':'Status unavailable'}`,selected?'#685438':'#29434b',2.4,4,.65,selected?'#ffcf7d':running?'#83b8c5':'#a5a49d',.47);
      add(key,record.description,person,visible.length+index);
    });
    setUnreachable(failed);r.start();
  },[ready,sceneKey]);
  useEffect(()=>{
    const r=runtime.current;if(!r)return;let active=true;setGalleryImages(0);disposeTree(r.gallery);r.gallery.clear();
    const recent=artifacts.slice(0,3);
    for(let index=0;index<3;index++){
      const artifact=recent[index],canvas=document.createElement('canvas');canvas.width=512;canvas.height=512;
      const ctx=canvas.getContext('2d')!;ctx.fillStyle='#202d29';ctx.fillRect(0,0,512,512);
      ctx.fillStyle='#a7bb99';ctx.fillRect(38,40,54,5);ctx.font='22px system-ui';ctx.fillText(artifact?artifact.kind.toUpperCase():'PROJECT GALLERY',38,95);
      ctx.fillStyle='#f0e7d7';ctx.font='500 38px system-ui';
      const text=artifact?.title??(index===0?galleryMessage:'Space for your next result');
      const words=text.split(/\s+/);let line='',row=0;
      for(const word of words){const candidate=line?line+' '+word:word;if(ctx.measureText(candidate).width>430&&line){ctx.fillText(line,38,170+row*52,430);row++;line=word;if(row>=4)break;}else line=candidate;}
      if(row<4)ctx.fillText(line,38,170+row*52,430);
      ctx.fillStyle='#a7bb99';ctx.font='22px system-ui';ctx.fillText(artifact?'Open result ↗':'Published by this project',38,450,430);
      const map=new THREE.CanvasTexture(canvas);map.colorSpace=THREE.SRGBColorSpace;
      const panel=new THREE.Mesh(new THREE.PlaneGeometry(1.21,1.21),new THREE.MeshBasicMaterial({map}));const room=CAMPUS_ROOMS.find(room=>room.kind==='results')!;panel.position.set(room.x-2.6+index*2.6,1.55,room.z-2.80);
      if(artifact)panel.userData.artifactId=artifact.id;else panel.userData.room='results';r.gallery.add(panel);
      if(artifact?.kind==='image')void api.getArtifactThumbnail(project.id,artifact.id).then(async thumbnail=>{
        if(!active||runtime.current!==r)return;
        const image=new Image();image.src=thumbnail.dataUrl;await image.decode();
        if(!active||runtime.current!==r)return;
        ctx.fillStyle='#202d29';ctx.fillRect(0,0,512,512);
        const scale=Math.min(464/image.naturalWidth,366/image.naturalHeight),width=image.naturalWidth*scale,height=image.naturalHeight*scale;
        ctx.drawImage(image,(512-width)/2,24+(366-height)/2,width,height);
        ctx.fillStyle='#f0e7d7';ctx.font='500 26px system-ui';ctx.fillText(artifact.title,24,430,464);
        ctx.fillStyle='#a7bb99';ctx.font='20px system-ui';ctx.fillText('Open image ↗',24,474,464);
        map.needsUpdate=true;setGalleryImages(count=>count+1);r.render();
      }).catch(()=>{/* Keep the title card when this image cannot be decoded. */});
    }r.render();return()=>{active=false;};
  },[ready,artifacts,galleryMessage,project.id]);
  function zoom(factor:number){const r=runtime.current;if(!r)return;const offset=r.camera.position.clone().sub(r.controls.target);offset.setLength(THREE.MathUtils.clamp(offset.length()*factor,10,85));r.camera.position.copy(r.controls.target).add(offset);r.controls.update();r.render();}
  return <section className="campus3d" aria-label="3D campus" data-ready={ready&&!failure} data-subagents={delegated.items.length} data-gallery-results={Math.min(3,artifacts.length)} data-gallery-images={galleryImages}>
    <header className="campus3dToolbar"><div><strong>{project.name}</strong><span>3D campus · {project.agents.length} agents</span></div><div><button onClick={()=>setRoster(v=>!v)} aria-expanded={roster}>People</button><button onClick={()=>setDelegatesOpen(v=>!v)} aria-expanded={delegatesOpen}>Delegated work ({delegated.total})</button><button onClick={()=>setGalleryOpen(v=>!v)} aria-expanded={galleryOpen}>Gallery ({artifacts.length})</button><button onClick={()=>runtime.current?.reset()}>Reset camera</button><button aria-label="Zoom out 3D" onClick={()=>zoom(1.15)}>−</button><button aria-label="Zoom in 3D" onClick={()=>zoom(.85)}>+</button></div></header>
    <div className="campus3dStage" ref={host} />
    {failure&&<div className="campus3dFallback" role="alert"><p>{failure}</p><button onClick={onFallback}>Open original office</button></div>}
    {!failure&&<div className="campus3dMotion" role="status">{blocked?`${moving?`${moving} travelling · `:''}Stopped, path blocked: ${blocked}`:trafficWaiting?`${trafficWaiting} waiting for a clear path · ${moving} travelling`:moving?`${moving} walking to their workspace`:unreachable.length?`Placed directly: route unavailable for ${unreachable.join(', ')}`:'Everyone is in place'}</div>}
    {!failure&&<div className="campus3dHint">Drag to orbit · Right-drag to pan · Scroll to zoom</div>}
    {pages>1&&<nav className="campus3dWings" aria-label="3D wings"><button disabled={page===0} onClick={()=>setWing(page-1)}>Previous wing</button><span>Wing {page+1} / {pages}</span><button disabled={page+1===pages} onClick={()=>setWing(page+1)}>Next wing</button></nav>}
    <nav className="campus3dRooms" aria-label="Campus rooms">{CAMPUS_ROOMS.map(room=><button key={room.id} onClick={()=>onRoom(room.kind)}>{room.label}</button>)}</nav>
    {delegatesOpen&&<aside className="campus3dPeople campus3dDelegates" aria-label="3D delegated work"><header><strong>This wing · {delegated.total} tasks</strong><button onClick={()=>setDelegatesOpen(false)}>Close delegated work</button></header>
      {!delegated.total&&<p>No active delegated work reported in this wing.</p>}
      {delegated.items.map(record=><button key={record.id} data-subagent-id={record.id} data-status={record.status} aria-label={`Subagent ${record.description}`} aria-pressed={selectedSubagent===record.id} onClick={()=>onSelectSubagent(record)}><strong>{record.description}</strong><span>For {project.agents.find(a=>a.id===record.parentAgentId)?.name} · {record.status==='running'?'Working':'Status unavailable'}</span></button>)}
      {delegated.pages>1&&<nav aria-label="3D delegated pages"><button disabled={delegated.page===0} onClick={()=>setDelegatePage(delegated.page-1)}>Previous tasks</button><span>{delegated.page+1} / {delegated.pages}</span><button disabled={delegated.page+1>=delegated.pages} onClick={()=>setDelegatePage(delegated.page+1)}>Next tasks</button></nav>}
    </aside>}
    {galleryOpen&&<aside className="campus3dPeople campus3dGallery" aria-label="3D gallery results"><header><strong>Published results</strong><button onClick={()=>setGalleryOpen(false)}>Close gallery</button></header><button onClick={()=>setGalleryRevision(v=>v+1)}>Refresh gallery</button>
      {galleryMessage&&<p role="status">{galleryMessage}</p>}
      {artifacts.slice(0,20).map(artifact=><button key={artifact.id} onClick={()=>void openGalleryArtifact(artifact.id)}><strong>{artifact.title}</strong><span>{artifact.kind} · Open preview</span></button>)}
      <button onClick={()=>onRoom('results')}>View all project results</button>
    </aside>}
    {roster&&<aside className="campus3dPeople" aria-label="Campus people"><header><strong>Project team</strong><button onClick={()=>setRoster(false)}>Close people</button></header>{project.agents.map(agent=><button key={agent.id} aria-pressed={agent.id===selectedAgent} onClick={()=>{onSelectAgent(agent.id);setRoster(false);}}><strong>{agent.name}</strong><span>{statusText(agentStates[agent.id]??'idle')}</span></button>)}</aside>}
  </section>;
}
