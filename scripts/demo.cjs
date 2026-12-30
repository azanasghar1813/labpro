// Windows-only local demo. Isolated data and loopback listeners. Never use live DB settings.
const fs=require('node:fs');
const path=require('node:path');
const os=require('node:os');
const {spawn,spawnSync}=require('node:child_process');
const {randomBytes}=require('node:crypto');
const root=path.resolve(__dirname,'..');
const backend=path.join(root,'web','backend');
const deps=path.join(backend,'node_modules');
const mysql=require(path.join(deps,'mysql2/promise'));
const express=require(path.join(deps,'express'));
const bin=path.join(process.env.ProgramFiles,'MySQL','MySQL Server 8.0','bin','mysqld.exe');
const profile=path.join(os.tmpdir(),'labpro-demo-v101');
const data=path.join(profile,'data');
const secret=path.join(profile,'local.key');
const port=33880;
if (!fs.existsSync(bin)) throw Error('Install MySQL Server 8.0 for this local demo.');
if (!fs.existsSync(path.join(root,'web/frontend/dist/index.html'))) throw Error('Run npm.cmd run build from web/frontend.');
fs.mkdirSync(profile,{recursive:true});
if(!fs.existsSync(secret)) fs.writeFileSync(secret,randomBytes(24).toString('hex'),{flag:'wx'});
const password=fs.readFileSync(secret,'utf8').trim();
if(!/^[0-9a-f]{48}$/.test(password)) throw Error('Invalid local demo key.');
Object.assign(process.env,{
  NODE_ENV:'development',DB_HOST:'127.0.0.1',DB_PORT:String(port),DB_USER:'root',
  DB_PASSWORD:password,DB_NAME:'labpro_demo',DB_SSL:'false',PORT:'4000',
  JWT_SECRET:randomBytes(32).toString('hex'),API_PUBLIC_URL:'http://localhost:4000/api/v2/',
  CORS_ORIGINS:'http://localhost:4000',DOWNLOADS_MANIFEST_URL:''
});
const opts={cwd:backend,windowsHide:true,stdio:'inherit'};
const args=['--no-defaults','--datadir='+data];
function run(exe,argv) {
  const result=spawnSync(exe,argv,opts);
  if(result.error || result.status!==0) throw result.error || Error('Demo setup failed: '+exe);
}
if(!fs.existsSync(data)) {
  console.log('Preparing a separate demo database...');
  run(bin,[...args,'--initialize-insecure']);
}
const init=path.join(profile,'setup.sql');
fs.writeFileSync(init,"ALTER USER 'root'@'localhost' IDENTIFIED BY '"+password+"';\nCREATE DATABASE IF NOT EXISTS labpro_demo;\n");
const db=spawn(bin,[...args,'--bind-address=127.0.0.1','--port='+port,'--mysqlx=OFF','--init-file='+init],opts);
let conn,server,pool;
async function stop() {
  if(server) {server.close(); server.closeAllConnections();}
  if(pool) await pool.end().catch(()=>{});
  if(conn) await conn.query('SHUTDOWN').catch(()=>{});
  else if(db.exitCode===null) db.kill();
}
process.once('SIGINT',stop);
process.once('SIGTERM',stop);
async function demo(){
  for(let i=0;i<90 && db.exitCode===null;i++){
    try {conn=await mysql.createConnection({host:'127.0.0.1',port,user:'root',password,database:'labpro_demo'});break;}
    catch {await new Promise(resolve=>setTimeout(resolve,1000));}
  }
  if(!conn || db.exitCode!==null) throw Error('Isolated demo database did not start. Close another demo first.');
  run(process.execPath,['scripts/migrate.js']);
  const [[existing]]=await conn.query('SELECT COUNT(*) n FROM operators');
  if (!existing.n) run(process.execPath,['scripts/seed.js']);
  await conn.query('UPDATE labs SET skip_verification=0');
  const app=express();
  app.use(express.json({limit:'5mb'}));
  app.use((req,res,next)=>{
    if (req.headers.origin && req.headers.origin!=='http://localhost:4000') return res.sendStatus(403);
    if (/\/(whatsapp|print|agents\/status|sync\/push|backup|restore)(\/|$)/.test(req.path)) return res.status(409).json({message:'Disabled in local demo.'});
    next();
  });
  const route=name=>require(path.join(backend,'src/routes',name));
  app.use('/api/v3/Auth',route('auth'));
  for(const name of ['reports','dashboard','clinical','admin','phase5']) app.use('/api/v2',route(name));
  pool=require(path.join(backend,'src/db')).pool;
  const web=path.join(root,'web/frontend/dist');
  app.use(express.static(web));
  app.get('*',(req,res)=>res.sendFile(path.join(web,'index.html')));
  server=app.listen(4000,'127.0.0.1',async()=>{
    console.log('Demo http://localhost:4000 - admin / admin - fake patients only. Ctrl+C to stop.');
    if(process.argv.includes('--check')){
      try{
        const home=await fetch('http://127.0.0.1:4000/');
        if(!(await home.text()).includes('id="root"')) throw Error('Web shell missing');
        const login=await fetch('http://127.0.0.1:4000/api/v3/Auth/login',{method:'POST',headers:{'Content-Type':'application/json'},body:JSON.stringify({userid:'admin',password:'admin',labname:'Web'})});
        const {token}=await login.json();
        const search=await fetch('http://127.0.0.1:4000/api/v2/tests/search?q=CBC',{headers:{Authorization:'Bearer '+token}});
        if(!(await search.json()).tests?.length) throw Error('Demo login/catalog failed.');
        console.log('Web login and CBC search passed.');
      }catch(e){console.error(e);process.exitCode=1;}finally{await stop();}
    }
  });
  server.on('error',async e=>{console.error(e.message);process.exitCode=1;await stop();});
}
demo().catch(async e=>{console.error(e);process.exitCode=1;await stop();});
