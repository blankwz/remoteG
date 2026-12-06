const fs=await import('node:fs/promises');const root='G:/AICODE/202610_control_new/REQ-20261013-001/target/local-qa';
const fixture=JSON.parse(await fs.readFile(`${root}/codec-switch-fixtures/AV1.json`,'utf8'));
const task=await taskSpace(1);const page=task.page('p1');
const result=await page.evaluate(async fixture=>{
  const {H264Decoder,codecStringFor}=await import('/src/video/__qa_legacy_decoder.ts');
  const codec=codecStringFor(fixture.initialAckCodec);
  const support=await VideoDecoder.isConfigSupported({codec,hardwareAcceleration:'no-preference',optimizeForLatency:true});
  const canvas=document.createElement('canvas');document.body.appendChild(canvas);let drawn=false;
  const decoder=new H264Decoder(canvas,()=>{},codec,undefined,undefined,()=>{drawn=true;});
  decoder.push(Uint8Array.from(fixture.wireFrame).buffer);
  await new Promise(resolve=>setTimeout(resolve,2000));
  const result={baseline:'017c35d',initialAckCodec:fixture.initialAckCodec,initialCodecSupported:support.supported,
    drawn,diagnostics:decoder.diagnostics(),scope:'legacy repository decoder, same actual H264 AU and new header; real browser control, not full native session'};
  decoder.close();canvas.remove();return result;
},fixture);
await fs.writeFile(`${root}/codec-switch-browser-legacy-control.json`,JSON.stringify(result,null,2)+'\n');console.log(result);
if(!result.initialCodecSupported||result.drawn) throw new Error('Legacy control not valid for mismatch comparison');
