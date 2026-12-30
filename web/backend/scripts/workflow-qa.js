// Run only against an isolated, migrated and seeded labpro_qa database.
const assert = require('node:assert/strict');
const express = require('express');
const {randomUUID} = require('node:crypto');
const config = require('../src/config');
assert.equal(config.db.host,'127.0.0.1');
assert.equal(config.db.database,'labpro_qa');
assert.equal(config.db.port,33879);
const {pool} = require('../src/db');
const app = express();
app.use(express.json());
app.use('/auth',require('../src/routes/auth'));
for (const route of ['reports','dashboard','clinical','phase5','sync']) app.use(require('../src/routes/'+route));
app.use((err,req,res,next)=>{console.error(err.message); res.status(500).json({message:err.message});});
const server = app.listen(0,'127.0.0.1', async()=>{
  let token;
  async function request(path,body,expected=200,method=body?'POST':'GET'){
    const res = await fetch('http://127.0.0.1:'+server.address().port+path,{
      method,headers:{Authorization:'Bearer '+token,'Content-Type':'application/json'},body:JSON.stringify(body)
    });
    const data = await res.json();
    assert.equal(res.status,expected,path+' '+res.status+' '+data.message);
    return data;
  }
  try {
    token=(await request('/auth/login',{userid:'admin',password:'admin',labname:'Web'})).token;
    await pool.query('UPDATE labs SET skip_verification=0');
    const {tests} = await request('/tests/search?q=CBC');
    const test=tests.find(t=>t.name==='CBC');
    assert.equal(test.parameters.length,28);
    const order={patientName:'QA parent',phone:'0300-1234567',age:42,ageUnit:'Y',gender:'Female',
      bookingKey:randomUUID(),paid:100,tests:[{testId:test.id,price:900,dueAt:'2027-03-10T12:00:00Z'}]};
    await request('/cases',{...order,tests:[{testId:test.id,price:2}]},400);
    await request('/cases',{...order,tests:tests.map(t=>({testId:t.id}))},400);
    const looks=await request('/lookups');
    if (looks.panels.length) {
      const panelId=looks.panels[0].id;
      await pool.query('INSERT INTO panel_test_rates (panel_id,test_id,price,is_authorized) VALUES (?,?,650,1) ON DUPLICATE KEY UPDATE price=650,is_authorized=1',[panelId,test.id]);
      await request('/cases',{...order,panelId},400);
      const panelOrder=await request('/cases',{...order,bookingKey:randomUUID(),panelId,tests:[{testId:test.id,price:650}]},201);
      assert.equal(panelOrder.total,650);
    }
    const parent=await request('/cases',order,201);
    await request('/cases',order,409);
    const child=await request('/cases',{...order,bookingKey:randomUUID(),patientName:'QA child',age:6},201);
    assert.notEqual(parent.mrn,child.mrn);
    assert.ok((await request('/patients/lookup?phone=03001234567')).patients.length>=2);
    const returning=await request('/cases',{...order,bookingKey:randomUUID(),patientId:parent.patientId},201);
    assert.equal(parent.mrn,returning.mrn);
    const path='/cases/'+parent.caseId;
    const detail=await request(path);
    const slip=await request(path+'/slip');
    const link='/public/online-report/'+parent.caseId+'?token='+new URL(slip.reportUrl).searchParams.get('token');
    await request(link,undefined,409);
    assert.equal(detail.full_name,order.patientName);
    assert.ok(detail.tests[0].due_at);
    const id=detail.tests[0].id;
    await request(path,{...order,address:'QA street'},200,'PUT');
    assert.equal((await request(path)).tests[0].id,id);
    const resultPath='/case-tests/'+id;
    const {parameters}=await request(resultPath+'/parameters');
    const results=parameters.map(p=>({subTestId:p.id,value:'5'}));
    await request(resultPath+'/results',{results},400);
    const samplePath='/phlebotomy/'+parent.caseId+'/collect';
    await request(samplePath,{lineId:id,action:'COLLECTED'});
    await request(resultPath+'/results',{results},400);
    await request(samplePath,{lineId:id,action:'REJECTED',reason:'QA'});
    await request(samplePath,{lineId:id,action:'COLLECTED'});
    await request(samplePath,{lineId:id,action:'RECEIVED'});
    await request('/phlebotomy');
    await request(resultPath+'/results',{results:results.slice(0,1)});
    await request(path+'/verify',{revision:1},400);
    await request(path+'/report',undefined,409);
    await request(path,order,400,'PUT');
    await request(resultPath+'/results',{results});
    await request(path+'/report',undefined,409);
    const queue=await request('/verify');
    const review=queue.cases.find(c=>c.case_id===parent.caseId);
    assert.equal(review.tests[0].parameters.length,28);
    await request(path+'/verify',{revision:1},409);
    await request(path+'/verify',{revision:review.result_revision});
    assert.equal((await request(path+'/report')).ready,true);
    await request(resultPath+'/results',{results},400);
    assert.equal((await request(link)).ready,true);
    const pull=await request('/sync/pull');
    const offline=require('../../../offline-pc-app/offline/sync');
    const conn=await pool.getConnection();
    try {
      await conn.beginTransaction();
      await offline.applyReference(conn,pull.reference);
      await offline.applyClinical(conn,pull.clinical);
    } finally {await conn.rollback();conn.release();}
    const badPush=await request('/sync/push',{records:[{entity:'case_results',entity_id:1,operation:'UPDATE',payload:{case_id_string:parent.caseId,test_id:test.id,sub_test_id:results[0].subTestId,result_value:'6'}}]});
    assert.equal(badPush.results[0].status,'error');
    await request('/sync/status');
    token=(await request('/auth/login',{userid:parent.patientNumber,password:parent.patientPassword,loginType:'Patient'})).token;
    assert.equal((await request(path+'/report')).ready,true);
    await request('/cases/'+child.caseId+'/report',undefined,404);
    console.log('Workflow QA passed');
  } catch(e){console.error(e);process.exitCode=1;}
  finally{server.close();await pool.end();}
});
