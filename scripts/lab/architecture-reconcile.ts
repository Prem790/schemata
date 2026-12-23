import type { RepoFacts } from "../../lib/repo/facts";
import type { RepoSource } from "../../lib/repo/source";
import type { Understanding } from "../../lib/repo/understand";
import { prefixAssigner } from "../../lib/repo/imports";
import { assignModules } from "./architecture-candidates";
import type { Signal } from "./architecture-signals";

// Use the public contract and concrete declarations to reconcile the proposed component boundaries.
export function reconcile(u:Understanding, src:Pick<RepoSource,"files">, facts:Pick<RepoFacts,"entryPoints">,
  paths:Set<string>, popularity:Map<string,number>, signals:Signal[], limit:number) {
  const changes:string[]=[];
  function add(file:string,label:string,description:string,layer:"entry"|"core",extra:string[]=[]){
    if(!paths.has(file)||u.modules.some(m=>m.main===file)||u.modules.length>=limit)return;
    let id="surface-"+u.modules.length;
    while([...u.modules,...u.actors,...u.externals].some(p=>p.id===id))id+="-a";
    u.modules.push({id,label,layer,description,main:file,paths:[file,...extra],fileCount:1+extra.length});
    changes.push(label);
  }
  for(const e of facts.entryPoints){
    if(e.kind==="cli"&&paths.has(e.file)&&!prefixAssigner(u.modules)(e.file))
      add(e.file,"Command line","Runs the declared "+e.name+" command through "+(e.detail||e.file)+".","entry");
  }
  for(const file of paths){
    if(!/(^|\/)__init__\.py$/.test(file)||file.split("/").length>3)continue;
    const text=src.files.get(file)?.text??"";
    const root=file.slice(0,-"__init__.py".length);
    const exports=[...text.matchAll(/^\s*from\s+([\w.]+)\s+import\s+([A-Z]\w*)\s*(?:#[^\n]*)?$/gm)];
    const local=exports.filter(([,mod])=>mod.startsWith(".") || mod.split(".").slice(0,-1).join(".")===root.split("/").filter(Boolean).at(-1));
    const symbols=new Set(local.map(m=>m[2]));
    if(symbols.size!==1 || prefixAssigner(u.modules)(file))continue;
    const [,mod,symbol]=local[0];
    const target=root+mod.split(".").pop()+".py";
    if(!prefixAssigner(u.modules)(target)&&src.files.get(target)?.text?.match(new RegExp("^class "+symbol+"\\b","m")))
      add(target,"Library facade","Exposes "+symbol+" to importing applications.","entry",[file]);
  }
  for(const file of paths){
    if(!/\.py$/.test(file))continue;
    const text=src.files.get(file)?.text??"";
    if(/^class\s+\w*(?:Router|Route)\b/m.test(text)&&/^\s*(?:async )?def\s+\w*(?:route|handler)\w*\(/m.test(text))
      add(file,"Request routing","Matches registered routes and builds the handler for each request.","core");
  }
  u.modules=assignModules(u,paths,popularity);
  const assign=prefixAssigner(u.modules);
  const hasRouter=u.modules.some(m=>m.label==="Request routing");
  for(const m of u.modules){
    if(hasRouter&&m.label==="Routing & Middleware")m.label="Application & middleware";
    if(m.label==="Protocol server"&&signals.some(s=>s.file===m.main&&/mcp/i.test(s.call)))m.label="MCP server";
    const declared=signals.find(s=>assign(s.file)===m.id &&
      (s.role==="Dependency resolution"&&/dependenc/i.test(m.label)||s.role==="Schema generation"&&/schema|openapi/i.test(m.label)));
    if(declared)m.main=declared.file;
    if(m.layer==="entry"&&m.paths.some(p=>p.endsWith("__init__.py"))&&/\bcli\b/i.test(m.label))m.label="Public API and CLI";
  }
  return changes;
}
