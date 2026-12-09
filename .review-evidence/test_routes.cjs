const assert=require('node:assert/strict');
const {test}=require('node:test');
const fs=require('node:fs');
const path=require('node:path');
const ts=require('../frontend/node_modules/typescript');
const fixture=JSON.parse(fs.readFileSync(path.join(__dirname,'fixture.json')));
function load(file,extra={}){
 const state={user:{email:'reviewer@example.test'},dbCalls:0,mail:null,transport:null,filter:null,...extra};
 const query={sort(){return this},lean(){return this},select(fields){state.projection=fields;return this},then(resolve){resolve([])}};
 const Biomass={
  async create(data){state.created=data;return {...data,_id:fixture._id}},
  find(filter){state.filter=filter;return query},
  findOne(filter){state.filter=filter;return {async lean(){return state.found??fixture}}},
  async findOneAndDelete(filter){state.filter=filter;return state.found??fixture}
 };
 const modules={
  nodemailer:{createTransport(config){state.transport=config;return {async sendMail(mail){state.mail=mail;if(state.smtpError)throw state.smtpError;return {accepted:['reviewer@example.test']}}}}},
  'next/server':{NextResponse:{json:(value,options)=>Response.json(value,options)}},
  '../../../utils/supabase/server':{createClient:async()=>({auth:{getUser:async()=>({data:{user:state.user}})}})},
  mongoose:{isObjectIdOrHexString:value=>typeof value==='string'&&/^[a-f0-9]{24}$/.test(value)},
  '../../../lib/dbConnect':async()=>{state.dbCalls++},
  '../../../models/Biomass':Biomass,
 };
 const source=ts.transpileModule(fs.readFileSync(path.join(__dirname,file),'utf8'),{compilerOptions:{module:ts.ModuleKind.CommonJS,esModuleInterop:true}}).outputText;
 const module={exports:{}};
 new Function('require','module','exports',source)(name=>{if(!(name in modules))throw Error(name);return modules[name]},module,module.exports);
 return {route:module.exports,state};
}
const body={area:fixture.area,coordinates:fixture.coordinates,result:{biomass:fixture.biomass,imageUrl:fixture.imageUrl},email:'different@example.test'};
const request=(data,query='')=>({json:async()=>data,nextUrl:new URL('http://example.test/api/biomass'+query)});
test('email requires a signed-in recipient',async()=>{
 const {route,state}=load('sendEmail.js',{user:null});assert.equal((await route.POST(request(body))).status,401);assert.equal(state.mail,null);
});
test('email rejects malformed results and non-PNG payloads',async()=>{
 const {route}=load('sendEmail.js');assert.equal((await route.POST(request({...body,area:0}))).status,400);
 assert.equal((await route.POST(request({...body,result:{...body.result,imageUrl:'data:image/png;base64,bm90LXBuZw=='}}))).status,400);
});
test('email sends PNG in memory only to the signed-in email using TLS',async()=>{
 Object.assign(process.env,{NODE_ENV:'production',EMAIL_HOST:'smtp.example.test',EMAIL_PORT:'587',EMAIL_USER:'fixture',EMAIL_PASS:'fixture',EMAIL_FROM:'reports@example.test'});
 const {route,state}=load('sendEmail.js');assert.equal((await route.POST(request(body))).status,200);
 assert.equal(state.mail.to,'reviewer@example.test');assert.equal(state.transport.requireTLS,true);assert.equal(state.transport.secure,false);
 assert(Buffer.isBuffer(state.mail.attachments[0].content));assert.equal(state.mail.attachments[0].path,undefined);assert.match(state.mail.text,/Mean biomass density/);
});
test('email returns a controlled error when SMTP rejects credentials',async()=>{
 const {route}=load('sendEmail.js',{smtpError:{code:'EAUTH',responseCode:535}});
 const result=await route.POST(request(body));assert.equal(result.status,502);assert.match((await result.json()).message,/rejected the server credentials/);
});
test('survey GET POST DELETE reject signed-out calls before database access',async()=>{
 const {route,state}=load('biomass.js',{user:null});for(const method of ['GET','POST','DELETE'])assert.equal((await route[method](request({}))).status,401);assert.equal(state.dbCalls,0);
});
test('survey lookup and delete constrain ownership to the signed-in email',async()=>{
 const {route,state}=load('biomass.js');assert.equal((await route.GET(request(null,'?id='+fixture._id))).status,200);
 assert.deepEqual(state.filter,{_id:fixture._id,userEmail:'reviewer@example.test'});
 assert.equal((await route.DELETE(request({id:fixture._id}))).status,200);assert.deepEqual(state.filter,{_id:fixture._id,userEmail:'reviewer@example.test'});
});
test('survey rejects invalid IDs and region listing omits raster payload',async()=>{
 const {route,state}=load('biomass.js');assert.equal((await route.GET(request(null,'?id=invalid'))).status,400);assert.equal(state.dbCalls,0);
 await route.GET(request(null,'?view=regions'));assert.equal(state.projection,'coordinates createdAt');assert.deepEqual(state.filter,{userEmail:'reviewer@example.test'});
});
test('survey save validates and persists georeferencing with server-owned email',async()=>{
 const {route,state}=load('biomass.js');
 const data={coordinates:fixture.coordinates,imageUrl:fixture.imageUrl,biomass:fixture.biomass,area:fixture.area,rasterBounds:fixture.rasterBounds,densityRange:fixture.densityRange,userEmail:'different@example.test'};
 assert.equal((await route.POST(request({...data,rasterBounds:{north:0,south:1,east:1,west:0}}))).status,400);
 assert.equal((await route.POST(request(data))).status,201);assert.equal(state.created.userEmail,'reviewer@example.test');assert.deepEqual(state.created.rasterBounds,fixture.rasterBounds);
});
