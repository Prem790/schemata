const test=require("node:test");
const assert=require("node:assert/strict");
const deepen=require("./flow-depth.cjs");
const graph={
 parts:["user","caller","worker","alternate"].map((id,i)=>({id,kind:i?"code":"actor",group:"runtime",label:id,main:i?id+".py":null})),
 groups:[],edges:[["user","caller"],["caller","worker"],["alternate","worker"]].map(([from,to])=>({from,to,label:"runs",source:"code"}))
};
const flows=[{title:"Run",steps:["user","caller","worker"].map(part=>({part}))}];
const facts=[
 ...["caller","alternate"].map(from=>({from,file:from+".py",target:"runner.py",kind:"call",symbol:"Pipeline",detail:3})),
 {file:"runner.py",target:"worker.py",to:"worker",kind:"call",symbol:"run_batch"}
];
test("recovers a shared intermediate and retains directed proof",()=>{
 const result=deepen(graph,flows,[],facts);
 assert.deepEqual(result.primary,["user","caller","coord-runner.py","worker"]);
 assert(!result.graph.edges.some(e=>e.from==="caller"&&e.to==="worker"));
 assert.equal(result.graph.edges.find(e=>e.from==="coord-runner.py").proof.symbol,"run_batch");
 assert.equal(graph.parts.length,4);
});
test("a passive data class, a single caller or an import alone cannot create a bridge",()=>{
 for(const xs of [facts.map(f=>({...f,detail:0})),facts.slice(1),facts.map(f=>({...f,kind:"import"}))]){
  assert.equal(deepen(graph,flows,[],xs).graph.parts.length,4);
 }
});
test("receiver matching stays inferred and supersedes unrelated construction",()=>{
 const refs=["call","receiver"].map((kind,i)=>({kind,file:"caller.py",target:"worker.py",from:"caller",to:"worker",symbol:i?"run":"Worker"}));
 const link=deepen(graph,flows,[],refs).graph.edges.find(e=>e.from==="caller");
 assert.equal(link.source,"inferred");
 assert.equal(link.proof.symbol,"run");
});
test("an imported package alone never becomes a runtime service",()=>{
 const refs=[{from:"caller",file:"caller.js",kind:"import",target:"pkg:x",symbol:"X"}];
 assert(!deepen(graph,flows,[],refs).graph.parts.some(p=>p.kind==="external"));
});
