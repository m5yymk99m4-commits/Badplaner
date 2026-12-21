const { chromium } = require('playwright');
(async()=>{const b=await chromium.launch();const c=await b.newContext({viewport:{width:390,height:844}});const p=await c.newPage();
const errs=[];p.on('pageerror',e=>errs.push(e.message));await p.route(/fonts\.googleapis/,r=>r.abort());
await p.request.post('http://localhost:8074/api/login',{data:{email:'a@b.de',password:'EinLangesPasswort1'}});
for(const t of ['heute','posts','leben','profil','einst']){await p.goto('http://localhost:8074/influencer.html#/i/1/'+t);await p.waitForTimeout(1500);
 await p.screenshot({path:`/home/claude/shots/tab-${t}.png`,fullPage:true});}
// Reiterwechsel per Klick
await p.click('.subtabs a:has-text("Posts")');await p.waitForTimeout(600);console.log('nach Klick:',p.url().split('#')[1]);
console.log('width',await p.evaluate(()=>document.documentElement.scrollWidth),'errors',errs);await b.close()})();
