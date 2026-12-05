'use strict';
const test=require('node:test');
const assert=require('node:assert/strict');
const fs=require('node:fs');
const read=f=>fs.readFileSync(require('node:path').join(__dirname,'..',f),'utf8');

test('Registreerimisolek sõltub avaldamisest ja tähtajast, mitte ainult published staatusest',()=>{
  const app=read('app.js');
  const match=app.match(/function registrationIsOpen\(t\)\{([\s\S]*?)\n\}/);
  assert.ok(match,'Ühtne olekufunktsioon peab olemas olema');
  const canRegister=new Function('t',match[1]);
  const before=new Date(Date.now()-86400000).toISOString();
  const after=new Date(Date.now()+86400000).toISOString();
  assert.equal(canRegister({status:'published',registration_closes_at:null}),true);
  assert.equal(canRegister({status:'published',registration_closes_at:after}),true);
  assert.equal(canRegister({status:'published',registration_closes_at:before}),false);
  assert.equal(canRegister({status:'cancelled',registration_closes_at:null}),false);
  assert.equal(canRegister({status:'published',registration_closes_at:'invalid'}),false);
});
test('Kõik CrossFiti põhivaated kuvavad sama registreerimisolekut',()=>{
  for(const file of ['training-list-redesign.js','training-detail-redesign.js','home-redesign.js']){
    assert.match(read(file),/window\.registrationIsOpen\(t\)/,file+' does not check registration status');
  }
  assert.match(read('training-detail-redesign.js'),/Ava registreerimine/);
  assert.match(read('training-detail-redesign.js'),/Sulge registreerimine/);
  assert.match(read('app.js'),/registration_closes_at:open\?null:new Date\(\)\.toISOString\(\)/);
  assert.match(read('app.js'),/if\(!training\|\|!registrationIsOpen\(training\)\)/);
  assert.match(read('training-list-redesign.js'),/Registreerimine suletud/);
});
test('Vahemälu sisaldab kõigi muudetud failide värskeid versioone',()=>{
  const html=read('index.html'),sw=read('sw.js');
  for(const file of ['app.js?v=101','training-list-redesign.js?v=10','training-detail-redesign.js?v=19','home-redesign.js?v=4']){
    assert.ok(html.includes('./'+file),'HTML missing '+file);
    assert.ok(sw.includes("'./"+file+"'"),'Worker missing '+file);
  }
  assert.equal(JSON.parse(read('version.json')).worker_version,136);
  assert.match(sw,/crossfit-app-v136/);
});