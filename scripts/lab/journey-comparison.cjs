// Run after depth-comparison.cjs and journey-operations.py on the same pinned fixtures.
const {out,svg,metrics}=require("./optics-layout-lab.cjs");
const {views,phases,human}=require("./journey-selection.cjs");
const fs=require("node:fs"),path=require("node:path"),sharp=require("sharp"),assert=require("node:assert/strict");
const file=n=>path.join(out,n);
const read=n=>fs.readFileSync(file(n));
const json=n=>JSON.parse(read(n+".json"));
const write=(n,s)=>fs.writeFileSync(file(n),s);
const esc=s=>String(s).replaceAll("&","&amp;").replaceAll("<","&lt;").replaceAll(">","&gt;").replaceAll('"',"&quot;");
const names=["optics-framework","requests","fastapi","express"];
const data=(type,source)=>"data:image/"+type+";base64,"+Buffer.from(source).toString("base64");
const color=k=>phases[k][1];
function paint(g,l,v,name){
 let i=0;
 const body=svg(l,"map"+name,"light",g).replace(/<path d="[^"]+" fill="none" stroke="[^"]+" stroke-width="1\.25"[^>]*marker-end="[^"]+"\/>/g,tag=>{
  const idx=i++,edge=g.edges[idx];
  if(!v.active.includes(idx))return tag.replace("<path ",'<path opacity=".56" ');
  const phase=v.edgePhases[idx];
  return tag.replace(/stroke="[^"]+"/,'stroke="'+color(phase)+'"').replace('width="1.25"','width="2.4"');
 });
 assert.equal(i,g.edges.length);
 const highlights=v.nodes.map(n=>{
  const b=l.parts[n.id],k=split(v.rows).findIndex(t=>t.id===n.id);
  const c=color(n.phase);
  return '<rect x="'+b.x+'" y="'+b.y+'" rx="'+(b.height===40?20:9)+'" width="'+b.width+'" height="'+b.height+'" fill="none" stroke="'+c+'" stroke-width="2.5"/>'+
   (n.steps.some(t=>t.phase==="finish")&&n.phase!=="finish"?'<path d="M'+(b.x+10)+' '+(b.y+b.height)+'h'+(b.width-20)+'" stroke="'+color("finish")+'" stroke-width="4"/>':'')+
   (k<0?'':'<circle cx="'+(b.x+5)+'" cy="'+(b.y+6)+'" r="10" fill="'+c+'" stroke="white" stroke-width="1.5"/><text x="'+(b.x+5)+'" y="'+(b.y+10)+'" text-anchor="middle" fill="white" font-size="12" font-weight="bold">'+(k+1)+'</text>');
 }).join("");
 return body.replace("</svg>",highlights+"</svg>");
}
function split(rows){
 const groups=[];
 rows.forEach((t,i)=>{
  const prev=groups.at(-1);
  if(prev&&prev.id===t.id&&prev.scope===t.scope&&prev.phase===t.phase)prev.ops.push(t);
  else groups.push({...t,num:groups.length+1,ops:[t]});
 });
 return groups;
}
const operation=t=>t.kind==="return"?"return "+t.op:t.op==="apply"&&/\.listen\.apply/.test(t.snippet)?"listen":t.op;
async function main(){
 const sections=[];
 for(const name of names){
  const plan=json(name+"-depth"),l=json(name+"-depth-F"),ops=json(name+"-operations"),saved=json(name+"-modules"),{slug,sha}=json(name+"-final");
  for(const r of [plan,ops,saved])assert.equal(r.sha,sha);
  const g=plan.graph,part=id=>g.parts.find(p=>p.id===id);
  assert.deepEqual(l.edges.map(e=>[e.from,e.to,e.text]),g.edges.map(e=>[e.from,e.to,e.label]));
  assert.equal(metrics(l,g).bad,0);
  const all=views(plan,ops.events,saved.u.flows);
  const root="https://github.com/"+slug;
  const cite=t=>'<a target="_blank" rel="noreferrer" href="'+root+'/blob/'+sha+'/'+esc(encodeURI(t.file))+'#L'+t.line+'">'+esc(t.file.split('/').pop())+' · L'+t.line+'</a>';
  const detail=rows=>split(rows).map(d=>'<div class="unit" style="--c:'+color(d.phase)+'"><small>'+d.num+' · '+phases[d.phase][0]+'</small><strong>'+esc(part(d.id).label)+'</strong><code>'+esc(d.scope)+'</code>'+d.ops.map(t=>(t.guard?'<code>'+esc(t.guard.snippet)+'</code>'+cite(t.guard):'')+'<p>'+esc(operation(t))+' &nbsp; '+cite(t)+'</p>').join("")+'</div>').join("");
  const pictures=all.map(v=>paint(g,l,v,name));
  const main=all[0];
  const reference=read(name+"-git.png");
  const layers=[];
  for(const [i,source] of [Buffer.from(pictures[0]),reference].entries()){
   const title=i?"GitDiagram":"Schemata  /  C+3 · F";
   const sub=i?slug+"   ·   saved public view":main.name+"   ·   Blue = execution     Green = completion";
   const bg=i?"#f3edff":"#eef4fb";
   const head='<svg xmlns="http://www.w3.org/2000/svg" width="1360" height="1220" font-family="Segoe UI, sans-serif"><rect width="1360" height="1220" rx="20" fill="white"/><text x="32" y="60" font-size="39" font-weight="bold" fill="#142840">'+title+'</text><text x="32" y="104" font-size="27" fill="#435871">'+esc(sub)+'</text><rect x="20" y="140" width="1320" height="1060" rx="12" fill="'+bg+'"/></svg>';
   const {data:buffer,info}=await sharp(source,i?{}:{density:160}).resize(1320,1060,{fit:"inside"}).png().toBuffer({resolveWithObject:true});
   const x=24+i*1384;
   layers.push({input:Buffer.from(head),left:x,top:24},{input:buffer,left:x+20+Math.round((1320-info.width)/2),top:164+Math.round((1060-info.height)/2)});
  }
  const cards=split(main.rows),w=2744/cards.length;
  const band=cards.map((d,i)=>{
   const fit=(str,y,size,bold=false)=>'<text x="24" y="'+y+'" font-size="'+Math.min(size,Math.floor((w-55)/(.58*str.length)))+'" font-weight="'+(bold?700:400)+'" fill="#142840">'+esc(str)+'</text>';
   return '<g transform="translate('+Math.floor(i*w)+' 0)"><rect rx="14" width="'+(w-10)+'" height="181" fill="white"/><text x="24" y="38" font-size="24" font-weight="bold" fill="'+color(d.phase)+'">'+d.num+'   '+phases[d.phase][0].toUpperCase()+'</text>'+fit(part(d.id).label,80,30,true)+fit(d.scope,119,25)+fit(d.ops.map(operation).join(" · "),155,24)+'</g>';
  }).join("");
  layers.push({left:24,top:1264,input:Buffer.from('<svg xmlns="http://www.w3.org/2000/svg" width="2744" height="182" font-family="Segoe UI, sans-serif">'+band+'</svg>')});
  const board=await sharp({create:{width:2792,height:1470,channels:3,background:"#dbe5ef"}}).composite(layers).png().toBuffer();
  write(name+"-journeys.png",board);
  await sharp(board).resize(1180).toFile(file(name+"-journeys-small.png"));
  write(name+"-journeys.json",JSON.stringify({sha,all},null,2));
  const busy=g.parts.map(p=>{
   const unique=[...new Map(all.flatMap(v=>v.rows).filter(t=>t.id===p.id).map(t=>[t.line+"-"+t.op,t])).values()];
   const count=new Set(unique.map(t=>t.scope)).size;
   if(count<2)return "";
   return '<details><summary>'+esc(p.label)+' · '+count+' functions</summary><div class="rack">'+detail(unique.sort((a,b)=>a.scope.localeCompare(b.scope)))+'</div></details>';
  }).filter(Boolean);
  const evidence=g.edges.map(e=>{
   const f=e.proof||plan.evidence.find(x=>x.id===e.to&&x.from===e.from)?.signal;
   return '<li>'+esc(part(e.from).label)+' → '+esc(part(e.to).label)+' · '+esc(e.label)+' · '+(e.source==="inferred"?"Inferred":"Static")+' '+(f?cite(f)+'<code>'+esc(f.snippet||f.call)+'</code>':'')+'</li>';
  }).join("");
  const tabs=all.map((v,i)=>'<button aria-pressed="'+!i+'" style="--c:'+color(v.phase)+'" data-k="'+i+'">'+esc(v.name)+'</button>').join("");
  const panels=all.map((v,i)=>'<div class="panel" '+(i?"hidden":"")+'><p>'+esc(v.description)+'</p><div class="rack">'+detail(v.rows)+'</div><details><summary>Read the selected source lines</summary>'+v.rows.map(t=>'<p>'+cite(t)+'<code>'+esc(t.snippet)+'</code></p>').join("")+'</details></div>').join("");
  sections.push('<section id="'+name+'"><h2>'+esc(slug)+'</h2><p><a href="'+root+'/tree/'+sha+'">'+sha.slice(0,8)+'</a> &nbsp; · &nbsp; <a href="https://gitdiagram.com/'+slug.toLowerCase()+'">GitDiagram page</a></p><div class="tabs">'+tabs+'</div><main><article><button class="inspect">Inspect</button><h3>Schemata · C+3</h3><figure>'+pictures.map((s,i)=>'<img '+(i?'hidden':'')+' alt="'+esc(all[i].name)+'" src="'+data("svg+xml",s)+'">').join("")+'</figure></article><article><button class="inspect">Inspect</button><h3>GitDiagram</h3><figure style="background:#f3edff"><img alt="'+esc(slug)+' reference" src="'+data("png",reference)+'"></figure></article></main>'+panels+'<details><summary>Expand components by function ('+busy.length+')</summary>'+busy.join("")+'</details><details><summary>Evidence for all '+g.edges.length+' relationships</summary><ol>'+evidence+'</ol></details></section>');
  console.log(name,all.length,"views",busy.length,"expandable components",cards.map(c=>c.scope));
 }
 write("journeys.html",`<!doctype html><html lang="en"><meta charset="utf-8"><meta name="viewport" content="width=device-width,initial-scale=1"><title>Schemata · Journey comparison</title>
 <style>*{box-sizing:border-box}body{background:#ecf2f9;color:#142840;font:15px/1.5 system-ui;margin:2.5vw auto;width:95%;max-width:1900px}h1,h2,h3,p{margin:0 0 6px}a{color:#205998}small{font-weight:700;letter-spacing:.09em;color:var(--c,#295897)}section{padding-top:24px;margin-bottom:42px}main{display:grid;grid-template-columns:repeat(2,minmax(0,1fr));gap:16px}article,details,.unit{background:white;padding:15px;border-radius:14px}details,.panel{margin-top:12px}summary,button{cursor:pointer}button{padding:7px 14px;border:1px solid #bccdda;background:white;border-radius:9px;font:inherit;color:inherit}button:hover{background:#edf6ff}button[aria-pressed=true]{background:var(--c);color:white;border-color:var(--c)}.inspect{float:right}figure{margin:16px 0 0;aspect-ratio:1320/1060;background:#eef4fb}img{width:100%;height:100%;object-fit:contain}article.zoom{position:fixed;inset:0;overflow:auto;z-index:2}article.zoom figure{height:85vh;aspect-ratio:auto}li{margin:12px 0}nav,.tabs{display:flex;gap:9px;flex-wrap:wrap;margin:14px 0}nav{gap:22px}.rack{display:grid;grid-template-columns:repeat(auto-fit,minmax(min(235px,100%),1fr));gap:10px;margin-top:12px}.unit{border-top:4px solid var(--c);overflow-wrap:anywhere}.unit strong,code{display:block}code{color:#395879;font-size:14px;margin:6px 0;overflow-wrap:anywhere}.unit p{font-size:14px}details details{background:#edf3f9}@media(max-width:800px){main{grid-template-columns:1fr}}</style>
 <small>SCHEMATA / C+3 / LAYOUT F</small><h1>Follow a journey through the code</h1>
 <p>Choose a view to highlight the relevant components and calls. Blue shows execution and green shows completion. Numbers point to the first card for each component. Dashed links are inferred. Solid links have static evidence.</p><p>These paths come from static analysis. Execution can vary by input. GitDiagram captures are fixed and their commits are unverified.</p>
 <nav>${names.map(n=>'<a href="#'+n+'">'+n+'</a>').join("")}</nav>${sections.join("")}
 <script>for(const s of document.querySelectorAll("section")){
 const buttons=s.querySelectorAll("[data-k]"),images=s.querySelectorAll("article:first-child img"),panels=s.querySelectorAll(".panel");
 buttons.forEach((b,i)=>b.onclick=()=>buttons.forEach((x,k)=>{x.setAttribute("aria-pressed",i===k);images[k].hidden=panels[k].hidden=i!==k}))
 }for(const b of document.querySelectorAll(".inspect"))b.onclick=()=>{b.textContent=b.closest("article").classList.toggle("zoom")?"Close":"Inspect"};document.onkeydown=e=>{if(e.key==="Escape")document.querySelector(".zoom button")?.click()}</script></html>`);
}
main().catch(e=>{console.error(e);process.exitCode=1});
