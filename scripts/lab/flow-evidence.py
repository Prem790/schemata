"""Inspect pinned public source archives as data, without extracting or importing them."""
import ast, json, re, sys, tarfile
from pathlib import Path
from collections import defaultdict

def scan(base):
    run=json.loads(Path(base+'-final.json').read_text(encoding='utf8'))
    paths={path:p['id'] for p in run['graph']['parts'] for path in p['paths']}
    def owner(f):
        return paths.get(f) or next((paths[p] for p in sorted(paths,key=len,reverse=True) if p.endswith('/') and f.startswith(p)),None)
    files={}
    roots={p.split('/')[0] for p in paths}
    with tarfile.open(base+'-src.tar.gz') as tar:
        for m in tar:
            f=m.name.partition('/')[2]
            if not m.isfile() or m.size>800000 or not f.endswith(('.py','.js')) or f.split('/')[0] not in roots: continue
            if run['sha'] not in m.name.split('/')[0]: raise ValueError('archive revision mismatch')
            files[f]=tar.extractfile(m).read().decode('utf8',errors='replace')
    modules={}
    trees={}
    classes={}
    for f,s in files.items():
        if not f.endswith('.py'): continue
        try: trees[f]=ast.parse(s)
        except SyntaxError: continue
        name=f[:-3].replace('/','.').removesuffix('.__init__')
        modules[name]=f
        for n in trees[f].body:
            if isinstance(n,ast.ClassDef): classes[n.name]=(f,n)
    implementations=defaultdict(set)
    for source,c in classes.values():
        if not owner(source): continue
        for b in c.bases:
            bc=classes.get(ast.unparse(b).split('.')[-1])
            if bc:
                for m in bc[1].body:
                    if isinstance(m,(ast.FunctionDef,ast.AsyncFunctionDef)):
                        implementations[m.name].add((owner(source),bc[1].name))
    facts=[]
    def record(f,line,target,symbol,kind,detail=''):
        if target and target!=f:
            facts.append(dict(file=f,line=line,target=target,symbol=symbol,kind=kind,detail=detail,snippet=files[f].splitlines()[line-1].strip()[:150]))
    for f,t in trees.items():
        bindings={}
        pkg=f.split('/')[:-1]
        for n in ast.walk(t):
            if not isinstance(n,ast.ImportFrom): continue
            prefix=pkg[:len(pkg)-n.level+1] if n.level else []
            mod='.'.join(prefix+([n.module] if n.module else []))
            for a in n.names:
                dest=modules.get(mod+'.'+a.name) or modules.get(mod)
                if dest:
                    bindings[a.asname or a.name]=dest
                    record(f,n.lineno,dest,a.name,'import')
        for n in ast.walk(t):
            if not isinstance(n,ast.Call): continue
            chain=ast.unparse(n.func).split('.')
            if chain[-1] in ('build','register','resolve','bind','provide'):
                for arg in n.args:
                    if isinstance(arg,ast.Name) and arg.id in bindings:
                        record(f,n.lineno,bindings[arg.id],chain[-1],'binding',arg.id)
            if chain[0] in bindings and len(chain)<=2:
                dest=bindings[chain[0]]
                c=classes.get(chain[-1])
                methods=sum(isinstance(m,(ast.FunctionDef,ast.AsyncFunctionDef)) for m in c[1].body) if c and c[0]==dest else 0
                record(f,n.lineno,dest,chain[-1],'call',methods)
            elif len(chain)>1 and chain[-2].isidentifier():
                receiver=chain[-2].replace('_','').lower()
                possible=[]
                for name,dest in bindings.items():
                    if len(receiver)<4 or not name.replace('_','').lower().endswith(receiver): continue
                    c=classes.get(name)
                    if c and c[0]==dest and any(getattr(m,'name',None)==chain[-1] for m in c[1].body):
                        possible.append((name,dest))
                if len(set(d for _,d in possible))==1:
                    record(f,n.lineno,possible[0][1],chain[-1],'receiver',possible[0][0])
                if len(chain[-1])>=6:
                    matches=implementations[chain[-1]]
                    named={(dest,iface) for dest,iface in matches if iface.lower().removesuffix('interface')==receiver}
                    if named: matches=named
                    if len(matches)==1:
                        dest,iface=next(iter(matches))
                        record(f,n.lineno,'@'+dest,chain[-1],'interface',iface)
    for f,s in files.items():
        if not f.endswith('.js'): continue
        bindings={}
        for i,line in enumerate(s.splitlines(),1):
            if line.strip().startswith(('//','*','/*')): continue
            match=re.search(r"(?:var|let|const) (\w+) = require\(['""]([^'""]+)",line)
            if match:
                var,path=match.groups()
                dest=(Path(f).parent/path).as_posix()+'.js' if path.startswith('.') else 'pkg:'+path
                bindings[var]=dest
                record(f,i,dest,var,'import')
            for name,dest in bindings.items():
                m=re.search(r'\bnew '+name+r'\(|\b'+name+r'\.(\w+)\(',line)
                if m: record(f,i,dest,m[1] or name,'call')
                m=re.search(r'\bthis\.'+name.lower()+r'\.(\w+)\(',line)
                if m: record(f,i,dest,m[1],'receiver',name)
                if re.search(r'\b(?:mixin|merge|assign)\(\w+, '+name+r'\b',line): record(f,i,dest,'mixin','binding')
                if re.search(r'Object.create\('+name+r',',line): record(f,i,dest,'prototype','binding')
            m=re.search(r'Object.setPrototypeOf\(\w+, this\.(\w+)\)',line)
            if m:
                dest=next((p for p in paths if Path(p).stem==m[1]),None)
                record(f,i,dest,'prototype','prototype')
    for row in facts:
        row['from']=owner(row['file'])
        row['to']=row['target'][1:] if row['target'].startswith('@') else owner(row['target'])
    Path(base+'-facts.json').write_text(json.dumps(dict(sha=run['sha'],facts=facts)),encoding='utf8')
    incoming=defaultdict(set)
    for e in facts:
        if e['from'] and not e['to'] and e['kind']!='import': incoming[e['target']].add(e['from'])
    print(base.split('/')[-1],[(k,len(v)) for k,v in incoming.items() if len(v)>1 or k.startswith('pkg:')])
if __name__=='__main__':
    for arg in sys.argv[2:]: scan((Path(sys.argv[1])/arg).as_posix())
