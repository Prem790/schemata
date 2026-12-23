import {describe,it,expect} from "vitest";
import {restoreInputs} from "../scripts/lab/architecture-inputs";
import {reconcile} from "../scripts/lab/architecture-reconcile";
import {collect,refineModules,integrations} from "../scripts/lab/architecture-signals";
import {candidates,assignModules} from "../scripts/lab/architecture-candidates";
import type {Understanding} from "../lib/repo/understand";

function fixture(sources: Record<string,string>){
 const files=new Map(Object.entries(sources).map(([path,text])=>[path,{path,text,size:text.length}]));
 const {paths}=candidates({files},{edges:[],languages:[],parsedFiles:0});
 const signals=collect({files},paths);
 const u={actors:[],externals:[],modules:[{id:"m",label:"Service",layer:"core",main:"src/run.js",paths:["src/"],description:"Runs",fileCount:1}]} as unknown as Understanding;
 return {paths,signals,u};
}
describe("architecture evidence",()=>{
 it("restores only imports between real main files and does not duplicate them",()=>{
   const parts=["a","b","c"].map(id=>({id,kind:"code",label:id,group:"g",main:id+".js",description:id,paths:[id+".js"]}));
   const g={parts,edges:[],summary:"",howItWorks:[],groups:[]};
   const imports={edges:[["a.js","b.js"],["missing.js","c.js"]] as [string,string][],parsedFiles:3,languages:[]};
   const restored=restoreInputs(g,imports);
   expect(restored.edges).toEqual([{from:"a",to:"b",label:"imports",source:"code",weight:1}]);
   expect(restoreInputs(restored,imports)).toEqual(restored);
   expect(g.edges).toEqual([]);
 });
 it("groups co-located roles and separates public interfaces owned by a broad directory",()=>{
   const {paths,signals,u}=fixture({"src/run.js":"const r = new Router();\napp.use(fn)","src/tool.py":"service = FastMCP('tools')"});
   refineModules(u,signals,10);
   const result=assignModules(u,paths,new Map());
   expect(result.map(m=>m.label)).toEqual(["Routing & Middleware","Protocol server"]);
   expect(result.map(m=>m.fileCount)).toEqual([1,1]);
   expect(result[1].layer).toBe("entry");
 });
 it("ignores imports, comments, test code and documentation examples",()=>{
   const {signals}=fixture({"src/run.js":"import axios from 'axios';\n// fetch(url)","docs_src/guide.py":"requests.get(url)","test/tool.py":"client.messages.create(data)"});
   expect(signals).toEqual([]);
 });
 it("accepts only owned call sites and rejects duplicate proof or a fabricated token",()=>{
   const {u,signals}=fixture({"src/run.js":"const result = await fetch(url);","vendor/x.py":"requests.post(url)"});
   u.externals=["api","copy","lib","other"].map(id=>({id,label:id,description:id}));
   const proof=u.externals.map(({id})=>({id,file:id==="other"?"vendor/x.py":"src/run.js",excerpt:id==="lib"?"import":id==="other"?"requests.post(":"fetch("}));
   const {evidence,rejected}=integrations(u,signals,proof);
   expect(rejected).toEqual(["copy","lib","other"]);
   expect(evidence[0]).toMatchObject({from:"m",id:"api",signal:{line:1}});
 });
 it("restores declared CLI, exported facade and independent routing declarations",()=>{
   const src={"src/run.js":"", "pkg/__init__.py":"    from pkg import Client\nfrom typing import Any\nfrom pkg.client import Client","pkg/client.py":"class Client: pass",
       "pkg/entry.py":"def run(): pass", "pkg/dispatch.py":"class MainRouter:\n    def add_route(self): pass"};
   const {u,signals,paths}=fixture(src);
   const files=new Map(Object.entries(src).map(([path,text])=>[path,{path,text,size:text.length}]));
   reconcile(u,{files},{entryPoints:[{kind:"cli",file:"pkg/entry.py",name:"command",detail:null}]},paths,new Map(),signals,10);
   expect(u.modules.map(m=>m.main)).toEqual(["src/run.js","pkg/entry.py","pkg/client.py","pkg/dispatch.py"]);
 });
 it("accepts a concrete implementation in a utilities file without creating a new generic utility module",()=>{
   const src={"src/run.js":"","src/utils.py":"def get_openapi(): pass"};
   const {u,signals,paths}=fixture(src);
   const files=new Map(Object.entries(src).map(([path,text])=>[path,{path,text,size:text.length}]));
   u.modules[0].label="Schema generation";
   reconcile(u,{files},{entryPoints:[]},paths,new Map(),signals,6);
   expect(u.modules[0].main).toBe("src/utils.py");
 });
 it("keeps real authentication and cookie logic separate from a library facade",()=>{
   const {u,signals}=fixture({"src/run.js":"","src/policy.py":"class BasicAuth:","src/state.py":"class MyCookieJar:"});
   refineModules(u,signals,6);
   expect(u.modules.map(m=>m.label)).toEqual(["Service","Authentication","Cookie handling"]);
 });
});
