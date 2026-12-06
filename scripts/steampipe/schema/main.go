// schema : lance un plugin Steampipe (son binaire, sans configuration) et écrit son schéma en JSON sur la sortie :
// tables, colonnes (nom, type, description), colonnes clés des appels list et get. Lu par scripts/steampipe/tables.mjs
// pour ranger les tables du plugin sous `tables` du type (dist/catalog.json). Parle au plugin par son protocole gRPC
// (steampipe-plugin-sdk, Apache-2.0) ; rien du moteur Steampipe (AGPL).
//
//	go run . <binaire> > connecteurs/<id>/steampipe/schema.json
package main

import (
	"encoding/json"
	"fmt"
	"io"
	"os"
	"os/exec"
	"sort"
	"time"

	"github.com/hashicorp/go-hclog"
	goplugin "github.com/hashicorp/go-plugin"
	"github.com/turbot/steampipe-plugin-sdk/v6/grpc/proto"
	"github.com/turbot/steampipe-plugin-sdk/v6/grpc/shared"
)

type key struct {
	Name      string   `json:"name"`
	Operators []string `json:"operators"`
	Require   string   `json:"require"`
}

type column struct {
	Name        string `json:"name"`
	Type        string `json:"type"`
	Description string `json:"description,omitempty"`
}

type table struct {
	Name        string   `json:"name"`
	Description string   `json:"description"`
	Columns     []column `json:"columns"`
	List        []key    `json:"list"`
	Get         []key    `json:"get"`
}

func keys(ks []*proto.KeyColumn) []key {
	out := []key{}
	for _, k := range ks {
		out = append(out, key{Name: k.Name, Operators: k.Operators, Require: k.Require})
	}
	return out
}

func main() {
	if len(os.Args) != 2 {
		fmt.Fprintln(os.Stderr, "usage : schema <binaire du plugin>")
		os.Exit(2)
	}
	cmd := exec.Command(os.Args[1])
	cmd.Env = []string{"HOME=" + os.TempDir(), "STEAMPIPE_LOG_LEVEL=WARN"}
	client := goplugin.NewClient(&goplugin.ClientConfig{
		HandshakeConfig: shared.Handshake, Plugins: map[string]goplugin.Plugin{"plugin": &shared.WrapperPlugin{}}, Cmd: cmd,
		AllowedProtocols: []goplugin.Protocol{goplugin.ProtocolGRPC}, SkipHostEnv: true, StartTimeout: 60 * time.Second,
		Logger: hclog.New(&hclog.LoggerOptions{Output: io.Discard, Level: hclog.Off}),
	})
	defer client.Kill()
	rpc, err := client.Client()
	must(err)
	raw, err := rpc.Dispense("plugin")
	must(err)
	p := raw.(shared.WrapperPluginClient)
	_, err = p.SetAllConnectionConfigs(&proto.SetAllConnectionConfigsRequest{Configs: []*proto.ConnectionConfig{{Connection: "poad", Plugin: "poad", PluginShortName: "poad", PluginInstance: "poad"}}})
	must(err)
	res, err := p.GetSchema(&proto.GetSchemaRequest{Connection: "poad"})
	must(err)
	out := struct {
		SDK    string  `json:"sdk_version"`
		Tables []table `json:"tables"`
	}{SDK: res.Schema.SdkVersion}
	for name, ts := range res.Schema.Schema {
		t := table{Name: name, Description: ts.Description, List: keys(ts.ListCallKeyColumnList), Get: keys(ts.GetCallKeyColumnList)}
		for _, c := range ts.Columns {
			t.Columns = append(t.Columns, column{Name: c.Name, Type: c.Type.String(), Description: c.Description})
		}
		out.Tables = append(out.Tables, t)
	}
	sort.Slice(out.Tables, func(i, j int) bool { return out.Tables[i].Name < out.Tables[j].Name })
	enc := json.NewEncoder(os.Stdout)
	enc.SetIndent("", "  ")
	must(enc.Encode(out))
}

func must(err error) {
	if err != nil {
		fmt.Fprintln(os.Stderr, "schema :", err)
		os.Exit(1)
	}
}
