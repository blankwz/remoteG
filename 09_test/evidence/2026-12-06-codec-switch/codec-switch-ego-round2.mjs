const fs=await import('node:fs/promises');
const root='G:/AICODE/202610_control_new/REQ-20261013-001/target/local-qa';
const fixtures=[];
for(const name of ['HEVC_444','AV1','H264_444']) fixtures.push(JSON.parse(await fs.readFile(`${root}/codec-switch-fixtures/${name}.json`,'utf8')));
const task=await taskSpace(1);const page=task.page('p1');
const result=await page.evaluate(async fixtures=>{
  const {H264Decoder,codecStringFor}=await import('/src/video/decoder.ts?codec-fallback-qa');
  const results=[];
  for(const fixture of fixtures){
    const canvas=document.createElement('canvas');canvas.width=320;canvas.height=240;document.body.appendChild(canvas);
    const outcome=await new Promise(resolve=>{
      let done=false;let decoder;
      const finish=value=>{if(done)return;done=true;clearTimeout(timer);decoder?.close();resolve(value);};
      const timer=setTimeout(()=>finish({passed:false,error:'no drawn frame in 5 seconds'}),5000);
      try{
        decoder=new H264Decoder(canvas,()=>{},codecStringFor(fixture.initialAckCodec),undefined,undefined,timing=>{
          const pixel=Array.from(canvas.getContext('2d').getImageData(160,120,1,1).data);
          const valid=canvas.width===320&&canvas.height===240&&timing.header.codec==='H264_420'&&pixel[3]===255&&pixel.slice(0,3).every(c=>c<=25);
          finish({passed:valid,width:canvas.width,height:canvas.height,pixel,actualHeaderCodec:timing.header.codec,diagnostics:decoder.diagnostics()});
        });
        decoder.push(Uint8Array.from(fixture.wireFrame).buffer);
      }catch(error){finish({passed:false,error:String(error)});}
    });
    results.push({initialAckCodec:fixture.initialAckCodec,...outcome});canvas.remove();
  }
  return {scope:'real browser WebCodecs and repository decoder, synthetic actual OpenH264 fallback AUs; not Tauri or HEVC/AV1 hardware validation',browser:navigator.userAgent,results};
},fixtures);
await fs.writeFile(`${root}/codec-switch-browser-result.json`,JSON.stringify(result,null,2)+'\n');
console.log(JSON.stringify(result));
if(!result.results.every(row=>row.passed)) throw new Error('Real WebCodecs fallback gate failed');
