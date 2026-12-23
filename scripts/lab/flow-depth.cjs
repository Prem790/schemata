// Enrich the existing overview with source-backed implementation relationships.
const select=require("./flow-selection.cjs");
const words=s=>s.replace(/_/g," ").replace(/([a-z])([A-Z])/g,"$1 $2").trim();
const pair=(a,b)=>JSON.stringify([a,b]);
const direct=f=>["call","binding"].includes(f.kind);
const rank=f=>10*Number(direct(f))+5*Number(f.kind!=="import")+2*Number(!f.symbol.startsWith("_"))+Number(/^[a-z]/.test(f.symbol));
function deepen(input,flows,sites,records){
 const plan=select(input,flows,sites),g=structuredClone(plan.graph);
 const facts=records.map(f=>({...f})),primary=[...plan.primary],evidence=[...sites];
 const part=id=>g.parts.find(p=>p.id===id);
 const links=(a,b)=>facts.filter(f=>f.from===a&&f.to===b).sort((x,y)=>rank(y)-rank(x));
 const edge=(a,b)=>g.edges.find(e=>e.from===a&&e.to===b);
 const hide=e=>{
  g.edges=g.edges.filter(x=>x!==e);
  plan.hidden.push({...e,reason:"Replaced by more specific evidence"});
 };
 const attach=(a,b,label,proof)=>{
  if(!proof||a===b)return;
  const e=edge(a,b)||{from:a,to:b};
  if(!edge(a,b))g.edges.push(e);
  Object.assign(e,{label,proof,source:direct(proof)||proof.kind==="import"?"code":"inferred"});
 };
 const splice=(a,b,id)=>{
  const i=primary.indexOf(a);
  if(i>=0&&primary[i+1]===b)primary.splice(i+1,0,id);
 };
 const caller=f=>f.from&&f.kind==="call"&&/^[A-Z]/.test(f.symbol);
 const candidates=[];
 for(const file of new Set(facts.filter(f=>caller(f)&&!f.to&&!f.target.startsWith("pkg:")).map(f=>f.target))){
  const ins=facts.filter(f=>caller(f)&&f.target===file);
  const out=facts.filter(f=>f.file===file&&f.to&&["call","interface"].includes(f.kind));
  for(const symbol of new Set(ins.map(f=>f.symbol))){
   const calls=ins.filter(f=>f.symbol===symbol);
   if(!calls.some(c=>c.detail>0)||new Set(calls.map(f=>f.from)).size<2||!out.length)continue;
   const bridge=calls.some(f=>out.some(o=>edge(f.from,o.to)?.primary&&direct(o)&&!o.symbol.startsWith("_")));
   const dispatch=new Set(out.filter(f=>f.kind==="interface").map(f=>f.to)).size>=2;
   if(bridge||dispatch)candidates.push({file,symbol,calls,out,bridge});
  }
 }
 // Limit additions to shared coordinators. One class per source file.
 const promoted=new Set();
 for(const {file,symbol,calls,out,bridge} of candidates.sort((a,b)=>Number(b.bridge)-Number(a.bridge)||b.calls.length-a.calls.length)){
  if(promoted.size>=2||promoted.has(file))continue;
  const incoming=[...new Map(calls.map(f=>[f.from,f])).values()].sort((a,b)=>Number(primary.includes(b.from))-Number(primary.includes(a.from)));
  const first=incoming.find(f=>out.some(o=>edge(f.from,o.to)?.primary))||incoming[0];
  const targets=[...new Set(out.filter(o=>o.to!==first.from).map(o=>o.to))].filter(t=>bridge?edge(first.from,t)?.primary:out.some(f=>f.to===t&&f.kind==="interface"&&f.symbol!=="supports"));
  if(!targets.length)continue;
  const id="coord-"+file;
  promoted.add(file);
  g.parts.push({id,kind:"code",group:part(first.from).group,label:words(symbol),main:file,paths:[file],fileCount:1,
   description:symbol+" is constructed by "+incoming.map(f=>part(f.from).label).join(", ")+". The file also references "+targets.map(t=>part(t).label).join(", ")+"."});
  for(const f of facts){if(f.file===file)f.from=id;if(f.target===file)f.to=id}
  for(const f of [first,...incoming.filter(f=>f!==first&&part(f.from).group===part(first.from).group)].slice(0,2))attach(f.from,id,"creates",f);
  for(const t of targets){
   const old=edge(first.from,t);
   if(old){splice(first.from,t,id);hide(old)}
   const proof=links(id,t).sort((a,b)=>Number(/^can_/.test(a.symbol))-Number(/^can_/.test(b.symbol))||a.line-b.line).find(f=>bridge?direct(f):f.kind==="interface");
   if(proof)attach(id,t,words(proof.symbol).slice(0,19),proof);
  }
 }
 // Surface package boundaries when code actually constructs a dispatcher or starts a server.
 for(const f of facts.filter(f=>f.from&&f.target.startsWith("pkg:")&&direct(f))){
  const dispatch=facts.find(x=>x.file===f.file&&x.target===f.target&&x.kind==="receiver"&&/^(handle|dispatch|route)$/.test(x.symbol));
  if(!dispatch&&!/^createServer$/i.test(f.symbol))continue;
  const id=f.target;
  if(part(id))continue;
  const group="runtime-packages";
  if(!g.groups.some(t=>t.id===group))g.groups.push({id:group,label:"Runtime dependencies",kind:"external",layer:"external"});
  const proof=dispatch||f;
  g.parts.push({id,group,label:id.slice(4),kind:"external",main:null,paths:[],fileCount:0,description:"Imported runtime dependency. "+proof.snippet});
  evidence.push({id,from:f.from,signal:{file:proof.file,line:proof.line,call:proof.snippet}});
  attach(f.from,id,dispatch?"dispatches":"creates server",proof);
  if(dispatch&&primary.at(-2)===f.from)primary.splice(-1,1,id);
 }
 // Replace generic or misleading verbs with the operation observed in the source.
 for(const e of [...g.edges]){
  if(e.proof||part(e.from).kind!=="code"||part(e.to).kind!=="code")continue;
  const list=links(e.from,e.to);
  const proof=list.find(f=>f.kind==="receiver"&&e.label.toLowerCase().startsWith(f.symbol))||list.find(f=>f.kind==="call"&&/^get_(?:schema|definitions)/.test(f.symbol))||list.find(f=>f.kind==="prototype"||f.kind==="binding")||list.find(f=>direct(f)&&/^(solve|dispatch|merge|build|create|prepare|setup|execute|run)_/i.test(f.symbol))||list[0];
  if(!proof){e.source="inferred";continue}
  const s=proof.symbol;
  let label=e.label;
  if(proof.kind==="prototype")label="sets prototype";
  else if(proof.kind==="import")label="imports";
  else if(/^(maps errors|loads types|accepts files|imports|applies auth|checks scopes|describes schemes|normalizes schema|builds deps|loads cookies)$/.test(label)){
   label=words(s).length<=19?words(s):"calls";
  }
  if(proof.kind==="binding")label=s==="prototype"?"binds prototype":s==="mixin"?"mixes in":s+"s";
  if(/Error$/.test(s)&&direct(proof))label="raises error";
  if(/^_.*auth/.test(s))label="formats auth";
  if(/^(imports|uses)$/.test(e.label)&&list.some(f=>f.kind==="interface"&&/^(execute|launch|send|run)_/.test(f.symbol))){
   const op=list.find(f=>f.kind==="interface"&&/^(execute|launch|send|run)_/.test(f.symbol));
   attach(e.from,e.to,words(op.symbol),op);continue;
  }
  if(/^[A-Z].*Router$/.test(s)&&direct(proof))label="creates router";
  if(/^_.*auth/.test(s)&&/proxy/i.test(proof.snippet))label="proxy auth";
  if(/^get_schema/.test(s))label="builds schema";
  if(label==="calls"&&proof.kind==="call")label="calls helper";
  attach(e.from,e.to,label,proof);
 }
 // Prefer evidence of active execution over generic dependencies on configuration.
 const score=f=>Number(/^(execute|run|solve|dispatch|build|create|validate|prepare|get|handle|render)_/.test(f.symbol))*5
  +Number(/^[A-Z]/.test(f.symbol))*2+Number(primary.includes(f.from));
 const extra=facts.filter(f=>f.from&&f.to&&f.from!==f.to&&direct(f)&&!f.symbol.startsWith("_")&&words(f.symbol).length<=(/^[A-Z]/.test(f.symbol)?11:19))
  .sort((a,b)=>score(b)-score(a));
 const added=new Set();
 for(const f of extra){
  const {from:a,to:b}=f;
  if(added.size>=Math.ceil(g.parts.length/6)||added.has(a)||edge(a,b)||edge(b,a)||score(f)<3)continue;
  if(promoted.has(f.target)||!primary.includes(a)&&!g.edges.some(e=>e.to===a)&&!primary.includes(b))continue;
  const old=g.edges.find(e=>e.from===a&&!e.primary&&(e.proof?.kind==="import"||e.label==="calls"||e.proof?.symbol?.startsWith("promote_"))&&g.edges.some(o=>o!==e&&o.to===e.to));
  if(old)hide(old);
  attach(a,b,/^[A-Z]/.test(f.symbol)?"creates "+words(f.symbol).toLowerCase():words(f.symbol),f);added.add(a);
 }
 for(const e of g.edges){
  const i=primary.indexOf(e.from);
  e.primary=i>=0&&primary[i+1]===e.to;

 }
 const visible=new Set(g.edges.map(e=>pair(e.from,e.to)));
 const other=plan.hidden.filter(e=>!visible.has(pair(e.from,e.to)));
 const seen=new Set();
 const details=facts.filter(f=>{
  if(!f.from||!f.to||f.from===f.to||f.kind==="import"||f.kind==="interface")return false;
  const k=pair(f.from,f.to)+f.symbol;
  if(seen.has(k))return false;
  seen.add(k);return true;
 });
 return {...plan,graph:g,primary,hidden:other,evidence,details};
}
module.exports=deepen;
