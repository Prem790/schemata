// Run against a local development server with two previously analysed repositories.
// Pass the Playwright package path via PLAYWRIGHT_PATH if installed outside this checkout.
const { chromium } = require(process.env.PLAYWRIGHT_PATH || "playwright");
const assert = require("node:assert/strict");
(async () => {
  const [first, second] = process.argv.slice(2);
  assert(first && second);
  const browser = await chromium.launch({channel:"chrome", headless:true});
  try {
    const page = await browser.newPage({viewport:{width:1600,height:950}});
    const errors = [];
    page.on("pageerror", e=>errors.push(e.message));
    let posts = 0;
    await page.route("**/api/repos/analyse", route=>{ posts++; return route.abort(); });
    await page.goto("http://localhost:3000/"+first,{timeout:90000,waitUntil:"domcontentloaded"});
    const canvas = page.locator(".repo-flow").first();
    const nodes = page.locator(".react-flow__node-box");
    await nodes.first().waitFor({timeout:60000});
    const width = (await canvas.boundingBox()).width;
    assert(width > 1500, String(width));
    await page.getByRole("button",{name:"Fit the whole diagram"}).click();
    await page.waitForTimeout(500);
    await page.evaluate(()=>{
      window.observed = { changes: 0, moves:0 };
      const root = document.querySelector(".repo-flow");
      const observer = new MutationObserver(records=>{
        for (const r of records) {
          if (r.type === "childList") window.observed.changes += r.removedNodes.length + r.addedNodes.length;
          if (r.type === "attributes" && r.target.classList.contains("react-flow__viewport")) window.observed.moves++;
        }
      });
      observer.observe(root,{attributes:true,attributeFilter:["style"],childList:true,subtree:true});
    });
    for(let i=0;i<Math.min(8,await nodes.count());i++){
      const node = nodes.nth(i);
      await node.hover({force:true});
      await page.waitForTimeout(120);
    }
    const hover = await page.evaluate(()=>window.observed);
    console.log({width,hover,errors});
    assert.deepEqual(hover,{changes:0,moves:0});
    await nodes.first().click();
    await page.getByRole("button",{name:"Close",exact:true}).first().waitFor({timeout:3000});
    await page.evaluate(()=>document.documentElement.classList.add("dark"));
    const input = page.getByLabel("GitHub repository address").first();
    await input.fill("https://github.com/"+second+".git");
    await input.press("Enter");
    await page.waitForURL("**/"+second,{timeout:45000});
    await nodes.first().waitFor({timeout:45000});
    await page.setViewportSize({width:390,height:840});
    await page.waitForTimeout(500);
    assert(await page.evaluate(()=>document.documentElement.scrollWidth<=innerWidth));
    assert.equal(posts,0);
    const cold = process.argv[4];
    if (cold) {
      await input.fill(cold);
      await input.press("Enter");
      await page.waitForURL("**/"+cold,{timeout:45000});
      for(let i=0;i<165 && !posts;i++) await page.waitForTimeout(500);
      if(!posts) console.log((await page.locator("body").innerText()).slice(0,340),errors);
      assert.equal(posts,1);
      await page.reload();
      await page.waitForTimeout(1000);
      assert.equal(posts,1);
    }
    assert.deepEqual(errors,[]);
    console.log("Workspace, hover, cached switch and mobile width checked");
  } finally { await browser.close(); }
})().catch(e=>{console.error(e);process.exitCode=1});
