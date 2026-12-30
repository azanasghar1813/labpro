// Local-only checks with a fake transport. Never contact WhatsApp or print.
const assert = require('node:assert/strict');
const path = require('node:path');
const fs = require('node:fs');
const os = require('node:os');
const wa = '../offline-pc-app/whatsapp-agent/src/';
const normalize = require(wa+'phone');
const {createServer} = require(wa+'server');
const {createProvider} = require(wa+'providers');
const print = require('../offline-pc-app/printing-agent/src/server');
const config = require(wa+'config');
config.port = 0;
async function main() {
  assert.equal(normalize('0300-1234567'),'923001234567');
  assert.equal(normalize('+92 300 1234567'),'923001234567');
  assert.throws(()=>normalize('bad'));
  const dir=fs.mkdtempSync(path.join(os.tmpdir(),'lab-agent-smoke-'));
  const mock = {name:'whatsapp-business',ready:()=>true,status:()=>({state:'ready'}),getQr:()=> 'dummy',
    send:async()=>({messageId:'mock-only'})};
  const service=createServer({provider:mock,desktopPath:dir,renderPdf:async()=>Buffer.from('%PDF-mock')});
  const printer=print.createServer({dataDir:dir});
  const local = await service.start();
  const printing = await new Promise(resolve=>{const srv=printer.listen(0,'127.0.0.1',()=>resolve(srv));});
  try {
    const endpoint='http://127.0.0.1:'+local.address().port;
    const post=(route,body,extra={})=>fetch(endpoint+route,{method:'POST',headers:{'Content-Type':'application/json',...extra},body:JSON.stringify(body)});
    const status=await (await fetch(endpoint+'/status')).json();
    assert.ok(status.connected && !status.qrDataUrl);
    assert.equal((await post('/send',{phone:'03001234567',message:'mock'},{Origin:'https://untrusted.invalid'})).status,403);
    assert.equal((await post('/send',{phone:'1',message:'mock'})).status,400);
    assert.equal((await post('/send',{phone:'03001234567',mediaPath:__filename})).status,400);
    const file=await (await post('/render',{html:'<p>sample</p>'})).json();
    assert.ok(file.success);
    assert.equal((await (await post('/send',{phone:'03001234567',mediaPath:file.mediaPath})).json()).messageId,'mock-only');
    mock.ready=()=>false;
    assert.equal((await post('/send',{phone:'03001234567',message:'mock'})).status,503);
    assert.equal(createProvider({provider:'business'},dir).ready(),false);
    const result=await fetch('http://127.0.0.1:'+printing.address().port+'/health');
    assert.equal((await result.json()).version,config.version);
    console.log('WhatsApp and print smoke checks passed',status.version);
  } finally {await service.stop();await printer.stop();}
}
main().catch(err=>{console.error(err);process.exitCode=1;});
