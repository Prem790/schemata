// Offline report for the four pinned public graphs. Run after architecture-lab.ts and browser captures.
const {out,metrics,svg}=require("./optics-layout-lab.cjs");
const auto=require("./layout-search.cjs");
const fs=require("node:fs"), path=require("node:path"), sharp=require("sharp"), assert=require("node:assert/strict");
const file=n=>path.join(out,n);
const esc=s=>s.replaceAll("&","&amp;").replaceAll("<","&lt;").replaceAll(">","&gt;").replaceAll('"',"&quot;");
const read=n=>fs.readFileSync(file(n));
const write=(n,s)=>fs.writeFileSync(file(n),s);
const names=["requests","fastapi","express","optics-framework"];
async function main(){
 const sections=[];
 for(const name of names){
  const run=JSON.parse(read(name+"-final.json"));
  const {slug,sha,graph,deferred,review,removed}=run;
  assert.equal(JSON.parse(read(name+"-analysis.json")).sha,sha);
  const saved=JSON.parse(read(name+"-modules.json"));
  assert.equal(saved.sha,sha);
  const data=JSON.parse(read(name+"-facts.json"));
  assert.equal(data.sha,sha);
  const plan=require("./flow-depth.cjs")(graph,saved.u.flows,run.evidence,data.facts);
  const {graph:g,primary,hidden,evidence}=plan;
  for(const [i,id] of primary.slice(1).entries())assert(g.edges.some(e=>e.primary&&e.from===primary[i]&&e.to===id));
  assert.equal(g.edges.filter(e=>e.primary).length,primary.length-1);
  const label=id=>esc(g.parts.find(p=>p.id===id).label);
  console.log(primary.map(label),g.edges.map(e=>e.from+" "+e.label+" "+e.to));
  write(name+"-depth.json",JSON.stringify({sha,...plan},null,2));
  const l=auto(g,metrics);
  assert.deepEqual(l.edges.map(e=>[e.from,e.to,e.text]),g.edges.map(e=>[e.from,e.to,e.label]));
  const m=metrics({...l,edges:l.edges.filter((_,i)=>!g.edges[i].secondary)},g);
  assert.equal(m.bad,0);
  write(name+"-depth-F.json",JSON.stringify(l));
  const modules=g.parts.filter(p=>p.kind==="code");
  assert.equal(new Set(modules.map(p=>p.main)).size,modules.length);
  const code=modules.length, external=g.parts.filter(p=>p.kind==="external").length;
  const visible=g.edges.filter(e=>!e.secondary).length;
  const stats=code+" modules  /  "+external+" external  /  "+visible+" arrows  /  "+m.crossings+(m.crossings===1?" crossing":" crossings");
  console.log(slug,stats,"fit",m.fit,"deferred",deferred,"review",review,"removed",removed,"calls",run.calls.length);
  console.log(g.parts.map(p=>p.label+"="+(p.main||p.kind)).join(" | "));
  const github="https://github.com/"+slug;
  const git="https://gitdiagram.com/"+slug.toLowerCase();
  const layers=[],tiles=[];
  let index=0;
  const drawing=svg(l,"f"+name,"light",g).replace(/<path d="[^"]+" fill="none" stroke="[^"]+" stroke-width="1\.25"[^>]*marker-end="[^"]+"\/>/g,
    tag=>g.edges[index++].primary?tag.replace(/stroke="[^"]+"/,'stroke="#1155ce"').replace('width="1.25"','width="3"'):tag);
  assert.equal(index,g.edges.length);
  const dots=primary.map((id,i)=>{
   const b=l.parts[id],x=b.x+6,y=b.y+5;
   return '<circle cx="'+x+'" cy="'+y+'" r="11" fill="#1155ce" stroke="white" stroke-width="2"/><text x="'+x+'" y="'+(y+4)+'" text-anchor="middle" font-size="12" font-weight="bold" fill="white">'+(i+1)+'</text>';
  }).join("");
  const pic=Buffer.from(drawing.replace("</svg>",dots+"</svg>"));
  write(name+"-depth-F.svg",pic);
  for(const [i,source] of [pic,read(name+"-git.png")].entries()){
   const title=i?"GitDiagram":"Schemata  /  C+3 refined   ·   "+esc(plan.title)+"";
   const sub=i?slug+"   ·   public page":stats;
   const bg=i?"#f3edff":"#eef4fb";
   const head=`<svg xmlns="http://www.w3.org/2000/svg" width="1360" height="1220" font-family="Segoe UI, sans-serif"><rect width="1360" height="1220" rx="20" fill="white"/><text x="32" y="60" font-size="39" font-weight="bold" fill="#142840">${title}</text><text x="32" y="104" font-size="28" fill="#435871">${sub}</text><rect x="20" y="140" width="1320" height="1060" rx="12" fill="${bg}"/></svg>`;
   const {data,info}=await sharp(source,i?{}:{density:144}).resize(1320,1060,{fit:"inside"}).png().toBuffer({resolveWithObject:true});
   const x=24+i*1384;
   layers.push({input:Buffer.from(head),left:x,top:24},{input:data,left:x+20+Math.round((1320-info.width)/2),top:164+Math.round((1060-info.height)/2)});
   tiles.push(`<article><button>Inspect</button><h3>${title}</h3><p>${sub}</p><figure style="background:${bg}"><img alt="${slug} · ${title}" src="data:image/${i?"png":"svg+xml"};base64,${source.toString("base64")}"></figure></article>`);
  }
  const board=await sharp({create:{width:2792,height:1268,channels:3,background:"#dbe5ef"}}).composite(layers).png().toBuffer();
  write(name+"-depth.png",board);
  await sharp(board).resize(1150).toFile(file(name+"-depth-small.png"));
  const inventory=g.parts.filter(p=>p.kind!=="actor").map(p=>{
    const signal=evidence.find(e=>e.id===p.id)?.signal;
    if(p.kind==="external")assert(signal);
    const src=signal?.file||p.main;
    return '<li><b>'+esc(p.label)+'</b> · <a href="'+github+'/blob/'+sha+'/'+esc(encodeURI(src))+(signal?'#L'+signal.line:'')+'">'+esc(src)+(signal?':'+signal.line+' · '+esc(signal.call):'')+'</a><br>'+esc(p.description)+'</li>';
  }).join("");
  const cite=f=>f?'<a href="'+github+'/blob/'+sha+'/'+esc(encodeURI(f.file))+'#L'+f.line+'">'+esc(f.file)+'#L'+f.line+'</a> · '+esc(f.kind||"call site")+'<br><code>'+esc(f.snippet||f.call)+'</code>':'Inferred from saved analysis';
  const connections=g.edges.map(e=>'<li><b>'+label(e.from)+' → '+label(e.to)+'</b> · '+esc(e.label)+(e.source==="inferred"?' (inferred)':'')+'<br>'+cite(e.proof||evidence.find(x=>x.from===e.from&&x.id===e.to)?.signal)+'</li>').join("");
  const details=g.parts.map(p=>{
   const rows=plan.details.filter(f=>f.from===p.id);
   if(!rows.length)return "";
   return '<details><summary>'+label(p.id)+' · '+rows.length+' references</summary><ul>'+rows.map(f=>'<li>'+label(f.to)+' · '+cite(f)+'</li>').join("")+'</ul></details>';
  }).join("");
  sections.push(`<section id="${name}"><h2>${slug}</h2><p><a href="${github}/tree/${sha}">Schemata source · ${sha.slice(0,8)}</a> &nbsp; / &nbsp; <a href="${git}">GitDiagram page</a></p><p><b>${esc(plan.title)}</b> &nbsp; ${primary.map(label).join(" → ")}</p><main>${tiles.join("")}</main><details><summary>Check the visible arrows against source</summary><ol>${connections}</ol></details><details><summary>Explore implementation references by component</summary>${details}</details><details><summary>Earlier candidates outside the overview (${hidden.length})</summary><ul>${hidden.map(e=>'<li>'+label(e.from)+' → '+label(e.to)+' · '+esc(e.label)+' · '+esc(e.reason)+'</li>').join("")}</ul></details><details><summary>Schemata components and call sites</summary><ul>${inventory}</ul><p>Deferred from overview · ${esc(deferred.map(p=>p.label).join(", ")||"None")}</p></details></section>`);
 }
 write("depth.html",`<!doctype html><html lang="en"><meta charset="utf-8"><meta name="viewport" content="width=device-width,initial-scale=1"><title>Schemata and GitDiagram · Four repositories</title>
 <style>*{box-sizing:border-box}body{background:#eaf0f6;color:#152d47;font:15px/1.5 system-ui;margin:2vw}h1,h2,h3,p{margin:0 0 6px}a{color:#245790}small{font-weight:bold;letter-spacing:.15em}section{margin:32px 0}main{display:grid;grid-template-columns:repeat(2,minmax(0,1fr));gap:16px;margin-top:14px}article,details{background:white;padding:16px;border-radius:14px}details{margin-top:12px}summary,button{cursor:pointer}button{float:right;padding:7px 14px;border:1px solid #a1b6c9;background:white;border-radius:8px;font:inherit;color:inherit}button:hover{background:#edf6ff}figure{margin:14px 0 0;aspect-ratio:1320/1060}img{width:100%;height:100%;object-fit:contain}article.zoom{position:fixed;inset:0;overflow:auto;z-index:2}article.zoom figure{height:83vh;aspect-ratio:auto}li{margin:10px 0;overflow-wrap:anywhere}nav{display:flex;gap:20px;flex-wrap:wrap;margin:16px 0}@media(max-width:800px){main{grid-template-columns:1fr}}</style>
 <small>SCHEMATA / ARCHITECTURE LAB</small><h1>C+3 · Source evidence with layout F vs GitDiagram</h1>
 <p>Blue numbers follow the selected use case. Dashed arrows are inferred. Solid arrows have static evidence such as imports or call sites. The verbs describe likely roles. Counts cover visible arrows and perpendicular crossings in Schemata. GitDiagram uses an independent analysis with an unverified commit. Source references are static. Receiver matches and inferred interface dispatch may be ambiguous. Runtime order is unverified.</p>
 <nav>${names.map(n=>'<a href="#'+n+'">'+n+'</a>').join("")}</nav>${sections.join("")}
 <script>for(const b of document.querySelectorAll('button'))b.onclick=()=>{b.textContent=b.closest('article').classList.toggle('zoom')?'Close':'Inspect'};document.onkeydown=e=>{if(e.key==='Escape')document.querySelector('.zoom button')?.click()}</script></html>`);
}
main().catch(e=>{console.error(e);process.exitCode=1});
