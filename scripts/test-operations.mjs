import {createQaCustomer} from './qa-customer.mjs'
import assert from 'node:assert/strict'
const base='http://127.0.0.1:5173', tag=crypto.randomUUID().slice(0,6)
async function api(path,cookie='',body,method=body?'POST':'GET'){
 const r=await fetch(base+'/api/'+path,{method,headers:{cookie,connection:'close','Content-Type':'application/json'},body:JSON.stringify(body)})
 return {status:r.status,body:await r.json(),cookie:r.headers.get('set-cookie')?.split(';')[0]}
}
const login=async role=>(await api('auth/login','',{email:role+'@cineverse.vn',password:'Demo@123'})).cookie
const admin=await login('admin')
const cust=await createQaCustomer(base,{name:'Review '+tag,email:tag+'@cineverse.test',password:'DemoTest@123',birthDate:'2000-02-03'})
const user=cust.cookie
const create=async (type,obj)=>{const r=await api('admin/'+type,admin,obj);assert.equal(r.status,201,JSON.stringify(r.body));return r.body[type.slice(0,-1)]}
const cashier=await create('users',{name:'Cashier '+tag,email:'cashier'+tag+'@cineverse.test',role:'staff',password:'DemoTest@123'})
const staff=(await api('auth/login','',{email:cashier.email,password:'DemoTest@123'})).cookie
const catalog=async()=>(await api('bootstrap')).body
const {id,rating,reviewCount,...model}=(await catalog()).movies.find(m=>m.status==='now')
const movie=await create('movies',{...model,title:'Film '+tag,duration:90})
const room=await create('rooms',{name:'Room '+tag,rows:5,cols:10,type:'Standard'})
const slot=mins=>({movieId:movie.id,roomId:room.id,startTime:new Date(Date.now()+mins*60000).toISOString(),format:'2D',price:100000})
const early=await create('showtimes',slot(45)), normal=await create('showtimes',slot(240)), next=await create('showtimes',slot(480))
async function buy(show,seat,who=user,extra={},before=null){
 const holdToken=crypto.randomUUID(), seats=[seat]
 const h=await api('showtimes/'+show.id+'/seats',who,{holdToken,seats},'PUT')
 assert.equal(h.status,200,JSON.stringify(h.body))
 if(before)await before()
 const order=await api('bookings',who,{holdToken,seats,showtimeId:show.id,paymentMethod:who===staff?'cash':'momo',...extra})
 assert.equal(order.status,201,JSON.stringify(order.body))
 return order.body.booking
}
const check=async(task,code)=>{const r=await task;assert.equal(r.status,code,JSON.stringify(r.body));return r.body}
const ops=(payload,who=staff)=>api('staff/operations',who,payload)
const block={action:'block',roomId:room.id,seat:'A1',reason:'Hỏng ghế'}
await check(ops(block),403)
await check(ops(block,admin),200)
await check(api('showtimes/'+early.id+'/seats',staff,{seats:['A1'],holdToken:crypto.randomUUID()},'PUT'),409)
const locked=(await check(ops(),200)).blocks.find(b=>b.room_id===room.id)
await check(ops({action:'unblock',id:locked.id},admin),200)
const vn=m=>new Date(Date.now()+(420+m)*60000).toISOString().slice(0,16)
const plan=crypto.randomUUID()
await check(api('work',admin,{action:'plan',key:plan,target:cashier.id,start:vn(-5),finish:vn(120),duty:'sales'}),200)
await check(api('work',staff,{action:'drawer',key:crypto.randomUUID(),target:plan,kind:'opening',amount:0,reason:'Start QA'}),200)
const guest=await buy(early,'A1',staff)
assert.equal(guest.walkIn,true)
await check(ops(block,admin),409)
await check(api('bookings/'+guest.id,staff,{action:'cancel'},'PATCH'),403)
await check(api('bookings/'+guest.id,admin,{action:'cancel'},'PATCH'),200)
const record={id:guest.id,action:'receipt',reason:'Reissued ticket 01'}
await check(ops(record),200)
await check(ops(record),409)
const combo=await create('combos',{name:'Corn '+tag,description:'Fresh popcorn',price:30000,image:'/corn.jpg'})
const named=await buy(normal,'A1',staff,{buyerEmail:cust.body.user.email,combos:[{id:combo.id,qty:1}],expectedTotal:130000})
assert.equal(named.userId,cust.body.user.id)
assert.equal(named.combos[0].name,combo.name)
await check(api('admin/combos/'+combo.id,admin,undefined,'DELETE'),409)
await check(api('admin/users/'+named.userId,admin,undefined,'DELETE'),409)
const deliver={action:'deliver',id:named.id}
assert.deepEqual((await Promise.all([ops(deliver),ops(deliver)])).map(r=>r.status).sort(),[200,409])
const cash=(await check(ops(),200)).cash
assert.equal(cash.expected,230000)
const close={...cash,counted:cash.expected,action:'close'}
await check(ops(close),200)
await check(ops(close),409)
const holdToken=crypto.randomUUID()
await check(api('showtimes/'+normal.id+'/seats',user,{holdToken,seats:['B1']},'PUT'),200)
await check(api('admin/combos/'+combo.id,admin,{price:70000},'PATCH'),200)
await check(api('bookings',user,{holdToken,showtimeId:normal.id,seats:['B1'],combos:[{id:combo.id,qty:1}],expectedTotal:130000,paymentMethod:'bank'}),409)
const at=slot(780)
assert.deepEqual((await Promise.all([api('admin/showtimes',admin,at),api('admin/showtimes',admin,at)])).map(r=>r.status).sort(),[201,409])
await check(api('admin/movies/'+movie.id,admin,{ageRating:'C'},'PATCH'),409)
await check(api('admin/movies/'+movie.id,admin,{releaseDate:'2027-02-31'},'PATCH'),400)
await buy(next,'C1')
await buy(next,'C2')
const cancel=()=>api('admin/incidents/cancel',admin,{showtimeId:next.id,confirm:'HUY_SUAT_CHIEU'})
assert.equal((await check(cancel(),200)).remaining,1)
assert.equal((await check(cancel(),200)).remaining,0)
await create('showtimes',slot(480))
console.log('PASS cinema operations, pricing, scheduling and incident recovery')
// Run only against the local D1 used by this checkout. Remove this run's fixtures.
const {execFileSync}=await import('node:child_process')
const sql=`
DELETE FROM attendance WHERE worker='${cashier.id}'; DELETE FROM roster WHERE worker='${cashier.id}'; DELETE FROM till WHERE worker='${cashier.id}';
DELETE FROM cash_closures WHERE seller_id='${cashier.id}';
DELETE FROM metadata WHERE key IN (SELECT 'cancelled-showtime:'||id FROM showtimes WHERE room_id='${room.id}');
DELETE FROM membership_transactions WHERE user_id='${cust.body.user.id}';
DELETE FROM membership_rewards WHERE user_id='${cust.body.user.id}';
DELETE FROM seat_hold_sessions WHERE showtime_id IN (SELECT id FROM showtimes WHERE room_id='${room.id}');
DELETE FROM bookings WHERE showtime_id IN (SELECT id FROM showtimes WHERE room_id='${room.id}');
DELETE FROM showtimes WHERE room_id='${room.id}';
DELETE FROM rooms WHERE id='${room.id}';
DELETE FROM movies WHERE id='${movie.id}';
DELETE FROM combos WHERE id='${combo.id}';
DELETE FROM sessions WHERE user_id IN ('${cashier.id}','${cust.body.user.id}');
DELETE FROM users WHERE id IN ('${cashier.id}','${cust.body.user.id}');`
execFileSync(process.execPath,['node_modules/wrangler/bin/wrangler.js','d1','execute','DB','--local','--persist-to','.wrangler/state','--config','.sites-runtime/db-init.json','--command',sql])
