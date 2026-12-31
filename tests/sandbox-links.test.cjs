const {test}=require('node:test'),assert=require('node:assert/strict'),fs=require('fs'),path=require('path'),ts=require('typescript');
function load(relative,resolve=require,extra=''){const file=path.resolve(relative);const m={exports:{}};const code=ts.transpileModule(fs.readFileSync(file,'utf8')+extra,{compilerOptions:{module:ts.ModuleKind.CommonJS,target:ts.ScriptTarget.ES2022,jsx:ts.JsxEmit.ReactJSX}}).outputText;new Function('exports','require',code)(m.exports,resolve);return m.exports;}
const sandbox=load('client/sandbox-path.ts');
const markers=load('client/components/markdown/codex-marker.ts',name=>name==='../../sandbox-path'?sandbox:require(name));
const parser=load('client/components/markdown/parse.ts',name=>name==='./codex-marker'?markers:require(name));
const links=load('client/file-link.ts',n=>n==='./sandbox-path'?sandbox:require(n));
test('Sandbox artifacts normalize Windows, POSIX and encoded filenames',()=>{
 for(const [input,expected] of [
 ['sandbox:/C:/Users/Example/Projects/Demo/.tmp/release-v2/word-and-pdf/01-report.docx','C:/Users/Example/Projects/Demo/.tmp/release-v2/word-and-pdf/01-report.docx'],
 ['sandbox:C:\\work\\report.pdf','C:\\work\\report.pdf'],['sandbox:/mnt/data/report.pdf','/mnt/data/report.pdf'],
 ['SANDBOX:/C:/work/my%20report%20%231.pdf','C:/work/my report #1.pdf'],['sandbox:/C:/work/100%2520.png','C:/work/100%20.png']])assert.equal(sandbox.sandboxFilePath(input),expected,input);
});
test('Unsafe or unrelated schemes do not become local sandbox paths',()=>{
 for(const value of ['https://example.com/report.pdf','javascript:alert(1)','file:///C:/work/a.pdf','sandbox:https://example.com/file','sandbox://host/file','sandbox:/%5chost/file','sandbox:%2f%2fhost/file','sandbox:../file.pdf','sandbox:','sandbox:/C:/bad%00.pdf','sandbox:/C:/bad%XY.pdf'])assert.equal(sandbox.sandboxFilePath(value),null,value);
});
test('Panel links preserve absolute sandbox targets and ordinary sibling/heading behavior',()=>{
 assert.deepEqual(links.parseFileLink('sandbox:/C:/work/report.pdf'),{path:'C:/work/report.pdf',line:null,anchor:null});
 assert.deepEqual(links.parseFileLink('../notes.md#L12'),{path:'../notes.md',line:12,anchor:null});
 assert.deepEqual(links.parseFileLink('#section'),{path:null,line:null,anchor:'section'});
 assert.equal(links.parseFileLink('https://example.com/a'),null);
});
function renderer(){const calls=[],react={createContext:value=>({value}),useContext:c=>c.value,memo:fn=>fn};const render=load('client/components/markdown/markdown-view.tsx',name=>{
 if(name==='react')return react;if(name==='react-native')return {Text:'Text',Platform:{OS:'web'},StyleSheet:{create:x=>x}};
 if(name==='./parse')return parser;
 if(name==='./codex-marker')return markers;
 if(name==='./marker-card')return {MarkerCard:'Card'};
 if(name==='../../sandbox-path')return sandbox;if(name==='../../file-link')return links;
 if(name==='../../preferences')return {useEnhancerPreferences:()=>({pathOpens:'panel'})};
 if(name==='./file-path')return {pathKind:p=>/^[A-Z]:/.test(p)?'file':null};
 if(name==='../open-link')return {openLink:p=>calls.push(['external',p])};
 if(name==='./link-style')return {linkProps:()=>({}),plainLinkProps:()=>({}),pathLinkProps:()=>({})};
 if(name==='react/jsx-runtime')return require(name);return {};
 },'\nexport { MarkdownLink as TestLink, CodeSpan as TestCode, Marker as TestMarker };');return{render,calls};}
test('Clicking a sandbox Markdown link or inline code sends the decoded path to the file opener',()=>{
 const {render,calls}=renderer();render.RevealPathContext.value=(...args)=>calls.push(['file',...args]);
 render.TestLink({href:'sandbox:/C:/work/my%20report.docx',spans:[{kind:'text',text:'Word'}],styles:{link:{}}}).props.onPress();
 render.TestCode({text:'sandbox:/C:/work/image.png',style:{}}).props.onPress();
 render.TestLink({href:'https://example.com',spans:[{kind:'text',text:'Website'}],styles:{link:{}}}).props.onPress();
 assert.deepEqual(calls,[['file','C:/work/my report.docx','file'],['file','C:/work/image.png','file'],['external','https://example.com']]);
});

test('Codex cards and inline references act only on press and respect the panel setting', () => {
  const {render,calls}=renderer();
  const mocks={
    react:{useCallback:fn=>fn},
    './sandbox-path':sandbox,
    './file-navigation':{openFilePreview:(...args)=>{calls.push(['panel',...args]); return true;}},
    '../shared/file-rpc':{revealPathRpc:'reveal',fileKindRpc:'kind'},
    '@getpaseo/plugin/client':{useRpc:key=>async input=>{calls.push([key,input]);}},
  };
  const {usePathOpener}=load('client/path-opener.ts', name=>mocks[name]||{});
  const field=(source,card=false)=>{
    const marker=parser.parseMarkdown(source)[0].spans[0];
    const view=render.TestMarker({marker,styles:{},tokens:card ? {} : undefined});
    return card ? view.props : view.props.children[0].props;
  };
  const archive=':codex-file-citation{path="C:/proj/Report 1.zip" purpose=output}';
  const src='::code-comment{title="Fix" file="src/a.ts" start=4 end=9}';
  assert.equal(field(archive,true).onPress,undefined);
  render.RevealPathContext.value=usePathOpener('C:/proj','ws','panel');
  const zip=field(archive,true);
  const comment=field(src);
  const website=field(':codex-web-citation{url="https://example.org/ref"}');
  assert.equal(field('::git-commit{message="fix"}',true).onPress,undefined);
  assert.equal(field(':codex-file-citation{path="//server/f"}').onPress,undefined);
  assert.deepEqual(calls,[]);
  zip.onPress();
  comment.onPress();
  website.onPress();
  render.RevealPathContext.value=usePathOpener('C:/proj','ws','manager');
  field(src,true).onPress();
  assert.deepEqual(calls,[
    ['reveal',{cwd:'C:/proj',path:'C:/proj/Report 1.zip'}],
    ['panel','ws','C:/proj','src/a.ts:4-9'],
    ['external','https://example.org/ref'],
    ['reveal',{cwd:'C:/proj',path:'src/a.ts:4-9'}],
  ]);
});

test('Keyboard activation for Codex references clicks once on Enter and ignores held keys', () => {
  const keys=(os)=>load('client/components/markdown/link-style.ts',name=>{
    if(name==='react-native') return {Platform:{OS:os}};
    if(name==='../glyph') return {BRAND_PATHS:{GitHub:{d:''}}};
    return require(name);
  }).webLinkKeys;
  const {onKeyDown}=keys('web');
  let clicks=0;
  const target={click(){clicks++;}};
  const event={key:'Enter',target,currentTarget:target,nativeEvent:{},preventDefault(){},stopPropagation(){}};
  for (const extra of [{key:'Tab'},{repeat:true},{nativeEvent:{isComposing:true}},{defaultPrevented:true},{target:{}}]) {
    onKeyDown({...event,...extra});
  }
  assert.equal(clicks,0);
  onKeyDown(event);
  assert.equal(clicks,1);
  assert.deepEqual(keys('ios'),{});
});

function renderMarkdownImage(src, base = null) {
  const reads = [];
  const react = {
    createContext: value => ({ value }),
    useContext: context => context.value,
    memo: fn => fn,
    useState: initial => [initial, () => {}],
    useEffect: effect => effect(),
  };
  const fileRpc = load('shared/file-rpc.ts', name =>
    name === '@getpaseo/plugin' ? { defineRpc: x => x } : require(name));
  const images = load('client/image-file.ts', name => ({
    react,
    '../shared/file-rpc': fileRpc,
    '../shared/image-rpc': {},
    '@getpaseo/plugin/client': { useRpc: () => async input => { reads.push(input); return {}; } },
  })[name]);
  const view = load('client/components/markdown/markdown-view.tsx', name => ({
    react,
    'react/jsx-runtime': require('react/jsx-runtime'),
    'react-native': { Platform: { OS: 'web' }, StyleSheet: { create: x => x }, View: 'View' },
    '../../preferences': { useEnhancerPreferences: () => ({ loadRemoteImages: false }) },
    '../../image-file': images,
    '../../remote-image-info': { useRemoteImageInfo: () => ({}) },
    '../../sandbox-path': sandbox,
    '../reply-image': { ReplyImage: 'ReplyImage' },
    '../theme-tokens': { radius: {} },
  })[name] || {}, '\nexport { MarkdownImage as TestImage };');
  view.ImageBaseContext.value = base;
  const [block] = parser.parseMarkdown('![Podgląd](' + src + ')');
  assert.equal(block.kind, 'image');
  const element = view.TestImage({ ...block, tokens: { fs: n => n } });
  return { reads, element };
}

test('Markdown images decode sandbox paths before checking extensions and starting the read', () => {
  const example = 'C:/Users/Example/Projects/Demo/dist/qa/citations944.png';
  for (const [src, expected] of [
    ['sandbox:/' + example, example],
    ['sandbox:/mnt/data/My%20image.PNG', '/mnt/data/My image.PNG'],
    ['sandbox:C:/test/%C5%BC%C3%B3%C5%82%C4%87%2520.jpg', 'C:/test/żółć%20.jpg'],
    ['file:///C:/test/a%20b.png', 'C:/test/a b.png'],
    ['file://localhost/C:/test/a.png', 'C:/test/a.png'],
    ['file:///tmp/test.png', '/tmp/test.png'],
    ['image.png', 'C:/project/docs/image.png'],
  ]) {
    const { reads, element } = renderMarkdownImage(src, 'C:/project/docs');
    assert.deepEqual(reads, [{ cwd: '', path: expected }], src);
    assert.equal(element.props.file, null);
    assert.equal(element.props.caption, 'Podgląd');
  }
});

test('Invalid and non-image sources show a terminal state without issuing a local read', () => {
  for (const src of ['sandbox://host/x.png', 'sandbox:/%5chost/x.png', 'sandbox:../x.png',
    'sandbox:/a%00.png', 'sandbox:/bad%XY.png', 'sandbox:/tmp/archive.zip', 'invalid', 'other:/a.png',
    'file://server/path/a.png', '//server/a.png']) {
    const { reads, element } = renderMarkdownImage(src, 'C:/project/docs');
    assert.deepEqual(reads, [], src);
    assert.ok(element.props.file?.error, src);
    assert.equal(element.props.file.dataUri, null);
  }
  const nested = renderMarkdownImage('image.png', 'C:/Projects/C# Guides/docs');
  assert.deepEqual(nested.reads, []);
  assert.ok(nested.element.props.file?.error);
  const remote = renderMarkdownImage('https://example.org/a.png');
  assert.deepEqual(remote.reads, []);
  assert.equal(remote.element.type, 'View');
  const inline = renderMarkdownImage('data:image/png;base64,AAAA');
  assert.deepEqual(inline.reads, []);
  assert.equal(inline.element.props.file.dataUri, 'data:image/png;base64,AAAA');
});
