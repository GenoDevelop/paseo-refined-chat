const {test}=require('node:test'),assert=require('node:assert/strict'),fs=require('fs'),ts=require('typescript');
function load(file,resolve=require){const m={exports:{}};new Function('exports','require',ts.transpileModule(fs.readFileSync(file,'utf8'),{compilerOptions:{module:ts.ModuleKind.CommonJS,target:ts.ScriptTarget.ES2022}}).outputText)(m.exports,resolve);return m.exports;}
const images=load('shared/prompt-images.ts');
const official=load('server/official-prompt-images.ts',n=>n==='../shared/prompt-images'?images:require(n));
const file={id:'upload-1',fileName:'image.png',mimeType:'image/png',size:100,path:'C:/daemon/uploads/image.png'};
const row=(messageId,text='Test',clientMessageId)=>({item:{type:'user_message',messageId,clientMessageId,text,images:[file]}});
const empty={matched:false,imageFiles:[]};
function handle(pages){const calls=[];return{calls,timeline:{async refetch(input){calls.push(input);const p=pages[calls.length-1];if(p instanceof Error)throw p;return p}}}}

test('Official images are recovered by message ID or client ID independently of native provider logs',async()=>{
 const h=handle([{entries:[row('server-id','Test','client-id')],hasOlder:false}]);
 assert.deepEqual(await official.officialPromptImages('agent-1','client-id','Test',h),{matched:true,imageFiles:[file]});
 assert.equal(h.calls[0].projection,'canonical');
});
test('Repeated text with a different ID, mismatched text and ambiguous IDs cannot attach an image',async()=>{
 for(const [agent,id,text,entries] of [['a','missing','Test',[row('other')]],['b','message','different',[row('message')]],['c','message','Test',[row('message'),row('message')]]]){
  const h=handle([{entries,hasOlder:false}]);assert.deepEqual(await official.officialPromptImages(agent,id,text,h),empty);
 }
 const noId=handle([]);assert.deepEqual(await official.officialPromptImages('d',undefined,'Test',noId),empty);assert.equal(noId.calls.length,0);
});
test('Older official image records are located using bounded canonical history pages',async()=>{
 const h=handle([{entries:[],hasOlder:true,startCursor:{seq:100,epoch:'epoch'}},{entries:[row('old')],hasOlder:false}]);
 assert.deepEqual(await official.officialPromptImages('agent-old','old','Test',h),{matched:true,imageFiles:[file]});
 assert.equal(h.calls.length,2);assert.equal(h.calls[1].direction,'before');
 const capped=handle(Array.from({length:4},()=>({entries:[],hasOlder:true,startCursor:{seq:1,epoch:'epoch'}})));
 assert.deepEqual(await official.officialPromptImages('agent-capped','absent','Test',capped),empty);assert.equal(capped.calls.length,4);
});
test('Startup recovery shares every history page across 100 concurrent prompts',async()=>{
 const h={calls:[],timeline:{async refetch(input){
  h.calls.push(input);
  return input.direction==='tail'?{entries:[],hasOlder:true,startCursor:{seq:100,epoch:'startup'}}
   :{entries:Array.from({length:100},(_,i)=>row('prompt-'+i)),hasOlder:false};
 }}};
 const results=await Promise.all(Array.from({length:100},(_,i)=>official.officialPromptImages('startup-burst','prompt-'+i,'Test',h)));
 assert.equal(h.calls.length,2,'One tail and one older page must serve the whole mounted conversation');
 for(const result of results)assert.deepEqual(result,{matched:true,imageFiles:[file]});
});
test('Verified ordinary text prompts finish without retries or any native file fallback',async()=>{
 const h=handle([{entries:[{item:{type:'user_message',messageId:'text-only',text:'Ordinary message'}}],hasOlder:false}]);
 const paseo={agents:{ref(id){assert.equal(id,'text-agent');return h;}}};
 const {recoverPromptImages}=load('server/prompt-images.ts',n=>{
  assert.equal(n,'./official-prompt-images','Recovery must not import filesystem or native-session readers');return official;
 });
 assert.deepEqual(await recoverPromptImages({agentId:'text-agent',messageId:'text-only',text:'Ordinary message',timestamp:0},paseo),{matched:true,imageFiles:[]});
 assert.equal(h.calls.length,1);
});
test('A slow in-flight history page is not restarted on cache expiry, but a completed page refreshes for new uploads',async()=>{
 const originalNow=Date.now;let time=10000,release;
 Date.now=()=>time;
 try{
  const h={calls:[],timeline:{refetch(input){h.calls.push(input);return new Promise(resolve=>{release=resolve})}}};
  const first=official.officialPromptImages('slow-agent','slow','Test',h);
  time+=5000;
  const second=official.officialPromptImages('slow-agent','slow','Test',h);
  assert.equal(h.calls.length,1);
  release({entries:[row('slow')],hasOlder:false});
  await Promise.all([first,second]);
  time+=2001;
  const next=official.officialPromptImages('slow-agent','new-upload','Test',h);
  assert.equal(h.calls.length,2);
  release({entries:[row('new-upload')],hasOlder:false});
  assert.deepEqual(await next,{matched:true,imageFiles:[file]});
 }finally{Date.now=originalNow;}
});
