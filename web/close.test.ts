import {test, expect, vi} from 'vitest';
import {EventEmitter} from 'node:events';
import {safeGet} from './net';
vi.mock('node:https', async importOriginal => ({...await importOriginal<typeof import('node:https')>(), request: (_url:URL, _options:unknown, cb:(res:EventEmitter)=>void)=>Object.assign(new EventEmitter(), {end(){const res=Object.assign(new EventEmitter(),{statusCode:200,headers:{}}); cb(res); res.emit('data',Buffer.from('abc')); res.emit('end'); res.emit('close');}})}));
test('normal close after end must not race async decode',async()=>{expect(await safeGet('https://tile.openstreetmap.org/12/2548/1269.png',{timeoutMs:1000,maxBytes:100,accept:'image/png'})).toMatchObject({ok:true,body:Buffer.from('abc')})});
