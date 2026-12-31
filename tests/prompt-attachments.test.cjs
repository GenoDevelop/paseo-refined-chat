const {test}=require('node:test'),assert=require('node:assert/strict'),fs=require('fs'),ts=require('typescript');
function load(file,resolve=require){const m={exports:{}};new Function('exports','require',ts.transpileModule(fs.readFileSync(file,'utf8'),{compilerOptions:{module:ts.ModuleKind.CommonJS,esModuleInterop:true,target:ts.ScriptTarget.ES2022,jsx:ts.JsxEmit.ReactJSX}}).outputText)(m.exports,resolve);return m.exports;}
const {extractPromptImages}=load('shared/prompt-images.ts');const file={id:'image-a',path:'C:/daemon/uploads/screen',fileName:'screen.png',mimeType:'image/png',size:128};
test('Native UploadedImage metadata survives parsing without exposing the server path as a client URI',()=>{const result=extractPromptImages({type:'user_message',text:'Question',images:[file]});assert.deepEqual(result.files,[file]);assert.deepEqual(result.uris,[]);assert.equal(result.hasUnrenderable,false);assert.equal(extractPromptImages({images:[file,file]}).files.length,1);});
test('Legacy image URIs and base64 remain supported; malformed attachments fail closed',()=>{assert.equal(extractPromptImages({images:[{mimeType:'image/png',data:'AA=='}]}).uris[0],'data:image/png;base64,AA==');assert.equal(extractPromptImages({images:[file,{...file,size:'bad'}]}).hasUnrenderable,true);assert.equal(extractPromptImages({images:[{id:'bad',path:'/missing'}]}).hasUnrenderable,true);assert.equal(extractPromptImages({text:'C:/daemon/image.png'}).files.length,0);});
function transform(item){const source=ts.createSourceFile('index.client.tsx',fs.readFileSync('index.client.tsx','utf8'),ts.ScriptTarget.Latest,true,ts.ScriptKind.TSX);let object;function visit(n){if(ts.isObjectLiteralExpression(n)&&n.properties.some(p=>p.name?.getText(source)==='id'&&p.initializer?.getText(source)==='"omp-enhanced-user-message"'))object=n;ts.forEachChild(n,visit)}visit(source);assert.ok(object);const code=ts.transpileModule('export const contribution = '+object.getText(source),{compilerOptions:{module:ts.ModuleKind.CommonJS}}).outputText;const m={};new Function('exports','getEnhancerPreferences','yieldsToHost','extractPromptImages','isHiddenCodexReply','isHiddenPlanMessage','toJsonValue',code)(m,()=>({enhancedUserBubble:true}),()=>false,extractPromptImages,()=>false,()=>false,x=>x);return m.contribution.transform({item});}
test('Text-plus-image and image-only Claude/Codex prompts retain attachment metadata in the renderer projection',()=>{for(const text of ['Question','']){const result=transform({type:'user_message',text,messageId:'message',images:[file]});assert.deepEqual(result.items[0].data.imageFiles,[file]);assert.equal(result.items[0].data.text,text);}assert.equal(transform({type:'user_message',text:'',images:[]}),undefined);assert.equal(transform({type:'user_message',text:'',messageId:'image-only',images:[]}).items[0].data.messageId,'image-only');assert.equal(transform({type:'user_message',text:'Question',images:[{path:'/bad'}]}),undefined);});
function tile(response, size = 128) {
  let slots = [],
    cursor = 0,
    effects = [],
    dirty = true,
    tree;
  const calls = [];
  const read = async (input) => {
    calls.push(input);
    return response;
  };
  const react = {
    useState(value) {
      const i = cursor++;
      if (!(i in slots)) slots[i] = value;
      return [
        slots[i],
        (v) => {
          const next = typeof v === "function" ? v(slots[i]) : v;
          if (next !== slots[i]) {
            slots[i] = next;
            dirty = true;
          }
        },
      ];
    },
    useEffect(fn, deps) {
      const i = cursor++,
        old = slots[i];
      if (!old || deps.some((v, j) => v !== old.deps[j])) {
        slots[i] = { deps };
        effects.push(() => {
          old?.cleanup?.();
          slots[i].cleanup = fn();
        });
      }
    },
  };
  const mocks = {
    react,
    "react-native": { View: "View", Text: "Text", Image: "Image", Pressable: "Button" },
    "@getpaseo/plugin/client": { useRpc: () => read },
    "../../shared/image-rpc": { imageRpc: {}, MAX_IMAGE_BYTES: 3145728 },
    "./image-viewer": { ImageViewer: "Viewer" },
    "./theme-tokens": { radius: { block: 8 }, captionTint: (_, color) => color },
  };
  const { PromptAttachment, PromptThumbnail } = load(
    "client/components/prompt-attachment.tsx",
    (name) => mocks[name] ?? require(name),
  );
  function nodes(n = tree) {
    if (!n || typeof n !== "object") return [];
    return [
      n,
      ...[n.props?.children]
        .flat(Infinity)
        .filter((x) => x !== undefined)
        .flatMap((x) => nodes(x)),
    ];
  }
  return {
    calls,
    nodes,
    async flush() {
      for (let i = 0; i < 15; i++) {
        if (dirty) {
          dirty = false;
          cursor = 0;
          effects = [];
          tree = PromptAttachment({ file: { ...file, size }, tokens: { fs: (n) => n } });
          if (tree.type === PromptThumbnail) tree = PromptThumbnail(tree.props);
          for (const effect of effects) effect();
        }
        await new Promise((r) => setImmediate(r));
        if (!dirty) return;
      }
      throw Error("render loop");
    },
    async open() {
      nodes()
        .find((n) => n.type === "Button")
        .props.onPress();
      await this.flush();
    },
  };
}
test("Remote-client tile renders returned bytes and passes real metadata to the shared viewer", async () => {
  const t = tile({
    dataUri: "data:image/png;base64,AA==",
    width: 320,
    height: 200,
    bytes: 128,
    error: null,
  });
  await t.flush();
  assert.deepEqual(t.calls, [{ cwd: "", path: file.path, mimeType: "image/png" }]);
  assert.equal(
    t.nodes().find((n) => n.type === "Image").props.source.uri,
    "data:image/png;base64,AA==",
  );
  assert.ok(!t.nodes().some((n) => n.props?.children === "Paseo"));
  await t.open();
  const viewer = t.nodes().find((n) => n.type === "Viewer");
  assert.equal(viewer.props.width, 320);
  assert.equal(viewer.props.height, 200);
  assert.equal(viewer.props.label, "screen.png");
  assert.equal(viewer.props.details, "320 × 200 px · 0.1 KB");
  viewer.props.onClose();
  await t.flush();
  assert.ok(!t.nodes().some((n) => n.type === "Viewer"));
});
test("Missing and oversized files remain visible as unavailable tiles", async () => {
  const missing = tile({
    dataUri: null,
    width: null,
    height: null,
    bytes: null,
    error: "Image not found",
  });
  await missing.flush();
  assert.ok(!missing.nodes().some((n) => n.type === "Button" || n.type === "Viewer"));
  assert.ok(missing.nodes().some((n) => n.props?.children === "Image not found"));
  const large = tile({}, 3145729);
  await large.flush();
  assert.equal(large.calls.length, 0);
  assert.ok(!large.nodes().some((n) => n.type === "Button" || n.type === "Viewer"));
  assert.ok(large.nodes().some((n) => n.props?.children === "Image exceeds 3 MB preview limit"));
});

test("Empty image responses settle on a non-interactive placeholder", async () => {
  const t = tile({ dataUri: null, width: null, height: null, bytes: null, error: null });
  await t.flush();
  assert.ok(t.nodes().some((n) => n.props?.children === "Image unavailable"));
  assert.ok(!t.nodes().some((n) => n.type === "Button" || n.type === "Viewer"));
});

test('Daemon image handler reads extensionless uploads by MIME and transfers exact bytes with metadata',async()=>{
 const promises=require('node:fs/promises'),os=require('node:os'),path=require('node:path');
 const source=ts.createSourceFile('index.server.ts',fs.readFileSync('index.server.ts','utf8'),ts.ScriptTarget.Latest,true);let handler;
 function visit(n){if(ts.isCallExpression(n)&&n.expression.getText(source)==='server.handle'&&n.arguments[0]?.getText(source)==='imageRpc')handler=n.arguments[1];ts.forEachChild(n,visit)}visit(source);assert.ok(handler);
 const code=ts.transpileModule('export const handle = '+handler.getText(source),{compilerOptions:{module:ts.ModuleKind.CommonJS}}).outputText;
 const result={};const {readImageSize}=load('server/image-size.ts');
 new Function('exports','stripSelector','IMAGE_MIMES','isAbsolute','resolve','isNetworkPath','stat','open','readImageSize','MAX_IMAGE_BYTES',code)(result,s=>s,{png:'image/png'},path.isAbsolute,path.resolve,p=>/^[\\/]{2}/.test(p),promises.stat,promises.open,readImageSize,3145728);
 const dir=await promises.mkdtemp(path.join(os.tmpdir(),'refined-upload-'));
 try{const file=path.join(dir,'uploaded-image'),png=Buffer.from('iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAQAAAC1HAwCAAAAC0lEQVR42mP8/x8AAwMCAO+jRZkAAAAASUVORK5CYII=','base64');await promises.writeFile(file,png);const image=await result.handle({cwd:'',path:file,mimeType:'image/png'});assert.equal(image.error,null);assert.equal(image.width,1);assert.equal(image.height,1);assert.equal(image.bytes,png.length);assert.deepEqual(Buffer.from(image.dataUri.split(',')[1],'base64'),png);}finally{await promises.rm(dir,{recursive:true,force:true})}
});
