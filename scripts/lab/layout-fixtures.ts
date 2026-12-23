import {fetchRepoInfo,fetchHeadSha} from "../../lib/github/repo";
import {analyseRepo} from "../../lib/repo/analyse";
import {getRepoProvider} from "../../lib/llm/provider";
import {ENGINE_VERSION} from "../../lib/repo/engine";
import {existsSync,writeFileSync} from "node:fs";
import {join} from "node:path";

async function run(slug:string) {
 const [owner,name]=slug.split("/");
 const file=join(process.argv[2],name+"-analysis.json");
 if(existsSync(file))return;
 const llm=await getRepoProvider();
 if(llm.name==="mock")throw Error("Mock provider configured");
 const {info}=await fetchRepoInfo(owner,name);
 if(!info)throw Error("Unavailable");
 const {sha}=await fetchHeadSha(owner,name,info.defaultBranch);
 if(!sha)throw Error("Missing commit");
 const {graph,layout,model,readStats,notes}=await analyseRepo({owner,name,sha,description:info.description},llm,async msg=>console.log(name,msg));
 writeFileSync(file,JSON.stringify({slug,sha,graph,layout,model,readStats,notes,engine:ENGINE_VERSION}));
 console.log(name,sha,graph.parts.length,graph.edges.length);
}
Promise.all(["psf/requests","fastapi/fastapi","expressjs/express"].map(slug=>run(slug).catch(e=>{
 console.error(slug,e.name,String(e.message).replace(/sk-\S+/g,"[redacted]").slice(0,130));process.exitCode=1;
})));
