const test=require("node:test");
const assert=require("node:assert/strict");
const {views,classify}=require("./journey-selection.cjs");
const op=(line,scope,verb,kind="call")=>({file:"service.py",id:"core",line,scope,op:verb,kind,snippet:verb+"()"});
const plan={title:"Run",primary:["client","core"],evidence:[],graph:{
 parts:[{id:"client",kind:"actor"},{id:"core",kind:"code"},{id:"io",kind:"code"}],
 edges:[{from:"client",to:"core"},{from:"core",to:"io",proof:{file:"service.py",line:4}}]
}};
const events=[op(4,"Service.__init__","Transport"),op(12,"Service.run","execute"),op(14,"Service.run","BadInput","raise"),op(15,"Service.run","cleanup")];
test("construction, execution, completion and errors stay distinct",()=>{
 const [run,init,completion,error]=views(plan,events);
 assert.deepEqual(run.rows.map(t=>t.line),[12,15]);
 assert.deepEqual(init.active,[1]);
 assert.deepEqual(run.active,[0]);
 assert.equal(completion.rows[0].line,15);
 assert.equal(error.rows[0].line,14);
});
test("unknown source and missing alternatives produce no invented journey",()=>{
 assert.deepEqual(views(plan,[],[{title:"Unknown",steps:[]}]),[]);
});
test("scope matters when separating construction from calls",()=>{
 assert.equal(classify(op(1,"Worker.__init__","execute")),"setup");
 assert.equal(classify(op(2,"Worker.process","execute")),"run");
 assert.equal(classify(op(3,"Worker.process","response","return")),"finish");
});
test("a component can recur without introducing an artificial self edge",()=>{
 const [run]=views(plan,events);
 assert.equal(run.nodes.find(n=>n.id==="core").steps.length,2);
 assert.equal(run.active.length,1);
});
