// Run node scripts/compare-layouts.cjs [output directory] after optics-layout-lab.cjs.
const {metrics,svg,g,out}=require("./optics-layout-lab.cjs");
const automatic=require("./layout-search.cjs");
const {opticsGraph:older}=require("../../tests/fixtures/opticsGraph.ts");
const {layoutGraph}=require("../../lib/repo/layout.ts");
const sharp=require("sharp"),path=require("path"),fs=require("fs"),assert=require("node:assert/strict");
const write=(f,data)=>fs.writeFileSync(path.join(out,f),data);
async function main(){
 const results=[];
 for(const graph of [g,older]){
   const before=JSON.stringify(graph);
   const l=automatic(graph,metrics);
   assert.equal(before,JSON.stringify(graph));
   assert.deepEqual(l.edges.map(e=>[e.from,e.to,e.text]),graph.edges.map(e=>[e.from,e.to,e.label]));
   assert.deepEqual(Object.keys(l.parts).sort(),graph.parts.map(p=>p.id).sort());
   const base=metrics(await layoutGraph(graph),graph);
   console.log("Baseline",base);
   const name=graph===g?"automatic":"older";
   const file=svg(l,name,"light",graph);
   write(name+".svg",file);
   await sharp(Buffer.from(file)).png().toFile(path.join(out,name+".png"));
   results.push({l,base,m:metrics(l,graph)});
 }
 write("automatic.json",JSON.stringify(results));
 const prior=JSON.parse(fs.readFileSync(path.join(out,"layouts.json"),"utf8"));
 const cards=[
  ["B","Compact bands",prior[1].l,g],
  ["D","Manual reference",prior[4].l,g],
  ["F","Automatic",results[0].l,g],
  ["V2","Older graph · current",await layoutGraph(older),older],
  ["V2","Older graph · automatic",results[1].l,older]
 ];
 const tiles=[],layers=[];
 for(const [i,[letter,title,l,graph]] of cards.entries()){
   const m=metrics(l,graph);
   const light=svg(l,"day"+i,"light",graph),dark=svg(l,"dark"+i,"dark",graph);
   const headline=letter+"   "+title;
   const detail=m.fit+"% fit   /   "+m.crossings+" crossings   /   "+m.bends+" bends";
   tiles.push(`<article data-i="${i}"><header><h2>${headline}</h2><button>Inspect</button></header><div class="plot">${light}${dark}</div><footer>${detail}<br>${l.width} × ${l.height} units · ${m.total.toLocaleString("en-US")} total route length · ${m.longest} longest · ${m.labels}/${graph.edges.length} labels</footer></article>`);
   if(i>=3)continue;
   const head=`<svg xmlns="http://www.w3.org/2000/svg" width="1140" height="980" font-family="Segoe UI, sans-serif"><rect width="1140" height="980" rx="22" fill="white"/><text x="30" y="56" font-size="36" font-weight="bold" fill="#152944">${headline}</text><text x="30" y="103" font-size="28" fill="#3e526d">${detail}</text><rect x="20" y="144" width="1100" height="800" rx="12" fill="#eef4fb"/></svg>`;
   const {data,info}=await sharp(Buffer.from(light)).resize(1100,800,{fit:"inside"}).png().toBuffer({resolveWithObject:true});
   const x=24+i*1164;
   layers.push({input:Buffer.from(head),left:x,top:24},{input:data,left:x+20+Math.round((1100-info.width)/2),top:168+Math.round((800-info.height)/2)});
 }
 const image=await sharp({create:{width:3516,height:1028,channels:3,background:"#dce4ef"}}).composite(layers).png().toBuffer();
 write("automatic-comparison.png",image);
 await sharp(image).resize(1450).toFile(path.join(out,"auto-preview.png"));
 const {hexColours}=require("../../lib/repo/export.ts");
  write("automatic.html",`<!doctype html><html lang="en"><meta charset="utf-8"><meta name="viewport" content="width=device-width,initial-scale=1"><title>Optics Framework · Layout comparison</title>
  <style>
  *{box-sizing:border-box}body{margin:0;padding:clamp(12px,2vw,36px);background:#e8edf4;color:#172b44;font:15px/1.45 system-ui}h1,h2,p{margin:0}h2{font-size:19px}h1{font-size:clamp(22px,3vw,34px);letter-spacing:-.035em}p,footer{color:#496078}header,nav{display:flex;align-items:center;gap:8px;flex-wrap:wrap}nav{margin:18px 0}header{justify-content:space-between}button{font:inherit;font-weight:550;padding:7px 13px;cursor:pointer;color:inherit;border:1px solid #9aadc4;border-radius:8px;background:transparent}button:hover,button[aria-pressed=true]{background:#234b83;color:white}
  main{display:grid;grid-template-columns:repeat(3,minmax(0,1fr));gap:18px}article{background:white;padding:16px;border-radius:14px;display:flex;flex-direction:column;gap:12px}article p{flex:1}footer{font-variant-numeric:tabular-nums;font-size:14px}.plot{background:${hexColours().sheet("bg")};aspect-ratio:11/8;overflow:auto}.plot svg{display:block;width:100%;height:100%}.dark .plot{background:${hexColours("dark").sheet("bg")}}.dark .plot svg:first-child,body:not(.dark) .plot svg:last-child,[hidden]{display:none!important}.dark{background:#0b1420;color:#eff6ff}.dark article{background:#162234}.dark p,.dark footer{color:#bbcade}.single{grid-template-columns:1fr}.single .plot{height:72vh;aspect-ratio:auto}.actual .plot svg{width:var(--w);height:var(--h);margin:auto}.actual .plot{height:70vh;aspect-ratio:auto}small{font-weight:bold;letter-spacing:.12em} @media(max-width:880px){main{grid-template-columns:1fr}}
  </style><small>SCHEMATA &nbsp; / &nbsp; OPTICS FRAMEWORK &nbsp; / &nbsp; V3 FIXTURE</small><h1>Compact bands, manual and automatic</h1>
  <p>B, D and F use the same 23 nodes and 28 arrows. Older graph shows 21 nodes and 25 arrows. Solid lines mark code evidence. Dashed lines mark inferred relationships. Fit estimates use a fixed 1100 × 800 area without padding. Crossings count perpendicular intersections inside line segments.</p>
  <nav><button id="all">B / D / F</button><button id="pair">D and F</button><button id="older">Older graph</button><button id="scale" aria-pressed="false">Actual size</button><button id="theme" aria-pressed="false">Dark mode</button></nav>
  <main>${tiles.join("")}</main>
  <script>
  const cards=[...document.querySelectorAll('article')];
  function show(ids){
    cards.forEach(c=>{c.hidden=ids.length>0&&!ids.includes(+c.dataset.i);c.querySelector('button').textContent=ids.length===1?'Back to all':'Inspect'});
    document.querySelector('main').classList.toggle('single',ids.length===1);
    document.querySelector('main').style.gridTemplateColumns=ids.length===2?'repeat(auto-fit,minmax(min(100%,490px),1fr))':'';
    window.scrollTo(0,0)
  }
  cards.forEach((c,i)=>{
    const s=c.querySelector('svg');c.style.setProperty('--w',s.getAttribute('width')+'px');c.style.setProperty('--h',s.getAttribute('height')+'px');
    c.querySelector('button').onclick=()=>show(document.querySelector('.single')?i<3?[0,1,2]:[3,4]:[i])
  });
  document.querySelector('#all').onclick=()=>show([0,1,2]);
  document.querySelector('#pair').onclick=()=>show([1,2]);
  document.querySelector('#older').onclick=()=>show([3,4]);show([0,1,2]);
  for(const [id,cls] of [['scale','actual'],['theme','dark']]){
    const b=document.getElementById(id);b.onclick=()=>b.setAttribute('aria-pressed',document.body.classList.toggle(cls))
  }
  </script></html>`);
}
main().catch(e=>{console.error(e);process.exitCode=1});
