import {once} from 'node:events';
import test from 'node:test';
import assert from 'node:assert/strict';
import {createServer} from '../server/http.js';
import {Rooms, TTL} from '../server/rooms.js';

test('35 echte HTTP-Clients: Lobby, bis zu 35 Streams, private Aufgaben, Angriffe und Wiederbeitritt', {timeout:20000}, async () => {
  let now=Date.now();
  const rooms=new Rooms(()=>now);
  const server=createServer({rooms,hostKey:'nur-test'});
  server.listen(0,'127.0.0.1');
  await once(server,'listening');
  const base='http://127.0.0.1:'+server.address().port;
  const aborters=[];
  const request=async (path,body,key)=>{
    const result=await fetch(base+path,{method:body?'POST':'GET',headers:{
      ...(body?{'Content-Type':'application/json'}:{}),...(key?{Authorization:'Bearer '+key}:{})},body:body?JSON.stringify(body):undefined});
    return {status:result.status,data:await result.json()};
  };
  const initial={app:'woerter',topic:'vocabulary',mode:'fleet',assignment:'pick',winRule:'last',level:2,
    questionLimit:5,duration:5,capacity:35,teamCount:3};
  try {
    assert.equal((await request('/api/rooms',initial)).status,403);
    const created=await request('/api/rooms',{...initial,setupKey:'nur-test'});
    assert.equal(created.status,201);
    const {code,token:host}=created.data;
    const url='/api/rooms/'+code;
    const participants=await Promise.all(Array.from({length:35},(_,i)=>
      request(url+'/join',{name:'Gast '+i,device:'10000000-1000-4000-8000-'+String(i).padStart(12,'0')})));
    assert.ok(participants.every(({status})=>status===201));
    const keys=participants.map(({data})=>data.token);
    assert.equal((await request(url+'/join',{name:'Zu viel',device:'10000000-1000-4000-8000-000000000100'})).status,409);
    assert.equal((await request(url+'/actions',{action:'start'},keys[0])).status,400);
    await Promise.all(keys.map((key,i)=>request(url+'/actions',{action:'team',team:i%3},key)));
    const streams=await Promise.all(keys.map(async key=>{
      const abort=new AbortController(); aborters.push(abort);
      const response=await fetch(base+url+'/stream',{headers:{Authorization:'Bearer '+key},signal:abort.signal});
      assert.equal(response.status,200);
      const reader=response.body.pipeThrough(new TextDecoderStream()).getReader();
      let buffer='';
      return {abort,async until(predicate){
        for (;;) {
          const index=buffer.indexOf('\n\n');
          if (index >= 0) {
            const frame=buffer.slice(0,index); buffer=buffer.slice(index+2);
            if (frame.startsWith('data: ')) { const value=JSON.parse(frame.slice(6)); if (predicate(value)) return value; }
          } else {
            const result=await reader.read();
            assert.ok(!result.done);
            buffer+=result.value;
          }
        }
      }};
    }));
    assert.equal(rooms.get(code).listeners.size,35);
    const other=await request('/api/rooms',{...initial,app:'mathe',topic:'fractions',setupKey:'nur-test'});
    assert.equal(other.status,201);
    assert.equal((await request('/api/rooms/'+other.data.code+'/state',null,host)).status,403);
    assert.equal((await request(url+'/actions',{action:'start'},host)).status,200);
    const states=await Promise.all(streams.map(stream=>stream.until(state=>state.phase==='playing')));
    assert.ok(states.every(state=>state.count===35&&state.me.task&&!('answer' in state.me.task)));
    assert.equal(new Set(states.map(state=>state.me.task.id)).size,35);
    const publicView=(await request(url+'/state')).data;
    assert.ok(!('players' in publicView)&&!('me' in publicView));
    assert.ok(publicView.teams.every(team=>!('members' in team)&&!('ships' in team)));
    const room=rooms.get(code);
    const first=room.players.get(keys[0]);
    const task=first.task;
    const answers=await Promise.all([1,2].map(()=>request(url+'/actions',{action:'answer',task:task.id,answer:task.answer},keys[0])));
    assert.deepEqual(answers.map(result=>result.status).sort(),[200,409]);
    const target=room.teams[1].ships[0][0];
    const shot=await request(url+'/actions',{action:'attack',team:1,cell:target},keys[0]);
    assert.equal(shot.status,200);
    assert.equal((await streams[11].until(state=>state.event?.kind==='hit')).teams[1].shots[target],'hit');
    assert.equal((await request(url+'/actions',{action:'attack',team:1,cell:target},keys[0])).status,400);
    assert.equal((await request(url+'/actions',{action:'pause'},host)).data.phase,'paused');
    assert.equal((await request(url+'/actions',{action:'resume'},host)).data.phase,'playing');
    streams[0].abort.abort();
    const reconnect=await request(url+'/state',null,keys[0]);
    assert.equal(reconnect.data.me.id,states[0].me.id);
    assert.equal(reconnect.data.me.answered,1);
    assert.equal((await request(url+'/actions',{action:'finish'},host)).data.phase,'finished');
    assert.equal((await request(url+'/actions',{action:'next'},host)).data.phase,'lobby');
    now+=TTL+1;
    rooms.sweep();
    assert.equal((await request(url+'/state')).status,404);
  } finally {
    for (const abort of aborters) abort.abort();
    server.closeAllConnections();
    await new Promise(resolve=>server.close(resolve));
  }
});
