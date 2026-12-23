import {overview} from "../scripts/lab/architecture-overview";
import {describe,it,expect} from "vitest";
import {candidates,assignModules,Profile} from "../scripts/lab/architecture-candidates";
import type { Understanding } from "../lib/repo/understand";
import { prefixAssigner } from "../lib/repo/imports";

const make=(paths:string[])=>new Map(paths.map(path=>[path,{path,size:35,text:"export function createServer() {}"}]));
const scan=(paths:string[])=>candidates({files:make(paths)},{edges:[["src/app.ts","examples/app.ts"]],languages:[],parsedFiles:0});
const mod=(id:string,paths:string[],main:string)=>({id,paths,main,fileCount:0,layer:"core" as const,label:id,description:id});
describe("C+2 component discovery",()=>{
 it("excludes examples, tests, declarations and manifests from runtime evidence",()=>{
   const r=scan(["src/app.ts","examples/app.ts","test/x.ts","package.json","types.d.ts"]);
   expect([...r.paths]).toEqual(["src/app.ts"]);
   expect(r.hints.join("")).toContain("createServer");
   expect(r.hints.join("")).not.toContain("examples");
 });
 it("bounds candidate context and covers other packages regardless of file order",()=>{
   const paths=[...Array.from({length:400},(_,i)=>"lib/"+i+".py"),"ui/button.ts"];
   const r=scan(paths);
   expect(r.hints.join("\n").length).toBeLessThanOrEqual(12500);
   expect(r.hints.join("")).toContain("ui/button.ts");
   expect(r.hints).toEqual(scan(paths.reverse()).hints);
   expect(r.limit).toBe(16);
 });
 it("assigns nested files to specific modules and selects a non-utility main",()=>{
   const paths=new Set(["pkg/api/a.py","pkg/common.py","pkg/b.py"]);
   const modules=[mod("big",["pkg/"],"pkg/api/a.py"),mod("small",["pkg/api/"],"pkg/api/a.py"),mod("copy",["pkg/api/"],"pkg/api/a.py")];
   const result=assignModules({modules} as Understanding,paths,new Map());
   expect(result.map(m=>[m.id,m.fileCount,m.main])).toEqual([["big",2,"pkg/b.py"],["small",1,"pkg/api/a.py"]]);
   for(const m of result) expect(prefixAssigner(result)(m.main)).toBe(m.id);
 });
 it("reserves an implementation for the role naming it as main, even if an earlier facade also lists it",()=>{
   const modules=[mod("exports",["index.js","routing.js"],"index.js"),mod("router",["routing.js"],"routing.js")];
   const result=assignModules({modules} as Understanding,new Set(["index.js","routing.js"]),new Map());
   expect(result.map(m=>m.paths)).toEqual([["index.js"],["routing.js"]]);
   expect(prefixAssigner(result)("routing.js")).toBe("router");
 });
 it("keeps the input intact and separates example code and diagnostic callers from the runtime",()=>{
   const labels=["Caller","API","Core","Adapter","Tutorial","Test runner","Diagnostics","Loose"];
   const parts=labels.map((label,i)=>({id:String(i),label,kind:i===0||i===5?"actor":"code",description:label,group:"g",paths:[i===4?"docs_src/a.py":"pkg/"+i+".py"]}));
   const graph={summary:"",howItWorks:[],groups:[{id:"g",label:"Main",kind:"other"}],parts,
      edges:parts.slice(1,7).map(p=>({from:"0",to:p.id,label:"calls"}))};
   const selected=overview(graph,{kind:"library",operation:"Send a request"});
   expect(selected.graph.parts.map(p=>p.label)).toEqual(labels.slice(0,4));
   expect(selected.graph.edges).toHaveLength(3);
   expect(graph.parts).toHaveLength(8);
   const tool=overview(graph,{kind:"framework",operation:"Run diagnostics and tests"});
   expect(tool.graph.parts.map(p=>p.label)).toContain("Test runner");
   expect(tool.graph.parts.map(p=>p.label)).toContain("Diagnostics");
 });
 it("rejects invented repository kinds",()=>{
   expect(Profile.safeParse({kind:"unknown",style:"modular",operation:"Run"}).success).toBe(false);
 });
});
