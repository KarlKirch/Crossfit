'use strict';
/* Treeneri lihtne töövoog, e-posti alusel seotud külaliste osalemised ning
   ainult anonüümsed, 30 päeva säilitatavad klikinuppude loendurid. */
(function(){
  const s=window.state;
  if(!s||typeof window.loadData!=='function')return;
  const esc=x=>window.esc(String(x??''));
  const prevLoad=window.loadData;
  const prevClients=window.renderClients;
  s.coachAttendanceEvents=null;
  s.coachAttendanceError=false;

  window.loadData=async function(...args){
    await prevLoad(...args);
    if(!window.isTrainer()||s.clientPreview||!s.session?.access_token){
      s.coachAttendanceEvents=null;s.coachAttendanceError=false;return;
    }
    try{
      const events=await window.rpc('wod_coach_attendance_events_secure');
      if(!Array.isArray(events))throw Error('Vigane andmevorming');
      s.coachAttendanceEvents=events;
      s.coachAttendanceError=false;
    }catch(error){
      console.warn('Kodulehe ja äpi osalemiste ühendarvestus:',error);
      s.coachAttendanceEvents=null;
      s.coachAttendanceError=true;
    }
  };

  function guestGroups(){
    const groups=new Map();
    for(const ev of s.coachAttendanceEvents||[]){
      if(ev.user_id||!/^[a-f0-9]{32}$/.test(String(ev.guest_key||'')))continue;
      let g=groups.get(ev.guest_key);
      if(!g){g={key:ev.guest_key,name:ev.attendee_name||'Külaline',events:new Map()};
        groups.set(ev.guest_key,g);}
      const id=Number(ev.training_id),previous=g.events.get(id);
      if(!previous||ev.attendance_status==='present')g.events.set(id,ev);
    }
    return [...groups.values()].map(g=>{
      const history=[...g.events.values()].sort((a,b)=>Date.parse(b.starts_at)-Date.parse(a.starts_at));
      return {...g,history,present:history.filter(x=>x.attendance_status==='present').length,
        last:history.find(x=>x.attendance_status==='present')?.starts_at||null};
    }).sort((a,b)=>a.name.localeCompare(b.name,'et'));
  }
  function fmt(value){
    const d=new Date(value);
    return Number.isFinite(d.getTime())?new Intl.DateTimeFormat('et-EE',{
      timeZone:'Europe/Tallinn',day:'2-digit',month:'2-digit',year:'numeric'
    }).format(d):'—';
  }
  function guestHtml(){
    if(!window.isTrainer()||s.clientPreview)return '';
    if(s.coachAttendanceError)return '<section class="cw-guest-section"><p role="alert">Kodulehe osalemiste andmeid ei õnnestunud laadida. <button type="button" onclick="reloadData()">Proovi uuesti</button></p></section>';
    if(!Array.isArray(s.coachAttendanceEvents))return '';
    const all=guestGroups(),q=String(s.clientSearch||'').trim().toLocaleLowerCase('et');
    const guests=all.filter(g=>g.name.toLocaleLowerCase('et').includes(q));
    const entries=guests.map(g=>{
      const rows=g.history.map(ev=>'<button class="cw-guest-history-row" type="button" onclick="openTraining('+Number(ev.training_id)+')">'+
        '<span>'+esc(fmt(ev.starts_at))+' · '+esc(ev.training_title||'CrossFit')+'</span>'+
        '<strong>'+(ev.attendance_status==='present'?'Kohal':'Puudus')+'</strong></button>').join('');
      return '<details class="cw-guest-card"><summary><span><strong>'+esc(g.name)+'</strong><small>kodulehe külaline · '+g.present+' kohal'+(g.last?' · viimati '+esc(fmt(g.last)):'')+'</small></span><span aria-hidden="true">⌄</span></summary>'+
        '<div class="cw-guest-history">'+rows+'</div></details>';
    }).join('');
    return '<section class="cw-guest-section" id="cwGuestSection"><h2>Kodulehe külalised ('+all.length+')</h2>'+
      '<p>Külalised, kellel pole eraldi äpikontot. Kohalolekud on säilitatud ja leitavad; krediidikontot ei ole.</p>'+
      '<div class="cw-guest-list">'+(entries||'<p class="cw-guest-empty">Otsingule vastavaid külalisi pole.</p>')+'</div></section>';
  }
  if(typeof prevClients==='function'){
    window.renderClients=function(){
      const html=prevClients();
      if(!window.isTrainer()||s.clientPreview)return html;
      const i=html.lastIndexOf('</div>');
      return i<0?html+guestHtml():html.slice(0,i)+guestHtml()+html.slice(i);
    };
  }
  if(window.crossfitClientDirectory?.search){
    const search=window.crossfitClientDirectory.search;
    window.crossfitClientDirectory.search=function(value){
      search(value);
      const old=document.getElementById('cwGuestSection');
      if(old){const wrap=document.createElement('div');wrap.innerHTML=guestHtml();
        const replacement=wrap.firstElementChild;if(replacement)old.replaceWith(replacement);}
    };
  }

  // Ainult serveris lubatud tegevuste nimed; ei kogu kasutajatunnuseid,
  // kliendi nimesid, sõnumisisu, IP-aadresse ega konkreetsed treeningu-ID-sid.
  function actionFrom(handler){
    const code=String(handler||'');
    if(/crossfitAttendance\.mark\([^,]+,\s*['"]present['"]/.test(code)||/setGuestAttendance\([^,]+,\s*['"]present['"]/.test(code))return 'mark_present';
    if(/crossfitAttendance\.mark\([^,]+,\s*['"]absent['"]/.test(code)||/setGuestAttendance\([^,]+,\s*['"]absent['"]/.test(code))return 'mark_absent';
    if(/crossfitCoachWorkflow\.openArchive\(/.test(code)||/setTrainingTab\(['"]past['"]\)/.test(code)||/crossfitPhotoArchive\.(?:month|jump)\(/.test(code))return 'open_archive';
    if(/crossfitPhotoArchive\.choose\(/.test(code))return 'upload_photo';
    if(/crossfitPhotoArchive\.open\(/.test(code))return 'open_photo';
    if(/openTrainingForm\(/.test(code))return code.includes('openTrainingForm()')?'add_training':'edit_training';
    if(/copyLatestTraining\(|copyTraining\(/.test(code))return 'copy_training';
    if(/openTraining\(/.test(code))return 'open_training';
    if(/openClient\(/.test(code))return 'open_client_card';
    if(/openAddCredits\(/.test(code))return 'add_credit';
    if(/openAnnouncement\(/.test(code))return 'send_announcement';
    if(/openStats\(/.test(code))return 'open_stats';
    if(/crossfitCoachWorkflow\.openUsage\(/.test(code))return 'open_usage';
    if(/openWodBank\(/.test(code))return 'open_wod_bank';
    if(/openProfileEdit\(/.test(code))return 'open_profile';
    if(/setTrainingRegistration\(/.test(code))return 'change_registration';
    if(/deleteTraining\(/.test(code))return 'delete_training';
    if(/go\(['"]trainings['"]\)/.test(code))return 'open_trainings';
    if(/go\(['"]people['"]\)/.test(code))return 'open_clients';
    if(/go\(['"]more['"]\)/.test(code))return 'open_admin';
    if(/go\(['"]notifications['"]\)/.test(code))return 'open_notifications';
    return null;
  }
  document.addEventListener('click',event=>{
    if(!event.isTrusted||!window.isTrainer()||s.clientPreview||!s.session?.access_token)return;
    const target=event.target?.closest?.('button,a,[role="button"]');
    if(!target||target.disabled)return;
    const action=target.dataset?.coachUsage||actionFrom(target.getAttribute?.('onclick'));
    if(!action)return;
    Promise.resolve().then(()=>window.rpc('wod_coach_track_use',{p_action:action}))
      .catch(()=>{}); // Statistika tõrge ei tohi tegevust takistada.
  },{capture:true});

  function openArchive(){window.go('trainings');window.setTrainingTab('past');}
  const labels={
    open_training:'Treeningu avamine',open_archive:'Möödunud treeningute kalender',
    open_trainings:'Treeningute vaade',open_clients:'Kliendivaade',
    open_admin:'Haldus',add_training:'Treeningu lisamine',
    copy_training:'Treeningu kopeerimine',edit_training:'Treeningu muutmine',
    mark_present:'Kohal märkimine',mark_absent:'Puudumise märkimine',
    add_credit:'Krediidi lisamine',open_client_card:'Kliendikaart',
    send_announcement:'Teadaande koostamine',open_notifications:'Teavitused',
    open_stats:'Statistika',open_usage:'Kasutusstatistika',
    upload_photo:'Foto lisamise avamine',open_photo:'Treeningufoto avamine',
    open_wod_bank:'WOD-pank',open_profile:'Profiili muutmine',
    change_registration:'Registreerimise muutmine',
    delete_training:'Treeningu kustutamine'
  };
  let report=null;
  function closeUsage(){
    if(report){report.remove();report=null;document.removeEventListener('keydown',onKey);}
  }
  function onKey(e){if(e.key==='Escape')closeUsage();}
  async function openUsage(){
    if(!window.isTrainer()||s.clientPreview)return false;
    closeUsage();
    const box=document.createElement('div');box.className='cw-usage-overlay';
    box.innerHTML='<section class="cw-usage-dialog" role="dialog" aria-modal="true" aria-labelledby="cwUsageTitle">'+
      '<div class="cw-usage-head"><h2 id="cwUsageTitle">Nuppude kasutus · 30 päeva</h2>'+
      '<button type="button" class="cw-usage-close" aria-label="Sulge">×</button></div>'+
      '<div class="cw-usage-body"><p>Laadin kasutusstatistikat…</p></div></section>';
    box.addEventListener('click',e=>{if(e.target===box)closeUsage()});
    box.querySelector('.cw-usage-close').addEventListener('click',closeUsage);
    document.body.appendChild(box);document.addEventListener('keydown',onKey);
    report=box;
    try{
      const rows=await window.rpc('wod_coach_usage_report_secure');
      if(report!==box)return true;
      if(!Array.isArray(rows))throw Error('Vigane statistika');
      const body=box.querySelector('.cw-usage-body');
      const total=rows.reduce((n,r)=>n+Number(r.clicks_30d||0),0);
      body.innerHTML='<p><strong>'+total+'</strong> mõõdetud nuppude vajutust viimase 30 päeva jooksul.</p>'+
       (rows.length?'<div class="cw-usage-list">'+rows.map(r=>
         '<div><span>'+esc(labels[r.action]||r.action)+'</span><strong>'+Number(r.clicks_30d||0)+'</strong>'+
         '<small>7 päeva: '+Number(r.clicks_7d||0)+'</small></div>').join('')+'</div>':
         '<p>Mõõtmine algas selle versiooni kasutuselevõtuga. Varasemate nuppude kohta andmed puuduvad.</p>')+
       '<p class="cw-usage-privacy">Salvestatakse ainult tegevuse nimetus, päev ja vajutuste arv. Kliendinimesid ega sisu ei jälgita. Kirjed kustutatakse 30 päeva möödudes.</p>';
    }catch(error){
      if(report===box)box.querySelector('.cw-usage-body').innerHTML=
        '<p role="alert">Statistikat ei õnnestunud laadida. Proovi hiljem uuesti.</p>';
    }
    return true;
  }
  window.crossfitCoachWorkflow={openArchive,openUsage,guestGroups,guestHtml,actionFrom};
})();