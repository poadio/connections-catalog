// import-steampipe : convertit les définitions de tables d'un plugin Steampipe en tables d'API du catalogue
// (connecteurs/<type>/tables/<nom>.yaml).
//
// Le code Go du plugin est lu par analyse syntaxique (go/parser, go/ast) et JAMAIS compilé ni exécuté : ni le
// plugin, ni ses dépendances, ni le moteur Steampipe (AGPL) ne sont utilisés. Ce qui est repris : nom, description,
// colonnes (nom, type, description, champ JSON), colonnes clés (obligatoires ou non, opérateurs), et, quand ils se
// déduisent sans ambiguïté, les appels HTTP de liste, d'élément et de lecture un par un (client REST du plugin :
// client.Get(fmt.Sprintf("/chemin/%s", x), &v)). Le reste est listé « à écrire à la main » dans import-report.json.
//
// Une table dont le code nomme une adresse absolue hors des hôtes du type est écartée (le secret de la connexion
// ne doit jamais partir ailleurs).
//
// Usage :
//
//	go run . -plugin <dossier du plugin> -package <dossier Go> -type ovh -origin steampipe-plugin-ovh \
//	  -author "François de Metz" -version v0.14.0 -commit <sha> -repo francois2metz/steampipe-plugin-ovh \
//	  -prefix ovh_ -out ../../connecteurs/ovh/tables -report ../../import-report.json [-hosts eu.api.ovh.com,…]
//
// Licence du plugin lue dans <dossier du plugin>/LICENSE : seules Apache-2.0, MIT et BSD sont acceptées.
package main

import (
	"encoding/json"
	"flag"
	"fmt"
	"go/ast"
	"go/parser"
	"go/token"
	"os"
	"path/filepath"
	"regexp"
	"sort"
	"strconv"
	"strings"
)

// Header : en tête de chaque fichier généré ; un fichier sans cet en-tête a été repris à la main et n'est jamais
// réécrit.
const Header = "# Généré par scripts/import-steampipe : ne pas modifier à la main sans retirer cette ligne."

type Column struct {
	Name        string `json:"name"`
	Type        string `json:"type"`
	Description string `json:"description,omitempty"`
	From        string `json:"from,omitempty"`
}

type KeyColumn struct {
	Name      string   `json:"name"`
	Required  bool     `json:"required,omitempty"`
	Operators []string `json:"operators,omitempty"`
	// Options : saisie guidée, valeurs lues dans une autre table du même plugin (project_id ← cloud_project.id)
	Options *Options `json:"options,omitempty"`
}

type Options struct {
	Table string `json:"table"`
	Value string `json:"value"`
	Label string `json:"label,omitempty"`
}

type Call struct {
	Path string `json:"path"`
	IDs  bool   `json:"ids,omitempty"` // la réponse est une liste d'identifiants
	Item string `json:"item,omitempty"`
}

type Table struct {
	Steampipe string      `json:"steampipe"`
	Name      string      `json:"name"`
	Desc      string      `json:"description"`
	File      string      `json:"file"`
	Columns   []Column    `json:"columns"`
	ListKeys  []KeyColumn `json:"list_keys"`
	GetKeys   []string    `json:"get_keys"`
	List      *Call       `json:"list,omitempty"`
	Each      *Call       `json:"each,omitempty"`
	Get       *Call       `json:"get,omitempty"`
	Manual    []string    `json:"manual,omitempty"`   // ce qui reste à écrire à la main
	Notes     []string    `json:"notes,omitempty"`    // conversions approchées (fonction de transformation ignorée…)
	Rejected  string      `json:"rejected,omitempty"` // raison de l'écart (hôte douteux, licence…)
	Status    string      `json:"status"`             // complete | manual | rejected
	Written   string      `json:"written,omitempty"`  // fichier écrit, ou « kept » (repris à la main)
}

type Report struct {
	Origin   string   `json:"origin"`
	Plugin   string   `json:"plugin"`
	Version  string   `json:"version"`
	Commit   string   `json:"commit"`
	License  string   `json:"license"`
	Type     string   `json:"type"`
	Tables   []*Table `json:"tables"`
	Complete int      `json:"complete"`
	ManualN  int      `json:"manual"`
	Rejected int      `json:"rejected"`
}

// --- Lecture du paquet --------------------------------------------------------------------------------------

type pkg struct {
	fset    *token.FileSet
	funcs   map[string]*ast.FuncDecl
	files   map[*ast.FuncDecl]string
	structs map[string]*ast.StructType
	defTr   string // DefaultTransform du plugin (FromGo, FromCamel, FromJSONTag)
}

func load(dir string) (*pkg, error) {
	p := &pkg{fset: token.NewFileSet(), funcs: map[string]*ast.FuncDecl{}, files: map[*ast.FuncDecl]string{}, structs: map[string]*ast.StructType{}}
	names, _ := filepath.Glob(filepath.Join(dir, "*.go"))
	for _, n := range names {
		if strings.HasSuffix(n, "_test.go") {
			continue
		}
		f, err := parser.ParseFile(p.fset, n, nil, parser.SkipObjectResolution)
		if err != nil {
			return nil, err
		}
		for _, d := range f.Decls {
			switch x := d.(type) {
			case *ast.FuncDecl:
				if x.Recv == nil {
					p.funcs[x.Name.Name] = x
					p.files[x] = filepath.Base(n)
				}
			case *ast.GenDecl:
				for _, s := range x.Specs {
					if ts, ok := s.(*ast.TypeSpec); ok {
						if st, ok := ts.Type.(*ast.StructType); ok {
							p.structs[ts.Name.Name] = st
						}
					}
				}
			}
		}
	}
	// DefaultTransform du plugin
	for _, fd := range p.funcs {
		ast.Inspect(fd, func(n ast.Node) bool {
			kv, ok := n.(*ast.KeyValueExpr)
			if ok && ident(kv.Key) == "DefaultTransform" {
				p.defTr = transformName(kv.Value)
			}
			return true
		})
	}
	return p, nil
}

func ident(e ast.Expr) string {
	if i, ok := e.(*ast.Ident); ok {
		return i.Name
	}
	return ""
}

func str(e ast.Expr) (string, bool) {
	switch x := e.(type) {
	case *ast.BasicLit:
		if x.Kind == token.STRING {
			s, err := strconv.Unquote(x.Value)
			return s, err == nil
		}
	case *ast.BinaryExpr:
		if x.Op == token.ADD {
			a, ok1 := str(x.X)
			b, ok2 := str(x.Y)
			return a + b, ok1 && ok2
		}
	}
	return "", false
}

// sel : « a.b.c » d'un sélecteur.
func sel(e ast.Expr) string {
	switch x := e.(type) {
	case *ast.Ident:
		return x.Name
	case *ast.SelectorExpr:
		return sel(x.X) + "." + x.Sel.Name
	case *ast.StarExpr:
		return sel(x.X)
	}
	return ""
}

// transformName : le premier appel transform.FromX d'une chaîne (FromGo().NullIfZero() → FromGo).
func transformName(e ast.Expr) string {
	name := ""
	if e == nil {
		return ""
	}
	ast.Inspect(e, func(n ast.Node) bool {
		if c, ok := n.(*ast.CallExpr); ok {
			if s := sel(c.Fun); strings.HasPrefix(s, "transform.From") && name == "" {
				name = strings.TrimPrefix(s, "transform.")
			}
		}
		return true
	})
	return name
}

// --- Tables -------------------------------------------------------------------------------------------------

// tableLit : le littéral &plugin.Table{…} rendu par une fonction.
func tableLit(fd *ast.FuncDecl) *ast.CompositeLit {
	var out *ast.CompositeLit
	ast.Inspect(fd, func(n ast.Node) bool {
		if out != nil {
			return false
		}
		if cl, ok := n.(*ast.CompositeLit); ok && sel(cl.Type) == "plugin.Table" {
			out = cl
			return false
		}
		return true
	})
	return out
}

func field(cl *ast.CompositeLit, name string) ast.Expr {
	if cl == nil {
		return nil
	}
	for _, e := range cl.Elts {
		if kv, ok := e.(*ast.KeyValueExpr); ok && ident(kv.Key) == name {
			return kv.Value
		}
	}
	return nil
}

func unary(e ast.Expr) *ast.CompositeLit {
	if u, ok := e.(*ast.UnaryExpr); ok {
		e = u.X
	}
	cl, _ := e.(*ast.CompositeLit)
	return cl
}

var colTypes = map[string]string{
	"STRING": "text", "INT": "bigint", "DOUBLE": "double precision", "BOOL": "boolean", "TIMESTAMP": "timestamptz",
	"JSON": "jsonb", "IPADDR": "inet", "CIDR": "cidr", "DATETIME": "timestamptz", "LTREE": "text", "INET": "inet",
}

// columns : les colonnes d'une expression (littéral, appel d'une fonction du paquet, append, commonColumns(…)).
func (p *pkg) columns(e ast.Expr, depth int) ([]*ast.CompositeLit, []string) {
	return p.columnsIn(e, depth, nil)
}

// locals : variables locales d'une fonction (x := …, var x = …).
func locals(fd *ast.FuncDecl) map[string]ast.Expr {
	out := map[string]ast.Expr{}
	ast.Inspect(fd.Body, func(n ast.Node) bool {
		switch x := n.(type) {
		case *ast.AssignStmt:
			if len(x.Lhs) == len(x.Rhs) {
				for i, l := range x.Lhs {
					if name := ident(l); name != "" {
						if _, seen := out[name]; !seen {
							out[name] = x.Rhs[i]
						}
					}
				}
			}
		case *ast.ValueSpec:
			if len(x.Names) == len(x.Values) {
				for i, nm := range x.Names {
					out[nm.Name] = x.Values[i]
				}
			}
		}
		return true
	})
	return out
}

func (p *pkg) columnsIn(e ast.Expr, depth int, scope map[string]ast.Expr) ([]*ast.CompositeLit, []string) {
	if depth > 8 || e == nil {
		return nil, nil
	}
	switch x := e.(type) {
	case *ast.CompositeLit:
		var out []*ast.CompositeLit
		for _, el := range x.Elts {
			if c := unary(el); c != nil {
				out = append(out, c)
			}
		}
		return out, nil
	case *ast.CallExpr:
		name := sel(x.Fun)
		var out []*ast.CompositeLit
		var notes []string
		if name == "append" {
			for _, a := range x.Args {
				c, n := p.columnsIn(a, depth+1, scope)
				out, notes = append(out, c...), append(notes, n...)
			}
			return out, notes
		}
		if fd := p.funcs[name]; fd != nil {
			sc := locals(fd)
			// Paramètres : liés aux arguments de l'appel (commonColumns(c []*plugin.Column) → append(…, c...))
			i := 0
			for _, f := range fd.Type.Params.List {
				for _, nm := range f.Names {
					if i < len(x.Args) {
						arg := x.Args[i]
						if id, ok := arg.(*ast.Ident); ok && scope[id.Name] != nil {
							arg = scope[id.Name]
						}
						sc[nm.Name] = arg
					}
					i++
				}
			}
			ast.Inspect(fd.Body, func(n ast.Node) bool {
				if r, ok := n.(*ast.ReturnStmt); ok && len(r.Results) == 1 {
					c, nn := p.columnsIn(r.Results[0], depth+1, sc)
					out, notes = append(out, c...), append(notes, nn...)
					return false
				}
				return true
			})
		} else if name != "" {
			notes = append(notes, "colonnes de "+name+" (hors paquet) non reprises")
		}
		return out, notes
	case *ast.Ident:
		if v, ok := scope[x.Name]; ok {
			return p.columnsIn(v, depth+1, scope)
		}
		return nil, []string{"colonnes de la variable " + x.Name + " non reprises"}
	}
	return nil, nil
}

// keyColumns : SingleColumn, AllColumns, OptionalColumns, AnyColumn, []*plugin.KeyColumn{…}.
func keyColumns(e ast.Expr) []KeyColumn {
	if e == nil {
		return nil
	}
	var out []KeyColumn
	switch x := e.(type) {
	case *ast.CallExpr:
		names := []string{}
		for _, a := range x.Args {
			if s, ok := str(a); ok {
				names = append(names, s)
			}
			if cl, ok := a.(*ast.CompositeLit); ok {
				for _, el := range cl.Elts {
					if s, ok := str(el); ok {
						names = append(names, s)
					}
				}
			}
		}
		req := true
		switch sel(x.Fun) {
		case "plugin.OptionalColumns", "plugin.AnyColumn":
			req = false
		}
		for _, n := range names {
			out = append(out, KeyColumn{Name: n, Required: req, Operators: []string{"="}})
		}
	case *ast.CompositeLit:
		for _, el := range x.Elts {
			kc := unary(el)
			if kc == nil {
				continue
			}
			k := KeyColumn{Required: true, Operators: []string{"="}}
			if v, ok := str(field(kc, "Name")); ok {
				k.Name = v
			}
			if r := sel(field(kc, "Require")); r == "plugin.Optional" || r == "plugin.AnyOf" {
				k.Required = false
			}
			if ops := field(kc, "Operators"); ops != nil {
				k.Operators = nil
				if cl, ok := ops.(*ast.CompositeLit); ok {
					for _, o := range cl.Elts {
						if s, ok := str(o); ok {
							k.Operators = append(k.Operators, s)
						}
					}
				}
			}
			if k.Name != "" {
				out = append(out, k)
			}
		}
	}
	return out
}

// --- Appels HTTP (client REST : client.Get(chemin, &v)) ----------------------------------------------------

// quals : variables tirées des colonnes clés (x := d.EqualsQuals["k"].GetStringValue(), quals["k"]…,
// d.EqualsQualString("k")).
func quals(fd *ast.FuncDecl) map[string]string {
	out := map[string]string{}
	ast.Inspect(fd.Body, func(n ast.Node) bool {
		as, ok := n.(*ast.AssignStmt)
		if !ok || len(as.Lhs) != 1 || len(as.Rhs) != 1 {
			return true
		}
		name := ident(as.Lhs[0])
		ast.Inspect(as.Rhs[0], func(m ast.Node) bool {
			if ix, ok := m.(*ast.IndexExpr); ok {
				if k, ok := str(ix.Index); ok && strings.Contains(sel(ix.X), "uals") {
					out[name] = k
				}
			}
			if c, ok := m.(*ast.CallExpr); ok && strings.HasSuffix(sel(c.Fun), "EqualsQualString") && len(c.Args) == 1 {
				if k, ok := str(c.Args[0]); ok {
					out[name] = k
				}
			}
			return true
		})
		return true
	})
	return out
}

var verb = regexp.MustCompile(`%[sdv]`)

// httpCall : le premier client.Get(chemin, &v) de la fonction : chemin modèle ({clé}, {item}), variable rendue.
// item : l'enregistrement reçu (h.Item.(T)) dont l'identifiant devient {item}.
func (p *pkg) httpCall(fd *ast.FuncDecl, keys map[string]bool, idF string) (path string, target string, problem string) {
	q := quals(fd)
	itemVar := ""
	ast.Inspect(fd.Body, func(n ast.Node) bool {
		if as, ok := n.(*ast.AssignStmt); ok && len(as.Lhs) == 1 && len(as.Rhs) == 1 {
			if ta, ok := as.Rhs[0].(*ast.TypeAssertExpr); ok && strings.HasSuffix(sel(ta.X), ".Item") {
				itemVar = ident(as.Lhs[0])
			}
		}
		return true
	})
	found := false
	ast.Inspect(fd.Body, func(n ast.Node) bool {
		if found {
			return false
		}
		c, ok := n.(*ast.CallExpr)
		if !ok {
			return true
		}
		s, ok := c.Fun.(*ast.SelectorExpr)
		if !ok || s.Sel.Name != "Get" || len(c.Args) != 2 {
			return true
		}
		if u, ok := c.Args[1].(*ast.UnaryExpr); !ok || u.Op != token.AND {
			return true
		}
		found = true
		target = ident(c.Args[1].(*ast.UnaryExpr).X)
		if lit, ok := str(c.Args[0]); ok {
			path = lit
			return false
		}
		sp, ok := c.Args[0].(*ast.CallExpr)
		if !ok || sel(sp.Fun) != "fmt.Sprintf" || len(sp.Args) < 1 {
			problem = "chemin calculé (pas un fmt.Sprintf lisible)"
			return false
		}
		format, ok := str(sp.Args[0])
		if !ok {
			problem = "format du chemin illisible"
			return false
		}
		args := sp.Args[1:]
		i := 0
		path = verb.ReplaceAllStringFunc(format, func(string) string {
			if i >= len(args) {
				problem = "arguments du chemin manquants"
				return "{?}"
			}
			a := args[i]
			i++
			if k, ok := q[ident(a)]; ok {
				return "{" + k + "}"
			}
			if sx, ok := a.(*ast.SelectorExpr); ok && (ident(sx.X) == itemVar || itemVar == "") {
				// Un champ qui porte une colonne clé (BillID → bill_id) garde son nom ; l'identifiant de la liste
				// devient {item}
				if k := snake(sx.Sel.Name); keys[k] && !strings.EqualFold(sx.Sel.Name, idF) {
					return "{" + k + "}"
				}
				return "{item}"
			}
			problem = "valeur du chemin non déduite (" + sel(a) + ")"
			return "{?}"
		})
		return false
	})
	if !found {
		problem = "aucun appel REST reconnu (client.Get) : bibliothèque du service ou GraphQL"
	}
	return
}

// listShape : la variable remplie par la liste est-elle une liste d'identifiants ([]string, []int) ?
func listShape(fd *ast.FuncDecl, target string) (ids bool, elem string) {
	ast.Inspect(fd.Body, func(n ast.Node) bool {
		vs, ok := n.(*ast.ValueSpec)
		if !ok {
			return true
		}
		for _, nm := range vs.Names {
			if nm.Name != target {
				continue
			}
			if at, ok := vs.Type.(*ast.ArrayType); ok {
				t := sel(at.Elt)
				ids = t == "string" || t == "int" || t == "int64"
				elem = t
			}
		}
		return true
	})
	return
}

// idField : le champ de l'enregistrement rempli avec l'identifiant de la liste (project.ID = projectId, ou
// T{ID: id}) : sa colonne vaut « @item ».
func idField(fd *ast.FuncDecl) string {
	out := ""
	if fd == nil || fd.Body == nil {
		return ""
	}
	ast.Inspect(fd.Body, func(n ast.Node) bool {
		if r, ok := n.(*ast.RangeStmt); ok {
			v := ident(r.Value)
			ast.Inspect(r.Body, func(m ast.Node) bool {
				switch x := m.(type) {
				case *ast.AssignStmt:
					if len(x.Lhs) == 1 && len(x.Rhs) == 1 && ident(x.Rhs[0]) == v {
						if s, ok := x.Lhs[0].(*ast.SelectorExpr); ok {
							out = s.Sel.Name
						}
					}
				case *ast.KeyValueExpr:
					if ident(x.Value) == v {
						out = ident(x.Key)
					}
				}
				return true
			})
		}
		return true
	})
	return out
}

// --- Champs JSON ---------------------------------------------------------------------------------------------

// jsonPath : un chemin de champs Go (« PriceWithTax.Value ») en chemin JSON (« priceWithTax.value ») d'après les
// étiquettes json des structures du paquet ; ok faux si une étape est inconnue.
func (p *pkg) jsonPath(structName, goPath string) (string, bool) {
	cur := p.structs[structName]
	var out []string
	for _, seg := range strings.Split(goPath, ".") {
		if cur == nil {
			return "", false
		}
		var next *ast.StructType
		found := false
		for _, f := range cur.Fields.List {
			for _, n := range f.Names {
				if !strings.EqualFold(n.Name, seg) {
					continue
				}
				found = true
				// Sans étiquette json, encoding/json lit le champ sans tenir compte de la casse : la forme
				// habituelle des API JSON (minuscule initiale) est retenue
				name := strings.ToLower(n.Name[:1]) + n.Name[1:]
				if f.Tag != nil {
					tag, _ := strconv.Unquote(f.Tag.Value)
					if m := regexp.MustCompile(`json:"([^",]*)`).FindStringSubmatch(tag); m != nil && m[1] != "" && m[1] != "-" {
						name = m[1]
					}
				}
				out = append(out, name)
				next = p.structs[sel(f.Type)]
				if at, ok := f.Type.(*ast.ArrayType); ok {
					next = p.structs[sel(at.Elt)]
				}
			}
		}
		if !found {
			return "", false
		}
		cur = next
	}
	return strings.Join(out, "."), true
}

// snake : BillID → bill_id, ProjectId → project_id.
func snake(s string) string {
	var b strings.Builder
	rs := []rune(s)
	for i, r := range rs {
		up := r >= 'A' && r <= 'Z'
		if up && i > 0 && (rs[i-1] < 'A' || rs[i-1] > 'Z' || i+1 < len(rs) && rs[i+1] >= 'a' && rs[i+1] <= 'z') {
			b.WriteByte('_')
		}
		b.WriteString(strings.ToLower(string(r)))
	}
	return b.String()
}

func camel(snake string) string {
	var b strings.Builder
	for _, part := range strings.Split(snake, "_") {
		if part == "" {
			continue
		}
		b.WriteString(strings.ToUpper(part[:1]) + part[1:])
	}
	return b.String()
}

// itemStruct : le type d'enregistrement d'une fonction (h.Item.(T), var x T, []T).
func (p *pkg) itemStruct(fds ...*ast.FuncDecl) string {
	for _, fd := range fds {
		if fd == nil {
			continue
		}
		out := ""
		ast.Inspect(fd.Body, func(n ast.Node) bool {
			if out != "" {
				return false
			}
			switch x := n.(type) {
			case *ast.TypeAssertExpr:
				if t := sel(x.Type); p.structs[t] != nil {
					out = t
				}
			case *ast.ValueSpec:
				t := sel(x.Type)
				if at, ok := x.Type.(*ast.ArrayType); ok {
					t = sel(at.Elt)
				}
				if p.structs[t] != nil {
					out = t
				}
			}
			return true
		})
		if out != "" {
			return out
		}
	}
	return ""
}

// --- Conversion d'une table -----------------------------------------------------------------------------------

func (p *pkg) convert(fd *ast.FuncDecl, prefix string, hostOK func(string) bool) *Table {
	cl := tableLit(fd)
	t := &Table{File: p.files[fd]}
	t.Steampipe, _ = str(field(cl, "Name"))
	t.Name = strings.TrimPrefix(t.Steampipe, prefix)
	t.Desc, _ = str(field(cl, "Description"))
	// Adresse absolue hors des hôtes du type : table écartée (fuite de secret possible)
	ast.Inspect(fd, func(n ast.Node) bool { return true })
	for _, f := range p.funcs {
		if p.files[f] != t.File {
			continue
		}
		ast.Inspect(f, func(n ast.Node) bool {
			if s, ok := str2(n); ok {
				if m := regexp.MustCompile(`^https?://([^/]+)`).FindStringSubmatch(s); m != nil && !hostOK(m[1]) {
					t.Rejected = "adresse absolue hors des hôtes du type : " + m[1]
				}
			}
			return true
		})
	}
	list := unary(field(cl, "List"))
	get := unary(field(cl, "Get"))
	t.ListKeys = keyColumns(field(list, "KeyColumns"))
	for _, k := range keyColumns(field(get, "KeyColumns")) {
		t.GetKeys = append(t.GetKeys, k.Name)
	}
	listFn := p.funcs[ident(field(list, "Hydrate"))]
	getFn := p.funcs[ident(field(get, "Hydrate"))]
	if pc := field(list, "ParentHydrate"); pc != nil {
		t.Manual = append(t.Manual, "liste sous une table parente (ParentHydrate "+ident(pc)+") : à écrire à la main")
	}
	// Colonnes
	cols, notes := p.columns(field(cl, "Columns"), 0)
	t.Notes = append(t.Notes, notes...)
	hydrates := map[string]bool{}
	var infoFn *ast.FuncDecl
	listIDs := false
	keys := map[string]bool{}
	for _, k := range t.ListKeys {
		keys[k.Name] = true
	}
	for _, k := range t.GetKeys {
		keys[k] = true
	}
	idF := ""
	if listFn != nil {
		idF = idField(listFn)
	}
	if listFn != nil {
		path, target, pb := p.httpCall(listFn, keys, idF)
		if pb != "" {
			t.Manual = append(t.Manual, "liste : "+pb)
		} else {
			ids, _ := listShape(listFn, target)
			listIDs = ids
			t.List = &Call{Path: path, IDs: ids}
		}
	} else {
		t.Manual = append(t.Manual, "pas de fonction de liste")
	}
	if !listIDs {
		idF = ""
	}
	st := p.itemStruct(listFn, getFn)
	for _, c := range cols {
		name, _ := str(field(c, "Name"))
		if name == "" {
			continue
		}
		typ := strings.TrimPrefix(sel(field(c, "Type")), "proto.ColumnType_")
		orig := name
		if !regexp.MustCompile(`^[a-z][a-z0-9_]{0,62}$`).MatchString(name) {
			name = snake(name)
			t.Notes = append(t.Notes, fmt.Sprintf("colonne « %s » renommée %s (nom SQL simple)", orig, name))
		}
		col := Column{Name: name, Type: colTypes[typ]}
		if col.Type == "" {
			col.Type = "text"
			t.Notes = append(t.Notes, fmt.Sprintf("%s : type %s lu en text", name, typ))
		}
		col.Description, _ = str(field(c, "Description"))
		if h := ident(field(c, "Hydrate")); h != "" {
			hydrates[h] = true
			if f := p.funcs[h]; f != nil {
				if st2 := p.itemStruct(f); st2 != "" && st == "" {
					st = st2
				}
			}
		}
		tr := field(c, "Transform")
		goPath := camel(snake(orig))
		switch tn := transformName(tr); tn {
		case "FromQual":
			if call := firstCall(tr, "transform.FromQual"); call != nil && len(call.Args) == 1 {
				if k, ok := str(call.Args[0]); ok {
					col.From = "@" + k
				}
			}
		case "FromField", "FromP":
			if call := firstCall(tr, "transform."+tn); call != nil && len(call.Args) >= 1 {
				arg := call.Args[0]
				if tn == "FromP" && len(call.Args) == 2 {
					arg = call.Args[1]
					t.Notes = append(t.Notes, name+" : fonction de conversion "+sel(call.Args[0])+" non reprise (valeur lue telle quelle)")
				}
				if s, ok := str(arg); ok {
					goPath = s
				}
			}
		case "FromConstant", "FromValue", "FromGo", "FromCamel", "FromJSONTag", "":
		default:
			t.Notes = append(t.Notes, name+" : transformation "+tn+" non reprise")
		}
		if strings.Contains(exprText(tr), ").Transform(") {
			t.Notes = append(t.Notes, name+" : fonction de conversion en chaîne non reprise")
		}
		if col.From == "" {
			if idF != "" && strings.EqualFold(goPath, idF) {
				col.From = "@item"
			} else if jp, ok := p.jsonPath(st, goPath); ok && st != "" {
				if jp != name {
					col.From = jp
				}
			} else {
				col.From = snakeToLowerCamel(name)
				if col.From == name {
					col.From = ""
				}
				t.Notes = append(t.Notes, name+" : champ JSON supposé ("+nz(col.From, name)+")")
			}
		}
		t.Columns = append(t.Columns, col)
	}
	// Lecture un par un (liste d'identifiants + hydratation REST), et get
	for h := range hydrates {
		if f := p.funcs[h]; f != nil && infoFn == nil {
			if path, _, pb := p.httpCall(f, keys, idF); pb == "" && strings.Contains(path, "{item}") {
				infoFn = f
				t.Each = &Call{Path: path}
			}
		}
	}
	if t.List != nil && t.List.IDs && t.Each == nil {
		t.Manual = append(t.Manual, "la liste rend des identifiants mais aucune lecture d'élément n'est reconnue")
	}
	if getFn != nil {
		if path, _, pb := p.httpCall(getFn, keys, idF); pb == "" {
			t.Get = &Call{Path: path}
		} else if t.Each != nil && len(t.GetKeys) > 0 {
			// Le get ne fait que poser l'identifiant ; l'élément se lit par la même hydratation que la liste
			idKey := ""
			for _, k := range t.GetKeys {
				for _, c := range t.Columns {
					if c.Name == k && c.From == "@item" {
						idKey = k
					}
				}
			}
			if idKey == "" && len(t.GetKeys) > 0 {
				idKey = t.GetKeys[len(t.GetKeys)-1]
			}
			t.Get = &Call{Path: strings.ReplaceAll(t.Each.Path, "{item}", "{"+idKey+"}")}
		} else {
			t.Manual = append(t.Manual, "get : "+pb)
		}
	}
	// {item} d'un get : la colonne clé du get qui n'est pas déjà nommée
	if t.Get != nil && strings.Contains(t.Get.Path, "{item}") {
		named := map[string]bool{}
		for _, r := range regexp.MustCompile(`\{([a-z_0-9]+)\}`).FindAllStringSubmatch(t.Get.Path, -1) {
			named[r[1]] = true
		}
		for _, k := range t.GetKeys {
			if !named[k] {
				t.Get.Path = strings.Replace(t.Get.Path, "{item}", "{"+k+"}", 1)
				break
			}
		}
	}
	for _, c := range []*Call{t.List, t.Each, t.Get} {
		if c != nil && strings.Contains(c.Path, "{?}") {
			t.Manual = append(t.Manual, "chemin incomplet : "+c.Path)
		}
		if c != nil && strings.HasPrefix(c.Path, "/v2/") {
			t.Manual = append(t.Manual, "API v2 ("+c.Path+") : hors de l'adresse de base du type (/1.0), à écrire à la main")
		}
	}
	switch {
	case t.Rejected != "":
		t.Status = "rejected"
	case len(t.Manual) > 0:
		t.Status = "manual"
	default:
		t.Status = "complete"
	}
	return t
}

func nz(a, b string) string {
	if a != "" {
		return a
	}
	return b
}

func str2(n ast.Node) (string, bool) {
	if b, ok := n.(*ast.BasicLit); ok && b.Kind == token.STRING {
		s, err := strconv.Unquote(b.Value)
		return s, err == nil
	}
	return "", false
}

func firstCall(e ast.Expr, name string) *ast.CallExpr {
	var out *ast.CallExpr
	if e == nil {
		return nil
	}
	ast.Inspect(e, func(n ast.Node) bool {
		if c, ok := n.(*ast.CallExpr); ok && sel(c.Fun) == name && out == nil {
			out = c
		}
		return true
	})
	return out
}

func exprText(e ast.Expr) string {
	if e == nil {
		return ""
	}
	var b strings.Builder
	ast.Inspect(e, func(n ast.Node) bool {
		if c, ok := n.(*ast.CallExpr); ok {
			if s, ok := c.Fun.(*ast.SelectorExpr); ok && s.Sel.Name == "Transform" {
				b.WriteString(").Transform(")
			}
		}
		return true
	})
	return b.String()
}

func snakeToLowerCamel(s string) string {
	c := camel(s)
	if c == "" {
		return s
	}
	return strings.ToLower(c[:1]) + c[1:]
}

// --- Écriture YAML ---------------------------------------------------------------------------------------------

func q(s string) string {
	if s == "" {
		return `""`
	}
	if regexp.MustCompile(`^[A-Za-z0-9_./@{}-]+$`).MatchString(s) && !regexp.MustCompile(`^(?i)(true|false|null|yes|no|on|off|~|[0-9].*)$`).MatchString(s) && !strings.HasPrefix(s, "@") && !strings.HasPrefix(s, "{") {
		return s
	}
	b, _ := json.Marshal(s)
	return string(b)
}

type meta struct {
	origin, author, version, commit, repo, license string
}

func yamlOf(t *Table, m meta) string {
	var L []string
	L = append(L, Header)
	if len(t.Notes) > 0 {
		L = append(L, "# Notes de conversion :")
		for _, n := range t.Notes {
			L = append(L, "#   - "+n)
		}
	}
	L = append(L, "name: "+t.Name, "version: 1.0.0", "description: "+q(t.Desc))
	src := []string{"origin: " + q(m.origin), "plugin: " + q(m.repo)}
	if m.author != "" {
		src = append(src, "author: "+q(m.author))
	}
	src = append(src, "version: "+q(m.version))
	if m.commit != "" {
		src = append(src, "commit: "+m.commit)
	}
	src = append(src, "file: "+q(pkgDir+"/"+t.File), "license: "+m.license, "url: "+q("https://github.com/"+m.repo+"/blob/"+nz(m.commit, m.version)+"/"+pkgDir+"/"+t.File))
	L = append(L, "source:")
	for _, s := range src {
		L = append(L, "  "+s)
	}
	L = append(L, "key_columns:")
	if len(t.ListKeys) == 0 && len(t.GetKeys) == 0 {
		L[len(L)-1] = "key_columns: []"
	}
	seen := map[string]bool{}
	for _, k := range t.ListKeys {
		seen[k.Name] = true
		L = append(L, "  - name: "+k.Name)
		if k.Required {
			L = append(L, "    required: true")
		}
		if k.Options != nil {
			o := "    options: { table: " + k.Options.Table + ", value: " + k.Options.Value
			if k.Options.Label != "" {
				o += ", label: " + k.Options.Label
			}
			L = append(L, o+" }")
		}
		if len(k.Operators) > 0 && !(len(k.Operators) == 1 && k.Operators[0] == "=") {
			L = append(L, "    operators: ["+strings.Join(quoteAll(k.Operators), ", ")+"]")
		}
	}
	for _, k := range t.GetKeys {
		if !seen[k] {
			L = append(L, "  - name: "+k)
		}
	}
	L = append(L, "list:", "  path: "+q(t.List.Path))
	if t.Each != nil {
		L = append(L, "  each:", "    path: "+q(t.Each.Path), "    max: 1000")
	}
	if t.Get != nil {
		L = append(L, "get:", "  key_columns: ["+strings.Join(t.GetKeys, ", ")+"]", "  path: "+q(t.Get.Path))
	}
	L = append(L, "columns:")
	for _, c := range t.Columns {
		line := "  - { name: " + c.Name + ", type: " + q(c.Type)
		if c.From != "" {
			line += ", from: " + q(c.From)
		}
		if c.Description != "" {
			line += ", description: " + q(c.Description)
		}
		L = append(L, line+" }")
	}
	return strings.Join(L, "\n") + "\n"
}

func quoteAll(xs []string) []string {
	out := make([]string, len(xs))
	for i, x := range xs {
		b, _ := json.Marshal(x)
		out[i] = string(b)
	}
	return out
}

var pkgDir string

func licenseOf(dir string) string {
	b, err := os.ReadFile(filepath.Join(dir, "LICENSE"))
	if err != nil {
		return ""
	}
	s := string(b)
	switch {
	case strings.Contains(s, "Apache License") && strings.Contains(s, "Version 2.0"):
		return "Apache-2.0"
	case strings.Contains(s, "MIT License") || strings.Contains(s, "Permission is hereby granted, free of charge"):
		return "MIT"
	case strings.Contains(s, "Redistribution and use in source and binary forms"):
		if strings.Contains(s, "Neither the name") {
			return "BSD-3-Clause"
		}
		return "BSD-2-Clause"
	}
	return ""
}

func main() {
	plugin := flag.String("plugin", "", "dossier du plugin (dépôt cloné)")
	pkgF := flag.String("package", "", "sous-dossier Go des tables (ovh, github…)")
	typ := flag.String("type", "", "type de connexion du catalogue")
	origin := flag.String("origin", "steampipe", "origine (steampipe pour Turbot, steampipe-plugin-<nom> pour la communauté)")
	author := flag.String("author", "", "auteur (plugins de la communauté)")
	version := flag.String("version", "", "version du plugin")
	commit := flag.String("commit", "", "commit du plugin")
	repo := flag.String("repo", "", "dépôt GitHub du plugin (owner/nom)")
	prefix := flag.String("prefix", "", "préfixe des noms de table à retirer (ovh_)")
	out := flag.String("out", "", "dossier de sortie (connecteurs/<type>/tables)")
	report := flag.String("report", "", "rapport JSON (fusionné par type)")
	hosts := flag.String("hosts", "", "hôtes du type, séparés par des virgules")
	only := flag.String("only", "", "tables à convertir (noms Steampipe, séparés par des virgules) ; vide : toutes")
	omit := flag.String("omit", "", "colonnes jamais reprises (table.colonne, séparées par des virgules : mots de passe, liens signés)")
	write := flag.Bool("write", true, "écrire les tables complètes")
	flag.Parse()
	pkgDir = *pkgF
	lic := licenseOf(*plugin)
	if lic == "" {
		fmt.Fprintln(os.Stderr, "licence du plugin absente ou non permissive (Apache-2.0, MIT, BSD seulement) : rien n'est converti")
		os.Exit(2)
	}
	p, err := load(filepath.Join(*plugin, *pkgF))
	if err != nil {
		fmt.Fprintln(os.Stderr, err)
		os.Exit(1)
	}
	hostList := strings.Split(*hosts, ",")
	hostOK := func(h string) bool {
		for _, x := range hostList {
			x = strings.TrimSpace(x)
			if x != "" && (strings.EqualFold(x, h) || strings.HasPrefix(x, "*.") && strings.HasSuffix(strings.ToLower(h), strings.ToLower(x[1:]))) {
				return true
			}
		}
		return false
	}
	want := map[string]bool{}
	for _, o := range strings.Split(*only, ",") {
		if o != "" {
			want[o] = true
		}
	}
	m := meta{origin: *origin, author: *author, version: *version, commit: *commit, repo: *repo, license: lic}
	rep := &Report{Origin: *origin, Plugin: *repo, Version: *version, Commit: *commit, License: lic, Type: *typ}
	var all []*Table
	names := make([]string, 0, len(p.funcs))
	for n := range p.funcs {
		names = append(names, n)
	}
	sort.Strings(names)
	for _, n := range names {
		fd := p.funcs[n]
		if fd.Type.Results == nil || len(fd.Type.Results.List) != 1 || sel(fd.Type.Results.List[0].Type) != "plugin.Table" || tableLit(fd) == nil {
			continue
		}
		t := p.convert(fd, *prefix, hostOK)
		if t.Steampipe == "" {
			continue
		}
		all = append(all, t)
	}
	omitted := map[string]bool{}
	for _, o := range strings.Split(*omit, ",") {
		if o = strings.TrimSpace(o); o != "" {
			omitted[o] = true
		}
	}
	guide(all)
	for _, t := range all {
		if len(want) > 0 && !want[t.Steampipe] {
			continue
		}
		kept := t.Columns[:0]
		for _, c := range t.Columns {
			if omitted[t.Name+"."+c.Name] {
				t.Notes = append(t.Notes, c.Name+" : colonne écartée (secret ou lien signé)")
				continue
			}
			kept = append(kept, c)
		}
		t.Columns = kept
		if t.Status == "complete" && *write && *out != "" {
			file := filepath.Join(*out, t.Name+".yaml")
			if b, err := os.ReadFile(file); err == nil && !strings.HasPrefix(string(b), Header) {
				t.Written = "kept"
			} else {
				os.MkdirAll(*out, 0o755)
				if err := os.WriteFile(file, []byte(yamlOf(t, m)), 0o644); err != nil {
					fmt.Fprintln(os.Stderr, err)
					os.Exit(1)
				}
				t.Written = filepath.Base(file)
			}
		}
		rep.Tables = append(rep.Tables, t)
		switch t.Status {
		case "complete":
			rep.Complete++
		case "manual":
			rep.ManualN++
		default:
			rep.Rejected++
		}
	}
	if *report != "" {
		all := map[string]*Report{}
		if b, err := os.ReadFile(*report); err == nil {
			json.Unmarshal(b, &all)
		}
		all[*typ] = rep
		b, _ := json.MarshalIndent(all, "", "  ")
		os.WriteFile(*report, append(b, '\n'), 0o644)
	}
	fmt.Printf("%s : %d tables, %d complètes, %d à compléter à la main, %d écartées\n", *repo, len(rep.Tables), rep.Complete, rep.ManualN, rep.Rejected)
}

// guide : saisie guidée des colonnes clés obligatoires : <x>_id ← la table <x> (ou *_<x>) du plugin qui a une
// colonne id et se liste sans colonne obligatoire.
func guide(all []*Table) {
	byName := map[string]*Table{}
	for _, t := range all {
		byName[t.Name] = t
	}
	for _, t := range all {
		for i := range t.ListKeys {
			k := &t.ListKeys[i]
			if !k.Required || !strings.HasSuffix(k.Name, "_id") {
				continue
			}
			base := strings.TrimSuffix(k.Name, "_id")
			var src *Table
			for _, cand := range all {
				if cand != t && (cand.Name == base || strings.HasSuffix(cand.Name, "_"+base)) {
					src = cand
					break
				}
			}
			if src == nil {
				continue
			}
			free := true
			for _, kk := range src.ListKeys {
				if kk.Required {
					free = false
				}
			}
			has := map[string]bool{}
			for _, c := range src.Columns {
				has[c.Name] = true
			}
			if !free || !has["id"] {
				continue
			}
			o := &Options{Table: src.Name, Value: "id"}
			for _, l := range []string{"name", "description", "title"} {
				if has[l] {
					o.Label = l
					break
				}
			}
			k.Options = o
		}
	}
}
