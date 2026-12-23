const test=require("node:test");
const assert=require("node:assert/strict");
const select=require("./flow-selection.cjs");
test("shared execution tail requires a directed bridge and preserves setup",()=>{
 const args=fixture([["user","entry"],["entry","check"],["setup","factory"],["factory","dispatch"],["dispatch","output"]],["user","entry","check"]);
 args[1].push({title:"Other",steps:["setup","factory","dispatch","output"].map(part=>({part}))});
 assert.deepEqual(select(...args).primary,["user","entry","check"]);
 args[0].edges.push({from:"entry",to:"dispatch",label:"invokes",source:"code"});
 const plan=select(...args);
 assert.deepEqual(plan.primary,["user","entry","dispatch","output"]);
 assert(plan.graph.edges.some(e=>e.to==="check"&&!e.primary));
});
const fixture=(pairs,path)=>{
 const parts=["user","setup","factory","entry","dispatch","check","output","remote"].map((id,i)=>({
  id,label:id,kind:i<2?"actor":id==="remote"?"external":"code"
 }));
 const edges=pairs.map(([from,to,label="calls"])=>({from,to,label,source:"code"}));
 const flows=[{title:"Run",steps:path.map(part=>({part,action:""}))}];
 return [{parts,edges},flows];
};
test("preserves entry bridges and sibling operations, stops at return",()=>{
 const args=fixture([["user","entry","starts"],["entry","dispatch"],["dispatch","check"],["dispatch","output"]],
 ["user","entry","check","output","user"]);
 const plan=select(...args);
 assert.deepEqual(plan.primary,["user","entry","dispatch","output"]);
 assert.equal(plan.graph.edges.filter(e=>e.primary).length,3);
 assert(plan.graph.edges.some(e=>e.to==="check"&&!e.primary));
});
test("keeps factory connected while redirecting generic caller to inferred entry",()=>{
 const plan=select(...fixture([["user","factory","uses"],["setup","factory"],["factory","entry"]],["user","entry"]));
 assert(plan.graph.edges.some(e=>e.from==="factory"&&e.to==="entry"));
 assert(plan.graph.edges.some(e=>e.primary&&e.source==="inferred"&&e.to==="entry"));
 assert(plan.hidden.some(e=>e.from==="user"&&e.to==="factory"));
});
test("does not reverse internal edges or attach a service to the wrong caller",()=>{
 const args=fixture([["user","entry"],["output","entry"],["entry","remote"]],["user","entry","output"]);
 const site={id:"remote",from:"output",signal:{role:"HTTP"}};
 const plan=select(...args,[site]);
 assert.deepEqual(plan.primary,["user","entry"]);
 assert(!plan.graph.edges.some(e=>e.to==="remote"));
 assert.deepEqual(select(...args,[{...site,from:"entry"}]).primary,["user","entry","remote"]);
});
