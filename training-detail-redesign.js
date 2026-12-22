'use strict';

/* CrossFit: ühtne treeningu detailvaade (9. samm).
 * Ainult kasutajaliides. Registreerimine, tagastusreeglid ja
 * maksete kinnitamine toimuvad olemasolevate serverifunktsioonidega.
 */
(function(){
  const state=window.state;
  if(!state || typeof window.renderModal!=='function')return;

  const beforeModal=window.renderModal;
  const esc=v=>window.esc(v);
  const svg={
    clock:'<svg viewBox="0 0 24 24" aria-hidden="true"><circle cx="12" cy="12" r="9"/><path d="M12 7v5l3 2"/></svg>',
    users:'<svg viewBox="0 0 24 24" aria-hidden="true"><circle cx="9" cy="8" r="3"/><circle cx="17" cy="9" r="2.5"/><path d="M3.5 20c.6-4 2.4-6 5.5-6s4.9 2 5.5 6M14.5 14.5c2.8 0 4.8 1.6 5.5 5.5"/></svg>',
    check:'<svg viewBox="0 0 24 24" aria-hidden="true"><path d="m4 12 5 5 11-11"/></svg>',
    calendar:'<svg viewBox="0 0 24 24" aria-hidden="true"><rect x="3" y="5" width="18" height="16" rx="2"/><path d="M7 3v4M17 3v4M3 10h18"/></svg>',
    right:'<svg viewBox="0 0 24 24" aria-hidden="true"><path d="m9 5 7 7-7 7"/></svg>',
    file:'<svg viewBox="0 0 24 24" aria-hidden="true"><rect x="5" y="3" width="14" height="18" rx="2"/><path d="M8 9h8M8 13h8M8 17h5"/></svg>'
  };
  const validId=t=>{
    const n=Number(t?.id);
    return Number.isSafeInteger(n)&&n>0?n:null;
  };
  function safeDate(value){
    const d=new Date(value);
    return Number.isFinite(d.getTime())?window.fullDateTime(d.toISOString()):'Kuupäev puudub';
  }
  function registrants(t){
    const confirmed=window.confirmedFor(t.id)||[];
    const waitlisted=window.waitlistFor(t.id)||[];
    const capacity=Math.max(0,Number(t.capacity)||0);
    return {confirmed,waitlisted,capacity,free:Math.max(0,capacity-confirmed.length)};
  }
  function current(t){return window.mineFor(t.id)}
  function past(t){return Number.isFinite(Date.parse(t.starts_at))&&new Date(t.starts_at)<=new Date()}
  function lateCancellation(t){
    try{return window.cancellationDeadline(t)<new Date()}
    catch(_){return false}
  }
  function status(t,c,trainer){
    if(t.status==='cancelled')return '<span class="td-badge td-badge-cancelled">Tühistatud</span>';
    if(past(t))return '<span class="td-badge td-badge-neutral">Toimunud</span>';
    const reg=trainer?null:current(t);
    if(reg?.status==='confirmed')return '<span class="td-badge td-badge-booked">'+svg.check+' Registreeritud</span>';
    if(reg?.status==='waitlist')return '<span class="td-badge td-badge-waiting">Ootenimekirjas</span>';
    return c.free>0?'<span class="td-badge td-badge-free">'+c.free+' vaba kohta</span>':
      '<span class="td-badge td-badge-waiting">Kohad täis</span>';
  }
  function hero(t,c,trainer){
    const duration=Math.max(0,Number(t.duration_minutes)||0);
    const filled=c.capacity?Math.min(100,Math.round(c.confirmed.length/c.capacity*100)):0;
    return '<section class="td-hero">'+
      '<div class="td-hero-header"><span class="td-kicker">CROSSFIT TREENING</span>'+status(t,c,trainer)+'</div>'+
      '<div class="td-date">'+esc(safeDate(t.starts_at))+'</div>'+
      '<h2>'+esc(t.title||'CrossFit')+'</h2>'+
      '<div class="td-hero-facts">'+
        (duration?'<span>'+svg.clock+duration+' min</span>':'')+
        '<span>'+svg.users+c.confirmed.length+' / '+c.capacity+' registreerunud</span>'+
      '</div>'+
      (!(trainer&&past(t))?'<div class="td-hero-progress" role="meter" aria-label="Treeningu täituvus" aria-valuemin="0" aria-valuemax="100" aria-valuenow="'+filled+'"><span style="width:'+filled+'%"></span></div>'+
      '<p class="td-hero-capacity">'+(c.free>0?c.free+' vaba '+(c.free===1?'koht':'kohta'):'Vabu kohti pole')+
      (c.waitlisted.length?' · '+c.waitlisted.length+' ootenimekirjas':'')+'</p>':'')+
    '</section>';
  }
  function block(title,body,className=''){
    return '<section class="td-section '+className+'"><h3>'+title+'</h3>'+body+'</section>';
  }
  function workout(t){
    const text=String(t.workout||'').trim();
    // Tühi tekst-WOD ei ole treeneri igapäevases vaates vajalik.
    if(!text)return '';
    return '<details class="td-secondary-tools"><summary>Päeva treeningu tekst</summary>'+
      '<div class="td-wod-body">'+esc(text)+'</div></details>';
  }
  function trainingFinished(t){
    const start=Date.parse(t?.starts_at||'');
    return Number.isFinite(start)&&
      start+Math.max(0,Number(t?.duration_minutes)||0)*60000<=Date.now();
  }
  function attendeePresence(r){
    return r.is_guest?(r.attendance_status||null):
      (window.crossfitAttendance?.attendanceStatus?.(r.id)||null);
  }
  function attendees(list,waitlist,trainer,t){
    if(!list.length)return '<div class="td-empty-attendees">Registreerunuid veel ei ole.</div>';
    const canMark=trainer&&!state.clientPreview&&!waitlist&&
      t?.status==='published'&&!t.archived_at&&trainingFinished(t);
    return '<div class="td-attendee-list">'+list.map((r,i)=>{
      const nameFull=String(window.pname(r.user_id)||'Kasutaja');
      const name=(r.is_guest?nameFull.replace(/\s*\(külaline\)\s*$/i,''):nameFull).trim()||'Kasutaja';
      const photo=(r.is_guest?null:window.crossfitAvatars?.html(r.user_id,'medium'))||
        '<span class="td-avatar-fallback" aria-hidden="true">'+esc(name.slice(0,1).toLocaleUpperCase('et'))+'</span>';
      const attendance=attendeePresence(r);
      const markable=canMark&&r.status==='confirmed';
      const extraAction=trainer&&waitlist&&t?.status==='published'&&!t.archived_at?
        '<button type="button" class="td-cash-paid-btn td-extra-seat-btn" onclick="crossfitTrainingDetail.admitExtra('+
        Number(t.id)+','+Math.abs(Number(r.id))+','+Boolean(r.is_guest)+')">Kinnita lisakohale</button>':'';
      const mark=(status,label)=>{
        const selected=attendance===status;
        const id=Number(r.id);
        const handler=r.is_guest?
          'setGuestAttendance('+(-id)+',\''+status+'\')':
          'crossfitAttendance.mark('+id+',\''+status+'\')';
        return '<button type="button" class="td-cash-paid-btn td-attendance-mark'+
          (selected?' td-attendance-selected td-attendance-'+status:'')+
          '" aria-pressed="'+selected+'" onclick="'+handler+'">'+label+'</button>';
      };
      const markActions=markable?mark('present','Kohal')+mark('absent','Puudus'):'';
      // Pärast treeningut näidatakse ainult kohaloleku märkimist.
      // Registreeringu tühistamise võimalus jääb alles tulevaste treeningute jaoks.
      const removeAction=trainer&&!trainingFinished(t)&&t&&!t.archived_at&&
        r.status&&['confirmed','waitlist'].includes(r.status)?
        '<button type="button" class="td-cash-paid-btn td-remove-booking-btn" aria-label="Tühista registreering" onclick="trainerCancelBooking('+
        Math.abs(Number(r.id))+','+Boolean(r.is_guest)+')"><span class="td-action-long">Tühista registreering</span><span class="td-action-short" aria-hidden="true">Tühista</span></button>':'';
      const attendanceLabel=attendance==='present'?'Kohal':
        attendance==='absent'?'Puudus':markable?'Kohalolek märkimata':'Registreeritud';
      return '<div class="td-attendee">'+
        '<div class="td-attendee-primary">'+photo+
          '<div class="td-attendee-name"><strong>'+esc(name)+(r.is_guest?' (külaline)':'')+'</strong>'+
          '<small>'+(waitlist?(i+1)+'. ootenimekirjas':
            (trainer&&r.coach_extra_seat?'Treeneri lisakoht · ':'')+attendanceLabel)+'</small></div>'+
        '</div>'+
        '<div class="td-attendee-controls">'+
          ''+
          '<div class="td-attendee-actions">'+markActions+extraAction+removeAction+'</div>'+
        '</div></div>';
    }).join('')+'</div>';
  }
  function attendeesSection(t,c,trainer){
    const pastTraining=past(t);
    if(!trainer&&(pastTraining||t.status==='cancelled'))return '';
    const extraCount=c.confirmed.filter(r=>r.coach_extra_seat).length;
    const presentCount=c.confirmed.filter(r=>attendeePresence(r)==='present').length;
    const absentCount=c.confirmed.filter(r=>attendeePresence(r)==='absent').length;
    const unmarked=Math.max(0,c.confirmed.length-presentCount-absentCount);
    const label=trainer&&trainingFinished(t)?
      'Osalejad · kohal '+presentCount+' · puudus '+absentCount+
       (unmarked?' · märkimata '+unmarked:''):
      'Registreerunud ('+c.confirmed.length+'/'+c.capacity+')'+
       (trainer&&extraCount?' · '+extraCount+' lisakohta':'');
    const confirmed=block(label,attendees(c.confirmed,false,trainer,t),'td-people td-people-compact');
    const waiting=c.waitlisted.length?block('Ootenimekiri ('+c.waitlisted.length+')',
      attendees(c.waitlisted,true,trainer,t),'td-people td-wait-list'):'';
    return confirmed+waiting;
  }
  function ruleBlock(t){
    let deadline='';
    try{deadline=safeDate(window.cancellationDeadline(t).toISOString())}catch(_){}
    const policy=String(window.cancellationRule(t)||'');
    return block('Tühistamise tingimused',
      '<p class="td-policy">'+esc(policy)+'</p>'+
      (deadline?'<p class="td-deadline">Tasuta tühistamine kuni '+esc(deadline)+'.</p>':''),
      'td-rules');
  }
  function btn(handler,label,kind='main'){
    return '<button type="button" class="td-button td-button-'+kind+'" onclick="'+handler+'">'+label+'</button>';
  }
  function trainerActions(t,id,closed){
    return '<details class="td-secondary-tools td-trainer-tools"><summary>Muud toimingud · muuda, kopeeri, sulge</summary>'+
      (t.status==='published'&&!closed?
        '<p class="td-compact-reg">Registreerimine: <strong>'+
        (window.registrationIsOpen(t)?'avatud':'suletud')+'</strong></p>':'')+
      '<div class="td-actions">'+
        btn('openTrainingForm('+id+')','Muuda treeningut')+
        (t.status==='published'&&!closed?
          btn('setTrainingRegistration('+id+','+(!window.registrationIsOpen(t))+')',
            window.registrationIsOpen(t)?'Sulge registreerimine':'Ava registreerimine','secondary'):'')+
        btn('copyTraining('+id+')','Kopeeri treening','secondary')+'</div>'+
      '<details class="td-danger-zone"><summary>Tühistamine ja kustutamine</summary>'+
        '<div class="td-actions">'+
        (t.status!=='cancelled'?btn('cancelTraining('+id+')','Tühista ja tagasta krediidid','danger'):'')+
        btn('deleteTraining('+id+')',closed?'Eemalda ajaloost':'Kustuta treening','danger')+
        '</div><p>Need toimingud nõuavad kinnitamist.</p></details></details>';
  }
  function clientActions(t,id,c){
    if(t.status!=='published'||past(t))return '';
    const mine=current(t), waiting=mine?.status==='waitlist';
    const cash=mine?.payment_method==='cash';
    const price=(Number(t.price_cents)||0)/100;
    const priceText=new Intl.NumberFormat('et-EE',{style:'currency',currency:'EUR',maximumFractionDigits:2}).format(price);
    let deadline='';
    try{deadline=safeDate(window.cancellationDeadline(t).toISOString())}catch(_){}
    const deadlineText=deadline?'<p class="td-booking-deadline">Tasuta tühistamine kuni '+esc(deadline)+
      ' ('+Number(t.cancellation_hours||2)+' tundi enne treeningut).</p>':'';
    if(mine){
      const payment=cash?'<p class="td-cash-status">'+
        (mine.payment_status==='paid'?'Kohapealne makse on märgitud tasutuks.':
          'Tasumine kohapeal: '+esc(priceText)+' sularahas. Treener kinnitab makse pärast tasumist.')+
        '</p>':'';
      let content='<div class="td-booking-status">'+
        '<strong>'+(waiting?'Oled ootenimekirjas':'Sinu koht on kinnitatud')+'</strong>'+
        '<p>'+(waiting?(cash?'Koha vabanemisel saad teate ja maksad kohapeal.':
          'Koha vabanemisel liigud automaatselt treeningule. Krediit arvestatakse koha kinnitamisel.'):
          'Näeme treeningul! Siit saad registreeringut vaadata või selle tühistada.')+'</p>'+
        (waiting?'<span class="td-position">Koht ootenimekirjas: '+esc(String(window.waitPosition(t.id)||'—'))+'</span>':'')+
        payment+'</div>'+
        (!waiting?deadlineText:'<p class="td-booking-deadline">Ootenimekirjast lahkumine on tasuta.</p>')+
        '<div class="td-actions">'+
        btn('openCalendar('+id+')','Lisa kalendrisse','secondary')+
        btn('cancelRegistration('+id+')','Tühista registreering','danger')+
        '</div>';
      if(!waiting&&lateCancellation(t)){
        content+='<p class="td-late-warning">Tasuta tühistamise tähtaeg on möödas. '+
          (cash?'Kui oled juba tasunud, lepi võimaliku tagastuse osas treeneriga kokku.':'Krediiti ei tagastata.')+'</p>';
      }
      return block('Sinu registreering',content,'td-booking-section');
    }
    if(!window.registrationIsOpen(t))return block('Registreerimine','<p role="status">Registreerimine ei ole sellele tunnile veel avatud.</p>','td-booking-section');
    const credits=Number(window.totalCredits?.()??0), full=c.free<=0;
    const creditButton=credits>0?
      btn('registerTraining('+id+')',full?'Liitu ootenimekirjaga · 1 krediit':'Kasuta 1 treeningkrediit'):'';
    const cashButton=btn('crossfitCash.register('+id+')',full?'Liitu ootenimekirjaga · maksan kohapeal':
      'Maksan kohapeal '+esc(priceText),'secondary');
    return block('Vali tasumise viis',
      '<div class="td-booking-intro"><p>'+(full?'Treening on täis. Saad liituda ootenimekirjaga.':
        'Vali treeningkrediit või maksmine kohapeal sularahas.')+'</p>'+
        '<span>Sinu krediidijääk: '+esc(credits===Infinity?'∞':String(credits))+'</span></div>'+
        (!full?deadlineText:'')+
        '<div class="td-payment-choices">'+creditButton+cashButton+'</div>'+
        '<p class="td-cash-explain">Sularahaga registreerumine ei kuluta krediiti. '+
          (full?'Koha vabanemisel saad teate.':'Koht kinnitatakse kohe ja tasud treenerile kohapeal.')+
          ' Korraga võib olla kuni kaks tasumata sularahabroneeringut.</p>'+
        (credits<=0?btn('openCreditHelp()','Kuidas krediiti saada?','secondary'):'')+
        btn('crossfitMessages.open()','Küsimus? Kirjuta treenerile','secondary'),
      'td-booking-section');
  }
  function detail(t){
    const id=validId(t);if(id===null)return '';
    const trainer=window.isTrainer();
    const counts=registrants(t);
    const note=String(t.note||'').trim();
    const actions=trainer?trainerActions(t,id,t.status==='cancelled'||past(t)):clientActions(t,id,counts);
    return '<div class="td-content">'+
      hero(t,counts,trainer)+
      actions+
      (trainer?workout(t):'')+
      (note?(trainer?'<details class="td-secondary-tools"><summary>Treeneri märkus</summary><p class="td-note">'+esc(note)+'</p></details>':block('Treeneri märkus','<p class="td-note">'+esc(note)+'</p>','td-notes')):'')+
      attendeesSection(t,counts,trainer)+
      // Kohalolek märgitakse ülal samas osalejate nimekirjas.
      (!trainer?ruleBlock(t):'')+
    '</div>';
  }
  window.renderModal=function(){
    if(state.modal!=='training')return beforeModal();
    const t=state.trainings.find(x=>Number(x.id)===Number(state.modalData));
    if(!t)return '';
    return '<div class="sheet-backdrop" onclick="backdropClose(event)">'+
      '<div class="sheet td-sheet" role="dialog" aria-modal="true" aria-labelledby="td-sheet-title" onclick="event.stopPropagation()">'+
      '<div class="sheet-head"><div id="td-sheet-title" class="sheet-title">Treeningu info</div>'+
        '<button type="button" class="sheet-close" onclick="closeModal()" aria-label="Sulge">×</button></div>'+
      '<div class="sheet-body">'+detail(t)+'</div></div></div>';
  };
  let extraSeatBusy=false;
  async function admitExtra(trainingId,registrationId,isGuest=false){
    const tid=Number(trainingId),rid=Number(registrationId),guest=Boolean(isGuest);
    if(extraSeatBusy||!window.isTrainer()||state.clientPreview)return false;
    if(!Number.isSafeInteger(tid)||tid<1||!Number.isSafeInteger(rid)||rid<1)return false;
    const training=state.trainings.find(t=>Number(t.id)===tid);
    const waiting=(window.waitlistFor(tid)||[]).find(r=>
      Number(r.id)===(guest?-rid:rid)&&Boolean(r.is_guest)===guest&&r.status==='waitlist');
    if(!training||training.status!=='published'||training.archived_at||!waiting)return false;
    const count=(window.confirmedFor(tid)||[]).length;
    if(count<Number(training.capacity)){
      window.toast('Treeningul on veel tavakohti. Lisakohta saab kinnitada täis treeningule.');
      return false;
    }
    const name=String(window.pname(waiting.user_id)||'Osaleja');
    const payment=guest||waiting.payment_method==='cash'?
      'Tasumine jääb kohapealseks.':'Kinnitamisel arvestatakse üks treeningkrediit.';
    if(!window.confirm('Kinnita '+name+' lisakohale?\n\n'+payment+
      '\n\nTreeningu tavapärane kohtade arv jääb samaks; teistele on trenn endiselt täis.'))return false;
    extraSeatBusy=true;
    try{
      const result=await window.rpc('wod_trainer_admit_extra',{
        p_training_id:tid,p_registration_id:rid,p_is_guest:guest
      });
      if(result!==true)throw new Error('Server ei kinnitanud lisakohta.');
      await window.reloadData('Lisakoht kinnitatud. Treening on teistele endiselt täis.');
      return true;
    }catch(error){
      window.toast(error?.message||'Lisakoha kinnitamine ebaõnnestus');
      return false;
    }finally{extraSeatBusy=false}
  }
  window.crossfitTrainingDetail={detail,registrants,admitExtra};
})();