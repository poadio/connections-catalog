// inspect : lit le code d'un plugin Steampipe (sans le compiler ni l'exécuter) et écrit en JSON ce dont le type de
// connexion a besoin : les champs de sa configuration (structure aux étiquettes hcl:"…" de ConnectionConfigSchema),
// et les hôtes des adresses littérales de son code (candidats pour hosts, revus avant publication).
//
//	go run . <dossier du plugin cloné> [<dossier d'un module dont il dépend>…] > inspect.json
//
// Les modules suivants (bibliothèques clientes du service, dépendances directes) ne servent qu'au relevé des hôtes.
package main

import (
	"encoding/json"
	"fmt"
	"go/ast"
	"go/parser"
	"go/token"
	"io/fs"
	"net/url"
	"os"
	"path/filepath"
	"reflect"
	"regexp"
	"sort"
	"strconv"
	"strings"
)

type field struct {
	Name     string `json:"name"`
	Type     string `json:"type"`
	Optional bool   `json:"optional"`
	Comment  string `json:"comment,omitempty"`
}

type out struct {
	ConfigStruct string         `json:"config_struct"`
	Fields       []field        `json:"fields"`
	Hosts        map[string]int `json:"hosts"`
	Dynamic      bool           `json:"dynamic"`
}

func typeString(e ast.Expr) string {
	switch t := e.(type) {
	case *ast.Ident:
		return t.Name
	case *ast.StarExpr:
		return typeString(t.X)
	case *ast.ArrayType:
		return "[]" + typeString(t.Elt)
	case *ast.MapType:
		return "map[" + typeString(t.Key) + "]" + typeString(t.Value)
	case *ast.SelectorExpr:
		return typeString(t.X) + "." + t.Sel.Name
	}
	return "?"
}

var urlRe = regexp.MustCompile(`https?://[A-Za-z0-9.\-{}%]+`)

func main() {
	root := os.Args[1]
	fset := token.NewFileSet()
	structs := map[string][]field{}
	res := out{Hosts: map[string]int{}}
	configRef := ""
	var legacy []field
	for _, dep := range os.Args[2:] {
		scanHosts(fset, dep, res.Hosts)
	}
	_ = filepath.WalkDir(root, func(p string, d fs.DirEntry, err error) error {
		if err != nil {
			return nil
		}
		if d.IsDir() && (d.Name() == "vendor" || d.Name() == ".git" || d.Name() == "testdata" || d.Name() == "test" || d.Name() == "docs") {
			return filepath.SkipDir
		}
		if d.IsDir() || !strings.HasSuffix(p, ".go") || strings.HasSuffix(p, "_test.go") {
			return nil
		}
		f, err := parser.ParseFile(fset, p, nil, parser.ParseComments)
		if err != nil {
			return nil
		}
		ast.Inspect(f, func(n ast.Node) bool {
			switch x := n.(type) {
			case *ast.TypeSpec:
				st, ok := x.Type.(*ast.StructType)
				if !ok {
					return true
				}
				var fs []field
				for _, fl := range st.Fields.List {
					if fl.Tag == nil {
						continue
					}
					tag, _ := strconv.Unquote(fl.Tag.Value)
					h := reflect.StructTag(tag).Get("hcl")
					if h == "" {
						// SDK v5 : étiquettes cty:"…", toutes facultatives pour le SDK
						if c := reflect.StructTag(tag).Get("cty"); c != "" {
							h = c + ",optional"
						}
					}
					if h == "" {
						continue
					}
					parts := strings.Split(h, ",")
					c := ""
					if fl.Doc != nil {
						c = strings.TrimSpace(fl.Doc.Text())
					} else if fl.Comment != nil {
						c = strings.TrimSpace(fl.Comment.Text())
					}
					fs = append(fs, field{Name: parts[0], Type: typeString(fl.Type), Optional: len(parts) > 1 && parts[1] == "optional", Comment: c})
				}
				if len(fs) > 0 {
					structs[x.Name.Name] = fs
				}
			case *ast.KeyValueExpr:
				if k, ok := x.Key.(*ast.Ident); ok {
					switch k.Name {
					case "NewInstance":
						if fn, ok := x.Value.(*ast.Ident); ok {
							configRef = fn.Name
						}
					case "SchemaMode":
						if s, ok := x.Value.(*ast.SelectorExpr); ok && s.Sel.Name == "SchemaModeDynamic" {
							res.Dynamic = true
						}
					case "TableMapFunc":
						res.Dynamic = true
					case "Schema":
						// SDK v5 ancien : Schema: map[string]*schema.Attribute{"token": {Type: schema.TypeString, Required: true}}
						if cl, ok := x.Value.(*ast.CompositeLit); ok {
							if _, ok := cl.Type.(*ast.MapType); ok {
								for _, el := range cl.Elts {
									kv, ok := el.(*ast.KeyValueExpr)
									if !ok {
										continue
									}
									kl, ok := kv.Key.(*ast.BasicLit)
									if !ok {
										continue
									}
									name, _ := strconv.Unquote(kl.Value)
									f := field{Name: name, Type: "string", Optional: true}
									if v, ok := kv.Value.(*ast.CompositeLit); ok {
										for _, a := range v.Elts {
											if akv, ok := a.(*ast.KeyValueExpr); ok {
												an := typeString(akv.Key)
												av := typeString(akv.Value)
												if an == "Required" && av == "true" {
													f.Optional = false
												}
												if an == "Type" {
													switch {
													case strings.HasSuffix(av, "TypeList"):
														f.Type = "[]string"
													case strings.HasSuffix(av, "TypeInt"):
														f.Type = "int"
													case strings.HasSuffix(av, "TypeBool"):
														f.Type = "bool"
													}
												}
											}
										}
									}
									legacy = append(legacy, f)
								}
							}
						}
					}
				}
			case *ast.FuncDecl:
				// func ConfigInstance() interface{} { return &fooConfig{} }
				if configRef != "" && x.Name.Name == configRef && x.Body != nil {
					ast.Inspect(x.Body, func(m ast.Node) bool {
						if cl, ok := m.(*ast.CompositeLit); ok {
							if id, ok := cl.Type.(*ast.Ident); ok {
								res.ConfigStruct = id.Name
							}
						}
						return true
					})
				}
			case *ast.BasicLit:
				if x.Kind == token.STRING {
					s, _ := strconv.Unquote(x.Value)
					for _, m := range urlRe.FindAllString(s, -1) {
						if u, err := url.Parse(strings.ReplaceAll(m, "%s", "x")); err == nil && u.Hostname() != "" && strings.Contains(u.Hostname(), ".") {
							res.Hosts[strings.ToLower(u.Hostname())]++
						}
					}
				}
			}
			return true
		})
		return nil
	})
	// La fonction NewInstance peut être déclarée avant d'être référencée : seconde passe sur le nom trouvé
	if res.ConfigStruct == "" && configRef != "" {
		_ = filepath.WalkDir(root, func(p string, d fs.DirEntry, err error) error {
			if err != nil || d.IsDir() || !strings.HasSuffix(p, ".go") {
				return nil
			}
			f, err := parser.ParseFile(fset, p, nil, 0)
			if err != nil {
				return nil
			}
			for _, dcl := range f.Decls {
				if fn, ok := dcl.(*ast.FuncDecl); ok && fn.Name.Name == configRef && fn.Body != nil {
					ast.Inspect(fn.Body, func(m ast.Node) bool {
						if cl, ok := m.(*ast.CompositeLit); ok {
							if id, ok := cl.Type.(*ast.Ident); ok && res.ConfigStruct == "" {
								res.ConfigStruct = id.Name
							}
						}
						return true
					})
				}
			}
			return nil
		})
	}
	if res.ConfigStruct == "" {
		// Un seul candidat nommé *Config : c'est lui
		var names []string
		for n := range structs {
			if strings.HasSuffix(strings.ToLower(n), "config") {
				names = append(names, n)
			}
		}
		sort.Strings(names)
		if len(names) == 1 {
			res.ConfigStruct = names[0]
		}
	}
	res.Fields = structs[res.ConfigStruct]
	if len(res.Fields) == 0 && len(legacy) > 0 {
		res.ConfigStruct = "Schema"
		res.Fields = legacy
	}
	if res.Fields == nil {
		res.Fields = []field{}
	}
	b, _ := json.MarshalIndent(res, "", "  ")
	fmt.Println(string(b))
}

// scanHosts : hôtes des adresses littérales d'un module (hors essais et exemples).
func scanHosts(fset *token.FileSet, root string, hosts map[string]int) {
	_ = filepath.WalkDir(root, func(p string, d fs.DirEntry, err error) error {
		if err != nil {
			return nil
		}
		if d.IsDir() && (d.Name() == "vendor" || d.Name() == "testdata" || d.Name() == "examples" || d.Name() == "example" || d.Name() == "docs") {
			return filepath.SkipDir
		}
		if d.IsDir() || !strings.HasSuffix(p, ".go") || strings.HasSuffix(p, "_test.go") {
			return nil
		}
		f, err := parser.ParseFile(fset, p, nil, 0)
		if err != nil {
			return nil
		}
		ast.Inspect(f, func(n ast.Node) bool {
			if x, ok := n.(*ast.BasicLit); ok && x.Kind == token.STRING {
				s, _ := strconv.Unquote(x.Value)
				for _, m := range urlRe.FindAllString(s, -1) {
					if u, err := url.Parse(strings.ReplaceAll(m, "%s", "x")); err == nil && u.Hostname() != "" && strings.Contains(u.Hostname(), ".") {
						hosts["dep:"+strings.ToLower(u.Hostname())]++
					}
				}
			}
			return true
		})
		return nil
	})
}
