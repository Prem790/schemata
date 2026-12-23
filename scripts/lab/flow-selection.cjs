// Offline relationship selection. A use case orders steps but cannot prove calls.
module.exports=function select(graph,flows,evidence=[]){
 const parts=new Map(graph.parts.map(p=>[p.id,p]));
 const actor=id=>parts.get(id)?.kind==="actor";
 const code=id=>parts.get(id)?.kind==="code";
 const key=e=>JSON.stringify([e.from,e.to]);
 const links=new Map(),hidden=[];
 const find=(from,to)=>links.get(key({from,to}));
 const generic=s=>/^(uses|passes data|depends on|calls)$/i.test(s);
 for(const raw of graph.edges){
  const {from,to}=raw;
  if(!parts.has(from)||!parts.has(to)||from===to||actor(to))continue;
  const site=evidence.find(x=>x.from===from&&x.id===to);
  if(!code(to)&&!site){hidden.push({...raw,reason:"No matching call site"});continue}
  let label=raw.label;
  const indirect=site?.signal.role==="HTTP"&&/hardware|device|camera/i.test(parts.get(to).description);
  if(site?.signal.role==="HTTP"&&!indirect)label="sends HTTP";
  if(site?.signal.role==="Remote driver")label="connects to";
  links.set(key(raw),{...raw,label,source:indirect||actor(from)?"inferred":site?"code":raw.source,secondary:false});
 }
 const score=f=>3*Number(/\b(request|run|serving|route|send|execute)\b/i.test(f.title))
  -3*Number(/fail|error|diagnos|helper|start|generat|authentic/i.test(f.title));
 const choices=flows.filter(f=>actor(f.steps[0]?.part)&&code(f.steps[1]?.part))
  .sort((a,b)=>score(b)-score(a));
 const primary=[],chosen=new Set(),seen=new Set();
 const add=e=>{chosen.add(key(e));seen.add(e.from);seen.add(e.to)};
 const flow=choices[0];
 if(flow){
  const start=flow.steps[0].part;
  primary.push(start);seen.add(start);
  for(const s of flow.steps.slice(1)){
   const to=s.part;
   if(!code(to))break;
   if(seen.has(to))continue;
   const from=primary.at(-1);
   let edge=find(from,to);
   if(!edge&&actor(from)){
    const via=[...links.values()].find(e=>e.from===from&&find(e.to,to)&&!generic(e.label));
    if(via){add(via);primary.push(via.to);edge=find(via.to,to)}
    else{
     const request=/request|http/i.test(flow.steps[0].action);
     edge={from,to,label:request?"sends request":"invokes",source:"inferred"};
     links.set(key(edge),edge);
    }
   }
   // Prefer siblings to an unsupported or vague sequential call.
   if(!edge||generic(edge.label)){
    const parent=primary.slice(1,-1).reverse().find(id=>find(id,to));
    if(parent){primary.splice(primary.indexOf(parent)+1);edge=find(parent,to)}
   }
   if(!edge){
    const via=[...links.values()].filter(e=>e.from===from&&code(e.to)&&!seen.has(e.to)&&find(e.to,to));
    if(via.length!==1)break;
    add(via[0]);primary.push(via[0].to);edge=find(via[0].to,to);
   }
   add(edge);primary.push(to);
  }
  const end=evidence.filter(x=>x.from===primary.at(-1)&&find(x.from,x.id));
  if(end.length===1){add(find(end[0].from,end[0].id));primary.push(end[0].id)}
 }
 // Only infer delegation when the description names the target in a delegation clause.
 for(const p of parts.values())for(const q of parts.values()){
  if(p===q||!code(p.id)||!code(q.id)||find(p.id,q.id)||q.label.trim().split(/\s+/).length<2)continue;
  const clause=p.description?.split(/delegat\w* to /i)[1]?.split(/[.,;]/)[0];
  if(clause?.toLowerCase().includes(q.label.toLowerCase())){
   const e={from:p.id,to:q.id,label:"delegates to",source:"inferred"};
   links.set(key(e),e);
  }
 }
 // A short setup path can branch into a longer operation shared with another
 // entry point. Require an existing code link and a fully linked suffix.
 if(primary.length&&code(primary.at(-1))){
  const options=[];
  for(const other of choices.slice(1)){
   const ids=other.steps.map(s=>s.part);
   for(let j=1;j<ids.length-1;j++){
    const tail=ids.slice(j);
    if(new Set(tail).size!==tail.length||tail.some(id=>!code(id)||seen.has(id)))continue;
    if(!tail.slice(1).every((id,k)=>find(tail[k],id)?.source==="code"))continue;
    for(let i=1;i<primary.length;i++){
     const bridge=find(primary[i],tail[0]);
     if(bridge?.source!=="code"||! /^(wires|runs|dispatches|invokes|executes|launches)\b/i.test(bridge.label))continue;
     const path=primary.slice(0,i+1).concat(tail);
     if(path.length>primary.length)options.push(path);
    }
   }
  }
  const best=options.sort((a,b)=>b.length-a.length)[0];
  if(best){
   primary.splice(0,primary.length,...best);
   const delegates=[...links.values()].filter(e=>e.from===primary.at(-1)&&e.label==="delegates to"&&!primary.includes(e.to));
   if(delegates.length===1)primary.push(delegates[0].to);
   primary.slice(1).forEach((id,i)=>add(find(primary[i],id)));
  }
 }
 // Connect remaining components once. Keep other dependencies for inspection.
 const candidates=[...links.values()];
 const weight=e=>5*Number(!generic(e.label)&&e.label!=="imports")+2*Number(e.source==="code")+Number(primary.includes(e.from))+Number(/^prepares/i.test(e.label));
 candidates.sort((a,b)=>weight(b)-weight(a));
 for(const e of candidates)if(actor(e.from)&&!seen.has(e.from))add(e);
 for(;;){
  const next=candidates.find(e=>seen.has(e.from)&&!seen.has(e.to))
   ||candidates.find(e=>!seen.has(e.from)&&seen.has(e.to))
   ||candidates.find(e=>!seen.has(e.from));
  if(!next)break;
  add(next);
 }
 // Join independently reached entry points without introducing cycles.
 const components=new Map([...parts.keys()].map(id=>[id,id]));
 function merge(e){
  const a=components.get(e.from),b=components.get(e.to);
  if(a===b)return;
  for(const [id,c] of components)if(c===b)components.set(id,a);
  add(e);
 }
 for(const e of candidates)if(chosen.has(key(e)))merge(e);
 for(const e of candidates)if(code(e.from)&&code(e.to))merge(e);
 const edges=[];
 for(const e of links.values()){
  if(!chosen.has(key(e))){hidden.push({...e,reason:"Outside overview"});continue}
  const i=primary.indexOf(e.from);
  const main=i>=0&&primary[i+1]===e.to;
  let label=e.label==="uses"?(actor(e.from)?"invokes":e.source==="code"?"imports":"uses"):e.label;
  if(main&&label==="imports"){
   const target=parts.get(e.to).label;
   const actions=flow.steps.map(s=>s.action).join(" ");
   if(/rout/i.test(target)&&/routes? the request/i.test(actions))label="routes request";
   if(/encod/i.test(target)&&/convert|encod/i.test(actions))label="encodes result";
  }
  edges.push({...e,label,primary:main});
 }
 return {graph:{...graph,edges},primary,title:flow?.title||"Overview",hidden};
};
