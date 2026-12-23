// Phase views keep the overview coordinates. A component can expand to several
// operations, including repeated visits to the same module in different phases.
const phases={
 setup:["Initialization","#6941b8"],run:["Execution","#155ac8"],
 finish:["Completion","#007761"],error:["Failure paths","#b13b33"],alt:["Alternative","#975312"]
};
const human=s=>s.replace(/([a-z])([A-Z])/g,"$1 $2").replace(/[_.]+/g," ").trim();
function classify(t){
 const verb=human(t.op).toLowerCase(),scope=human(t.scope).toLowerCase();
 if(t.kind==="raise")return "error";
 if(t.kind==="return")return /^(response|result|output)$/.test(verb)?"finish":null;
 if(/\.listen\.apply\(/.test(t.snippet)||/^(?:with |return )?[A-Z]\w*\(/.test(t.snippet)||/^with .*\.[A-Z]\w*\(/.test(t.snippet))return "setup";
 if(/^(end|terminate session|cleanup|build response|serialize response|dispatch hook|finalize|finish|write response|send response)$/.test(verb))return "finish";
 if(/^(create server|listen|mixin|initialize|register|configure|create session)$/.test(verb)||/\b(init|setup|initialize|factory)\b/.test(scope))return "setup";
 if(/^[A-Z]/.test(t.op)||t.op==="call")return null;
 if(/^(handle|dispatch|run|execute|request|call|run all|send|urlopen|process|prepare request)$/.test(verb)||/^(run|solve|execute|invoke|process|dispatch) /.test(verb))return "run";
 return null;
}
function views(plan,events,flows=[]){
 const {graph:g,primary}=plan;
 const part=id=>g.parts.find(p=>p.id===id);
 const code=id=>part(id)?.kind==="code";
 const anchor=(e)=>e.proof||plan.evidence.find(s=>s.from===e.from&&s.id===e.to)?.signal;
 const match=(t,e)=>anchor(e)?.file===t.file&&anchor(e)?.line===t.line;
 const proof=t=>g.edges.find(e=>match(t,e));
 const focus=events.filter(t=>code(t.id)).map(t=>({...t,phase:classify(t)}));
 const spine=primary.filter(code);
 const relevant=t=>spine.includes(t.id)||g.edges.some(e=>spine.includes(e.from)&&e.to===t.id);
 const entry=t=>primary.indexOf(t.id);
 const priority=t=>Number(!!proof(t))*8+Number(!!proof(t)?.primary)*7+Number(spine.includes(t.id))*4
  +Number(/^(?:run|execute|handle|request|send|process|__call__|run_all|prepare_request|end|build_response|serialize_response|terminate_session)$/.test(t.op))*3
  -Number(/test|dry.?run|redirect|fallback|mock/i.test(t.scope))*5;
 function pick(rows,n,key=t=>t.id+"|"+t.scope+"|"+t.op){
  const seen=new Set(),result=[];
  for(const t of [...rows].sort((a,b)=>priority(b)-priority(a)||a.line-b.line)){
   const k=key(t);
   if(!seen.has(k)){seen.add(k);result.push(t)}
   if(result.length===n)break;
  }
  return result;
 }
 const byPath=(a,b)=>(entry(a)<0?Infinity:entry(a))-(entry(b)<0?Infinity:entry(b))||a.line-b.line;
 const runs=[];
 for(const id of spine){
  const local=focus.filter(t=>t.id===id&&t.phase==="run"&&!/^(?:get|put|options|patch|head|delete|post)$/i.test(t.scope));
  const ranked=pick(local,local.length).filter(t=>proof(t)||/^(?:handle|send|execute|__call__|request|_?(?:run|prepare|invoke|dispatch)_\w+)$/.test(t.op));
  const first=ranked.find(t=>proof(t)||/^(?:__call__|execute|request|run_all)$/.test(t.op))||ranked[0];
  if(!first)continue;
  const chosen=ranked.filter(t=>t.scope===first.scope||t.scope.split(".").at(-1)===first.op&&first.op!==first.scope.split(".").at(-1)&&t.scope.split(".")[0]===first.scope.split(".")[0]);
  if(!proof(first)&&!/^(__call__|execute|request|run_all)$/.test(first.op))continue;
  const incoming=runs.at(-1)?.op;
  const invoke=ranked.find(t=>t.scope.endsWith("."+incoming)&&ranked.some(x=>x.scope.endsWith("."+t.op)&&x.op===incoming)&&t.op!==incoming);
  if(invoke){
   runs.push(invoke);
   const dispatch=ranked.find(t=>t.scope.endsWith("."+invoke.op)&&t.op===incoming);
   if(dispatch)runs.push(dispatch);
  }
  const parent=ranked.find(t=>t.op===first.op&&t.scope!==first.scope&&t.scope.split(".")[0]===first.scope.split(".")[0]&&t.scope.endsWith("."+incoming));
  if(parent)runs.push(...ranked.filter(t=>t.scope===parent.scope).sort((a,b)=>a.line-b.line));
  runs.push(...chosen.filter(t=>t!==invoke&&!runs.includes(t)).slice(0,3).sort((a,b)=>a.line-b.line));
 }
 const operational=pick(runs,8).sort((a,b)=>entry(a)-entry(b)||runs.indexOf(a)-runs.indexOf(b));
 const contexts=new Set(operational.map(t=>t.id+":"+t.scope));
 const finished=focus.filter(t=>t.phase==="finish"&&relevant(t)&&
  (contexts.has(t.id+":"+t.scope)||/^(?:end|build_response|serialize_response)$/.test(t.op)||operational.some(o=>o.id===t.id&&o.scope.split(".")[0]===t.scope.split(".")[0]&&t.op==="terminate_session")));
 const finish=pick(finished.filter(t=>t.op!=="end"||/\(\s*[^)]/.test(t.snippet)),4,t=>t.id+"|"+t.op)
  .sort((a,b)=>entry(b)-entry(a)||a.line-b.line);
 const setup=pick(focus.filter(t=>t.phase==="setup"&&(spine.includes(t.id)||g.edges.some(e=>e.from===t.id&&spine.includes(e.to)&&g.edges.some(x=>x.to===e.from&&part(x.from)?.kind==="actor")&&e.proof?.kind==="binding"))&&(proof(t)||/\.listen\.apply/.test(t.snippet)||/^(?:create_session|listen|initialize|configure)$/.test(t.op))),7,t=>t.id+"|"+t.scope+"|"+t.op).sort((a,b)=>Number(g.edges.some(e=>e.from===b.id&&spine.includes(e.to)&&!spine.includes(b.id)))-Number(g.edges.some(e=>e.from===a.id&&spine.includes(e.to)&&!spine.includes(a.id)))||byPath(a,b));
 const errors=focus.filter(t=>t.phase==="error"&&relevant(t)&&!/^(?:NotImplementedError|SystemExit)$/.test(t.op));
 const close=errors.filter(t=>contexts.has(t.id+":"+t.scope)||finish.some(f=>f.id===t.id&&f.op===t.scope.split(".").at(-1)));
 const failure=pick(close.length?close:errors.filter(t=>/err\b/.test(t.snippet)&&/^(next|done|callback)$/.test(t.op)),5,t=>t.id+"|"+t.op).sort(byPath);
 const result=[];
 function add(name,phase,rows,description,actor){
  if(!rows.length)return;
  const ids=new Set(rows.map(t=>t.id));
  if(actor)ids.add(actor);
  const active=[],edgePhases={};
  // A local helper can implement a selected operation (e.g. serialization).
  // Resolve one level only, with an unambiguous definition in the same file.
  for(const [i,e] of g.edges.entries()){
   const site=focus.find(t=>match(t,e));
   const step=rows.find(t=>match(t,e))||site&&rows.find(t=>t.kind==="call"&&t.file===site.file&&
    t.op===site.scope.split(".").at(-1)&&new Set(focus.filter(x=>x.file===t.file&&x.scope.split(".").at(-1)===t.op).map(x=>x.scope)).size===1&&
    site.phase!=="setup"&&site.phase!=="error"&&!(site.phase==="finish"&&t.phase==="run")&&
    (t.snippet.includes("self."+t.op+"(")||t.snippet.includes("this."+t.op+"(")||!t.snippet.includes("."+t.op+"(")));
   if(step||e.from===actor&&ids.has(e.to)){
    active.push(i);ids.add(e.to);edgePhases[i]=step?.phase||phase;
   }
  }
  const nodes=[...ids].map(id=>{
   const steps=rows.filter(t=>t.id===id);
   return {id,phase:steps[0]?.phase||edgePhases[active.find(i=>g.edges[i].to===id)]||phase,steps};
  });
  result.push({name,phase,rows,nodes,active,edgePhases,description});
 }
 add(plan.title,"run",[...operational,...finish],"Highlighted operations include conditional branches. Completion can revisit earlier components.",primary[0]);
 add("Initialization","setup",setup,"Construction and registration sites. These can run at startup or when a resource is first needed.");
 add("Completion","finish",finish,"Return, response and cleanup operations. Some only run for specific outcomes.");
 // Use saved alternate use cases as hints. Only show steps backed by a local operation.
 for(const f of flows){
  if(f.title===plan.title||/fail|error|start|helper|diagnos/i.test(f.title))continue;
  const path=[...new Set(f.steps.map(s=>s.part).filter(code))];
  if(path.length<2||!part(f.steps[0].part)||code(f.steps[0].part))continue;
  const terms=human(f.title).toLowerCase().split(" ").filter(s=>s.length>=4&&!/^(generating|request|handling|serving|serve|over|execute)$/.test(s)).map(s=>s.slice(0,4));
  const candidates=focus.filter(t=>path.includes(t.id)&&t.kind==="call"&&t.phase!=="setup"&&!/^(?:is|has)[A-Z]/.test(t.op));
  const selected=candidates.filter(t=>terms.some(w=>human(t.scope+" "+t.op+" "+(proof(t)?part(proof(t).to).label:"")).toLowerCase().includes(w))&&(proof(t)||terms.some(w=>t.op.toLowerCase().split("_").some(s=>s.startsWith(w)))));
  const tied=candidates.filter(t=>proof(t)&&path.includes(proof(t).to));
  const rows=pick(selected.length?selected:tied,4,t=>t.id+t.scope).filter(t=>proof(t)||!selected.some(x=>proof(x)&&x.id===t.id&&x.scope===t.scope)).sort((a,b)=>Number(!proof(a))-Number(!proof(b))||Number(proof(b)?.to===a.id)-Number(proof(a)?.to===b.id));
  if(tied.length&&rows.some(t=>proof(t)))for(let i=rows.length-1;i>=0;i--)if(!proof(rows[i])&&/^_/.test(rows[i].op))rows.splice(i,1);
  if((selected.length||/generat/i.test(f.title))&&rows.length&&(terms.length===0||selected.length||rows.some(t=>path.indexOf(t.id)<path.indexOf(proof(t)?.to))))add(f.title,"alt",rows.map(t=>({...t,phase:"alt"})),"Source matches for an alternative use case. Only the supported portion is shown.");
 }
 // Distinct caller-led branches with one or more anchored calls.
 for(const e of g.edges.filter(e=>part(e.from)?.kind==="actor"&&e.from!==primary[0])){
  const ids=new Set([e.from,e.to]),rows=[];
  let at=e.to;
  while(rows.length<4){
   const options=g.edges.filter(x=>x.from===at&&!ids.has(x.to)&&anchor(x)&&x.proof?.kind!=="import");
   const t=options.map(x=>focus.find(t=>match(t,x)&&t.kind==="call")).filter(Boolean)
    .sort((a,b)=>Number(b.phase==="run")-Number(a.phase==="run")||priority(b)-priority(a))[0];
   if(!t)break;
   rows.push({...t,phase:"alt"});
   at=proof(t).to;ids.add(at);
   if(spine.includes(at))break;
  }
  if(rows.some(t=>!setup.some(s=>s.file===t.file&&s.line===t.line)))add(part(e.from).label,"alt",rows,"An alternative entry point and the first source-backed operations it reaches.",e.from);
 }
 add("Failure paths","error",failure,"Each raise or error callback below is an independent example.");
 return result;
}
module.exports={views,phases,classify,human};
