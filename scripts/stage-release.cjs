// Stage copies only after all three versioned outputs pass preflight.
const fs = require('node:fs');
const path = require('node:path');
const crypto = require('node:crypto');
const {execFileSync} = require('node:child_process');
const assert = require('node:assert/strict');
const root = path.resolve(__dirname,'..');
const manifest = require('../offline-pc-app/manifest.json');
const dest = path.join(root,'R2_Bucket');
const sdk = process.env.ANDROID_HOME || process.env.ANDROID_SDK_ROOT;
const tools = path.join(sdk,'build-tools');
const version = fs.readdirSync(tools).filter(v=>fs.existsSync(path.join(tools,v,'aapt.exe'))).sort((a,b)=>b.localeCompare(a,undefined,{numeric:true}))[0];
const hash = file=>crypto.createHash('sha256').update(fs.readFileSync(file)).digest('hex');
const list = [];
for (const [entry,dir] of [
  [manifest.offlineAgent,'offline-pc-app/labpro-agent/dist'],
  [manifest.whatsappAgent,'offline-pc-app/whatsapp-agent/dist'],
  [manifest.mobileApp,'mobile-app/build/app/outputs/flutter-apk'],
]) {
  const filename = path.basename(decodeURIComponent(new URL(entry.url).pathname));
  const file = path.join(root,dir,filename);
  entry.bytes = fs.statSync(file).size;
  assert(entry.bytes>1e6,'Truncated '+filename);
  if(filename.endsWith('.apk')){
    const meta=execFileSync(path.join(tools,version,'aapt.exe'),['dump','badging',file],{encoding:'utf8',windowsHide:true});
    assert(meta.includes("versionName='"+entry.version+"'"),'APK version mismatch');
    assert(meta.includes("name='com.tayyah.lab.tayyahlab_pro'"),'APK package mismatch');
    const java = process.env.JAVA_HOME ? path.join(process.env.JAVA_HOME,'bin','java.exe') : 'java';
    execFileSync(java,['-jar',path.join(tools,version,'lib','apksigner.jar'),'verify',file],{windowsHide:true});
  } else {
    assert(filename.includes('-'+entry.version+'.exe'),'EXE version mismatch');
    assert.equal(fs.readFileSync(file).subarray(0,2).toString(),'MZ');
  }
  entry.sha256 = hash(file);
  list.push({entry,file,filename});
}
fs.mkdirSync(dest,{recursive:true});
for (const {file,filename,entry} of list) {
  const target=path.join(dest,filename);
  fs.copyFileSync(file,target);
  assert.equal(hash(target),entry.sha256);
  console.log('Verified',filename,entry.bytes);
}
fs.writeFileSync(path.join(dest,'manifest.json'),JSON.stringify(manifest,null,2)+'\n');
console.log('Local staging complete. Upload files first, manifest.json last.');
