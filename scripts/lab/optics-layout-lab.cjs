// Run from the repo root with node scripts/optics-layout-lab.cjs [output-directory]
const fs = require("node:fs");
const path = require("node:path");
const ts = require("typescript");
const ELK = require("elkjs/lib/elk.bundled.js");
const sharp = require("sharp");
const assert = require("node:assert/strict");
const out = path.resolve(process.argv[2] || "dist/optics-layouts");
fs.mkdirSync(out, {recursive:true});

// Load the project's TS-only modules without a build or a running server.
require.extensions[".ts"] = (module, file) => {
  const {outputText} = ts.transpileModule(fs.readFileSync(file,"utf8"),{
    compilerOptions:{ target:ts.ScriptTarget.ES2022, module:ts.ModuleKind.CommonJS, esModuleInterop:true }
  });
  module._compile(outputText,file);
};
const {opticsGraphV3:g} = require("../../tests/fixtures/opticsGraphV3.ts");
const {layoutGraph,layoutQuality,boxSize,placeLabels,titleWidth} = require("../../lib/repo/layout.ts");
const {diagramShapes} = require("../../lib/repo/draw.ts");
const {diagramSvgBody,hexColours,FONT} = require("../../lib/repo/export.ts");
const graphDefault=g;
const elk = new ELK();
const order = ["actor","entry","core","engine","data","external"];
const groups = [...g.groups].sort((a,b)=>order.indexOf(a.layer)-order.indexOf(b.layer));
const members = group => g.parts.filter(p=>p.group===group.id);
const box = p=>({id:p.id,...boxSize(p)});
const overlap = (a,b)=>a.x<b.x+b.width && b.x<a.x+a.width && a.y<b.y+b.height && b.y<a.y+a.height;
const pairs = xs=>xs.flatMap((a,i)=>xs.slice(i+1).map(b=>[a,b]));
const length = (a,b)=>Math.abs(a.x-b.x)+Math.abs(a.y-b.y);
const bounds = (boxes,side,top,bottom)=>{
  const x=Math.min(...boxes.map(b=>b.x))-side, y=Math.min(...boxes.map(b=>b.y))-top;
  return {x,y,width:Math.max(...boxes.map(b=>b.x+b.width))-x+side,height:Math.max(...boxes.map(b=>b.y+b.height))-y+bottom};
};

async function candidate(compound,direction,gap,strategy,partition) {
  const options={
    "elk.algorithm":"layered","elk.direction":direction,"elk.edgeRouting":"ORTHOGONAL",
    "elk.layered.spacing.nodeNodeBetweenLayers":String(gap),
    "elk.spacing.nodeNode":"30","elk.spacing.edgeNode":"14","elk.spacing.edgeEdge":"12",
    "elk.layered.spacing.edgeEdgeBetweenLayers":"12","elk.layered.spacing.edgeNodeBetweenLayers":"16",
    "elk.layered.nodePlacement.strategy":strategy,"elk.layered.mergeEdges":"false",
    "elk.separateConnectedComponents":"false","elk.layered.thoroughness":"12",
    "elk.layered.considerModelOrder.strategy":compound?"NONE":"NODES_AND_EDGES"
  };
  const constraint = layer=>layer==="actor" ? {"elk.layered.layering.layerConstraint":"FIRST"} :
    layer==="external" ? {"elk.layered.layering.layerConstraint":"LAST"} : {};
  const children=groups.flatMap((group,i)=>{
    if(compound && group.layer!=="actor") return [{
      id:"group-"+group.id,children:members(group).map(box),
      layoutOptions:{...options,...constraint(group.layer),"elk.padding":"[top=34,left=18,bottom=16,right=18]"}
    }];
    return members(group).map(p=>({...box(p),layoutOptions:{
      ...constraint(group.layer),"elk.partitioning.partition":String(i)
    }}));
  });
  const graph=await elk.layout({id:"root",children,
    layoutOptions:{...options,"elk.hierarchyHandling":compound?"INCLUDE_CHILDREN":"SEPARATE_CHILDREN",
      "elk.partitioning.activate":String(partition)},
    edges:g.edges.map((e,i)=>({id:"e"+i,sources:[e.from],targets:[e.to]}))
  });
  const parts={}, areas={}, origins={}, routes=[];
  function collect(n,x,y) {
    origins[n.id]={x,y};
    if(n.id!=="root") {
      const b={x,y,width:n.width,height:n.height};
      if(n.children) areas[n.id.slice(6)]=b;
      else parts[n.id]=b;
    }
    for(const child of n.children||[]) collect(child,x+child.x,y+child.y);
    for(const e of n.edges||[]) routes[Number(e.id.slice(1))]=e;
  }
  collect(graph,0,0);
  if(!compound) for(const group of groups.slice(1)) areas[group.id]=bounds(members(group).map(p=>parts[p.id]),14,30,12);
  const edges=g.edges.map(({from,to,label},i)=>{
    const e=routes[i], offset=origins[e.container||"root"];
    const points=[];
    for(const section of e.sections) {
      for(const pt of [section.startPoint,...section.bendPoints||[],section.endPoint]){
        const p={x:pt.x+offset.x,y:pt.y+offset.y};
        if(points.length && !length(points.at(-1),p))continue;
        const a=points.at(-2), b=points.at(-1);
        if(a && ((a.x===b.x && p.x===b.x)||(a.y===b.y && p.y===b.y)))points.pop();
        points.push(p);
      }
    }
    return {from,to,points,text:label,secondary:false};
  });
  const titles=groups.slice(1).map(t=>({...areas[t.id],width:Math.min(areas[t.id].width,titleWidth(t.label)),height:28}));
  const labels=placeLabels(edges,[...Object.values(parts),...titles]);
  edges.forEach((e,i)=>e.label=labels[i]);
  const dots=edges.flatMap(e=>e.points);
  const frame=bounds([...Object.values(areas),...Object.values(parts),...labels.filter(Boolean),...dots.map(p=>({...p,width:0,height:0}))],8,8,8);
  for(const p of [...Object.values(areas),...Object.values(parts),...labels.filter(Boolean),...dots]){p.x-=frame.x;p.y-=frame.y}
  return {v:2,parts,groups:areas,edges,width:Math.ceil(frame.width),height:Math.ceil(frame.height)};
}

function metrics(l,g=graphDefault){
  const q=layoutQuality(g,l);
  const boxes=Object.values(l.parts), bands=Object.values(l.groups);
  const near=(p,b)=>p.x>=b.x-1 && p.x<=b.x+b.width+1 && p.y>=b.y-1 && p.y<=b.y+b.height+1;
  const labels=l.edges.map(e=>e.label).filter(Boolean);
  const lengths=l.edges.map(e=>e.points.slice(1).reduce((v,p,i)=>v+length(e.points[i],p),0));
  const wrong=l.edges.filter(e=>!near(e.points[0],l.parts[e.from])||!near(e.points.at(-1),l.parts[e.to])).length;
  const bad=q.throughBoxes+wrong+pairs(boxes).filter(([a,b])=>overlap(a,b)).length+
    pairs(bands).filter(([a,b])=>overlap(a,b)).length+
    pairs(labels).filter(([a,b])=>overlap(a,b)).length+labels.filter(a=>boxes.some(b=>overlap(a,b))).length+
    g.parts.filter(p=>Object.entries(l.groups).some(([k,b])=>k!==p.group && overlap(b,l.parts[p.id]))).length;
  const fit=Math.min(1,1100/l.width,800/l.height);
  const total=Math.round(lengths.reduce((a,b)=>a+b,0));
  const longest=Math.round(Math.max(...lengths));
  const bends=l.edges.reduce((v,e)=>v+e.points.length-2,0);
  const crossings=q.crossings;
  const score=bad*100000+crossings*90+(g.edges.length-labels.length)*450+total/12+longest/4+bends*4-fit*1600;
  return {bad,crossings,total,longest,bends,labels:labels.length,fit:Math.round(fit*100),score:Math.round(score)};
}
function svg(l,id,theme,g=graphDefault){
  const c=hexColours(theme);
  const shapes=diagramShapes(g,l);
  assert.equal(shapes.nodes.length,g.parts.length);
  assert.equal(shapes.edges.length,g.edges.length);
  return `<svg xmlns="http://www.w3.org/2000/svg" width="${l.width}" height="${l.height}" viewBox="0 0 ${l.width} ${l.height}" font-family="${FONT}"><rect width="100%" height="100%" fill="${c.sheet("bg")}"/>${diagramSvgBody(shapes,c,{idPrefix:id})}</svg>`;
}
// Deliberately hand-placed design reference for this one fixture, not a general layout algorithm.
function reference(){
  const centers={
    tester:[300,32],"api-client":[723,32],"mcp-client":[978,32],"python-caller":[1158,32],
    cli:[300,145],serve:[510,145],tools:[330,258],http:[723,258],mcp:[978,258],
    config:[118,381],models:[118,479],shared:[327,422],runner:[548,422],session:[790,422],keywords:[1038,422],
    elements:[981,612],llm:[331,727],drivers:[705,727],vision:[1035,727],
    "llm-providers":[331,873],playwright:[555,873],appium:[809,873],ocr:[1035,873]
  };
  const parts=Object.fromEntries(g.parts.map(p=>{
    const [x,y]=centers[p.id], b=boxSize(p);
    return [p.id,{...b,x:x-b.width/2,y:y-b.height/2}];
  }));
  const areas=Object.fromEntries(groups.slice(1).map(t=>[t.id,bounds(members(t).map(p=>parts[p.id]),t.id==="data"?10:18,34,14)]));
  const port=(id,side,n=0)=>{
    const b=parts[id], [x,y]=centers[id];
    if(side==="l"||side==="r")return {x:side==="l"?b.x:b.x+b.width,y:y+n};
    return {x:x+n,y:side==="t"?b.y:b.y+b.height};
  };
  const edges=[];
  function route(a,b,s,t,via=[],ds=0,dt=0){
    const points=[port(a,s,ds),...via.map(([x,y])=>({x,y})),port(b,t,dt)];
    assert(points.slice(1).every((p,i)=>p.x===points[i].x||p.y===points[i].y));
    const index=g.edges.findIndex(e=>e.from===a&&e.to===b);
    assert(index>=0);
    edges[index]={from:a,to:b,points,text:g.edges[index].label,secondary:false};
  }
  for(const [a,b] of [["tester","cli"],["api-client","http"],["mcp-client","mcp"],["llm","llm-providers"],["vision","ocr"]])route(a,b,"b","t");
  route("python-caller","keywords","b","r",[[1158,422]]);
  route("cli","tools","b","t",[],0,-30);
  route("serve","tools","b","t",[[483,201],[370,201]],-27,40);
  route("serve","http","b","t",[[537,201],[677,201]],27,-46);
  route("tools","runner","b","t",[[385,313],[493,313]],55,-55);
  route("tools","shared","b","t",[],-3);
  route("tools","config","l","t",[[118,258]]);
  route("http","runner","b","t",[[675,313],[548,313]],-48);
  route("http","session","b","t",[[723,335],[790,335]]);
  route("http","keywords","b","t",[[772,313],[1004,313]],49,-34);
  route("mcp","keywords","b","t",[],60);
  route("mcp","runner","b","t",[[925,349],[605,349]],-53,57);
  route("runner","session","r","l");
  route("runner","keywords","b","b",[[585,489],[1038,489]],37);
  route("runner","models","b","r",[[510,479]],-38);
  route("session","keywords","r","l");
  route("keywords","shared","b","b",[[987,518],[327,518]],-51);
  route("keywords","elements","b","t",[],48,105);
  route("elements","shared","l","b",[[289,612]],0,-38);
  route("elements","drivers","b","t",[[915,667],[705,667]],-66);
  route("elements","vision","b","t",[[1000,667],[1035,667]],19);
  route("drivers","playwright","b","t",[[668,795],[555,795]],-37);
  route("drivers","appium","b","t",[[742,795],[809,795]],37);
  const labels=placeLabels(edges,[...Object.values(parts),...groups.slice(1).map(t=>({...areas[t.id],width:titleWidth(t.label),height:28}))]);
  edges.forEach((e,i)=>e.label=labels[i]);
  return {v:2,width:1244,height:924,parts,groups:areas,edges};
}
async function main(){
  const original=JSON.stringify(g);
  const views=[];
  function add(name,l,config){
    const m=metrics(l);
    console.log(name,l.width,l.height,m,config);
    assert.equal(m.bad,0);
    views.push({name,l,m,config});
  }
  add("Current bands",await layoutGraph(g),"Production layoutGraph");
  for (const [name,compound,direction] of [["Compact bands",false,"DOWN"],["Grouped vertical",true,"DOWN"],["Grouped horizontal",true,"RIGHT"]]){
    const trials=[];
    for(const gap of [48,60,72]) for(const strategy of ["BRANDES_KOEPF","NETWORK_SIMPLEX"]) for(const partition of compound?[false]:[true,false]){
      const l=await candidate(compound,direction,gap,strategy,partition);
      trials.push({l,m:metrics(l),config:{gap,strategy,partition}});
    }
    trials.sort((a,b)=>a.m.score-b.m.score);
    const best=trials[0];
    if(best.m.bad){console.log("Rejected",name,best.m);continue}
    add(name,best.l,best.config);
  }
  add("Runtime across",reference(),"Manual Optics reference");
  assert.equal(JSON.stringify(g),original);
  fs.writeFileSync(path.join(out,"layouts.json"),JSON.stringify(views));
  await render(views);
}
async function render(views){
  const chosen=[0,1,2,4];
  const layers=[];
  const write=(name,contents)=>fs.writeFileSync(path.join(out,name),contents);
  const summary=(m)=>m.fit+"% fit     /     "+m.crossings+" crossings     /     "+m.bends+" bends";
  const tiles=[];
  for(const [i,{name,l,m}] of views.entries()){
    const file=svg(l,"fig"+i,"light");
    const dark=svg(l,"night"+i,"dark");
    write(i+".svg",file);
    const j=chosen.indexOf(i),letter=j===-1?"E":"ABCD"[j];
    const title=letter+"   "+name+(i===4?" (manual)":"");
    const desc=[
      "Current production algorithm on the saved v3 graph.",
      "Tighter spacing between rows. Groups still occupy separate bands.",
      "ELK places groups as containers. The engines move beside the entry points.",
      "Left to right. One arrow label has no free space and the longest route spans almost the entire drawing.",
      "Hand-positioned design target for Optics only. Data sits beside the runtime and the runtime reads left to right."
    ][i];
    tiles.push(`<article data-i="${i}" style="order:${j<0?4:j}"><header><h2>${title}</h2><button class="inspect">Inspect</button></header><p>${desc}</p>
      <div class="plot">${file}${dark}</div><footer>${summary(m)}<br>${l.width} × ${l.height} units  ·  ${m.total.toLocaleString("en-US")} total route length  ·  ${m.longest} longest route  ·  ${m.labels}/28 labels</footer></article>`);
    if(j<0)continue;
    const left=24+j%2*1160,top=24+Math.floor(j/2)*936;
    const header=`<svg xmlns="http://www.w3.org/2000/svg" width="1140" height="920" font-family="Segoe UI, sans-serif"><rect width="1140" height="920" rx="18" fill="white"/><text x="22" y="58" font-size="31" font-weight="bold" fill="#152944">${title}</text><text x="1116" y="56" text-anchor="end" font-size="22" fill="#3e526d">${summary(m)}</text><rect x="20" y="96" width="1100" height="800" rx="12" fill="${hexColours().sheet("bg")}"/></svg>`;
    const {data,info}=await sharp(Buffer.from(file)).resize(1100,800,{fit:"inside"}).png().toBuffer({resolveWithObject:true});
    layers.push({input:Buffer.from(header),top,left},{input:data,top:top+96+Math.round((800-info.height)/2),left:left+20+Math.round((1100-info.width)/2)});
  }
  const board=await sharp({create:{width:2348,height:1904,channels:3,background:"#dce4ef"}}).composite(layers).png().toBuffer();
  write("comparison.png",board);
  await sharp(board).resize(1150).png().toFile(path.join(out,"preview.png"));
  write("index.html",`<!doctype html><html lang="en"><meta charset="utf-8"><meta name="viewport" content="width=device-width,initial-scale=1"><title>Optics Framework · Layout comparison</title>
  <style>
  *{box-sizing:border-box}body{margin:0;padding:clamp(12px,2vw,36px);background:#e8edf4;color:#172b44;font:15px/1.45 system-ui}h1,h2,p{margin:0}h2{font-size:19px}h1{font-size:clamp(22px,3vw,34px);letter-spacing:-.035em}p,footer{color:#496078}header,nav{display:flex;align-items:center;gap:8px;flex-wrap:wrap}nav{margin:18px 0}header{justify-content:space-between}button{font:inherit;font-weight:550;padding:7px 13px;cursor:pointer;color:inherit;border:1px solid #9aadc4;border-radius:8px;background:transparent}button:hover,button[aria-pressed=true]{background:#234b83;color:white}
  main{display:grid;grid-template-columns:repeat(2,minmax(0,1fr));gap:18px}article{background:white;padding:16px;border-radius:14px;display:flex;flex-direction:column;gap:12px}article p{flex:1}footer{font-variant-numeric:tabular-nums;font-size:14px}.plot{background:${hexColours().sheet("bg")};aspect-ratio:11/8;overflow:auto}.plot svg{display:block;width:100%;height:100%}.dark .plot{background:${hexColours("dark").sheet("bg")}}.dark .plot svg:first-child,body:not(.dark) .plot svg:last-child,[hidden]{display:none!important}.dark{background:#0b1420;color:#eff6ff}.dark article{background:#162234}.dark p,.dark footer{color:#bbcade}.single{grid-template-columns:1fr}.single .plot{height:72vh;aspect-ratio:auto}.actual .plot svg{width:var(--w);height:var(--h);margin:auto}.actual .plot{height:70vh;aspect-ratio:auto}small{font-weight:bold;letter-spacing:.12em} @media(max-width:760px){main{grid-template-columns:1fr}}
  </style><small>SCHEMATA &nbsp; / &nbsp; OPTICS FRAMEWORK &nbsp; / &nbsp; V3 FIXTURE</small><h1>One graph, five layouts</h1>
  <p>23 nodes and 28 arrows in every view. Solid lines mark code evidence. Dashed lines mark inferred relationships. Fit estimates use a fixed 1100 × 800 area without padding. Crossings count perpendicular intersections inside line segments.</p>
  <nav><button id="all">All layouts</button><button id="pair">Compare A and D</button><button id="scale" aria-pressed="false">Actual size</button><button id="theme" aria-pressed="false">Dark mode</button></nav>
  <main>${tiles.join("")}</main>
  <script>
  const cards=[...document.querySelectorAll('article')];
  function show(ids){
    cards.forEach(c=>{c.hidden=ids.length>0&&!ids.includes(+c.dataset.i);c.querySelector('button').textContent=ids.length===1?'Back to all':'Inspect'});
    document.querySelector('main').classList.toggle('single',ids.length===1);
    window.scrollTo(0,0)
  }
  cards.forEach((c,i)=>{
    const s=c.querySelector('svg');c.style.setProperty('--w',s.getAttribute('width')+'px');c.style.setProperty('--h',s.getAttribute('height')+'px');
    c.querySelector('button').onclick=()=>show(document.querySelector('.single')?[]:[i])
  });
  document.querySelector('#all').onclick=()=>show([]);
  document.querySelector('#pair').onclick=()=>show([0,4]);
  for(const [id,cls] of [['scale','actual'],['theme','dark']]){
    const b=document.getElementById(id);b.onclick=()=>b.setAttribute('aria-pressed',document.body.classList.toggle(cls))
  }
  </script></html>`);
}
module.exports={metrics,svg,g,out};
if(require.main===module)main().catch(err=>{console.error(err);process.exitCode=1});
