import {randomBytes, randomInt, randomUUID} from 'node:crypto';
import {applications, questions} from './content.js';

export const modes = {fleet:'Schiffeversenken',quiz:'Team-Quiz',duel:'Wissensduell',race:'Zeitrennen',points:'Punktewettkampf'};
const colors = ['Blau','Rot','Grün','Gelb','Violett','Türkis'];
export const SIZE = 6;
export const TTL = 6 * 60 * 60 * 1000;
const token = () => randomBytes(24).toString('base64url');

function fail(message, status = 400) {
  throw Object.assign(new Error(message), {status});
}

function text(value, limit = 24) {
  const cleaned = typeof value === 'string' ? value.trim().replace(/\s+/g,' ') : '';
  if (!cleaned || cleaned.length > limit || /[\p{Cc}\p{Cf}]/u.test(cleaned)) fail('Bitte gib einen gültigen Namen ein.');
  return cleaned;
}

function integer(value, low, high, label) {
  if (!Number.isInteger(value) || value < low || value > high) fail(label + ' muss zwischen ' + low + ' und ' + high + ' liegen.');
  return value;
}

function shuffle(items) {
  const copy = [...items];
  for (let i=copy.length-1;i>0;i--) {
    const index = randomInt(i+1);
    [copy[i],copy[index]] = [copy[index],copy[i]];
  }
  return copy;
}

function fleet() {
  const used = new Set();
  return [3,2,2].map(length => {
    const choices = [];
    for (let start=0;start<SIZE*SIZE;start++) {
      for (const step of [1,SIZE]) {
        if ((step === 1 ? start%SIZE : Math.floor(start/SIZE)) + length > SIZE) continue;
        const cells = Array.from({length},(_,i) => start+i*step);
        if (cells.every(cell => !used.has(cell))) choices.push(cells);
      }
    }
    const cells = choices[randomInt(choices.length)];
    cells.forEach(cell => used.add(cell));
    return cells;
  });
}

function newTeam(name) {
  return {name,ships:fleet(),shots:{},points:0,right:0,wrong:0,fastest:0};
}

function remaining(team) {
  return team.ships.filter(ship => ship.some(cell => !team.shots[cell])).length;
}

function chooseWinners(room) {
  const teams = room.teams.map((team,index) => ({team,index})).filter(({index}) => [...room.players.values()].some(player => player.team === index));
  if (!teams.length) return [];
  const score = team => room.settings.mode === 'fleet' && room.settings.winRule === 'last'
    ? remaining(team)*10000 + team.points : team.points;
  const high = Math.max(...teams.map(({team}) => score(team)));
  return teams.filter(({team}) => score(team) === high).map(({index}) => index);
}

export class Rooms {
  constructor(now = Date.now) { this.now=now; this.rooms=new Map(); }
  create(input) {
    const {app,topic,mode,assignment,winRule} = input;
    if (!Object.hasOwn(applications,app) || !Object.hasOwn(applications[app].topics,topic)) fail('Wähle ein verfügbares Lerngebiet.');
    if (!Object.hasOwn(modes,mode) || !['pick','auto','manual'].includes(assignment) || !['last','score'].includes(winRule)) fail('Die Einstellungen sind ungültig.');
    if (this.rooms.size >= 100) fail('Der Server hat momentan zu viele Räume.',503);
    const settings = {app,topic,mode,assignment,winRule,
      level:integer(input.level,1,3,'Schwierigkeit'), questionLimit:integer(input.questionLimit,1,50,'Aufgaben pro Person'),
      duration:integer(input.duration,1,45,'Rundenzeit'), capacity:integer(input.capacity,2,60,'Teilnehmerzahl'),
      teamCount:integer(input.teamCount,2,6,'Teamzahl')};
    const code = this.code();
    const host = token();
    const room = {code,host,settings,teams:colors.slice(0,settings.teamCount).map(newTeam),players:new Map(),blocked:new Set(),
      phase:'lobby',locked:false,revision:0,round:0,expires:this.now()+TTL,listeners:new Set(),bank:questions(settings)};
    this.rooms.set(code,room);
    return {code,token:host};
  }
  code() {
    const alphabet = 'ABCDEFGHJKLMNPQRSTUVWXYZ23456789';
    for (;;) {
      const code=Array.from({length:6},() => alphabet[randomInt(alphabet.length)]).join('');
      if (!this.rooms.has(code)) return code;
    }
  }
  get(code) {
    const room = this.rooms.get(code);
    if (!room || room.expires <= this.now()) fail('Dieser Raum wurde nicht gefunden oder ist abgelaufen.',404);
    this.tick(room);
    return room;
  }
  auth(room, key, host = false) {
    if (key && key === room.host) return {host:true};
    const player = room.players.get(key);
    if (host || !player) fail('Diese Sitzung ist nicht berechtigt.',403);
    return {player};
  }
  join(room,input) {
    if (room.phase !== 'lobby') fail('Die Runde läuft bereits. Warte auf die nächste Lobby.',409);
    if (room.players.size >= room.settings.capacity) fail('Der Raum ist voll.',409);
    if (typeof input.device !== 'string' || !/^[a-f0-9-]{36}$/i.test(input.device)) fail('Bitte lade die Seite neu.');
    if (room.blocked.has(input.device)) fail('Die Lehrkraft hat dieses Gerät aus dem Raum entfernt.',403);
    const previous = [...room.players.entries()].find(([,player]) => player.device === input.device);
    if (previous) fail('Dieses Gerät ist bereits im Raum. Nutze die bestehende Sitzung.',409);
    const name = text(input.name);
    if ([...room.players.values()].some(player => player.name.toLowerCase() === name.toLowerCase())) fail('Dieser Name ist bereits vergeben.');
    const team = room.settings.assignment === 'auto' ? this.smallest(room) : null;
    const player = {id:randomUUID(),device:input.device,name,team,online:this.now(),right:0,wrong:0,points:0,credits:0,answered:0,connections:0};
    const key = token();
    room.players.set(key,player);
    this.publish(room);
    return {code:room.code,token:key};
  }
  smallest(room) {
    const counts = room.teams.map(() => 0);
    for (const player of room.players.values()) if (player.team !== null) counts[player.team]++;
    return counts.indexOf(Math.min(...counts));
  }
  publish(room) {
    room.revision++;
    for (const listener of room.listeners) listener();
  }
  tick(room) {
    if (room.phase === 'playing' && this.now() >= room.end) this.finish(room);
  }
  finish(room) {
    room.winners = chooseWinners(room);
    room.phase='finished';
    room.left=0;
    this.publish(room);
  }
  resetPlayers(room) {
    for (const player of room.players.values()) {
      Object.assign(player,{right:0,wrong:0,points:0,credits:0,answered:0,task:null,used:new Set(),feedback:null,nextAt:0,lastAttack:0});
    }
  }
  assign(room, player) {
    if (player.answered >= room.settings.questionLimit) { player.task=null; return; }
    let choices = room.bank.map((_,index) => index).filter(index => !player.used.has(index));
    if (!choices.length) { player.used.clear(); choices=room.bank.map((_,index) => index); }
    const index=choices[randomInt(choices.length)];
    player.used.add(index);
    const question=room.bank[index];
    player.task={...question,id:randomUUID(),options:shuffle(question.options)};
  }
  hostAction(room, input) {
    const {action} = input;
    if (action === 'rename') room.teams[integer(input.team,0,room.teams.length-1,'Team')].name=text(input.name,20);
    else if (action === 'lock') room.locked = Boolean(input.value);
    else if (action === 'remove' || action === 'move') {
      const entry = [...room.players.entries()].find(([,player]) => player.id === input.player);
      if (!entry) fail('Diese Person ist nicht mehr im Raum.',404);
      const [key,player] = entry;
      if (action === 'remove') { room.players.delete(key); room.blocked.add(player.device); }
      else {
        if (room.phase === 'finished') fail('Bereite zuerst die nächste Runde vor.');
        const team=integer(input.team,0,room.teams.length-1,'Team');
        if (player.team !== team) player.credits=0;
        player.team=team;
      }
    } else if (action === 'balance') {
      if (room.phase === 'finished') fail('Bereite zuerst die nächste Runde vor.');
      shuffle(room.players.values()).forEach((player,index) => {
        const team=index%room.teams.length;
        if (player.team !== team) player.credits=0;
        player.team=team;
      });
    } else if (action === 'start') {
      if (room.phase !== 'lobby') fail('Die Runde kann jetzt nicht starten.');
      if (room.players.size < 2) fail('Mindestens zwei Schüler müssen verbunden sein.');
      if ([...room.players.values()].some(player => player.team === null)) fail('Alle Schüler brauchen vor dem Start ein Team.');
      if (new Set([...room.players.values()].map(player => player.team)).size < 2) fail('Mindestens zwei Teams brauchen Mitglieder.');
      room.teams=room.teams.map(team => newTeam(team.name));
      this.resetPlayers(room);
      room.round++;
      room.end=this.now()+room.settings.duration*60000;
      room.event=null;
      room.winners=[];
      room.duels=new Set();
      room.phase='playing';
      for (const player of room.players.values()) this.assign(room,player);
    } else if (action === 'pause' && room.phase === 'playing') {
      room.left=Math.max(0,room.end-this.now());
      room.phase='paused';
    } else if (action === 'resume' && room.phase === 'paused') {
      room.end=this.now()+room.left;
      room.phase='playing';
    } else if (action === 'finish' && ['playing','paused'].includes(room.phase)) {
      this.finish(room);
      return;
    } else if ((action === 'next' && room.phase === 'finished') || action === 'reset') {
      room.phase='lobby';
      room.event=null;
      room.winners=[];
      room.teams=room.teams.map(team => newTeam(team.name));
      this.resetPlayers(room);
    } else fail('Diese Aktion ist jetzt nicht verfügbar.');
    this.publish(room);
  }
  playerAction(room,player,input) {
    if (input.action === 'team') {
      if (room.phase !== 'lobby' || room.locked || room.settings.assignment !== 'pick') fail('Die Teamauswahl ist gesperrt.');
      player.team=integer(input.team,0,room.teams.length-1,'Team');
      this.publish(room);
      return;
    }
    if (room.phase !== 'playing' || player.team === null) fail('Die Runde ist gerade nicht aktiv.');
    const team = room.teams[player.team];
    const now = this.now();
    if (input.action === 'answer') {
      const task=player.task;
      if (!task || task.id !== input.task) fail('Diese Aufgabe wurde bereits beantwortet.',409);
      if (now < player.nextAt) fail('Warte kurz, bevor du die nächste Aufgabe beantwortest.',429);
      if (typeof input.answer !== 'string' || !task.options.includes(input.answer)) fail('Wähle eine der Antworten aus.');
      const correct = task.answer === input.answer;
      player.answered++;
      player.nextAt=now+750;
      player[correct?'right':'wrong']++;
      team[correct?'right':'wrong']++;
      player.feedback={correct,answer:task.answer,explanation:task.explanation};
      if (correct) {
        const {mode,questionLimit} = room.settings;
        const award = mode === 'points' ? 1 + Math.min(3,player.right-1) : 1;
        if (mode === 'duel') {
          if (!room.duels.has(player.answered)) {
            room.duels.add(player.answered);
            team.points++;
            player.points++;
          }
        } else if (mode === 'race') {
          if (player.right === Math.ceil(questionLimit/2)) { const bonus = !team.fastest ? 3 : 1; team.fastest++; team.points+=bonus; player.points+=bonus; }
          team.points++; player.points++;
        } else { team.points+=award; player.points+=award; }
        if (mode === 'fleet' && remaining(team)) player.credits=Math.min(2,player.credits+1);
      }
      this.assign(room,player);
      if (room.settings.mode !== 'fleet' && [...room.players.values()].every(member => member.answered >= room.settings.questionLimit)) {
        this.finish(room); return;
      }
    } else if (input.action === 'attack') {
      if (room.settings.mode !== 'fleet' || !player.credits || !remaining(team)) fail('Du brauchst einen Angriffspunkt und eine verbleibende Flotte.');
      if (now-player.lastAttack < 750) fail('Warte kurz vor dem nächsten Schuss.',429);
      const target=integer(input.team,0,room.teams.length-1,'Zielteam');
      const cell=integer(input.cell,0,SIZE*SIZE-1,'Zielfeld');
      const opponent=room.teams[target];
      if (target === player.team || !remaining(opponent) || ![...room.players.values()].some(p => p.team === target)) fail('Wähle eine aktive gegnerische Flotte.');
      if (opponent.shots[cell]) fail('Dieses Feld wurde bereits angegriffen.',409);
      player.credits--;
      player.lastAttack=now;
      const ship=opponent.ships.find(item => item.includes(cell));
      opponent.shots[cell]=ship?'hit':'miss';
      const sunk=ship && ship.every(position => opponent.shots[position]);
      if (sunk) ship.forEach(position => { opponent.shots[position]='sunk'; });
      if (ship) team.points+=sunk?3:1;
      room.event={id:randomUUID(),from:player.team,to:target,cell,kind:sunk?'sunk':ship?'hit':'miss'};
      const alive=room.teams.filter((candidate,index) => remaining(candidate) && [...room.players.values()].some(p => p.team === index));
      if (alive.length <= 1 && room.settings.winRule === 'last') { this.finish(room); return; }
    } else fail('Diese Aktion ist unbekannt.');
    this.publish(room);
  }
  snapshot(room,scope={}) {
    const now=this.now();
    const teams=room.teams.map((team,index) => {
      const members=[...room.players.values()].filter(player => player.team === index);
      return {id:index,name:team.name,count:members.length,remaining:remaining(team),points:team.points,right:team.right,wrong:team.wrong,shots:team.shots,
        ...(scope.player?.team===index ? {ships:team.ships} : {}),
        ...(scope.host || scope.player ? {members:members.map(player => ({id:player.id,name:player.name}))} : {})};
    });
    const output={code:room.code,settings:room.settings,phase:room.phase,round:room.round,revision:room.revision,locked:room.locked,size:SIZE,
      now,end:room.end,left:room.left,expires:room.expires,teams,count:room.players.size,event:room.event,winners:room.winners};
    if (scope.host) output.players=[...room.players.values()].map(player => ({id:player.id,name:player.name,team:player.team,online:now-player.online<20000,right:player.right,wrong:player.wrong,answered:player.answered}));
    if (scope.player) {
      const {id,name,team,right,wrong,points,credits,answered,feedback,task,nextAt}=scope.player;
      output.me={id,name,team,right,wrong,points,credits,answered,feedback,nextAt,
        task:room.phase === 'playing' && task ? {id:task.id,prompt:task.prompt,options:task.options} : null};
    }
    return output;
  }
  sweep() {
    for (const [code,room] of this.rooms) {
      if (this.now() >= room.expires) {
        this.rooms.delete(code);
        this.publish(room);
      } else this.tick(room);
    }
  }
}
