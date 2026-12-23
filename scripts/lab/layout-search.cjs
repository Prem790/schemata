// Offline layout experiment. Input is only the graph, never a reference drawing.
const {boxSize,placeLabels,titleWidth,layoutQuality} = require("../../lib/repo/layout.ts");
const step=14;
const rank=["actor","entry","core","engine","data","external"];
const byLayer=g=>[...g.groups].sort((a,b)=>rank.indexOf(a.layer)-rank.indexOf(b.layer));
const inside=(b,x,y,pad)=>x>=b.x-pad&&x<=b.x+b.width+pad&&y>=b.y-pad&&y<=b.y+b.height+pad;
const span=(a,b)=>Math.abs(a.x-b.x)+Math.abs(a.y-b.y);
function placement(g,random,split,side,spacing,extraGap=0){
  const rows=[],slots={}, members=t=>g.parts.filter(p=>p.group===t.id);
  const groups=byLayer(g);
  const rail=groups.find(t=>t.layer==="data"&&members(t).length<=3);
  let y=3;
  const pitch=Math.ceil((Math.max(...g.parts.map(p=>boxSize(p).width))+42+extraGap)/step);
  const railWidth=rail?Math.ceil((Math.max(...members(rail).map(p=>boxSize(p).width))+56)/step):0;
  const left=side<0?railWidth:0;
  const cols=Math.max(2,...groups.filter(t=>t!==rail).map(t=>Math.min(4,members(t).length)));
  let mid;
  for(const t of groups){
    if(t===rail)continue;
    const nodes=members(t);
    const outgoing=nodes.filter(a=>g.edges.some(e=>e.from===a.id&&nodes.some(b=>b.id===e.to)));
    const divide=nodes.length>cols || (split&&t.layer==="engine"&&outgoing.length&&outgoing.length<nodes.length);
    const first=divide && outgoing.length && outgoing.length<=cols ? outgoing : [];
    const list=[...first,...nodes.filter(p=>!first.includes(p))];
    if(t.layer==="core")mid=y;
    for(let i=0;i<list.length;){
      const count=i===0&&first.length?first.length:cols;
      const row=list.slice(i,i+count);
      if(i)y+=8;
      const xs=Array.from({length:cols},(_,k)=>left+11+k*pitch);
      const ids=row.map(p=>p.id);
      rows.push({ids,xs,y});
      ids.forEach((id,j)=>slots[id]={x:xs[j],y});
      i+=row.length;
    }
    y+=t.layer==="actor"?8:spacing;
  }
  if(rail){
    const x=side<0?10:left+11+(cols-1)*pitch+railWidth;
    const ids=members(rail).map(p=>p.id);
    ids.forEach((id,i)=>slots[id]={x,y:Math.max(4,(mid||Math.round(y/2))+Math.round((i-(ids.length-1)/2)*8))});
    rows.push({ids,xs:[]});
  }
  // Search column assignments. Reward short links, direct neighbours and few straight-line crossings.
  const edges=g.edges.map(e=>[e.from,e.to]);
  const orient=(a,b,c)=>(b.x-a.x)*(c.y-a.y)-(b.y-a.y)*(c.x-a.x);
  function cost(){
    let sum=0;
    for(let i=0;i<edges.length;i++){
      const a=slots[edges[i][0]],b=slots[edges[i][1]];
      sum+=span(a,b)+(a.x===b.x||a.y===b.y?0:5);
      if(g.edges[i].primary)sum+=2*Math.abs(a.x-b.x)+4*Math.max(0,a.x-b.x);
      for(let j=0;j<i;j++){
        const c=slots[edges[j][0]],d=slots[edges[j][1]];
        if(orient(a,b,c)*orient(a,b,d)<0&&orient(c,d,a)*orient(c,d,b)<0)sum+=24;
      }
      if(a.y===b.y&&a.x>b.x)sum+=10;
      if(a.y===b.y)sum+=Math.max(0,Math.abs(a.x-b.x)-pitch)*0.7;
    }
    return sum;
  }
  let current=cost(),best=current,result={...slots};
  const pick=a=>a[Math.floor(random()*a.length)];
  for(let i=0;i<760;i++){
    const row=pick(rows),a=pick(row.ids),old=slots[a];
    const goal=row.xs.length?{x:pick(row.xs),y:row.y}:slots[pick(row.ids)];
    if(!span(goal,old))continue;
    const b=row.ids.find(id=>!span(slots[id],goal));
    slots[a]=goal;if(b)slots[b]=old;
    const c=cost();
    if(c<current||random()<Math.exp((current-c)/(32*(1-i/760)))){
      current=c;
      if(c<best){best=c;result={...slots}}
    }else{slots[a]=old;if(b)slots[b]=goal}
  }
  const parts={},areas={};
  for(const p of g.parts){
    const {x,y}=result[p.id],size=boxSize(p);
    parts[p.id]={x:x*step-size.width/2,y:y*step-size.height/2,...size};
  }
  for(const t of groups){
    if(t.layer==="actor")continue;
    const boxes=members(t).map(p=>parts[p.id]);
    const x=Math.min(...boxes.map(b=>b.x))-16,y=Math.min(...boxes.map(b=>b.y))-32;
    areas[t.id]={x,y,width:Math.max(...boxes.map(b=>b.x+b.width))-x+16,height:Math.max(...boxes.map(b=>b.y+b.height))-y+14};
  }
  return {parts,groups:areas,centers:result};
}

function route(g,l,random,penalty){
  const {parts,groups,centers}=l;
  const W=Math.max(...Object.values(centers).map(p=>p.x))+13,H=Math.max(...Object.values(centers).map(p=>p.y))+7;
  const N=W*H,blocked=new Uint8Array(N),used=new Uint8Array(N);
  const point=i=>({x:i%W*step,y:Math.floor(i/W)*step});
  const boxes=Object.values(parts);
  for(let i=0;i<N;i++){
    const {x,y}=point(i);
    if(boxes.some(b=>inside(b,x,y,9)))blocked[i]=1;
  }
  const ports={};
  for(const [id,c] of Object.entries(centers)){
    const b=parts[id],list=ports[id]=[];
    for(const d of [1,-1,W,-W]){
      const vertical=Math.abs(d)>1;
      const radius=Math.floor(((vertical?b.width:b.height)/2-12)/step);
      for(let j=-radius;j<=radius;j++){
        let i=c.x+W*c.y+j*(vertical?1:W);
        while(blocked[i])i+=d;
        const p=point(i);
        if(vertical)p.y=d>0?b.y+b.height:b.y;
        else p.x=d>0?b.x+b.width:b.x;
        list.push({i,p,d,axis:vertical?1:0,cost:Math.abs(j)*2+Math.round(span(p,point(i))/step*5)});
      }
    }
  }
  const edges=[],groupOf=Object.fromEntries(g.parts.map(p=>[p.id,p.group]));
  const order=g.edges.map((e,i)=>({i,n:span(centers[e.from],centers[e.to])*(0.45+random())})).sort((a,b)=>a.n-b.n);
  const dist=new Int32Array(N*2),prev=new Int32Array(N*2);
  for(const {i:index} of order){
    const {from,to,label,secondary}=g.edges[index];
    const other=Object.entries(groups).filter(([k])=>k!==groupOf[from]&&k!==groupOf[to]).map(([,b])=>b);
    const queue=[],targets=new Map(),starts=new Map();
    dist.fill(1e8);
    function push(s,c,p){
      if(c>=dist[s])return;
      dist[s]=c;prev[s]=p;
      (queue[c]??=[]).push(s);
    }
    for(const port of ports[from])if(!used[port.i]){
      const s=port.i+port.axis*N;
      starts.set(s,port);push(s,port.cost,-1);
    }
    for(const port of ports[to])if(!used[port.i])targets.set(port.i,port);
    let best=Infinity,end,tail;
    for(let c=0;c<queue.length&&c<best;c++){
      if(!queue[c])continue;
      for(const s of queue[c]){
        if(dist[s]!==c)continue;
        const i=s%N,axis=s>=N?1:0,target=targets.get(i);
        if(target){
          const score=c+target.cost+(target.axis===axis?0:22);
          if(score<best){best=score;end=s;tail=target}
        }
        for(const d of [1,-1,W,-W]){
          const j=i+d,a=Math.abs(d)>1?1:0;
          if(j<0||j>=N||(!a&&Math.abs(j%W-i%W)>1)||blocked[j])continue;
          if((used[i]&&axis!==a)||(used[j]&&(used[j]&(1<<a))))continue;
          const ns=j+a*N;
          let price=c+6+(a===axis?0:22)+(used[j]?penalty:0);
          if(Math.floor(j/W)<Math.min(centers[from].y,centers[to].y)-5 || Math.floor(j/W)>Math.max(centers[from].y,centers[to].y)+5)price+=30;
          if(price>=dist[ns])continue;
          if(other.some(b=>inside(b,j%W*step,Math.floor(j/W)*step,1)))price+=9;
          push(ns,price,s);
        }
      }
    }
    if(!tail)return null;
    const path=[];
    for(let s=end;s!==-1;s=prev[s])path.push(s);
    path.reverse();
    const start=starts.get(path[0]),points=[start.p];
    for(let k=0;k<path.length;k++){
      const s=path[k],i=s%N;
      const a=s>=N?1:0,b=k+1<path.length?Number(path[k+1]>=N):tail.axis;
      if(a!==b)points.push(point(i));
      used[i]|=k===0||k===path.length-1?3:(1<<a)|(1<<b);
    }
    points.push(tail.p);
    edges[index]={from,to,text:label,points,secondary:!!secondary};
  }
  const titles=g.groups.filter(t=>groups[t.id]).map(t=>({...groups[t.id],width:Math.min(titleWidth(t.label),groups[t.id].width),height:28}));
  const labels=[];
  let obscured=0;
  const lines=edges.flatMap(e=>e.points.slice(1).map((p,i)=>{
    const a=e.points[i];
    return {edge:e,x:Math.min(a.x,p.x),y:Math.min(a.y,p.y),width:Math.abs(a.x-p.x),height:Math.abs(a.y-p.y)};
  }));
  for(const edge of edges){
    const obstacles=[...boxes,...titles,...labels.filter(Boolean)];
    let [label]=placeLabels([edge],[...obstacles,...lines.filter(line=>line.edge!==edge)]);
    if(!label){obscured++;[label]=placeLabels([edge],obstacles)}
    labels.push(label);
  }
  edges.forEach((e,i)=>e.label=labels[i]);
  const all=[...boxes,...Object.values(groups),...labels.filter(Boolean),...edges.flatMap(e=>e.points)];
  const x=Math.min(...all.map(p=>p.x))-10,y=Math.min(...all.map(p=>p.y))-10;
  for(const p of all){p.x-=x;p.y-=y}
  const width=Math.ceil(Math.max(...all.map(p=>p.x+(p.width||0)))+10);
  const height=Math.ceil(Math.max(...all.map(p=>p.y+(p.height||0)))+10);
  return {obscured,v:2,parts,groups,edges,width,height};
}
module.exports=function automatic(g,metrics){
  let seed=1;
  const random=()=>((seed=Math.imul(seed,1664525)+1013904223>>>0)/4294967296);
  let best,valid=0;
  const pool=[];
  let reroll=123;
  const sample=()=>((reroll=Math.imul(reroll,1664525)+1013904223>>>0)/4294967296);
  for(let i=0;i<160;i++){
    const l=i>=96 ? (pool.length>=8 ? pool[i%Math.min(8,pool.length)].l :
      placement(g,random,i%2,i%4<2?-1:1,12+(i%3),56+(i%3)*14)) : placement(g,random,i%2,i%4<2?-1:1,10+(i>>2)%2);
    const trial=structuredClone(l);
    if(i>=96){
      // Give crowded inter-group edges more room. Stagger the upper rows to vary port alignment.
      const extra=1+i%3;
      for(const t of g.groups){
        const upper=["entry","actor"].includes(t.layer);
        const dx=upper?(Math.floor(i/3)%5-2)*2:0;
        const dy=upper?0:extra;
        const shift=b=>{b.x+=dx*step;b.y+=dy*step};
        if(trial.groups[t.id])shift(trial.groups[t.id]);
        for(const p of g.parts.filter(p=>p.group===t.id)){
          shift(trial.parts[p.id]);
          trial.centers[p.id].x+=dx;trial.centers[p.id].y+=dy;
        }
      }
    }
    const drawing=route(g,trial,i>=96?sample:random,i>=96?50+Math.floor(sample()*80):32+21*(i%4));
    if(!drawing)continue;
    const m=metrics(drawing,g);
    if(m.bad||m.labels!==g.edges.length){
      if(i===0||i===96)console.log("Invalid geometry",m.bad,"unplaced",drawing.edges.filter(e=>!e.label).map(e=>e.text));
      continue;
    }
    valid++;
    const score=drawing.obscured*240+m.crossings*285+m.total/14+m.longest/2+m.bends*6-m.fit*12;
    if(i<96){pool.push({l,score});pool.sort((a,b)=>a.score-b.score)}
    if(!best||score<best.score)best={score,drawing,m};
  }
  if(!best)throw Error("No valid layout");
  console.log("Valid candidates",valid,"of 160",best.m,"label fallbacks",best.drawing.obscured);
  return best.drawing;
};
