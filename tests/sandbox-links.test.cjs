const {test}=require('node:test'),assert=require('node:assert/strict'),fs=require('fs'),path=require('path'),ts=require('typescript');
function load(relative,resolve=require,extra=''){const file=path.resolve(relative);const m={exports:{}};const code=ts.transpileModule(fs.readFileSync(file,'utf8')+extra,{compilerOptions:{module:ts.ModuleKind.CommonJS,target:ts.ScriptTarget.ES2022,jsx:ts.JsxEmit.ReactJSX}}).outputText;new Function('exports','require',code)(m.exports,resolve);return m.exports;}
const sandbox=load('client/sandbox-path.ts');const links=load('client/file-link.ts',n=>n==='./sandbox-path'?sandbox:require(n));
test('Sandbox artifacts normalize Windows, POSIX and encoded filenames',()=>{
 for(const [input,expected] of [
 ['sandbox:/C:/Users/Genotypek/RiderProjects/Stumilove/.tmp/confirmation-v2/word-and-pdf/01-przelew.docx','C:/Users/Genotypek/RiderProjects/Stumilove/.tmp/confirmation-v2/word-and-pdf/01-przelew.docx'],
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
function renderer(){const calls=[],react={createContext:value=>({value}),useContext:c=>c.value};const render=load('client/components/markdown/markdown-view.tsx',name=>{
 if(name==='react')return react;if(name==='react-native')return {Text:'Text',Platform:{OS:'web'},StyleSheet:{create:x=>x}};
 if(name==='../../sandbox-path')return sandbox;if(name==='../../file-link')return links;
 if(name==='../../preferences')return {useEnhancerPreferences:()=>({pathOpens:'panel'})};
 if(name==='./file-path')return {pathKind:p=>/^[A-Z]:/.test(p)?'file':null};
 if(name==='../open-link')return {openLink:p=>calls.push(['external',p])};
 if(name==='./link-style')return {linkProps:()=>({}),plainLinkProps:()=>({}),pathLinkProps:()=>({})};
 if(name==='react/jsx-runtime')return require(name);return {};
 },'\nexport { MarkdownLink as TestLink, CodeSpan as TestCode };');return{render,calls};}
test('Clicking a sandbox Markdown link or inline code sends the decoded path to the file opener',()=>{
 const {render,calls}=renderer();render.RevealPathContext.value=(...args)=>calls.push(['file',...args]);
 render.TestLink({href:'sandbox:/C:/work/my%20report.docx',spans:[{kind:'text',text:'Word'}],styles:{link:{}}}).props.onPress();
 render.TestCode({text:'sandbox:/C:/work/image.png',style:{}}).props.onPress();
 render.TestLink({href:'https://example.com',spans:[{kind:'text',text:'Website'}],styles:{link:{}}}).props.onPress();
 assert.deepEqual(calls,[['file','C:/work/my report.docx','file'],['file','C:/work/image.png','file'],['external','https://example.com']]);
});
