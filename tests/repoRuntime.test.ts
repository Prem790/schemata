import { capArrows, protectHandoffs } from "@/lib/repo/rules";
import { expect, it } from "vitest";
import type { RepoGraph } from "@/lib/repo/graph";
import type { Understanding } from "@/lib/repo/understand";
import { collectSignals } from "@/lib/repo/signals";
import { auditRuntime, connectRuntime, hostedFlows, runtimeGraph } from "@/lib/repo/runtime";
import { layoutGraph } from "@/lib/repo/layout";
import { openingViewport } from "@/lib/repo/viewport";
import { HANDLERS } from "@/lib/jobs/handlers";
import { ENGINE_VERSION } from "@/lib/repo/engine";

const modules = ["app", "route", "worker"].map((id) => ({
  id, label: id, description: id, main: id + ".py", paths: [id + ".py"], fileCount: 1, layer: "core" as const,
}));
function fixture(source: string, caller: string) {
  const src = {files: new Map([["app.py", {text: source, size: source.length, path: "app.py"}]])};
  const actors = [{id:"actor", label:caller, kind:"program" as const, description:caller}];
  const flows = [{title:"Runtime", steps:["actor","app","route"].map((part) => ({part,action:part,file:null}))}];
  const u: Understanding = { actors, modules, flows, profile:{kind:"framework",operation:"handles HTTP requests",style:"dispatch"},
    summary:"test", externals:[], howItWorks:[], files:[], folders:[], glossary:[], stack:[], startHere:[] };
  const graph: RepoGraph = { summary:"test", howItWorks:[],
    groups:[{id:"actors",label:"Actors",kind:"other",layer:"actor"},{id:"core",label:"Core",kind:"backend",layer:"core"}],
    parts:[{...actors[0],kind:"actor",paths:[],group:"actors"},...modules.map((m)=>({...m,kind:"code",group:"core"}))],
    edges:[{from:"actor",to:"app",label:"calls"},{from:"app",to:"route",label:"dispatches"}] };
  return {graph:runtimeGraph(graph,u,collectSignals(src,src.files.keys()),src),flows};
}

it("isolates jobs from pre-versioning workers",()=>{
  expect(Object.keys(HANDLERS)).toContain("repo_analysis_v"+ENGINE_VERSION);
  expect(HANDLERS.repo_analysis).toBeUndefined();
});
it("preserves host identities and directed execution when a model names a server as caller",async()=>{
  const {graph,flows}=fixture("async def __call__(self, scope, receive, send):","ASGI server");
  expect(graph.parts.filter(p=>p.label==="ASGI server")).toHaveLength(1);
  const steps=hostedFlows(graph,flows)[0].steps;
  expect(steps.map(s=>s.part)).toEqual(["runtime-actor","actor","app","route"]);
  expect((await layoutGraph(graph)).width).toBeGreaterThan(0);
});
it("keeps outbound transports distinct from incoming listeners",()=>{
  const {graph}=fixture("response = conn.urlopen(url)","Client program");
  expect(graph.parts.filter(p=>p.boundary).map(p=>p.boundary)).toEqual(["remote"]);
  expect(graph.edges.some(e=>e.from==="app" && e.to===graph.parts.find(p=>p.boundary==="remote")?.id)).toBe(true);
});
it("requires an import and use before showing delegated packages",()=>{
  const code="const Router = require('router');\napp.use(fn);\n";
  expect(fixture(code,"Client").graph.parts.some(p=>p.boundary)).toBe(false);
  expect(fixture(code+"new Router();","Client").graph.parts.some(p=>p.boundary==="dependency")).toBe(true);
});
it("repairs with a real directed import and reports remaining gaps",()=>{
  const {graph}=fixture("","Program");
  expect(auditRuntime(graph,[]).unreachable).toEqual(["worker"]);
  const next=connectRuntime(graph,new Map([["route",new Map([["worker",1]])]]));
  expect(next.edges.at(-1)).toMatchObject({from:"route",to:"worker",label:"imports",source:"code"});
  expect(auditRuntime(next,[]).unreachable).toEqual([]);
});
it("enlarges small diagrams and keeps a readable mobile floor",()=>{
  expect(openingViewport(700,1500,400,950).zoom).toBeGreaterThan(1);
  expect(openingViewport(1800,390,1300,640).zoom).toBeGreaterThan(.8);
});

it("protects dispatch and transport handoffs from high-volume supporting imports",()=>{
  const { graph } = fixture("", "Program");
  const edges: RepoGraph["edges"] = Array.from({length:6},(_,i)=>({from:"app",to:"helper"+i,label:"imports",weight:50,source:"code"}));
  edges.push({from:"app",to:"route",label:"dispatches route",source:"code"},
    {from:"app",to:"worker",label:"delegates send",source:"code"});
  protectHandoffs(edges,graph.parts);
  const visible = capArrows(edges,new Set()).edges.filter(e=>!e.secondary);
  expect(visible.map(e=>e.to)).toEqual(expect.arrayContaining(["route","worker"]));
});
it("uses the application rather than its protocol wrapper and separates unrelated layers",()=>{
  const {graph,flows}=fixture("", "HTTP client");
  graph.parts.find(p=>p.id==="route")!.label="Auth middleware";
  graph.parts.find(p=>p.id==="app")!.label="Web application";
  graph.edges[1].source="code";
  graph.groups.push({id:"cli",label:"CLI startup",kind:"api",layer:"entry"},{id:"view",label:"Template rendering",kind:"library",layer:"engine"});
  const src={files:new Map([["app.py",{path:"app.py",text:"const Router = require('router');\nnew Router();",size:45}]])};
  const signals=collectSignals(src,src.files.keys());
  signals.push({file:"route.py",role:"ASGI",line:2,call:"async def __call__(self, scope",remote:false});
  const next=runtimeGraph(graph,{modules,flows,profile:{kind:"framework",operation:"serve",style:"web"}} as Understanding,signals,src);
  const host=next.parts.find(p=>p.boundary==="environment")!;
  expect(host.group).not.toBe("cli");
  expect(next.parts.find(p=>p.boundary==="dependency")!.group).not.toBe("view");
  expect(next.edges).toContainEqual(expect.objectContaining({from:host.id,to:"app",primary:true}));
});

it("distinguishes a proven indirect dependency from a guessed callback",()=>{
  const {graph}=fixture("", "Program");
  const files: [string,string][] = [["route.py","glue.py"],["glue.py","worker.py"]];
  const link=connectRuntime(graph,new Map(),files).edges.find(e=>e.to==="worker");
  expect(link).toMatchObject({label:"indirect import",source:"code",evidence:{file:"route.py",via:"glue.py",target:"worker.py"}});
  expect(connectRuntime(graph,new Map(),files.slice(1)).edges.some(e=>e.to==="worker")).toBe(false);
});
