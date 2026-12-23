// Offline. Reads v3 and C+2 graph files from the lab output directory.
const {out,svg,metrics}=require("./optics-layout-lab.cjs");
const {overview}=require("./architecture-overview.ts");
const {layoutGraph}=require("../../lib/repo/layout.ts");
const fs=require("node:fs"),path=require("node:path"),assert=require("node:assert/strict"),sharp=require("sharp");
const read=name=>JSON.parse(fs.readFileSync(path.join(out,name),"utf8"));
const escape=s=>s.replaceAll("&","&amp;").replaceAll("<","&lt;").replaceAll(">","&gt;");
async function main(){
 let html=`<!doctype html><html lang="en"><meta charset="utf-8"><meta name="viewport" content="width=device-width,initial-scale=1"><title>C+2 · Component selection</title>
 <style>*{box-sizing:border-box}body{background:#eef2f7;color:#122c45;font:15px/1.5 system-ui;margin:2vw}
 article{background:white;padding:16px;border-radius:14px}h1,h2,h3,p{margin:0 0 8px}a{color:#235693}
 section{display:grid;grid-template-columns:repeat(2,minmax(0,1fr));gap:16px;margin-bottom:36px}
 summary,button{cursor:pointer}button{color:inherit;border:1px solid #b3c3d3;background:#fff;padding:6px 12px;border-radius:9px;float:right}
 img{width:100%;height:62vh;object-fit:contain;background:#eef4fb;margin:10px 0}article.zoom{position:fixed;inset:0;overflow:auto;z-index:2}article.zoom img{height:82vh}li{margin:8px 0}code{color:#526880;overflow-wrap:anywhere}
 @media(max-width:800px){section{grid-template-columns:1fr}}</style>
 <h1>Component selection · v3 and C+2</h1><p>Same commit, renderer and layout algorithm. Each run can choose different parts and connections. Click Inspect to enlarge. Expand the inventories for the source paths.</p>`;
 for(const n of ["express","requests","fastapi","optics-framework"]){
  const before=read(n+"-analysis.json"),after=read(n+"-c2-coverage.json");
  assert.equal(before.sha,after.sha);
  const {sha,slug,profile}=after;
  const selection=overview(after.graph,profile);
  after.graph=selection.graph;
  console.log("Deferred",selection.deferred);
  html+='<h2><a href="https://github.com/'+slug+'/tree/'+sha+'">'+slug+' · '+sha.slice(0,8)+'</a></h2><p>C+2 · '+escape(profile.kind)+' · '+escape(profile.operation)+'</p>'+(selection.deferred.length?'<p>Kept out of the overview · '+selection.deferred.map(d=>escape(d.label)+' ('+d.reason+')').join(', ')+'</p>':'')+'<section>';
  const layers=[];
  for(const [i,{graph:g}] of [before,after].entries()){
   const l=await layoutGraph(g),code=g.parts.filter(p=>p.kind==="code");
   const edges=l.edges.filter((_,j)=>!g.edges[j].secondary);
   const m=metrics({...l,edges},g);
   const title=i?"C+2 experiment":"Current v3";
   const visible=new Set(edges.flatMap(e=>[e.from,e.to]));
   const isolated=g.parts.filter(p=>!visible.has(p.id)).map(p=>p.label);
   const actors=g.parts.filter(p=>p.kind==="actor").length;
   const detail=code.length+" modules · "+actors+(actors===1?" actor":" actors")+" · "+g.parts.filter(p=>p.kind==="external").length+" external · "+edges.length+" arrows";
   console.log(n,title,detail,"crossings",m.crossings,"bad",m.bad,"isolated",isolated);
   if(i){
    console.log(code.map(p=>p.label+"="+p.main).join(" | "),after.removed);
    assert.equal(new Set(code.map(p=>p.main)).size,code.length);
    assert(code.every(p=>p.main&&p.paths.some(k=>k===p.main||k.endsWith("/")&&p.main.startsWith(k))));
   }
   const pic=svg(l,n+i,"light",g);
   html+='<article><button>Inspect</button><h3>'+title+'</h3>'+detail+'<img alt="'+slug+' '+title+'" src="data:image/svg+xml;base64,'+Buffer.from(pic).toString("base64")+'"><details><summary>Component inventory and source files</summary><ul>'+g.parts.map(p=>'<li><b>'+escape(p.label)+'</b> '+(p.main?'<a href="https://github.com/'+slug+'/blob/'+sha+'/'+encodeURI(p.main)+'"><code>'+escape(p.main)+'</code></a>':'')+'<br>'+escape(p.description)+'</li>').join("")+'</ul></details></article>';
   const left=20+i*1160;
   const header=`<svg xmlns="http://www.w3.org/2000/svg" width="1140" height="1010" font-family="Segoe UI,sans-serif"><rect width="1140" height="1010" rx="18" fill="white"/><text x="24" y="58" font-size="36" font-weight="bold" fill="#102c48">${title}</text><text x="24" y="105" font-size="26" fill="#405779">${detail}</text><rect x="20" y="140" width="1100" height="850" rx="12" fill="#eef4fb"/></svg>`;
   const {data,info}=await sharp(Buffer.from(pic)).resize(1100,850,{fit:"inside",withoutEnlargement:true}).png().toBuffer({resolveWithObject:true});
   layers.push({input:Buffer.from(header),left,top:20},{input:data,left:left+20+Math.round((1100-info.width)/2),top:160+Math.round((850-info.height)/2)});
  }
  html+='</section>';
  const board=await sharp({create:{width:2340,height:1050,channels:3,background:"#dce4ef"}}).composite(layers).png().toBuffer();
  fs.writeFileSync(path.join(out,n+"-c2-board.png"),board);
  await sharp(board).resize(980).toFile(path.join(out,n+"-c2-preview.png"));
 }
 fs.writeFileSync(path.join(out,"c2.html"),html+`<script>for(const b of document.querySelectorAll('button'))b.onclick=()=>{b.textContent=b.closest('article').classList.toggle('zoom')?'Close':'Inspect'};document.onkeydown=e=>{if(e.key==='Escape')document.querySelector('.zoom button')?.click()}</script></html>`);
}
main().catch(e=>{console.error(e);process.exitCode=1});
