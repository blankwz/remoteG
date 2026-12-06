const spaces=await listTaskSpaces();
const existing=spaces.find(s=>s.name==='rd codec fallback QA');
if(existing && existing.ownership!=='agent') throw new Error('Existing codec QA space is not agent controlled');
const task=await taskSpace(existing?existing.id:'rd codec fallback QA');
const page=task.page('p1');
await page.goto('http://127.0.0.1:1439/');
console.log({spaceId:task.spaceId,page:page.label,url:await page.url()});
console.log(await page.evaluate(()=>({VideoDecoder:typeof VideoDecoder,secure:isSecureContext})));
