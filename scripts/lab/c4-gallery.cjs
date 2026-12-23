// C+4 visual regression gallery. Uses pinned C+3 graph files and the production worker.
const { out } = require("./optics-layout-lab.cjs");
const { layoutGraph, layoutQuality } = require("../../lib/repo/layout.ts");
const { repoSvg } = require("../../lib/repo/export.ts");
const { paperCss } = require("../../lib/repo/palette.ts");
const fs = require("node:fs"),
  path = require("node:path"),
  sharp = require("sharp"),
  assert = require("node:assert/strict");
const file = (n) => path.join(out, n);
const write = (n, v) => fs.writeFileSync(file(n), v);
const names = ["optics-framework", "requests", "fastapi", "express"];
async function render() {
  const samples = [];
  for (const n of names) {
    const { slug, sha } = JSON.parse(fs.readFileSync(file(n + "-final.json")));
    const { graph } = JSON.parse(fs.readFileSync(file(n + "-depth.json")));
    const layout = await layoutGraph(graph);
    const q = layoutQuality(graph, layout);
    console.log(slug, layout.width, layout.height, q, layout.edges.filter((e) => !e.label).length, "missing labels");
    assert.equal(q.throughBoxes, 0);
    const tiles = [];
    for (const theme of ["light", "dark"]) {
      const svg = repoSvg(graph, layout, slug, { theme });
      write(n + "-c4-" + theme + ".svg", svg);
      const image = await sharp(Buffer.from(svg), { density: 144 }).png().toBuffer();
      write(n + "-c4-" + theme + ".png", image);
      tiles.push(
        await sharp(image)
          .resize(1280, 1050, { fit: "contain", background: theme === "light" ? "#f6f8fc" : "#0e1522" })
          .png()
          .toBuffer(),
      );
    }
    const board = await sharp({ create: { width: 2560, height: 1050, channels: 3, background: "white" } })
      .composite(tiles.map((input, i) => ({ input, left: i * 1280, top: 0 })))
      .png()
      .toBuffer();
    write(n + "-c4.png", board);
    await sharp(board)
      .resize(1260)
      .toFile(file(n + "-c4-small.png"));
    samples.push({ graph, layout, owner: slug.split("/")[0], name: n, sha });
  }
  write("c4-data.json", JSON.stringify(samples));
}
async function gallery() {
  const esbuild = require("esbuild");
  const result = await esbuild.build({
    stdin: {
      contents: `
 import React from 'react';import {createRoot} from 'react-dom/client';
 import Canvas from './components/repo/RepoCanvas';
 import {RepoDiagram} from './components/repo/RepoDiagram';
 import {repoSvg} from './lib/repo/export';
 const samples=JSON.parse(document.getElementById('graphs').textContent);
 function Gallery(){
 const [idx,set]=React.useState(0),[dark,theme]=React.useState(false),[live,toggle]=React.useState(true);
 const props=samples[idx],slug=props.owner+'/'+props.name;
 const url='data:image/svg+xml;charset=utf-8,'+encodeURIComponent(repoSvg(props.graph,props.layout,slug,{theme:dark?'dark':'light'}));
 return <div className={dark?'dark':''}><div className="page"><header><b>SCHEMATA &nbsp; / &nbsp; C+4</b>
 <select value={idx} onChange={e=>set(+e.target.value)}>{samples.map((s,i)=><option key={i} value={i}>{s.owner}/{s.name}</option>)}</select>
 <button id="theme" onClick={()=>theme(!dark)}>{dark?'Light':'Dark'}</button>
 <button id="mode" onClick={()=>toggle(!live)}>{live?'View SVG':'View canvas'}</button>
 <a href={url} download={props.name+'.svg'}>Download SVG</a></header>
 <div className="repo-paper" style={{height:'80svh',background:'var(--rp-bg)',borderRadius:16,overflow:'hidden'}}>
 {live?<Canvas key={idx} {...props}/>:<div style={{display:'flex',height:'100%',overflow:'auto',scrollbarWidth:'none',containerType:'size',padding:'56px 16px 52px'}}><RepoDiagram {...props}/></div>}
 </div></div></div>
 }
 createRoot(document.getElementById('root')).render(<Gallery/>)
 `,
      resolveDir: process.cwd(),
      loader: "tsx",
    },
    jsx: "automatic",
    bundle: true,
    outfile: "gallery.js",
    write: false,
    minify: true,
    define: { "process.env.NODE_ENV": '"production"' },
  });
  const tokens = ["RepoCanvas", "RepoDiagram"]
    .map((n) => fs.readFileSync("components/repo/" + n + ".tsx", "utf8"))
    .join(" ")
    .split(/[\s"'\x60]+/);
  const theme = fs.readFileSync(require.resolve("tailwindcss/theme.css"), "utf8");
  const tail = await require("tailwindcss").compile(theme + "\n@tailwind utilities;");
  const css = tail.build(tokens);
  const js = result.outputFiles.find((f) => f.path.endsWith(".js")).text;
  write(
    "c4.html",
    `<!doctype html><html lang="en"><meta charset="utf-8"><meta name="viewport" content="width=device-width,initial-scale=1"><title>Schemata · C+4</title><style>
 ${result.outputFiles.find((f) => f.path.endsWith(".css")).text}
 :root{--spacing:.25rem;--font-weight-semibold:600;--font-weight-medium:500;--radius-md:6px;--radius-lg:8px;--radius-xl:12px}
 .repo-paper{--background:var(--rp-bg);--foreground:var(--rp-text);--muted-foreground:var(--rp-sub);--border:var(--rp-dot)}
 .react-flow__panel.top.left{padding:16px;border-radius:12px;max-width:calc(100% - 24px);color:var(--rp-text)}
 *{box-sizing:border-box;border:0 solid}body{margin:0;font:14px system-ui}button,select{background:none;color:inherit;cursor:pointer}svg{display:block}
 ${css}
 ${paperCss()}
 .page{min-height:100vh;background:#e7edf5;color:#192e47;padding:2vw}.dark .page{background:#080e17;color:#dbe9ff}header{display:flex;align-items:center;gap:12px;flex-wrap:wrap;margin-bottom:16px}header b{margin-right:auto;letter-spacing:1.4px}header :is(a,button,select){border:1px solid #8191aa80;border-radius:8px;padding:8px 10px;color:inherit;text-decoration:none;font:inherit}option{color:#142840;background:white}.dark .react-flow__panel{color:#dce6f5}.react-flow__panel{background:var(--rp-bg)}
 </style><div id="root"></div><script id="graphs" type="application/json">${fs.readFileSync(file("c4-data.json"), "utf8").replaceAll("<", "\\u003c")}</script><script>${js.replaceAll("</script", "<\\/script")}</script></html>`,
  );
}
(async () => {
  if (!process.argv.includes("--gallery-only")) await render();
  await gallery();
})().catch((e) => {
  console.error(e);
  process.exitCode = 1;
});
