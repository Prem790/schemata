import type { RepoGraph } from "../../lib/repo/graph";
import type { ImportGraph } from "../../lib/repo/imports";

// Recover a missing input to an implementation only when another main file imports it directly.
// This proves a static dependency, not runtime execution. Keep the existing outgoing edge budget.
export function restoreInputs(graph:RepoGraph,imports:ImportGraph) {
 const mains=new Map(graph.parts.filter(p=>p.main).map(p=>[p.main,p.id]));
 const links=imports.edges.map(([a,b])=>[mains.get(a),mains.get(b)] as const);
 const edges=graph.edges.map(e=>({...e}));
 for(const p of graph.parts){
   if(p.kind!=="code"||edges.some(e=>e.to===p.id))continue;
   const options=links.filter(([a,b])=>a&&a!==b&&b===p.id&&!edges.some(e=>e.from===b&&e.to===a));
   for(const [from] of options){
     if(!from)continue;
     const outgoing=edges.filter(e=>e.from===from);
     const redundant=outgoing.find(e=>e.secondary&&e.label==="uses"&&edges.some(o=>o!==e&&!o.secondary&&o.to===e.to));
     if(outgoing.length>=5&&!redundant)continue;
     if(outgoing.length>=5&&redundant)edges.splice(edges.indexOf(redundant),1);
     edges.push({from,to:p.id,label:"imports",source:"code",weight:1});
     break;
   }
 }
 return {...graph,edges};
}
