import type { RepoSource } from "../../lib/repo/source";
import { isDocumentationSource } from "./architecture-overview";

// Strong source anchors: a declaration or operation, never a dependency name alone.
export type Signal = {file:string; line:number; role:string; call:string; remote:boolean};
const roles:[string,RegExp][]=[
  ["Protocol server",/\b(?:FastMCP|McpServer|MCPServer|Server\.stdio)\s*\(/],
  ["Routing",/\bclass\s+\w*(?:Router|Route)\b|\bdef\s+(?:get_request_handler|add_api_route)\b|\bnew\s+Router\s*\(|\b(?:app|router)\.(?:route|add_route|add_api_route)\s*\(/],
  ["Middleware",/\b(?:app|router|this|self|proto)\.(?:use|add_middleware)\s*(?:=|\()|\bclass\s+\w*Middleware\b/],
  ["Authentication",/\bclass\s+\w*(?:Auth|Authenticator|Authentication)\b/],
  ["Cookie handling",/\bclass\s+\w*CookieJar\b|\bdef\s+(?:extract|merge)_cookies/],
  ["Dependency resolution",/\b(?:async\s+)?def\s+(?:solve_dependencies|get_dependant)\b/],
  ["Schema generation",/\bdef\s+(?:get_openapi|generate_schema)\b/],
  ["Request preparation",/\bclass\s+\w*(?:PreparedRequest|RequestBuilder)\b/],
  ["HTTP API",/^\s*\w+\s*=\s*(?:FastAPI|Flask|express)\s*\(/],
  ["Events",/\b(?:class\s+\w*(?:EventHandler|EventBus|EventEmitter)\b|def\s+dispatch_hook\b)/],
];
const calls:[string,RegExp][]=[
  ["HTTP",/\b(?:urlopen|fetch|axios|(?:requests|httpx|urllib|http|axios|aiohttp|conn|connection|pool|session)\.(?:post|get|request|urlopen|put|send|delete))\s*\(/],
  ["Remote driver",/\b(?:webdriver|driver|selenium)\.Remote\s*\(/i],
  ["Model API",/\b(?:completions|responses|embeddings|messages)\.create\s*\(|\.generate_content\s*\(/],
  ["Database",/\b(?:psycopg2?|asyncpg|pymysql|redis|mongoose|pg)\.(?:connect|createClient|create_pool)\s*\(/],
  ["Messaging",/\b(?:producer\.send|channel\.basic_publish|client\.publish)\s*\(/],
  ["Socket",/\b(?:socket\.create_connection|websockets?\.connect|net\.connect)\s*\(/],
];

export function collect(src:Pick<RepoSource,"files">,paths:Set<string>){
 const signals:Signal[]=[];
 for(const file of [...paths].sort()){
   if(isDocumentationSource(file))continue;
   const text=src.files.get(file)?.text;
   if(!text)continue;
   const found=new Set<string>();
   let quote="";
   const lines=text.split(/\r?\n/);
   for(let i=0;i<lines.length;i++){
     const s=lines[i].trim();
     if(quote){if(s.includes(quote))quote="";continue}
     if(/^(?:'''|""")/.test(s)){if(!s.slice(3).includes(s.slice(0,3)))quote=s.slice(0,3);continue}
     if(!s||/^(?:#|\/\/|\/\*|\*|['"]|import |from )/.test(s))continue;
     for(const patterns of [roles,calls])for(const [role,re] of patterns){
       if(found.has(role))continue;
       const hit=s.match(re);
       if(hit){
         found.add(role);
         signals.push({file,line:i+1,role,call:hit[0],remote:patterns===calls});
       }
     }
   }
 }
 return signals;
}

import type { Understanding } from "../../lib/repo/understand";
import { prefixAssigner } from "../../lib/repo/imports";
import { isUtilityModule } from "../../lib/repo/rules";

// Independent public boundaries, distinct protocol roles and substantial implementations get priority.
// Record roles co-located in a single implementation together instead of duplicating the file.
export function anchors(signals:Signal[]){
  const grouped = new Map<string,string[]>();
  for(const s of signals){
    if(s.remote)continue;
    const roles=grouped.get(s.file)??[];
    if(!roles.includes(s.role))roles.push(s.role);
    grouped.set(s.file,roles);
  }
  return [...grouped].filter(([,roles])=>roles.some(r=>r!=="Middleware"))
    .sort((a,b)=>b[1].length-a[1].length||a[0].localeCompare(b[0])).slice(0,10);
}

export function refineModules(u:Understanding, signals:Signal[],limit:number){
  const notes:string[]=[];
  for(const [file,roles] of anchors(signals)){
    const label=roles.join(" & ");
    const entry=roles.includes("Protocol server")||roles.includes("HTTP API");
    const module=u.modules.find(m=>m.main===file);
    if(module){
      if(roles.length>1)module.label=label;
      if(entry)module.layer="entry";
      continue;
    }
    const owner=prefixAssigner(u.modules)(file);
    const current=u.modules.find(m=>m.id===owner);
    if(current && (isUtilityModule([file])||roles.length>1||
      /^(?:index|__init__)\./.test(current.main?.split("/").pop()??""))){
      current.main=file;
      if(roles.length>1)current.label=label;
      continue;
    }
    if(isUtilityModule([file])||u.modules.length>=limit){
      notes.push("Review "+label+" in "+file);
      continue;
    }
    const signal=signals.find(s=>s.file===file&&!s.remote)!;
    let id="role-"+(u.modules.length+1);
    while([...u.modules,...u.actors,...u.externals].some(m=>m.id===id))id+="-x";
    u.modules.push({id,label,main:file,paths:[file],layer:entry?"entry":"core",fileCount:1,
      description:label+" implementation identified by "+signal.call+" in "+file+"."});
  }
  return notes;
}

// Only integrations with an owned call site can appear. An installed package alone never qualifies.
export function integrations(u:Understanding, signals:Signal[], proof:{id:string;file:string;excerpt:string}[]){
  const owner=prefixAssigner(u.modules);
  const evidence:{id:string;from:string;signal:Signal}[]=[];
  const rejected:string[]=[];
  const seen=new Set<string>();
  u.externals=u.externals.filter(e=>{
    const signal=signals.find(s=>s.remote&&proof.some(p=>p.id===e.id&&p.file===s.file&&p.excerpt.trim()===s.call));
    const from=signal&&owner(signal.file);
    if(!signal||!from||seen.has(signal.file+":"+signal.line)){
      rejected.push(e.label);return false;
    }
    seen.add(signal.file+":"+signal.line);
    evidence.push({id:e.id,from,signal});
    return true;
  });
  return {evidence,rejected};
}
