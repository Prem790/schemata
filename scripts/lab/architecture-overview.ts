import type { RepoGraph } from "../../lib/repo/graph";

export const isDocumentationSource = (p:string)=>/(?:^|\/)(?:docs?[_-]src|tutorials?|examples?[_-]src)(?:\/|$)/i.test(p);

// Overview only. Keep the complete model output and the reason for each demotion for inspection.
export function overview(graph: RepoGraph, profile: { kind: string; operation: string }) {
  const deferred = new Map<string, string>();
  const library = ["library", "framework"].includes(profile.kind);
  const maintenance = /\b(?:diagnostic[s]?|troubleshoot\w*|bug reports?|packaging|maintenance|package maintainer)\b/i;
  const diagnosticProduct = maintenance.test(profile.operation);
  for (const p of graph.parts) {
    if (!library || p.kind === "external") continue;
    if (p.paths.length && p.paths.every(isDocumentationSource)) {
      deferred.set(p.id, "Documentation examples");
    } else if (!/\b(?:test|tests|testing|automation)\b/i.test(profile.operation) && /^(?:test runner|test client|testing adapter|test user)$/i.test(p.label)) {
      deferred.set(p.id, "Testing support");
    } else if (!diagnosticProduct && (maintenance.test(p.label) ||
        (p.kind === "actor" && maintenance.test(p.description)))) {
      deferred.set(p.id, "Maintenance or diagnostics");
    } else if (p.kind === "code" && /^(?:(?:shared|generic|common|internal|runtime) )?(?:utilit(?:y|ies)|helpers?)(?: support)?$/i.test(p.label)
        && !/\b(?:utilities|helpers)\b/i.test(profile.operation)) {
      deferred.set(p.id, "General support files");
    }
  }
  const visible = new Set(graph.edges.filter(e=>!e.secondary && !deferred.has(e.from) && !deferred.has(e.to)).flatMap(e=>[e.from,e.to]));
  for(const p of graph.parts) if(!deferred.has(p.id)&&!visible.has(p.id)) deferred.set(p.id,"No visible connection");
  const parts = graph.parts.filter(p=>!deferred.has(p.id));
  const edges = graph.edges.filter(e=>!deferred.has(e.from)&&!deferred.has(e.to));
  
  if (!parts.some(p=>p.kind==="actor") || parts.filter(p=>p.kind==="code").length<3) return {graph, deferred:[]};
      
  const groups=graph.groups.filter(t=>parts.some(p=>p.group===t.id));
  return { graph:{...graph,parts,edges,groups}, deferred:graph.parts.filter(p=>deferred.has(p.id)).map(p=>({label:p.label,reason:deferred.get(p.id)})) };
}
