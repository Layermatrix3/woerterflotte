import {backend} from './config.js';

const root=document.querySelector('#app');
const connection=document.querySelector('#connection');
const message=document.querySelector('#message');
const query=new URLSearchParams(location.search);
const requestedRoom=(query.get('room')||'').trim().toUpperCase();
const colors=['#5ca8ff','#ff858c','#67d4aa','#ffcb63','#c4a4ff','#62d5e0'];
const phases={lobby:'Lobby',playing:'Runde läuft',paused:'Pausiert',finished:'Runde beendet'};
let meta,appId,active,state,stream,page='home',targetTeam=0,aimed=null,answerBusy=false,actionBusy=false,offset=0;
let messageTimer;
let questionDelay;
let gameEvent;
const route=path => backend.replace(/\/$/,'')+'/api'+path;
const codeFrom=value=>String(value).trim().toUpperCase().replace(/[\s-]+/g,'');
const validCode=value=>/^[A-HJ-NP-Z2-9]{6}$/.test(value);
const read=key=>{try{return JSON.parse(localStorage.getItem('flottendeck-'+key));}catch{return null;}};
const save=(key,value)=>{try{localStorage.setItem('flottendeck-'+key,JSON.stringify(value));}catch{/* The tab keeps the active session. */}};
const device=read('device')||makeDeviceId();
function makeDeviceId() {
  const bytes=crypto.getRandomValues(new Uint8Array(16));
  bytes[6]=(bytes[6]&15)|64;
  bytes[8]=(bytes[8]&63)|128;
  const hex=Array.from(bytes,byte=>byte.toString(16).padStart(2,'0')).join('');
  return hex.replace(/^(........)(....)(....)(....)(............)$/,'$1-$2-$3-$4-$5');
}
save('device',device);

function el(tag,config={},...children) {
  const node=document.createElement(tag);
  for (const [key,value] of Object.entries(config)) {
    if (key.startsWith('on')) node.addEventListener(key.slice(2).toLowerCase(),value);
    else if (value !== null && value !== undefined) {
      if (key in node && !key.startsWith('aria')) node[key]=value;
      else node.setAttribute(key,value);
    }
  }
  node.append(...children.flat(Infinity).filter(value=>value!==null&&value!==undefined&&value!==false));
  return node;
}
const button=(title,onClick,props={})=>el('button',{type:'button',onClick,...props},title);
const link=(title,href,props={})=>el('a',{href,...props},title);
const hint=value=>el('p',{className:'muted'},value);
const row=(...children)=>el('div',{className:'row'},children);
const field=(title,input)=>el('label',{},el('span',{},title),input);
const section=(title,...children)=>el('section',{className:'card'},el('h2',{},title),children);
function select(choices,value) {
  const node=el('select',{},Object.entries(choices).map(([id,label])=>el('option',{value:id},label)));
  node.value=String(value);
  return node;
}
const number=(min,max,value)=>el('input',{type:'number',min,max,value,required:true});

function tell(text) {
  clearTimeout(messageTimer);
  message.textContent=text;
  message.hidden=false;
  messageTimer=setTimeout(()=>{message.hidden=true;},4500);
}

async function api(path,{method='GET',payload,key}={}) {
  const response=await fetch(route(path),{method,headers:{
    ...(payload ? {'Content-Type':'application/json'} : {}),...(key ? {Authorization:'Bearer '+key} : {})
  },...(payload ? {body:JSON.stringify(payload)} : {})});
  const result=await response.json();
  if (!response.ok) throw Error(result.error||'Die Anfrage ist fehlgeschlagen.');
  return result;
}

function view(next) { page=next; render(); window.scrollTo(0,0); }
function invite(code,board=false) {
  const url=new URL(location.pathname,location.origin);
  url.searchParams.set('room',code);
  url.searchParams.set('app',state?.settings.app||appId);
  if (board) url.searchParams.set('view','board');
  return url.href;
}

function remember(session,role) {
  active={...session,role};
  page=role;
  if (role !== 'board') save('room-'+role+'-'+session.code,active);
  const target=new URL(invite(session.code,role==='board'));
  if (role !== 'board') target.searchParams.set('view',role);
  history.replaceState({},'',target);
  follow(active);
  render();
}

function apply(snapshot) {
  if (state && snapshot.revision < state.revision) return;
  const changed=state?.revision!==snapshot.revision;
  offset=snapshot.now-Date.now();
  const oldTask=state?.me?.task?.id;
  state=snapshot;
  if (!changed) { updateClock(); return; }
  if (oldTask!==state.me?.task?.id) answerBusy=false;
  if (state.event?.id!==gameEvent && state.event) {
    gameEvent=state.event.id;
    aimed=null;
  }
  render();
}

function follow(session) {
  stream?.abort();
  const controller=new AbortController();
  stream=controller;
  (async () => {
    while (!controller.signal.aborted) {
      try {
        const response=await fetch(route('/rooms/'+session.code+'/stream'),{signal:controller.signal,
          headers:session.token ? {Authorization:'Bearer '+session.token} : {}});
        if ([403,404].includes(response.status)) { closeView('Diese Sitzung ist beendet oder der Raum ist abgelaufen.'); return; }
        if (!response.ok || !response.body) throw Error('Verbindung unterbrochen');
        const reader=response.body.getReader();
        const decoder=new TextDecoder();
        let pending='';
        for (;;) {
          const {value,done}=await reader.read();
          if (done || controller.signal.aborted) break;
          pending+=decoder.decode(value,{stream:true});
          let boundary=pending.indexOf('\n\n');
          while (boundary>=0) {
            const frame=pending.slice(0,boundary);
            pending=pending.slice(boundary+2);
            if (frame.startsWith('event: closed')) { closeView('Der Raum ist abgelaufen oder du wurdest entfernt.'); return; }
            if (frame.startsWith('data: ')) { apply(JSON.parse(frame.slice(6))); connection.textContent='Verbunden'; }
            boundary=pending.indexOf('\n\n');
          }
        }
      } catch {
        if (controller.signal.aborted) return;
      }
      if (!controller.signal.aborted) {
        connection.textContent='Verbindung unterbrochen · neuer Versuch …';
        await new Promise(resolve=>setTimeout(resolve,1300));
      }
    }
  })();
}

function closeView(reason) {
  stream?.abort();
  if (active && reason) save('room-'+active.role+'-'+active.code,null);
  active=null; state=null; aimed=null; gameEvent=null;
  const clean=new URL(location.pathname,location.origin);
  clean.searchParams.set('app',appId);
  history.replaceState({},'',clean);
  connection.textContent='Online';
  view('home');
  if (reason) tell(reason);
}

async function perform(action,payload={}) {
  if (!active||actionBusy) return false;
  actionBusy=true;
  const session=active;
  try {
    const snapshot=await api('/rooms/'+session.code+'/actions',{method:'POST',payload:{action,...payload},key:session.token});
    if (active===session) apply(snapshot);
    return true;
  } catch (error) { tell(error.message); return false; }
  finally { actionBusy=false; }
}

function home() {
  const app=meta.applications[appId];
  const cards=Object.entries(meta.applications).map(([id,item])=>link(item.name,'?app='+id,{className:id===appId?'chosen':'', 'aria-current':id===appId?'page':null}));
  return el('div',{className:'home'},el('div',{className:'subject-nav'},cards),el('h1',{},app.name),
    hint(app.subject+' · Lernspiele für den Unterricht'),
    section('Duell zu zweit',
      hint('Das bisherige WörterFlotte für zwei Spieler mit eigenem Raumcode.'),
      row(link('Duell erstellen','https://layermatrix3.github.io/woerterflotte/?duell=erstellen',{className:'button primary'}),
        link('Duell beitreten','https://layermatrix3.github.io/woerterflotte/?duell=beitreten',{className:'button'}))),
    section('Mit der Klasse',
      row(button('Unterrichtsraum erstellen',()=>view('create')),
        button('Unterrichtsraum beitreten',()=>view('join')))),
    row(link('Einzelspieler',appId==='stil'?'./?app=stil&solo=1':'./solo/?app='+appId,{className:'button'})),
    el('p',{className:'version'},'FlottenDeck V1'));
}

function createForm() {
  const apps=Object.fromEntries(Object.entries(meta.applications).map(([id,item])=>[id,item.name+' · '+item.subject]));
  const app=select(apps,appId);
  const topic=select(meta.applications[appId].topics,Object.keys(meta.applications[appId].topics)[0]);
  app.addEventListener('change',()=>{
    topic.replaceChildren(...Object.entries(meta.applications[app.value].topics).map(([id,label])=>el('option',{value:id},label)));
  });
  const mode=select(meta.modes,'fleet'), level=select({1:'Leicht',2:'Mittel',3:'Schwer'},2);
  const count=number(1,50,12), duration=number(1,45,10), teams=number(2,6,3), capacity=number(2,60,35);
  const assignment=select({pick:'Schüler wählen selbst',auto:'Automatisch verteilen',manual:'Lehrkraft verteilt'},'auto');
  const rule=select({last:'Letzte verbleibende Flotte',score:'Höchster Punktestand zur Ablaufzeit'},'last');
  const ruleField=field('Siegregel für die Flotte',rule);
  mode.addEventListener('change',()=>{ruleField.hidden=mode.value!=='fleet';});
  const setupKey=el('input',{type:'password',autocomplete:'off',required:Boolean(backend)});
  const submit=el('button',{type:'submit',className:'primary'},'Raum erstellen');
  return section('Unterrichtsraum erstellen',
    hint('Nach dem Erstellen erscheint der QR-Code für die Klasse. Die Schüler brauchen nur den Code und einen Spitznamen.'),
    el('form',{onSubmit:async event=>{
      event.preventDefault(); submit.disabled=true;
      try {
        const session=await api('/rooms',{method:'POST',payload:{app:app.value,topic:topic.value,mode:mode.value,level:+level.value,
          questionLimit:+count.value,duration:+duration.value,teamCount:+teams.value,capacity:+capacity.value,
          assignment:assignment.value,winRule:rule.value,setupKey:setupKey.value}});
        appId=app.value; remember(session,'host');
      } catch(error) { tell(error.message); }
      finally { submit.disabled=false; }
    }},el('div',{className:'form-grid'},field('Lernanwendung',app),field('Thema',topic),field('Spielmodus',mode),field('Schwierigkeit',level),
      field('Aufgaben pro Person',count),field('Rundenzeit (Minuten)',duration),field('Teamzahl',teams),field('Maximale Teilnehmer',capacity),
      field('Teamverteilung',assignment),ruleField),
      el('div',{className:'teacher-key'},
        field('Lehrkraft-Schlüssel',setupKey),
        backend ? hint('Den Schlüssel HOST_SETUP_KEY findest du in deinem Render-Dashboard unter Environment.') : null),
      row(submit,button('Zurück',()=>view('home')))));
}

function joinForm() {
  const code=el('input',{value:validCode(requestedRoom)?requestedRoom:'',required:true,maxLength:12,autocapitalize:'characters',spellcheck:false});
  const name=el('input',{required:true,maxLength:24,autocomplete:'nickname'});
  const submit=el('button',{type:'submit',className:'primary'},'Beitreten');
  return section('Multiplayer beitreten',
    el('form',{onSubmit:async event=>{
      event.preventDefault();
      const room=codeFrom(code.value);
      if (!validCode(room)) { tell('Gib einen sechsstelligen Raumcode ein.'); return; }
      const saved=read('room-player-'+room);
      if (saved?.role==='player') {
        try {
          await api('/rooms/'+room+'/state',{key:saved.token});
          remember(saved,'player'); return;
        } catch { save('room-player-'+room,null); }
      }
      submit.disabled=true;
      try {
        remember(await api('/rooms/'+room+'/join',{method:'POST',payload:{name:name.value,device}}),'player');
      } catch(error) { tell(error.message); }
      finally { submit.disabled=false; }
    }},el('div',{className:'form-grid'},field('Raumcode',code),field('Vorname oder Spitzname',name)),
    row(submit,button('Zurück',()=>closeView()))));
}

function clock() { return el('strong',{id:'clock',className:'clock'}); }
function updateClock() {
  const node=document.querySelector('#clock');
  if (!node||!state) return;
  const left=state.phase==='paused' ? state.left : state.phase==='playing' ? state.end-(Date.now()+offset) : 0;
  const seconds=Math.max(0,Math.ceil(left/1000));
  node.textContent=Math.floor(seconds/60)+':'+String(seconds%60).padStart(2,'0');
}

function invitation(projected=false) {
  const href=invite(state.code);
  const qrSize=320;
  const canvas=el('canvas',{width:qrSize,height:qrSize,'aria-label':'QR-Code zum Unterrichtsraum'});
  if (window.qrcode) {
    const qr=window.qrcode(0,'M');
    qr.addData(href); qr.make();
    const context=canvas.getContext('2d');
    const count=qr.getModuleCount();
    const size=Math.floor(qrSize/(count+8));
    const pad=Math.floor((qrSize-count*size)/2);
    context.fillStyle='#fff'; context.fillRect(0,0,qrSize,qrSize);
    context.fillStyle='#111b28';
    for (let y=0;y<count;y++) for (let x=0;x<count;x++) if (qr.isDark(y,x)) context.fillRect(pad+x*size,pad+y*size,size,size);
  } else canvas.hidden=true;
  return el('section',{className:'invitation card'},el('div',{},el('h2',{},'Mitspielen'),
    hint('QR-Code scannen oder den Raumcode eingeben. Danach einen Spitznamen wählen.'),
    el('strong',{className:'room-code'},state.code),el('p',{},state.count+' von '+state.settings.capacity+' Teilnehmern'),
    projected ? null : row(link('QR-Code groß anzeigen',invite(state.code,true),{target:'_blank',rel:'noopener',className:'button primary'}),
    link('Einladungslink',href,{className:'button'}),button('Link kopieren',async()=>{
      try { await navigator.clipboard.writeText(href); tell('Einladungslink kopiert.'); }
      catch { window.prompt('Einladungslink',href); }
    }))),canvas);
}

function scoreboard({names=false,boards=false}={}) {
  const activeTeams=state.teams.filter(team=>team.count);
  const highest=Math.max(0,...activeTeams.map(team=>team.points));
  const leading=activeTeams.filter(team=>team.points===highest);
  const showLeader=['playing','paused','finished'].includes(state.phase) && highest>0;
  const teams=state.teams.map(team=>{
    const leads=showLeader && team.count>0 && team.points===highest;
    return el('article',{className:'card team'+(leads?' team-leads':'')},
      el('h3',{},el('span',{className:'team-dot',style:'--team:'+colors[team.id]}),team.name),
      leads ? el('strong',{className:'team-lead-label'},leading.length>1?'Punktgleich an der Spitze':'Meiste Punkte') : null,
      el('p',{className:'team-score'},team.points,' Punkte'),
      hint(team.count+' Mitglieder'+(state.settings.mode==='fleet'?' · '+team.remaining+' Schiffe':'')),
      hint(team.right+' richtig · '+team.wrong+' falsch'),
      names && team.members?.length ? el('p',{},team.members.map(member=>member.name).join(', ')) : null,
      boards && state.settings.mode==='fleet' ? grid(team,false) : null);
  });
  return el('section',{className:'scoreboard',ariaLabel:'Teamwertung'},el('h2',{},'Teamwertung'),
    el('div',{className:'teams'},teams));
}

function gameHeading() {
  const app=meta.applications[state.settings.app];
  const winners=(state.winners||[]).map(id=>state.teams[id].name);
  return el('div',{className:'game-heading'},el('div',{},hint(app.name+' · '+meta.modes[state.settings.mode]),
    el('h1',{},state.phase==='finished' ? winners.length ? winners.join(' und ') + (winners.length>1?' teilen sich den Sieg':' gewinnt') : 'Runde beendet' : phases[state.phase])),
    ['playing','paused'].includes(state.phase)?clock():null);
}

function hostPage() {
  const phase=state.phase;
  const players=state.players || [];
  const teamCount=new Set(players.filter(player=>player.team!==null).map(player=>player.team)).size;
  const startHint=players.length<2 ? 'Warte auf mindestens zwei Schüler.' :
    players.some(player=>player.team===null) ? 'Teile zuerst allen Schülern ein Team zu.' :
    teamCount<2 ? 'Verteile die Schüler auf mindestens zwei Teams.' : '';
  const actions={
    lobby:[['Runde starten','start','primary'],[state.locked?'Teamauswahl freigeben':'Teamauswahl sperren','lock',''],['Teams ausgleichen','balance','']],
    playing:[['Pausieren','pause',''],['Runde beenden','finish',''],['Teams ausgleichen','balance','']],
    paused:[['Fortsetzen','resume','primary'],['Runde beenden','finish',''],['Teams ausgleichen','balance','']],
    finished:[['Nächste Runde vorbereiten','next','primary']]
  }[phase];
  const reset=button('Runde zurücksetzen',()=>{
    if (window.confirm('Die laufende Runde wirklich zurücksetzen?')) perform('reset');
  });
  const staff=row(actions.map(([label,action,className])=>button(label,()=>perform(action,action==='lock'?{value:!state.locked}:{}),{className,disabled:action==='start' && Boolean(startHint)})),
    phase==='lobby'?null:reset,link('Beamer- / Smartboard-Ansicht öffnen',invite(state.code,true),{target:'_blank',rel:'noopener',className:'button'}));
  const roster=state.players?.length ? state.players.map(player=>{
    const choices={...Object.fromEntries(state.teams.map(team=>[team.id,team.name]))};
    if (player.team===null) choices.none='Ohne Team';
    const team=select(choices,player.team??'none');
    team.disabled=phase==='finished';
    team.setAttribute('aria-label','Team von '+player.name);
    team.addEventListener('change',()=>{if (team.value!=='none') perform('move',{player:player.id,team:+team.value});});
    return el('div',{className:'roster-row'},
      el('div',{},el('strong',{},player.name),hint((player.online?'Verbunden':'Offline')+' · '+player.right+' richtig · '+player.wrong+' falsch')),
      row(team,button('Entfernen',()=>{if (window.confirm(player.name+' aus dem Raum entfernen?')) perform('remove',{player:player.id});})));
  }) : hint('Noch niemand beigetreten.');
  const renames=state.teams.map(team=>{
    const input=el('input',{value:team.name,maxLength:20,required:true,ariaLabel:'Name für '+team.name});
    return el('form',{onSubmit:event=>{event.preventDefault();perform('rename',{team:team.id,name:input.value});}},
      row(input,el('button',{type:'submit'},'Speichern')));
  });
  return el('div',{className:'stack'},gameHeading(),phase==='lobby'? invitation():null,staff,
    phase==='lobby' ? hint(startHint || 'Die Teams sind bereit. Öffne bei Bedarf die Beameransicht und starte die Runde.') : null,
    scoreboard(),section('Teilnehmer ('+state.count+')',roster),el('details',{className:'card'},el('summary',{},'Teams umbenennen'),renames),
    button('Zur Startseite',()=>closeView()));
}

function grid(team,interactive) {
  const ownShips=new Set(team.ships?.flat()||[]);
  const cells=Array.from({length:state.size**2},(_,index)=>{
    const shot=team.shots[index];
    const hit=state.event?.to===team.id&&state.event.cell===index;
    const mark=shot==='miss'?'·':shot==='sunk'?'×':shot==='hit'?'•':ownShips.has(index)?'■':'';
    const name=String.fromCharCode(65+Math.floor(index/state.size))+(index%state.size+1);
    const props={className:['cell',shot||'',hit?'impact':'',interactive&&aimed===index?'aimed':''].join(' '),
      'aria-label':name+(shot?' · '+{miss:'Wasser',hit:'Treffer',sunk:'versenkt'}[shot]:ownShips.has(index)?' · Schiff':'')};
    return interactive ? button(mark,()=>{aimed=index; render();},{...props,disabled:Boolean(shot),'aria-pressed':String(aimed===index)}) : el('div',props,mark);
  });
  const board=el('div',{className:'grid'},cells);
  board.style.setProperty('--size',state.size);
  return board;
}

function teamPicker() {
  return section('Dein Team',el('div',{className:'teams'},state.teams.map(team=>el('article',{className:'team card'},
    el('h3',{},el('span',{className:'team-dot',style:'--team:'+colors[team.id]}),team.name),
    hint(team.count+' Mitglieder'),team.members?.length?el('p',{},team.members.map(member=>member.name).join(', ')):null,
    button(state.me.team===team.id?'Dein Team':'Auswählen',()=>perform('team',{team:team.id}),
      {className:state.me.team===team.id?'primary':'',disabled:state.locked||state.settings.assignment!=='pick'||state.me.team===team.id})))));
}

function taskCard(me) {
  const feedback=me.feedback ? el('div',{className:'answer '+(me.feedback.correct?'good':'wrong'),role:'status'},
    el('strong',{},me.feedback.correct?'Richtig!':'Richtige Antwort: '+me.feedback.answer),el('p',{},me.feedback.explanation)) : null;
  if (!me.task) return section('Aufgaben',feedback,hint('Du hast alle Aufgaben für diese Runde bearbeitet.'));
  const disabled=answerBusy || Date.now()+offset < (me.nextAt||0);
  clearTimeout(questionDelay);
  if (disabled && !answerBusy) questionDelay=setTimeout(render,Math.max(20,me.nextAt-(Date.now()+offset)+20));
  return section('Deine Aufgabe '+(me.answered+1)+' von '+state.settings.questionLimit,feedback,
    el('p',{className:'prompt'},me.task.prompt),el('div',{className:'answers'},me.task.options.map(value=>
      button(value,async ()=>{
        if (answerBusy || actionBusy) return;
        answerBusy=true; render();
        await perform('answer',{task:me.task.id,answer:value});
        answerBusy=false; render();
      },{disabled}))));
}

function fleetPanel(me) {
  const own=state.teams[me.team];
  const opponents=state.teams.filter(team=>team.id!==me.team&&team.count&&team.remaining);
  if (!opponents.some(team=>team.id===targetTeam)) { targetTeam=opponents[0]?.id; aimed=null; }
  const enemy=state.teams[targetTeam];
  if (aimed!==null&&enemy?.shots[aimed]) aimed=null;
  const canFire=Boolean(me.credits&&own.remaining&&enemy);
  const title=own.remaining?'Angriff · '+me.credits+' Angriffspunkte':'Deine Flotte ist versenkt';
  const selector=opponents.length?select(Object.fromEntries(opponents.map(team=>[team.id,team.name])),targetTeam):null;
  selector?.addEventListener('change',()=>{targetTeam=+selector.value; aimed=null; render();});
  return section(title, hint(!own.remaining?'Du kannst weiter Lernaufgaben bearbeiten.':!me.credits?'Eine richtige Antwort lädt einen Angriffspunkt auf.':'Wähle ein freies Feld.'),
    el('div',{className:'fleet-layout'},el('div',{},el('h3',{},'Deine Flotte'),grid(own,false)),
      enemy ? el('div',{},field('Gegnerische Flotte',selector),grid(enemy,canFire),
        button(aimed===null?'Schießen':'Schießen · '+String.fromCharCode(65+Math.floor(aimed/state.size))+(aimed%state.size+1),
          ()=>perform('attack',{team:targetTeam,cell:aimed}),{className:'primary',disabled:!canFire||aimed===null})) : null));
}

function playerPage() {
  const me=state.me;
  if (!me) return hint('Deine Sitzung konnte nicht geladen werden.');
  return el('div',{className:'stack'},gameHeading(),
    hint(me.name+(me.team!==null?' · '+state.teams[me.team].name:'')),
    state.phase==='lobby' ? el('div',{},teamPicker(),hint(me.team===null?'Wähle ein Team oder warte auf die Lehrkraft.':'Du bist verbunden. Warte auf den Start.')) : null,
    state.phase==='playing' ? el('div',{className:'stack'},taskCard(me),state.settings.mode==='fleet'?fleetPanel(me):null) : null,
    state.phase==='paused'?section('Die Lehrkraft hat pausiert',hint('Die Runde geht weiter, sobald die Lehrkraft sie fortsetzt.')):null,
    state.phase==='lobby'?null:scoreboard(),
    button('Zur Startseite',()=>closeView()));
}

function boardPage() {
  const event=state.event;
  const action=event?{hit:'Treffer',miss:'Wasser',sunk:'Schiff versenkt'}[event.kind]:null;
  return el('div',{className:'stack display'},gameHeading(),state.phase==='lobby'?invitation(true):null,
    action ? el('p',{className:'event','data-event':event.id,role:'status'},state.teams[event.from].name+' → '+state.teams[event.to].name+' · '+action) : null,
    scoreboard({boards:state.phase!=='lobby'}));
}

async function soloStyle() {
  root.replaceChildren(section('StilFlotte · Einzelspieler',hint('Aufgaben werden geladen …')));
  try {
    const {questions}=await api('/practice?app=stil&topic=styles');
    for (const question of questions) {
      for (let i=question.options.length-1;i>0;i--) {
        const j=Math.floor(Math.random()*(i+1));
        [question.options[i],question.options[j]]=[question.options[j],question.options[i]];
      }
    }
    let index=0,score=0,selected=false;
    const draw=()=>{
      const question=questions[index];
      root.replaceChildren(question?section('StilFlotte · Einzelspieler',
        hint('Aufgabe '+(index+1)+' von '+questions.length+' · '+score+' richtig'),
        el('p',{className:'prompt'},question.prompt),el('div',{className:'answers'},question.options.map(option=>button(option,()=>{
          if (selected) return;
          selected=true;
          if (option===question.answer) score++;
          root.append(section(option===question.answer?'Richtig!':'Richtige Antwort: '+question.answer,hint(question.explanation),
            button('Weiter',()=>{index++;selected=false;draw();},{className:'primary'})));
        }))),link('Zur Übersicht','?app=stil')):section('Ergebnis',el('p',{},score+' von '+questions.length+' richtig.'),link('Zur Übersicht','?app=stil')));
    };
    draw();
  } catch(error) { root.replaceChildren(section('Keine Verbindung',hint(error.message),link('Zur Übersicht','?app=stil'))); }
}

function render() {
  if (!meta) return;
  if (active && !state) { root.replaceChildren(section('Raum '+active.code,hint('Verbindung wird aufgebaut …'),button('Zur Übersicht',()=>closeView()))); return; }
  const views={home,create:createForm,join:joinForm,host:hostPage,player:playerPage,board:boardPage};
  root.replaceChildren(views[page]());
  updateClock();
}

async function start() {
  try {
    meta=await api('/meta');
    appId=Object.hasOwn(meta.applications,query.get('app'))?query.get('app'):'woerter';
    connection.textContent='Online';
    if (validCode(requestedRoom)) {
      if (query.get('view')==='board') remember({code:requestedRoom},'board');
      else {
        const session=read('room-'+(query.get('view')==='host'?'host':'player')+'-'+requestedRoom);
        if (session?.token&&session.role===query.get('view')) remember(session,session.role);
        else view('join');
      }
    } else if (query.get('solo')==='1'&&appId==='stil') await soloStyle();
    else if (query.get('view')==='create') view('create');
    else if (query.get('view')==='join') view('join');
    else view('home');
  } catch(error) {
    connection.textContent='Offline';
    root.replaceChildren(section('Backend nicht erreichbar',hint(error.message),button('Erneut versuchen',start)));
  }
}
setInterval(updateClock,250);
start();
