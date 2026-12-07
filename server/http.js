import http from 'node:http';
import {readFile} from 'node:fs/promises';
import {fileURLToPath,pathToFileURL} from 'node:url';
import {extname,resolve,sep} from 'node:path';
import {Rooms,modes} from './rooms.js';
import {applications,questions} from './content.js';

const publicDir=fileURLToPath(new URL('../public/',import.meta.url));
const mime={'.html':'text/html; charset=utf-8','.css':'text/css; charset=utf-8','.js':'text/javascript; charset=utf-8','.json':'application/json; charset=utf-8','.svg':'image/svg+xml','.png':'image/png','.webmanifest':'application/manifest+json'};
const json=(response,status,value) => {
  response.writeHead(status,{'Content-Type':'application/json; charset=utf-8','Cache-Control':'no-store'});
  response.end(JSON.stringify(value));
};
const access=request => request.headers.authorization?.match(/^Bearer ([A-Za-z0-9_-]+)$/)?.[1];
function failure(message,status) { throw Object.assign(new Error(message),{status}); }
async function body(request) {
  let chunks='';
  for await (const chunk of request) {
    chunks+=chunk;
    if (chunks.length>8192) failure('Die Anfrage ist zu groß.',413);
  }
  try {
    const value=JSON.parse(chunks);
    if (!value || Array.isArray(value) || typeof value !== 'object') throw Error();
    return value;
  } catch { failure('Die Anfrage konnte nicht gelesen werden.',400); }
}

export function createServer({rooms=new Rooms(),allowedOrigins=process.env.ALLOWED_ORIGINS?.split(',').map(value=>value.trim()) || [],hostKey=process.env.HOST_SETUP_KEY}={}) {
  const limits=new Map();
  const server=http.createServer(async (request,response) => {
    response.setHeader('X-Content-Type-Options','nosniff');
    response.setHeader('Referrer-Policy','no-referrer');
    const origin=request.headers.origin;
    const url=new URL(request.url,'http://localhost');
    if (origin && allowedOrigins.includes(origin)) {
      response.setHeader('Access-Control-Allow-Origin',origin);
      response.setHeader('Vary','Origin');
    }
    try {
      if (request.method === 'OPTIONS') {
        response.writeHead(origin && allowedOrigins.includes(origin) ? 204 : 403,{
          'Access-Control-Allow-Methods':'GET,POST,OPTIONS',
          'Access-Control-Allow-Headers':'Content-Type,Authorization'
        });
        response.end(); return;
      }
      if (url.pathname === '/api/meta' && request.method === 'GET') return json(response,200,{applications,modes});
      if (url.pathname === '/api/practice' && request.method === 'GET') {
        return json(response,200,{questions:questions({topic:'styles',level:2}).map(question=>({
          ...question,options:[...question.options.slice(1),question.options[0]]
        }))});
      }
      if (url.pathname === '/api/rooms' && request.method === 'POST') {
        const input=await body(request);
        if (hostKey && input.setupKey !== hostKey) failure('Der Lehrkraft-Schlüssel stimmt nicht.',403);
        if (!hostKey) {
          const key=request.socket.remoteAddress;
          const previous=limits.get(key);
          if (previous?.count >= 8) failure('Zu viele Räume erstellt. Warte bitte eine Minute.',429);
          limits.set(key,{count:(previous?.count||0)+1,time:Date.now()});
        }
        return json(response,201,rooms.create(input));
      }
      const route=url.pathname.match(/^\/api\/rooms\/([A-HJ-NP-Z2-9]{6})\/(join|state|stream|actions)$/);
      if (route) {
        const room=rooms.get(route[1]);
        const key=access(request);
        if (route[2] === 'join' && request.method === 'POST') return json(response,201,rooms.join(room,await body(request)));
        if (route[2] === 'actions' && request.method === 'POST') {
          const input=await body(request);
          const liveRoom=rooms.get(route[1]);
          const scope=rooms.auth(liveRoom,key);
          if (scope.host) rooms.hostAction(liveRoom,input);
          else rooms.playerAction(liveRoom,scope.player,input);
          return json(response,200,rooms.snapshot(liveRoom,scope));
        }
        if (['state','stream'].includes(route[2]) && request.method === 'GET') {
          const scope=key ? rooms.auth(room,key) : {};
          if (scope.player) scope.player.online=rooms.now();
          if (route[2] === 'state') return json(response,200,rooms.snapshot(room,scope));
          if (room.listeners.size >= 180) failure('Dieser Raum hat zu viele offene Verbindungen.',429);
          response.writeHead(200,{'Content-Type':'text/event-stream; charset=utf-8','Cache-Control':'no-cache, no-transform',
            'X-Accel-Buffering':'no','Connection':'keep-alive'});
          const send=() => {
            if (response.destroyed) return;
            if (rooms.rooms.get(room.code)!==room || (scope.player && !room.players.has(key))) {
              response.end('event: closed\ndata: {}\n\n');
              return;
            }
            if (response.writableLength > 262144) { response.destroy(); return; }
            response.write('data: '+JSON.stringify(rooms.snapshot(room,scope))+'\n\n');
          };
          room.listeners.add(send);
          if (scope.player) scope.player.connections++;
          const heartbeat=setInterval(() => {
            if (scope.player) scope.player.online=rooms.now();
            send();
          },12000);
          response.on('close',() => {
            clearInterval(heartbeat);
            room.listeners.delete(send);
            if (scope.player) {
              scope.player.connections--;
              if (!scope.player.connections) { scope.player.online=0; rooms.publish(room); }
            }
          });
          send();
          if (scope.player) rooms.publish(room);
          return;
        }
      }
      if (url.pathname.startsWith('/api/')) failure('Diese Adresse gibt es nicht.',404);
      if (request.method !== 'GET' && request.method !== 'HEAD') failure('Methode nicht verfügbar.',405);
      const filename=resolve(publicDir,'.'+decodeURIComponent(url.pathname.endsWith('/') ? url.pathname+'index.html' : url.pathname));
      if (!filename.startsWith(publicDir.endsWith(sep)?publicDir:publicDir+sep) || !mime[extname(filename)]) failure('Datei nicht gefunden.',404);
      const data=await readFile(filename).catch(() => failure('Datei nicht gefunden.',404));
      response.writeHead(200,{'Content-Type':mime[extname(filename)],'Cache-Control':'no-cache'});
      response.end(request.method === 'HEAD' ? undefined : data);
    } catch (error) {
      if (response.headersSent) { response.end(); return; }
      if (!error.status) console.error(error);
      json(response,error.status||500,{error:error.status ? error.message : 'Der Server meldet einen Fehler.'});
    }
  });
  const timer=setInterval(() => {
    rooms.sweep();
    for (const [key,limit] of limits) if (Date.now()-limit.time>60000) limits.delete(key);
  },1000);
  timer.unref();
  server.on('close',() => clearInterval(timer));
  return server;
}

if (process.argv[1] && import.meta.url === pathToFileURL(resolve(process.argv[1])).href) {
  const port=Number(process.env.PORT||8787);
  const host=process.env.HOST||'0.0.0.0';
  createServer().listen(port,host,() => console.log('FlottenDeck V1 läuft auf http://localhost:'+port));
}
