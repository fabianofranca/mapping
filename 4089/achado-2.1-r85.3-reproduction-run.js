const bar=()=>page.evaluate(()=>document.querySelector('[class*=review-bar]')?.textContent.match(/\d+undecided\d+accepted/)[0]);
await page.evaluate(()=>{document.querySelector('[role=tree][aria-label="Proposal levels"]').scrollTop=0});
for(let i=0;i<10;i++){ const l=page.locator('button[aria-label^="Accept"][aria-pressed="true"]'); if(!(await l.count()))break; await l.first().click(); await settle(page); }
console.log('start', await bar());
const res = await page.evaluate(async ()=>{
  const raf=()=>new Promise(r=>requestAnimationFrame(r));
  const tree=document.querySelector('[role=tree][aria-label="Proposal levels"]');
  const barText=()=>document.querySelector('[class*=review-bar]')?.textContent.match(/\d+accepted/)?.[0];
  const times=[],bars=[];
  for (let i=0;i<5;i++){
    let g=null;
    for(let k=0;k<60&&!g;k++){ g=[...document.querySelectorAll('button[aria-label="Accept Annotation Label created"][aria-pressed="false"]')][0]?.closest('[data-decision-control]'); if(!g){tree.scrollTop+=60; await raf(); await raf();} }
    if(!g){times.push('norow');continue;}
    const b=g.querySelector('button[aria-label^="Accept"]'); const t0=performance.now(); b.click(); let ok=false;
    while(performance.now()-t0<10000){await raf(); if(g.isConnected&&[...g.querySelectorAll('button')].some(x=>/^Accepted: /.test(x.getAttribute('aria-label')||''))){ok=true;break;}}
    times.push(Math.round(performance.now()-t0)+(ok?'':'?')); bars.push(barText());
  }
  return {times,bars};
});
console.log(JSON.stringify(res));
const t=res.times.map(x=>parseInt(x)).sort((a,b)=>a-b)[2];
await check('R85.3 median under 1 s', ()=>t<1000, 'median '+t+'ms; times '+res.times);
await check('R85.3 accepted count goes 1 to 5', ()=>JSON.stringify(res.bars)===JSON.stringify([1,2,3,4,5].map(n=>n+'accepted')), 'counts '+res.bars.join(','));
