const fs = require("node:fs"),
  path = require("node:path"),
  assert = require("node:assert/strict"),
  { spawnSync } = require("node:child_process");
const { pathToFileURL } = require("node:url");
const dir = process.argv[2],
  file = (n) => path.join(dir, n);
const script = `<script>
window.onerror=(m)=>{document.title='Error '+m};
const tick=()=>new Promise(r=>setTimeout(r,350));
async function verify(){
 const wait=async selector=>{for(let i=0;i<8;i++){if(document.querySelector(selector))return;await tick()}throw Error(selector)};
 await wait('.react-flow__node-box');
 let total=0;
 for(const [i,r] of JSON.parse(document.getElementById('graphs').textContent).entries()){
  const select=document.querySelector('select');
  select.value=i;select.dispatchEvent(new Event('change',{bubbles:true}));await tick();
  for(const dark of [false,true]){
   if(!!document.querySelector('.dark')!==dark)document.querySelector('#theme').click();
   await tick();
   const cards=document.querySelectorAll('.react-flow__node-box');
   if(cards.length!==r.graph.parts.length)throw Error("card count "+cards.length);
   const sheet=getComputedStyle(document.querySelector('.repo-paper')).backgroundColor;
   const transform=document.querySelector(".react-flow__viewport").style.transform;const first=cards[0].getBoundingClientRect();
   if(!first.width||first.y<document.querySelector('.repo-paper').getBoundingClientRect().y+50)throw Error("viewport "+first.y);
   document.querySelector('#mode').click();await tick();
   const svg=document.querySelector('.repo-paper>div>svg');
   if(!svg||svg.querySelectorAll('rect[filter]').length!==cards.length)throw Error('SVG count');
   const ssr=svg.querySelector('rect[filter]').getBoundingClientRect();
   if(Math.abs(ssr.x-first.x)>3||Math.abs(ssr.y-first.y)>3)throw Error('viewport shift '+[r.name,transform,first.x,ssr.x,first.y,ssr.y,svg.outerHTML.slice(0,260).replaceAll("<",""),svg.getBoundingClientRect().width,first.width,ssr.width]);
   const raw=decodeURIComponent(document.querySelector('header a').href.split(',').slice(1).join(','));
   if(!raw.includes(getComputedStyle(document.querySelector('.repo-paper')).getPropertyValue('--rp-bg').trim()))throw Error('theme '+sheet);
   document.querySelector('#mode').click();await tick();
   total++;
  }
 }
 document.title="Checked "+total;
}
verify().catch(e=>document.title='Failed '+e.message)
</script>`;
const test = file("c4-check-" + process.pid + ".html");
fs.writeFileSync(test, fs.readFileSync(file("c4.html"), "utf8").replace("</html>", script + "</html>"), { flag: "wx" });
try {
  for (const size of ["1440,950", "480,840"]) {
    const run = spawnSync(
      process.argv[3],
      [
        "--headless=new",
        "--disable-gpu",
        "--disable-background-networking",
        "--no-first-run",
        "--user-data-dir=" + fs.mkdtempSync(path.join(require("node:os").tmpdir(), "diagram-check-")),
        "--window-size=" + size,
        "--virtual-time-budget=25000",
        "--dump-dom",
        pathToFileURL(test).href,
      ],
      { encoding: "utf8", maxBuffer: 35000000, timeout: 60000, windowsHide: true },
    );
    console.log(size, run.status, run.error, run.stdout?.match(/<title>.*?<\/title>/)?.[0]);
    if (!run.stdout?.slice(0, 500).includes("Checked 8")) process.exitCode = 1;
  }
} finally {
  fs.unlinkSync(test);
}
