const {out,metrics,svg}=require("./optics-layout-lab.cjs");
const auto=require("./layout-search.cjs"),fs=require('fs'),path=require('path'),sharp=require('sharp'),assert=require('node:assert/strict');
const file=n=>path.join(out,n);
const read=n=>fs.readFileSync(file(n));
const write=(n,d)=>fs.writeFileSync(file(n),d);
const names=['requests','fastapi','express'];
async function main(){
 for(const n of names){
  try{
   const {graph:g,layout,sha}=JSON.parse(read(n+'-analysis.json'));
   const cache=n+'-F.json';
   console.log(n,sha,g.parts.length,g.edges.length);
   const f=fs.existsSync(file(cache))?JSON.parse(read(cache)):auto(g,metrics);
   assert.deepEqual(f.edges.map(e=>[e.from,e.to,e.text]),g.edges.map(e=>[e.from,e.to,e.label]));
   write(cache,JSON.stringify(f));
   for(const [id,l] of [['current',layout],['F',f]]){
    const visible={...l,edges:l.edges.filter((e,i)=>!g.edges[i].secondary)};
    console.log(id,visible.edges.length,metrics(visible,g));
    const pic=svg(l,n+id,'light',g);
    write(n+'-'+id+'.svg',pic);
    await sharp(Buffer.from(pic)).resize({width:600}).png().toFile(file(n+'-'+id+'.png'));
   }
  }catch(e){console.error(n,e.message);process.exitCode=1}
 }
}
async function boards(){
 let html=`<!doctype html><html lang="en"><meta charset="utf-8"><meta name="viewport" content="width=device-width,initial-scale=1"><title>Schemata · Cross-repository layout test</title>
 <style>*{box-sizing:border-box}body{background:#edf1f6;color:#1b3048;font:15px/1.5 system-ui;margin:2vw}h1,h2,h3,p{margin:0 0 8px}h1{font-size:clamp(22px,3vw,34px);letter-spacing:-.03em}small{font-weight:bold;letter-spacing:.13em}section{margin:30px 0}main{display:grid;grid-template-columns:repeat(3,minmax(0,1fr));gap:14px}article{padding:16px;background:white;border-radius:16px}a{color:#235693}button{border:1px solid #b7c5d5;background:white;border-radius:9px;cursor:pointer;padding:6px 12px;color:inherit;font:inherit}button:hover{background:#def}p{color:#425b75}header{display:flex;justify-content:space-between;align-items:center}img{width:100%;height:100%;object-fit:contain}figure{margin:12px 0 0;background:#eef4fb;aspect-ratio:11/8}article:last-child figure{background:#f3edff}article:fullscreen{display:flex;flex-direction:column;overflow:auto}article:fullscreen figure{flex:1;min-height:0;aspect-ratio:auto}article:fullscreen img{max-height:100%}article.full{position:fixed;inset:0;z-index:1;overflow:auto}article.full figure{height:80vh;width:100%}@media(max-width:950px){main{grid-template-columns:1fr}}</style>
 <small>SCHEMATA / LAYOUT STUDY</small><h1>Current, F and GitDiagram</h1>
 <p>Current and F share one engine v3 graph per repository. Counts cover visible arrows only. Fit uses 1100 × 800 units, capped at 100%. GitDiagram captures come from its public pages. Their commits are unverified.</p>
 <p>Choose Inspect to enlarge a diagram. Escape returns to the comparison.</p>`;
 for(const n of names){
 const {slug,sha,graph:g,layout}=JSON.parse(read(n+'-analysis.json'));
 const f=JSON.parse(read(n+'-F.json'));
 const layers=[];
 html+='<section><h2>'+slug+'</h2><p><a href="https://github.com/'+slug+'/tree/'+sha+'">'+sha.slice(0,8)+'</a> · '+g.parts.length+' nodes · '+g.edges.filter(e=>!e.secondary).length+' visible arrows · '+g.edges.filter(e=>e.secondary).length+' hidden · <a href="https://gitdiagram.com/'+slug+'">GitDiagram source</a></p><main>';
 for(const [i,title] of ['Current','F · Automatic','GitDiagram'].entries()){
 const l=[layout,f][i], pic=read(n+['-current.svg','-F.svg','-git.png'][i]);
 const m=l?metrics({...l,edges:l.edges.filter((e,j)=>!g.edges[j].secondary)},g):null;
 const label=m?m.fit+'% fit   /   '+m.crossings+' crossings   /   '+m.bends+' bends':'Public page  /  independent graph';
 const src='data:image/'+(l?'svg+xml':'png')+';base64,'+pic.toString('base64');
 html+='<article><header><h3>'+title+'</h3><button>Inspect</button></header><p>'+label+'</p><p>'+(m?m.total.toLocaleString('en-US')+' total route length · '+m.longest+' longest':'Browser capture · full diagram')+'</p><figure><img alt="'+slug+' '+title+'" src="'+src+'"></figure></article>';
 const header=`<svg xmlns="http://www.w3.org/2000/svg" width="1140" height="980" font-family="Segoe UI, sans-serif"><rect width="1140" height="980" rx="20" fill="white"/><text x="26" y="55" font-size="37" font-weight="bold" fill="#172e49">${title}</text><text x="26" y="103" font-size="29" fill="#405779">${label}</text><rect x="20" y="145" width="1100" height="800" rx="12" fill="${l?'#eef4fb':'#f3edff'}"/></svg>`;
 const {data,info}=await sharp(pic).resize(1100,800,{fit:'inside',withoutEnlargement:true}).png().toBuffer({resolveWithObject:true});
 const x=24+i*1164;
 layers.push({input:Buffer.from(header),left:x,top:24},{input:data,left:x+20+Math.round((1100-info.width)/2),top:169+Math.round((800-info.height)/2)});
 }
 html+='</main></section>';
 const board=await sharp({create:{width:3516,height:1028,channels:3,background:'#dce4ef'}}).composite(layers).png().toBuffer();
 write(n+'-board.png',board);
 await sharp(board).resize(1450).png().toFile(file(n+'-preview.png'));
 }
 write('three-repos.html',html+`<script>for(const b of document.querySelectorAll('button'))b.onclick=()=>{const a=b.closest('article');a.classList.toggle('full');b.textContent=a.classList.contains('full')?'Close':'Inspect'};document.onkeydown=e=>{if(e.key==='Escape')document.querySelector('article.full button')?.click()}</script></html>`);
}
main().then(boards);
