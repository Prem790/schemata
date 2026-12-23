const fs=require("node:fs"),path=require("node:path"),assert=require("node:assert/strict"),{spawnSync}=require("node:child_process");
const {pathToFileURL}=require("node:url");
const dir=process.argv[2];
const script=`<script>
const check=x=>{if(!x)throw Error("failed interaction")};
let checked=0;
for(const s of document.querySelectorAll("section")){
 const buttons=s.querySelectorAll("[data-k]");
 check(buttons.length>=4);
 for(const b of buttons){
  b.click();
  check(b.ariaPressed==="true");
  check(s.querySelectorAll(".panel:not([hidden])").length===1);
  const panel=s.querySelector(".panel:not([hidden])");
  check(panel.querySelectorAll(".unit").length>0);
  const image=s.querySelector("article:first-child img:not([hidden])");
  check(image.alt===b.textContent&&image.naturalWidth>0);
  checked++;
 }
 const b=s.querySelector(".inspect");
 b.click();check(s.querySelector(".zoom"));document.dispatchEvent(new KeyboardEvent("keydown",{key:"Escape"}));check(!s.querySelector(".zoom"));
}
document.title="Checked "+checked;
</script>`;
const test=path.join(dir,"journey-ui-check.html");
fs.writeFileSync(test,fs.readFileSync(path.join(dir,"journeys.html"),"utf8").replace("</html>",'<script>window.onload=()=>{'+script.slice(8,-9)+'}</script></html>'));
try{
const run=spawnSync(process.argv[3],["--headless=new","--disable-gpu","--disable-background-networking","--no-first-run","--user-data-dir="+fs.mkdtempSync(path.join(require("node:os").tmpdir(),"journey-test-")),"--dump-dom",pathToFileURL(test).href],{encoding:"utf8",maxBuffer:35000000,timeout:45000,windowsHide:true});
console.log(run.status,run.error,run.stdout?.match(/<title>.*?<\/title>/)?.[0]);
assert.match(run.stdout?.slice(0,500)||"",/<title>Checked [1-9]\d*<\/title>/);
}finally{fs.unlinkSync(test)}
