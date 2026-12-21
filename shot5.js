const { chromium } = require('playwright');
(async()=>{const b=await chromium.launch();const c=await b.newContext({viewport:{width:390,height:844}});const p=await c.newPage();
const errs=[];p.on('pageerror',e=>errs.push(e.message));await p.route(/fonts\.googleapis/,r=>r.abort());
await p.request.post('http://localhost:8079/api/login',{data:{email:'a@b.de',password:'EinLangesPasswort1'}});
await p.goto('http://localhost:8079/influencer.html#/i/1');await p.waitForTimeout(2000);
await p.evaluate(()=>document.querySelectorAll('details').forEach(d=>{if(/Ablauf/.test(d.querySelector('summary').textContent))d.open=true}));
const h=await p.$('h2:text("Ihr Leben")');const y=await h.evaluate(e=>e.getBoundingClientRect().top+scrollY);
await p.screenshot({path:'/home/claude/shots/leben.png',clip:{x:0,y,width:390,height:1900},fullPage:true});
console.log('width',await p.evaluate(()=>document.documentElement.scrollWidth),'errors',errs);await b.close()})();
