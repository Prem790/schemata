"""Index function boundaries and operations in the pinned benchmark archives."""
import ast, json, re, sys, tarfile
from pathlib import Path

def index(base):
    run=json.loads(Path(base+'-depth.json').read_text(encoding='utf8'))
    paths={p['main']:p['id'] for p in run['graph']['parts'] if p['main']}
    events=[]
    with tarfile.open(base+'-src.tar.gz') as tar:
        for item in tar:
            f=item.name.partition('/')[2]
            if f not in paths or not item.isfile() or item.size>800000: continue
            if run['sha'] not in item.name.split('/')[0]: raise ValueError('revision mismatch')
            text=tar.extractfile(item).read().decode('utf8',errors='replace')
            lines=text.splitlines()
            def emit(i,scope,op,kind):
                events.append(dict(id=paths[f],file=f,line=i,scope=scope,op=op,kind=kind,snippet=lines[i-1].strip()[:170]))
            if f.endswith('.py'):
                tree=ast.parse(text)
                parent={c:n for n in ast.walk(tree) for c in ast.iter_child_nodes(n)}
                class Visitor(ast.NodeVisitor):
                    scope=[]
                    def nest(self,n):
                        self.scope.append(n.name)
                        self.generic_visit(n)
                        self.scope.pop()
                    visit_ClassDef=visit_FunctionDef=visit_AsyncFunctionDef=nest
                    def visit_Call(self,n):
                        if self.scope and isinstance(n.func,(ast.Attribute,ast.Name)):
                            emit(n.lineno,'.'.join(self.scope),getattr(n.func,'attr',None) or n.func.id,'call')
                        self.generic_visit(n)
                    def visit_Raise(self,n):
                        if self.scope and n.exc:
                            emit(n.lineno,'.'.join(self.scope),ast.unparse(n.exc).split('(')[0][:55],'raise')
                            outer=parent.get(n)
                            while outer and not isinstance(outer,(ast.FunctionDef,ast.AsyncFunctionDef)):
                                if isinstance(outer,(ast.If,ast.ExceptHandler)):
                                    row=outer.lineno
                                    events[-1]['guard']=dict(file=f,line=row,snippet=lines[row-1].strip()[:140])
                                    break
                                outer=parent.get(outer)
                    def visit_Return(self,n):
                        if isinstance(n.value,ast.Name):
                            emit(n.lineno,'.'.join(self.scope),n.value.id,'return')
                        self.generic_visit(n)
                Visitor().visit(tree)
            if f.endswith('.js'):
                scope=None
                for i,line in enumerate(lines,1):
                    if line.strip().startswith(('//','/*','*')): continue
                    m=re.match(r'^(?:([\w.]+)\s*=\s*function\b|function\s+(\w+))',line)
                    if m: scope=m[1] or m[2]
                    if line.startswith('}'): scope=None
                    if not scope: continue
                    for op in re.findall(r'\b(\w+)\s*\(',line):
                        if op in ('function','if','for','while','switch','catch') or m: continue
                        error=re.search(r'\bthrow\b|\b(?:next|done|callback)\(err\b',line)
                        if error and op not in ('next','done','callback') and not op.endswith('Error'): continue
                        emit(i,scope,op,'raise' if error else 'call')
    Path(base+'-operations.json').write_text(json.dumps(dict(sha=run['sha'],events=events)),encoding='utf8')

if __name__=='__main__':
    for name in sys.argv[2:]: index((Path(sys.argv[1])/name).as_posix())
