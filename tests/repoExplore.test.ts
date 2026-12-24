import { describe, it, expect, vi } from "vitest";
import { GET } from "@/app/api/repos/preview/route";
import { exploreShapes, findParts } from "@/lib/repo/explore";
import { diagramShapes } from "@/lib/repo/draw";
import type { RepoGraph } from "@/lib/repo/graph";

const sha = "1".repeat(40);
const read = vi.hoisted(()=>vi.fn(async()=>Array(50).fill("example").join("\n")));
vi.mock("@/lib/github/repo",()=>({rawFile:read}));
vi.mock("@/lib/db/repos",()=>({
  getRepo: async()=>({id:"x",owner:"org",name:"lib"}),
  servedAnalysis: async()=>({sha,graph}),
}));
const graph: RepoGraph = {
  summary:"",howItWorks:[],
  groups:[{id:"one",label:"Parsing",kind:"library",layer:"core"},{id:"two",label:"Output",kind:"library",layer:"core"}],
  parts:["parser","tokens","writer"].map((id,i)=>({id,label:id,group:i<2?"one":"two",kind:"code",description:"",paths:[id+".ts"],main:id+".ts"})),
  edges:[{from:"parser",to:"tokens",label:"reads"},{from:"parser",to:"writer",label:"writes",secondary:true},{from:"tokens",to:"writer",label:"feeds"}],
};
const box = (x:number)=>({x,y:30,width:170,height:70});
const base = diagramShapes(graph,{v:2,width:700,height:130,
  groups:{one:{...box(0),width:400},two:box(490)},parts:{parser:box(10),tokens:box(215),writer:box(490)},
  edges:graph.edges.map((e,i)=>({from:e.from,to:e.to,points:[{x:180,y:55+i},{x:490,y:55+i}]}))});
describe("repository exploration",()=>{
  it("matches files and groups without changing the saved graph",()=>{
    expect(findParts(graph,"TOKENS.ts")[0].id).toBe("tokens");
    expect(findParts(graph,"parsing")).toHaveLength(2);
    const folded=exploreShapes(base,graph,new Set(["one"]),null);
    expect(folded.nodes).toHaveLength(2);
    expect(folded.edges).toHaveLength(1);
    expect(folded.edges[0]).toMatchObject({from:"group:one",to:"writer",secondary:false});
    expect(exploreShapes(base,graph,new Set(),null)).toBe(base);
    expect(base.edges).toHaveLength(3);
  });
  it("includes secondary links but excludes unrelated edges when focusing",()=>{
    const isolated=exploreShapes(base,graph,new Set(["one"]),"writer");
    expect(isolated.edges.map(e=>e.to)).toEqual(["writer","writer"]);
  });
  it("only previews known parts on the stored commit and bounds the response",async()=>{
    const get=(part:string,rev=sha)=>GET(new Request("http://localhost/?owner=org&name=lib&sha="+rev+"&part="+part));
    expect((await get("missing")).status).toBe(404);
    expect((await get("writer","2".repeat(40))).status).toBe(404);
    expect((await get("writer","main")).status).toBe(404);
    expect(read).not.toHaveBeenCalled();
    expect((await (await get("writer")).json()).text.split("\n")).toHaveLength(30);
    expect(read).toHaveBeenCalledWith("org","lib",sha,"writer.ts",16384);
  });
});
