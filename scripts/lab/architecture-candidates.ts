import { isDocumentationSource } from "./architecture-overview";
import { z } from "zod";
import { isSupporting } from "../../lib/repo/supporting";
import { isUtilityModule } from "../../lib/repo/rules";
import type { RepoSource } from "../../lib/repo/source";
import type { ImportGraph } from "../../lib/repo/imports";
import type { Understanding } from "../../lib/repo/understand";

export const kinds = ["library","framework","service","web-app","cli","pipeline","monorepo","infrastructure","other"] as const;
export const Profile = z.object({
  kind: z.enum(kinds),
  operation: z.string().trim().min(1).transform(s=>s.slice(0,240)),
  style: z.string().trim().min(1).transform(s=>s.slice(0,160)),
});
const code = /\.(?:[cm]?[jt]sx?|py|go|rs|java|kt|rb|php|cs|swift|scala|ex|dart|vue|svelte)$/i;
export function candidates(src: Pick<RepoSource,"files">, imports: ImportGraph) {
  const paths = new Set([...src.files.keys()].filter(p=>code.test(p)&&!isSupporting(p)&&!isDocumentationSource(p)&&!p.endsWith(".d.ts")));
  const inbound = new Map<string,number>(), links = new Map<string,string[]>();
  for (const [a,b] of imports.edges) {
    if (!paths.has(a)||!paths.has(b)) continue;
    inbound.set(b,(inbound.get(b)??0)+1);
    if(!links.has(a))links.set(a,[]);
    links.get(a)!.push(b);
  }
  const files = [...paths].sort().map(path=>{
    const text=src.files.get(path)?.text??"";
    const symbols=[...text.matchAll(/^(?:export\s+(?:default\s+)?)?(?:async\s+)?(?:class|function|def|func)\s+([a-zA-Z]\w*)|^(?:module\.)?exports\.(\w+)|^\w+\.(\w+)\s*=\s*function/gm)]
      .map(m=>m[1]||m[2]||m[3]).slice(0,10);
    const boundary=/(^|\/)(?:index|__init__|lib|main)\.[^.]+$/.test(path)||/^(?:module\.exports\s*=|export default )/m.test(text);
    const targets=links.get(path)??[];
    const score=(boundary?10:0)+Math.min(8,inbound.get(path)??0)+Math.min(6,targets.length)+Math.min(4,symbols.length);
    return {path,boundary,symbols,targets:targets.slice(0,5),score};
  }).sort((a,b)=>b.score-a.score);
  const groups=new Map<string,typeof files>();
  for(const f of files){
    const dir=f.path.slice(0,f.path.lastIndexOf("/")+1);
    if(!groups.has(dir))groups.set(dir,[]);
    groups.get(dir)!.push(f);
  }
  // Round robin across directories so one dense package cannot consume the whole context.
  const hints:string[]=[];
  let budget=12500;
  for(let i=0;i<40;i++){
    for(const bucket of groups.values()){
      const f=bucket[i];
      if(!f)continue;
      const hint=JSON.stringify({path:f.path,boundaryHint:f.boundary,symbols:f.symbols,imports:f.targets});
      if(hint.length>budget)continue;
      hints.push(hint);budget-=hint.length+1;
      if(hints.length>=65||budget<75)break;
    }
    if(hints.length>=65||budget<75)break;
  }
  return {paths,hints,limit:Math.min(16,Math.max(4,Math.ceil(2*Math.sqrt(paths.size))))};
}

// Claim specific files before broad folders. Reassign main files only from the owned runtime set.
export function assignModules(u: Understanding, paths:Set<string>, popularity:Map<string,number>) {
  const ownership=new Map<string,string[]>();
  for(const m of u.modules)ownership.set(m.id,[]);
  for(const file of [...paths].sort()){
    let winner="",best=0;
    for(const m of u.modules)for(const p of m.paths){
      // A narrower folder beats a parent folder. For competing explicit claims, prefer the implementation.
      const score=file===p ? (file===m.main ? Infinity : Number.MAX_SAFE_INTEGER)
        : p.endsWith("/") && file.startsWith(p) ? p.length : 0;
      if(score>best){winner=m.id;best=score}
    }
    if(winner)ownership.get(winner)!.push(file);
  }
  return u.modules.flatMap(m=>{
    const owned=ownership.get(m.id)!;
    if(!owned.length||isUtilityModule(owned))return [];
    const ranked=owned.filter(p=>!isUtilityModule([p])).sort((a,b)=>Number(b===m.main)-Number(a===m.main)||
      (popularity.get(b)??0)-(popularity.get(a)??0)||a.localeCompare(b));
    const main=ranked[0];
    const kept=m.paths.filter(p=>owned.some(f=>f===p||p.endsWith("/")&&f.startsWith(p)));
    return [{...m,main,paths:kept,fileCount:owned.length}];
  });
}

export const guidance = `- profile: classify the project by how developers use it. Name its architecture style and primary operation.
- actors: normally one actual caller, maximum three distinct principal consumers. A library is called by an importing program.
  Exclude hypothetical users of example apps, testers and maintenance operators unless that is the product.
- modules: pick 3 up to the supplied budget. Each has id, short responsibility label, one-sentence description,
  layer (entry, core, engine or data), exact file or directory paths and one real main file in those paths.
  Show the complete operation, including downstream execution, integrations and return path.
  Cover the separate capabilities represented by distinct public classes, packages and adapters.
  Keep authentication, event handling, validation and reporting visible when substantial. Do not stop at entry points.
  An export file owns its exports only, never the files it imports. Pick the concrete implementation as main.
  Keep examples of calling code out of the actor list. Prefer one developer or client per principal channel.
  Start with the public interface and follow its main operation into the implementation. Use the candidate
  files, symbol names and resolved links to split or merge responsibilities. Aim for the suggested range if supported.
  Keep distinct public abstractions in separate boxes when they have separate implementations.
  Do not fold independent subsystems into one vague box. Show the implementation file as main over a re-export.
  Give concise sentence-case labels (2-4 words). Describe the role, never raw filenames, shared core, tools or helpers.
  Each file belongs to one module only. Use directories for cohesive packages. Keep distinct entry points
  where independently used. Merge forwarding exports with their implementation. Account for work delegated
  to dependencies in the name and description of the local module performing that delegation.
  A main guard, route pattern or server in an example is a hint only. Omit diagnostics, metadata,
  compatibility shims, generic utilities, tests, demos, CI, docs, scripts, samples and packaging as boxes.
- The supplied "roles" show code capabilities. Represent each substantial implementation in its own module.
  Group co-located roles in ONE box named for both. Give a protocol server a distinct entry and caller.
  Separate independent security, state, event and adapter implementations. Do not pad the diagram with tools.
- externals: include actual remote services or devices used in supported workflows, including optional adapters.
  For an outbound network client show its destination role (e.g. remote HTTP server). A server receiving requests
  has callers instead. Group interchangeable providers by capability. Use ONLY supplied remote call sites. 
  Never include installed packages, runtimes, local files, dev dependencies, services used by examples or
  hypothetical connections. For each external set proof.id to the external id, proof.file to the exact source file,
  and proof.excerpt to the EXACT call token in the remote signal (include the opening parenthesis). The file must be in the calling module.`;
